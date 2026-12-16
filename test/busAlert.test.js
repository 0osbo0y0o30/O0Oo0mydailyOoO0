'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const A = require('../src/busAlert')
const { msAtSeoul } = require('../src/time')
const { mergeSettings, cleanStop } = require('../src/config')

const NOW = msAtSeoul('2026-12-16', 7 * 60 + 10) // 수요일 07:10
const stop = (o = {}) => ({ kind: 'bus', provider: 'seoul', id: '1', no: '1', name: '집앞', region: '서울', routes: [], walkMin: 3, ...o })
const arr = (route, secs, o = {}) => ({ route, dest: o.dest || '', buses: secs.map(sec => ({ sec, stopsAway: 1, last: !!o.last, seats: o.seats })), status: secs.length ? 'run' : (o.status || 'none') })

test('노선 줄: 걸어서 탈 수 있는 첫 차 기준 출발 시각', () => {
  // 3분 걸림 → 2분 뒤 차는 못 탐, 9분 뒤 차 기준 6분 뒤(07:16) 출발
  assert.equal(A.routeLine(arr('5530', [120, 540], { dest: '사당' }), 3, NOW, NOW), '5530 (사당) 2분 · 9분 → 07:16 출발')
  // 바로 탈 수 있는 차 → 지금 출발
  assert.equal(A.routeLine(arr('9000', [200]), 3, NOW, NOW), '9000 3분 → 지금 출발')
  assert.equal(A.routeLine(arr('11', [20]), 3, NOW, NOW), '11 곧 도착 → 다음 차 정보 없음')
  assert.equal(A.routeLine(arr('22', [], { status: 'end' }), 3, NOW, NOW), '22 운행 종료')
  assert.equal(A.routeLine(arr('33', [], { status: 'wait' }), 3, NOW, NOW), '33 출발 대기')
  assert.match(A.routeLine(arr('3', [600], { seats: 12 }), 3, NOW, NOW), /10분\(빈자리 12\)/)
  assert.match(A.routeLine(arr('4', [600], { last: true }), 3, NOW, NOW), /10분\(막차\)/)
})

test('조회 시각이 지났으면 그만큼 출발 시각에 반영', () => {
  // 1분 전에 조회한 값: 10분 뒤 도착 → 지금부터 9분 뒤 도착, 걷기 3분 → 07:16
  assert.match(A.routeLine(arr('1', [600]), 3, NOW - 60000, NOW), /07:16 출발/)
})

test('알림 문구: 설정한 노선만, 탈 수 있는 순서로', () => {
  const m = A.buildMessage({
    nowMs: NOW,
    results: [{ stop: stop({ routes: ['5530', '9000'] }), ok: true, fetchedAt: NOW, arrivals: [arr('5530', [900]), arr('9000', [300]), arr('100', [60])] }]
  })
  assert.equal(m.title, '집 앞 버스 · 07:10')
  assert.equal(m.ok, true)
  const lines = m.body.split('\n')
  assert.match(lines[0], /^9000 /)
  assert.match(lines[1], /^5530 /)
  assert.doesNotMatch(m.body, /^100 /m)
  assert.match(m.body, /집앞 · 걸어서 3분 · 실시간/)
})

test('알림 문구: 정류장이 없거나 조회 실패', () => {
  assert.match(A.buildMessage({ nowMs: NOW, results: [] }).body, /정류장을 먼저 등록/)
  const m = A.buildMessage({ nowMs: NOW, results: [{ stop: stop(), ok: false, error: '응답 시간 초과', arrivals: [] }] })
  assert.equal(m.ok, false)
  assert.equal(m.body, '집앞: 조회 불가 (응답 시간 초과)')
  assert.doesNotMatch(m.body, /실시간/)
})

test('알림 문구: 정류장 여러 곳이면 정류장별 머리줄', () => {
  const m = A.buildMessage({
    nowMs: NOW,
    results: [
      { stop: stop({ name: 'A정류장' }), ok: true, fetchedAt: NOW, arrivals: [arr('1', [400])] },
      { stop: stop({ name: 'B정류장', provider: 'gg' }), ok: false, error: '인증 실패', arrivals: [] }
    ]
  })
  assert.match(m.body, /\[A정류장 · 걸어서 3분\]\n1 6분/)
  assert.match(m.body, /B정류장: 조회 불가 \(인증 실패\)/)
})

test('주말·공휴일 건너뛰기', () => {
  assert.equal(A.skipReason('2026-12-16', null), null) // 수요일
  assert.equal(A.skipReason('2026-12-19', null), '주말')
  assert.ok(A.skipReason('2026-12-25', null)) // 기본 목록의 공휴일
  assert.equal(A.skipReason('2027-03-01', { '2027-01-01': '1월1일' }), null) // API 자료가 그 해 기준
})

test('설정: 예전(0.2) 출근 정류장 가져오기, 버스만', () => {
  const s = mergeSettings({ transit: { toWork: [stop({ walkMin: 4 }), { kind: 'subway', name: '어느역' }] } })
  assert.equal(s.stops.length, 1)
  assert.equal(s.stops[0].walkMin, 4)
  assert.equal(s.skipHolidays, true)
  assert.equal(cleanStop(stop({ walkMin: 99 })).walkMin, 5)
  assert.equal(cleanStop(stop({ provider: 'x' })), null)
  assert.equal(mergeSettings({ stops: [stop(), stop(), stop(), stop()] }).stops.length, 3)
})
