'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const W = require('../src/weather')
const { forecastJson, seoul } = require('./helpers/fixtures')

// 2026-12-15 화요일
const Y = '2026-12-14'; const TUE = '2026-12-15'; const WED = '2026-12-16'
const ptOf = (fn, dailyFn) => W.parseForecast(forecastJson(Y, 3, fn, dailyFn))

test('예보 주소: 어제 포함, 서울 시간대, 키 없음, 좌표는 소수 3자리', () => {
  const u = W.forecastUrl({ lat: 35.12345, lon: 129.0 })
  assert.match(u, /latitude=35\.123&longitude=129\.000/)
  assert.match(u, /past_days=1/)
  assert.match(u, /timezone=Asia%2FSeoul/)
  assert.doesNotMatch(u, /key|apikey/i)
})

test('잘못된 응답은 오류', () => {
  assert.throws(() => W.parseForecast({}), /시간별 자료/)
})

test('어제보다 오늘: 추워요 / 따뜻해요 / 비슷 / 바람', () => {
  const now = seoul(TUE, '08:00').getTime()
  const mk = (yT, tT, extra = {}) => ptOf((ms, h, d) => ({ T: d === 0 ? yT : tT, F: d === 0 ? yT : tT, ...(d === 1 ? extra : {}) }))
  assert.equal(W.compareHeadline(mk(5, 1), now).text, '어제보다 4°C 추워요')
  assert.equal(W.compareHeadline(mk(5, 1), now).tone, 'cold')
  assert.equal(W.compareHeadline(mk(1, 4), now).text, '어제보다 3°C 따뜻해요')
  assert.equal(W.compareHeadline(mk(1, 4), now).tone, 'warm')
  assert.equal(W.compareHeadline(mk(5, 5.5), now).text, '어제와 비슷한 기온이에요')
  assert.equal(W.compareHeadline(mk(5, 5, { W: 9 }), now).text, '기온은 비슷하지만 바람이 강해요')
})

test('저녁에는 내일 아침과 오늘 아침을 비교', () => {
  const pt = ptOf((ms, h, d) => ({ T: d === 2 ? -3 : 2 }))
  const r = W.compareHeadline(pt, seoul(TUE, '21:00').getTime(), true)
  assert.equal(r.text, '내일 아침은 오늘보다 5°C 추워요')
})

test('시간별 데이터는 가장 가까운 정시', () => {
  const pt = ptOf((ms, h) => ({ T: h }))
  assert.equal(W.at(pt, 'T', seoul(TUE, '07:30').getTime()), 8)
  assert.equal(W.at(pt, 'T', seoul(TUE, '07:29').getTime()), 7)
  assert.equal(W.at(pt, 'T', seoul('2030-01-01', '00:00').getTime()), null)
})

test('우산 단계', () => {
  const win = pt => W.umbrellaWindow(pt, TUE, 420, 540)
  assert.equal(win(ptOf(() => ({}))), 'none')
  assert.equal(win(ptOf(() => ({ P: 40 }))), 'folding')
  assert.equal(win(ptOf(() => ({ P: 70, R: 0.5 }))), 'need')
  assert.equal(win(ptOf(() => ({ P: 90, R: 6 }))), 'heavy')
  assert.equal(win(ptOf(() => ({ P: 80, R: 1, T: -2, C: 73 }))), 'snow')
  assert.equal(W.umbrellaWindow(ptOf(() => ({})), '2030-01-01', 420, 540), 'unknown')
})

test('평일 우산: 출근길·점심·퇴근길, 지난 시간대는 뺀다', () => {
  const pt = ptOf((ms, h, d) => ({ P: d === 1 && h >= 18 ? 80 : 0, R: d === 1 && h >= 18 ? 2 : 0 }))
  const u = W.umbrella(pt, TUE)
  assert.equal(u.state, 'need')
  assert.deepEqual(u.items.map(i => [i.name, i.state]), [['출근길', 'none'], ['점심', 'none'], ['퇴근길', 'need']])
  assert.deepEqual(W.umbrella(pt, TUE, { fromMin: 800 }).items.map(i => i.name), ['퇴근길'])
  assert.equal(W.rainSpan(pt, TUE, 600).start, 18 * 60)
})

