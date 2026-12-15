'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildBriefing, routeLink } = require('../src/briefing')
const W = require('../src/weather')
const St = require('../src/state')
const { mergeSettings } = require('../src/config')
const { forecastJson, seoul } = require('./helpers/fixtures')

const Y = '2026-12-14'; const TUE = '2026-12-15'
// 테스트용 임의 좌표 (실제 개인 위치 아님)
const settings = mergeSettings({ places: { home: { name: '집', lat: 37.0, lon: 127.0 }, work: { name: '회사', lat: 37.1, lon: 127.1 } } })

function wx (fn) {
  const [pt] = W.parseForecast(forecastJson(Y, 4, fn))
  return { pts: { now: pt, home: pt, work: pt }, air: null, fetchedAt: seoul(TUE, '07:00').getTime(), stale: false }
}

test('평일 아침: 권장 출발·지각 위험·어제 비교·우산', () => {
  const b = buildBriefing({
    now: seoul(TUE, '07:00'),
    settings,
    state: St.emptyState(),
    weather: wx((ms, h, d) => ({ T: d === 0 ? 5 : 1, F: d === 0 ? 3 : -2, P: d === 1 && h >= 18 ? 80 : 0, R: d === 1 && h >= 18 ? 2 : 0 })),
    place: { name: '우리 동네', source: 'gps' }
  })
  assert.equal(b.mode, 'prep')
  assert.equal(b.dateText, '12월 15일 (화)')
  assert.equal(b.focus[0].label, '권장 출발 07:20')
  assert.match(b.focus[0].note, /설정값 추정/)
  assert.equal(b.focus[1].value, '여유')
  assert.equal(b.weather.headline.text, '어제보다 4°C 추워요')
  assert.equal(b.weather.umbrella.state, 'need')
  assert.ok(b.alerts.some(a => /퇴근길 우산 필요/.test(a.text)))
  assert.equal(b.next.type, 'leave')
  assert.match(b.route.url, /^https:\/\/map\.kakao\.com\/link\/by\/traffic\//)
  assert.equal(b.weather.dataLabel, '날씨 07:00 조회')
})

test('날씨를 못 받으면 날씨 없이도 근무 정보는 나온다', () => {
  const b = buildBriefing({ now: seoul(TUE, '15:00'), settings, state: St.emptyState(), weather: null, place: null })
  assert.equal(b.weather, null)
  assert.equal(b.mode, 'afternoonWork')
  assert.equal(b.focus[1].value, '62.5%')
  assert.equal(b.placeName, '위치 없음')
})

test('캐시된 날씨는 마지막 조회값으로 표시', () => {
  const w = wx(() => ({}))
  w.stale = true
  const b = buildBriefing({ now: seoul(TUE, '10:00'), settings, state: St.emptyState(), weather: w, place: null })
  assert.match(b.weather.dataLabel, /^마지막 조회값/)
})

test('저녁에는 내일 기준으로 우산·비교', () => {
  const b = buildBriefing({ now: seoul(TUE, '22:00'), settings, state: St.emptyState(), weather: wx(() => ({})), place: null })
  assert.equal(b.mode, 'evening')
  assert.equal(b.weather.tomorrowFocus, true)
  assert.equal(b.weather.focusDayKey, '2026-12-16')
  assert.match(b.focus[0].value, /출근 · 07:20 출발/)
})

test('지각 예상이면 특이사항 맨 앞', () => {
  const b = buildBriefing({ now: seoul(TUE, '07:40'), settings, state: St.emptyState(), weather: wx(() => ({})), place: null })
  assert.equal(b.alerts[0].text, '지각 예상')
  assert.match(b.alerts[0].source, /추정/)
})

test('길찾기: 단축어 이름이 있으면 단축어 실행', () => {
  const s = mergeSettings({ routeShortcuts: { toWork: '회사 길찾기' } })
  assert.equal(routeLink(s, true).url, 'shortcuts://run-shortcut?name=' + encodeURIComponent('회사 길찾기'))
  assert.equal(routeLink(s, false), null) // 집 방향 단축어·좌표 모두 없음
  assert.match(decodeURIComponent(routeLink(settings, false).url), /traffic\/회사,37\.1,127\.1\/집,37,127$/)
})

test('휴일에는 외출 시간과 다음 출근일', () => {
  const b = buildBriefing({ now: seoul('2026-12-19', '10:00'), settings, state: St.emptyState(), weather: wx(() => ({ F: 15 })), place: null })
  assert.equal(b.mode, 'offMorning')
  assert.equal(b.focus[1].value, '12월 21일 (월)')
  assert.equal(b.next, null)
})

test('모든 시각·상태 조합에서 화면 데이터가 만들어진다', () => {
  const w = wx((ms, h) => ({ P: h % 5 === 0 ? 60 : 0, R: h % 5 === 0 ? 1 : 0 }))
  const statuses = ['auto', 'remote', 'amHalf', 'pmHalf', 'off', 'late', 'trip', 'holidayWork']
  for (const day of [TUE, '2026-12-19', '2026-12-25']) {
    for (const status of statuses) {
      const state = St.setDayStatus(St.emptyState(), day, status)
      for (let min = 0; min < 1440; min += 15) {
        const now = new Date(seoul(day, '00:00').getTime() + min * 60000)
        const b = buildBriefing({ now, settings, state, weather: w, place: null })
        assert.ok(b.focus.length >= 1, `${day} ${status} ${min}`)
        assert.ok(b.focus.every(l => l.label && l.value != null), `${day} ${status} ${min}`)
        assert.ok(b.alerts.length <= 2)
      }
    }
  }
})
