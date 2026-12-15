'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const St = require('../src/state')
const { seoul } = require('./helpers/fixtures')

const TUE = '2026-12-15'

test('상태 우선순위: 직접 선택 > 기간 > 출근 기록 > 공휴일·주말 > 기본', () => {
  let s = St.emptyState()
  assert.equal(St.resolveDay(s, TUE).source, 'default')
  assert.equal(St.resolveDay(s, '2026-12-19').source, 'calendar') // 토요일
  s = St.addPeriod(s, 'remote', '2026-12-14', '2026-12-18')
  assert.equal(St.resolveDay(s, TUE).status, 'remote')
  s = St.setDayStatus(s, TUE, 'amHalf')
  assert.equal(St.resolveDay(s, TUE).status, 'amHalf')
  assert.equal(St.resolveDay(s, TUE).source, 'user')
  // 주말에 출근 기록 → 휴일 근무
  const w = St.recordEvent(St.emptyState(), '2026-12-19', 'arrive', seoul('2026-12-19', '10:00').getTime())
  assert.equal(St.resolveDay(w, '2026-12-19').status, 'holidayWork')
  assert.equal(St.resolveDay(w, '2026-12-19').workday, true)
})

test('당일 상태는 다음 날 자동으로 초기화된다', () => {
  const s = St.setDayStatus(St.emptyState(), TUE, 'late')
  assert.equal(St.resolveDay(s, '2026-12-16').status, 'normal')
})

test('연차는 근무일이 아니다', () => {
  const s = St.setDayStatus(St.emptyState(), TUE, 'off')
  assert.equal(St.resolveDay(s, TUE).workday, false)
})

test('출퇴근 기록과 통근 소요 로그', () => {
  let s = St.emptyState()
  s = St.recordEvent(s, TUE, 'leave', seoul(TUE, '07:30').getTime())
  s = St.recordEvent(s, TUE, 'arrive', seoul(TUE, '08:55').getTime())
  assert.equal(s.log.length, 1)
  assert.equal(s.log[0].go, 85)
  assert.equal(s.log[0].back, undefined)
  s = St.recordEvent(s, TUE, 'out', seoul(TUE, '18:05').getTime())
  s = St.recordEvent(s, TUE, 'home', seoul(TUE, '19:40').getTime())
  assert.equal(s.log[0].back, 95)
  // 마지막 기록 취소
  const r = St.removeEvent(s, TUE)
  assert.equal(r.removed, 'home')
  assert.equal(r.state.log[0].back, undefined)
  assert.equal(r.state.days[TUE].events.out, seoul(TUE, '18:05').getTime())
})

test('비정상 소요(5분 미만, 5시간 초과)는 로그에 넣지 않는다', () => {
  let s = St.emptyState()
  s = St.recordEvent(s, TUE, 'leave', seoul(TUE, '07:30').getTime())
  s = St.recordEvent(s, TUE, 'arrive', seoul(TUE, '07:31').getTime())
  assert.deepEqual(s.log, [])
})

test('다음 기록 버튼', () => {
  const r = { workday: true, status: 'normal' }
  assert.equal(St.nextEvent({}, r, 'prep'), 'leave')
  assert.equal(St.nextEvent({ leave: 1 }, r, 'commute'), 'arrive')
  assert.equal(St.nextEvent({ leave: 1, arrive: 2 }, r, 'afternoonWork'), 'out')
  assert.equal(St.nextEvent({ leave: 1, arrive: 2, out: 3 }, r, 'goHome'), 'home')
  assert.equal(St.nextEvent({ leave: 1, arrive: 2, out: 3, home: 4 }, r, 'evening'), null)
  assert.equal(St.nextEvent({}, { workday: true, status: 'remote' }, 'prep'), null)
  assert.equal(St.nextEvent({}, { workday: false, status: 'off' }, 'offDay'), null)
})

test('손상된 저장값 정리, 오래된 기록 정리', () => {
  const s = St.normalizeState({ days: { bad: {}, [TUE]: { status: 'zzz', events: { leave: 'x', arrive: 5 } } }, periods: [{ type: 'off', from: '2026-12-20', to: '2026-12-10' }], log: 'x' })
  assert.deepEqual(s.days, { [TUE]: { status: 'auto', events: { arrive: 5 } } })
  assert.deepEqual(s.periods, [])
  const old = St.setDayStatus(St.emptyState(), '2026-09-01', 'late')
  assert.deepEqual(St.prune(old, TUE).days, {})
})
