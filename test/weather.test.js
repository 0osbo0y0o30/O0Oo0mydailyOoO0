'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const W = require('../src/weather')
const { forecastJson, seoul } = require('./helpers/fixtures')
const { msAtSeoul } = require('../src/time')

const Y = '2026-12-14'; const TUE = '2026-12-15'; const WED = '2026-12-16'

test('예보 주소: 여러 지점, 어제 포함, 서울 시간대', () => {
  const u = W.forecastUrl([{ lat: 35.1, lon: 129.0 }, { lat: 36.0, lon: 128.0 }])
  assert.match(u, /latitude=35\.1000,36\.0000/)
  assert.match(u, /past_days=1/)
  assert.match(u, /timezone=Asia%2FSeoul/)
  assert.match(u, /apparent_temperature/)
})

test('어제보다 오늘: 추워요 / 따뜻해요 / 비슷 / 바람', () => {
  const now = seoul(TUE, '08:00').getTime()
  const mk = (yT, tT, extra = {}) => W.parseForecast(forecastJson(Y, 3, (ms, h, d) => ({ T: d === 0 ? yT : tT, F: d === 0 ? yT : tT, ...(d === 1 ? extra : {}) })))[0]
  assert.equal(W.compareHeadline(mk(5, 1), now).text, '어제보다 4°C 추워요')
  assert.equal(W.compareHeadline(mk(5, 1), now).tone, 'cold')
  assert.equal(W.compareHeadline(mk(1, 4), now).text, '어제보다 3°C 따뜻해요')
  assert.equal(W.compareHeadline(mk(1, 4), now).tone, 'warm')
  assert.equal(W.compareHeadline(mk(5, 5.5), now).text, '어제와 비슷한 기온이에요')
  assert.equal(W.compareHeadline(mk(5, 5, { W: 9 }), now).text, '기온은 비슷하지만 바람이 강해요')
})

test('저녁에는 내일 아침과 오늘 아침을 비교', () => {
  const pt = W.parseForecast(forecastJson(Y, 3, (ms, h, d) => ({ T: d === 2 ? -3 : 2 })))[0]
  const r = W.compareHeadline(pt, seoul(TUE, '21:00').getTime(), { evening: true, todayKey: TUE, tomorrowKey: WED })
  assert.equal(r.text, '내일 아침은 오늘보다 5°C 추워요')
})

test('시간별 데이터는 가장 가까운 정시를 쓴다', () => {
  const pt = W.parseForecast(forecastJson(Y, 3, (ms, h) => ({ T: h })))[0]
  assert.equal(W.at(pt, 'T', seoul(TUE, '07:30').getTime()), 8) // 7:30 → 8시 (반올림)
  assert.equal(W.at(pt, 'T', seoul(TUE, '07:29').getTime()), 7)
  assert.equal(W.at(pt, 'T', msAtSeoul('2030-01-01', 0)), null)
})

test('우산 판단 단계', () => {
  const ptOf = fn => W.parseForecast(forecastJson(Y, 3, fn))[0]
  const win = pt => W.umbrellaWindow(pt, TUE, 7 * 60, 9 * 60)
  assert.equal(win(ptOf(() => ({}))), 'none')
  assert.equal(win(ptOf(() => ({ P: 40 }))), 'folding')
  assert.equal(win(ptOf(() => ({ P: 70, R: 0.5 }))), 'need')
  assert.equal(win(ptOf(() => ({ P: 90, R: 6 }))), 'heavy')
  assert.equal(win(ptOf(() => ({ P: 80, R: 1, T: -2, C: 73 }))), 'snow')
  assert.equal(W.umbrellaWindow(ptOf(() => ({})), '2030-01-01', 420, 540), 'unknown')
  const pt = ptOf((ms, h, d) => ({ P: d === 1 && h >= 17 ? 80 : 0, R: d === 1 && h >= 17 ? 2 : 0 }))
  const u = W.umbrella([
    { name: '출근길', dateKey: TUE, from: 420, to: 540, pt },
    { name: '퇴근길', dateKey: TUE, from: 1080, to: 1170, pt }
  ])
  assert.equal(u.state, 'need')
  assert.deepEqual(u.items.map(i => i.state), ['none', 'need'])
  assert.equal(W.rainSpan(pt, TUE, 600).start, 17 * 60)
})

test('옷차림 2줄', () => {
  assert.equal(W.wearFor(-3), '패딩, 장갑, 목도리')
  assert.equal(W.wearFor(15), '재킷, 가디건')
  assert.equal(W.wearFor(30), '민소매·반팔, 얇은 옷')
  const o = W.outfit({ feels: [2, 4], feelsYesterday: [7, 8], range: 6, umbrellaState: 'none', uvMax: 2 })
  assert.deepEqual(o.lines, ['두꺼운 코트, 목도리 추천', '어제보다 한 겹 더 입으세요'])
  assert.equal(W.outfit({ feels: [15], feelsYesterday: [15], range: 11, umbrellaState: 'none' }).lines[1], '일교차 11°C, 겉옷 챙기세요')
  assert.equal(W.outfit({ feels: [15], range: 3, umbrellaState: 'need' }).lines[1], '비 예보, 방수되는 신발')
  assert.equal(W.outfit({ feels: [] }), null)
})

test('미세먼지 등급 (환경부 기준)', () => {
  assert.equal(W.airGrade(25, 10).label, '좋음')
  assert.equal(W.airGrade(50, 20).label, '보통')
  assert.equal(W.airGrade(50, 40).label, '나쁨')
  assert.equal(W.airGrade(160, null).label, '매우 나쁨')
  assert.equal(W.airGrade(null, null).label, '확인 불가')
})

test('생활 지수: 미세먼지 없으면 환기는 판단 불가, 비 오면 빨래 나쁨', () => {
  const dry = W.parseForecast(forecastJson(Y, 3, () => ({ F: 15, H: 40, W: 3, U: 4 })))[0]
  const life = W.lifeIndex(dry, null, TUE, 0)
  const by = Object.fromEntries(life.map(l => [l.kind, l]))
  assert.equal(by.vent.level, '판단 불가')
  assert.equal(by.laundry.level, '매우 좋음')
  assert.equal(by.outing.level, '매우 좋음')
  assert.equal(by.outing.bestAt, 540)
  const wet = W.parseForecast(forecastJson(Y, 3, () => ({ F: 15, P: 90, R: 3 })))[0]
  assert.equal(W.lifeIndex(wet, null, TUE, 0).find(l => l.kind === 'laundry').level, '나쁨')
})

test('특이사항은 중요도 순 최대 2개', () => {
  const umb = { state: 'need', level: 2, label: '우산 필요', items: [{ name: '퇴근길', state: 'need' }] }
  const a = W.topAlerts(W.weatherAlerts({ headline: { diff: -8 }, umb, feelNow: -13, tempNow: -5, windNow: 10, range: 12, uvMax: 1, air: { level: 0 }, commuteDay: true }))
  assert.equal(a.length, 2)
  assert.match(a[0].text, /한파/)
  assert.match(a[1].text, /퇴근길 우산 필요/)
  assert.ok(a.every(x => x.source))
})
