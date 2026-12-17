'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const A = require('../src/agenda')
const D = require('../src/workday')
const { msAtSeoul } = require('../src/time')

const AT = (day, hhmm) => msAtSeoul(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)))
const NOW = AT('2026-12-16', '09:30')
const WORK = { start: '09:00', end: '18:00', lunchStart: '12:00', lunchEnd: '13:00' }
const plan = (day, status = 'auto') => D.dayPlan({ dateKey: day, work: WORK, day: D.cleanDay({ date: day, status }, day) })

test('미리 알림·캘린더 → 일정 (시각 없는 것·종일·완료 제외, 반복 캘린더는 날짜 붙임)', () => {
  assert.deepEqual(A.fromReminder({ identifier: 'r1', title: '치과', dueDate: new Date(AT('2026-12-16', '13:00')), dueDateIncludesTime: true, notes: '\n 강남역 근처\n2층' }),
    { key: 'rem:r1', src: 'rem', title: '치과', at: AT('2026-12-16', '13:00'), place: null, hint: '강남역 근처' })
  assert.equal(A.fromReminder({ identifier: 'r2', title: 'x', dueDate: new Date(NOW), dueDateIncludesTime: false }), null)
  assert.equal(A.fromReminder({ identifier: 'r3', title: 'x', dueDate: new Date(NOW), isCompleted: true }), null)
  assert.equal(A.fromReminder({ identifier: 'r4', title: 'x' }), null)
  const ev = A.fromEvent({ identifier: 'c1', title: '회의', startDate: new Date(AT('2026-12-17', '15:00')), isAllDay: false, location: '어느 빌딩\n3층' })
  assert.equal(ev.key, 'cal:c1@2026-12-17')
  assert.equal(ev.place, '어느 빌딩')
  assert.equal(A.fromEvent({ identifier: 'c2', startDate: new Date(NOW), isAllDay: true }), null)
})

test('목록: 30분 전 ~ 7일 뒤, 시각 순 / 검색어: 장소 > 메모 > 제목', () => {
  const xs = [{ at: NOW + 3600000, key: 'b' }, { at: NOW - 3600000, key: 'old' }, { at: NOW - 600000, key: 'a' }, { at: NOW + 8 * 86400000, key: 'far' }]
  assert.deepEqual(A.candidates(xs, NOW).map(x => x.key), ['a', 'b'])
  assert.equal(A.searchQuery({ place: '어느 빌딩', hint: '메모', title: '회의' }), '어느 빌딩')
  assert.equal(A.searchQuery({ place: null, hint: '', title: '14:00 치과' }), '치과')
})

test('자동 출발지: 2시간 안이면 지금 위치, 근무 시간이면 회사, 아니면 집 (쉬는 날·재택은 집)', () => {
  const day = '2026-12-16'
  assert.equal(A.autoOrigin(AT(day, '11:00'), NOW, plan(day), true), 'here')
  assert.equal(A.autoOrigin(AT(day, '11:00'), NOW, plan(day), false), 'work')
  assert.equal(A.autoOrigin(AT(day, '19:30'), NOW, plan(day), true), 'home')
  assert.equal(A.autoOrigin(AT(day, '15:00'), NOW, plan(day, 'remote'), false), 'home')
  // 직접 "지금 위치"로 했는데 위치를 못 얻으면 자동 규칙으로
  assert.equal(A.resolveOrigin({ origin: 'here', at: AT(day, '15:00') }, NOW, plan(day), false), 'work')
  assert.equal(A.resolveOrigin({ origin: 'home', at: AT(day, '15:00') }, NOW, plan(day), true), 'home')
})

test('등록·정리·다시 읽기: 시각 변경 반영, 못 찾으면 표시, 못 읽은 쪽은 그대로, 지난 일정은 하루 뒤 삭제', () => {
  const plans = A.cleanPlans(null, NOW)
  const item = { key: 'rem:r1', title: '치과', at: AT('2026-12-16', '13:00') }
  A.register(plans, item, { name: '치과의원', lat: 37.5, lon: 127.0, address: '주소는 저장 안 함' })
  assert.deepEqual(plans.items['rem:r1'], { key: 'rem:r1', title: '치과', at: item.at, dest: { name: '치과의원', lat: 37.5, lon: 127.0 }, origin: 'auto', margin: 10 })
  A.register(plans, { key: 'cal:c1@2026-12-17', title: '회의', at: AT('2026-12-17', '15:00') }, { name: '빌딩', lat: 37.6, lon: 127.1 })
  // 미리 알림에서 14:00 으로 옮김, 캘린더는 못 읽음 → 회의는 그대로
  assert.ok(A.sync(plans, [{ key: 'rem:r1', title: '치과', at: AT('2026-12-16', '14:00') }], ['rem']))
  assert.equal(plans.items['rem:r1'].at, AT('2026-12-16', '14:00'))
  assert.equal(plans.items['cal:c1@2026-12-17'].gone, undefined)
  // 둘 다 읽었는데 치과가 없음(완료) → 표시, 다음 일정은 회의
  A.sync(plans, [{ key: 'cal:c1@2026-12-17', title: '회의', at: AT('2026-12-17', '15:00') }])
  assert.equal(plans.items['rem:r1'].gone, true)
  assert.equal(A.next(plans, NOW).key, 'cal:c1@2026-12-17')
  // 하루 지나면 정리
  const later = A.cleanPlans(JSON.parse(JSON.stringify(plans)), AT('2026-12-18', '16:00'))
  assert.deepEqual(Object.keys(later.items), [])
  assert.deepEqual(Object.keys(A.cleanPlans({ items: { bad: { dest: { lat: 1, lon: 1 }, at: NOW } } }, NOW).items), [])
})