test('주말 우산: 오전·오후·저녁', () => {
  assert.deepEqual(W.umbrella(ptOf(() => ({})), '2026-12-19', { offDay: true }).items.map(i => i.name), ['오전', '오후', '저녁'])
})

test('옷차림: 체감 기준 + 상황 한 줄', () => {
  assert.equal(W.wearFor(30), '민소매·반팔, 얇은 옷')
  assert.equal(W.wearFor(-5), '패딩, 장갑, 목도리')
  assert.deepEqual(W.outfit({ feels: [3, 6], feelsYesterday: [8], range: 5, umbrellaState: 'none' }).lines, ['두꺼운 코트, 목도리 추천', '어제보다 한 겹 더 입으세요'])
  assert.equal(W.outfit({ feels: [15], range: 12, umbrellaState: 'need' }).lines[1], '비 예보, 방수되는 신발')
  assert.equal(W.outfit({ feels: [15], range: 12, umbrellaState: 'none' }).lines[1], '일교차 12°C, 겉옷 챙기세요')
  assert.equal(W.outfit({ feels: [] }), null)
})

test('요약: 낮에는 오늘, 19:30 이후엔 내일', () => {
  const pt = ptOf((ms, h, d) => ({ T: d === 0 ? 6 : 2 }), key => ({ hi: key === WED ? 1 : 8, lo: -4 }))
  const day = W.brief(pt, seoul(TUE, '08:00').getTime())
  assert.equal(day.dayLabel, '오늘')
  assert.equal(day.headline.text, '어제보다 4°C 추워요')
  assert.equal(W.nowLine(day), '2° 맑음 · 오늘 최고 8° 최저 -4°')
  assert.equal(day.table.length, 4)
  assert.ok(day.outfit.lines[0].endsWith('추천'))
  const eve = W.brief(pt, seoul(TUE, '20:00').getTime())
  assert.equal(eve.dayLabel, '내일')
  assert.equal(eve.dayKey, WED)
  assert.equal(eve.hi, 1)
  assert.equal(eve.umbrella.items.length, 3)
})

test('요약: 공휴일 판정 함수를 쓴다', () => {
  const b = W.brief(ptOf(() => ({})), seoul(TUE, '08:00').getTime(), key => key === TUE)
  assert.equal(b.offDay, true)
  assert.equal(b.umbrella.items[0].name, '오전')
})

test('알림 한 줄: 평온하면 없음, 우산·큰 기온차만', () => {
  const now = seoul(TUE, '07:00').getTime()
  assert.equal(W.notifyLine(ptOf(() => ({})), now, 'toWork'), null)
  const cold = ptOf((ms, h, d) => ({ T: d === 0 ? 6 : 1 }))
  assert.equal(W.notifyLine(cold, now, 'toWork'), '날씨 1° · 어제보다 5°C 추워요')
  const rainy = ptOf((ms, h, d) => ({ P: d === 1 && h >= 18 && h < 21 ? 80 : 0, R: d === 1 && h >= 18 && h < 21 ? 2 : 0 }))
  assert.equal(W.notifyLine(rainy, now, 'toWork'), '날씨 5° · 우산 필요 · 퇴근길 · 18:00~21:00 비·눈')
  // 퇴근 알림은 퇴근길만: 아침 비는 무시
  const morning = ptOf((ms, h, d) => ({ P: d === 1 && h < 9 ? 80 : 0, R: d === 1 && h < 9 ? 2 : 0 }))
  assert.equal(W.notifyLine(morning, seoul(TUE, '17:30').getTime(), 'toHome'), null)
  assert.match(W.notifyLine(rainy, seoul(TUE, '17:30').getTime(), 'toHome'), /우산 필요 · 퇴근길/)
})