test('권장 출발·표시', () => {
  assert.equal(A.departAt(AT('2026-12-16', '14:00'), 42, 10), AT('2026-12-16', '13:08'))
  assert.equal(A.routeDue(NOW + 23 * 3600000, NOW), true)
  assert.equal(A.routeDue(NOW + 25 * 3600000, NOW), false)
  assert.equal(A.whenText(AT('2026-12-16', '14:00'), NOW), '오늘 14:00')
  assert.equal(A.whenText(AT('2026-12-17', '09:05'), NOW), '내일 09:05')
  assert.equal(A.whenText(AT('2026-12-19', '14:00'), NOW), '12/19(토) 14:00')
  assert.equal(A.itemLabel({ title: '치과', at: AT('2026-12-16', '14:00') }, NOW, true), '오늘 14:00 치과 · 경로 있음')
})

test('위젯에 일정 경로: 권장 출발 90분 전 ~ 일정 시각, 출퇴근 시간대엔 출퇴근 우선', () => {
  const day = '2026-12-16'
  const trip = { departAt: AT(day, '12:08'), at: AT(day, '13:00') }
  const show = (now) => A.widgetShowsTrip(trip, AT(day, now), plan(day), Number(now.slice(0, 2)) * 60 + Number(now.slice(3)))
  assert.equal(show('10:30'), false) // 98분 전
  assert.equal(show('10:40'), true)
  assert.equal(show('12:30'), true) // 출발 시각 지남 → "지금 출발"
  assert.equal(show('13:00'), false)
  const early = { departAt: AT(day, '08:20'), at: AT(day, '09:30') }
  assert.equal(A.widgetShowsTrip(early, AT(day, '08:00'), plan(day), 480), false) // 출근 시간대
  assert.equal(A.widgetShowsTrip(early, AT(day, '08:00'), plan(day, 'remote'), 480), true) // 재택이면 일정
  assert.equal(A.widgetShowsTrip({ at: AT(day, '13:00') }, AT(day, '12:00'), plan(day), 720), false) // 경로 없음
})

test('출발 알림: 15분 전·출발 시각, 시각이 바뀌면 덮어쓰기, 지난 건 울린 것으로 보고 다시 안 보냄', () => {
  const p = {}
  const dep = AT('2026-12-16', '12:08')
  let r = A.alertsToSchedule(p, dep, AT('2026-12-16', '11:00'))
  assert.deepEqual(r.schedule, [{ kind: 15, at: dep - 15 * 60000 }, { kind: 0, at: dep }])
  assert.equal(r.changed, true)
  // 같은 시각이면 바뀐 것 없음, 다시 예약(같은 식별자라 덮어씀)
  r = A.alertsToSchedule(p, dep, AT('2026-12-16', '11:10'))
  assert.equal(r.changed, false)
  assert.equal(r.schedule.length, 2)
  // 출발이 5분 늦어짐 → 바뀐 시각으로
  r = A.alertsToSchedule(p, dep + 5 * 60000, AT('2026-12-16', '11:20'))
  assert.deepEqual(r.schedule.map(x => x.at), [dep - 10 * 60000, dep + 5 * 60000])
  // 15분 전 알림 시각이 지남 → 울린 것으로, 출발 알림만
  r = A.alertsToSchedule(p, dep + 5 * 60000, AT('2026-12-16', '12:00'))
  assert.deepEqual(r.schedule.map(x => x.kind), [0])
  assert.deepEqual(p.sent, { 15: true })
  // 출발 시각이 30초 안이면 예약하지 않음
  const q = {}
  assert.deepEqual(A.alertsToSchedule(q, dep, dep - 20000).schedule, [])
  const t = A.alertText({ title: '치과', departAt: dep, at: AT('2026-12-16', '13:00'), dest: '치과의원', from: '집', totalMin: 42, margin: 10, fetchedAt: AT('2026-12-16', '11:00') }, 15)
  assert.deepEqual(t, { title: '15분 후 출발 · 치과', body: '12:08 출발 → 13:00 치과의원\n집에서 42분 · 여유 10분 · 카카오 예상(11:00 조회 기준)' })
})
