'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const S = require('../src/schedule')
const St = require('../src/state')
const { DEFAULT_SETTINGS, scheduleMinutes, mergeSettings, validateSchedule } = require('../src/config')
const { seoul } = require('./helpers/fixtures')

const base = scheduleMinutes(DEFAULT_SETTINGS.schedule)
const empty = St.emptyState()
// 2026-12-15 화요일(평일), 2026-12-19 토요일, 2026-12-25 금요일(성탄절)
const TUE = '2026-12-15'

function modeAt (dateKey, hhmm, state = empty) {
  return S.today({ now: seoul(dateKey, hhmm), state, base }).mode
}

test('평일 시간대별 모드 (기본 근무 설정)', () => {
  const expect = {
    '02:00': 'night', '05:30': 'prep', '07:10': 'prep', '07:25': 'commute', '08:40': 'commute',
    '09:30': 'morningWork', '12:30': 'lunch', '14:00': 'afternoonWork', '17:10': 'offPrep',
    '18:30': 'goHome', '19:50': 'goHome', '20:05': 'evening', '23:30': 'evening'
  }
  for (const [t, m] of Object.entries(expect)) assert.equal(modeAt(TUE, t), m, t)
})

test('권장 출발 = 업무 시작 − 여유 − 소요 → 07:20 에 출근 이동 시작', () => {
  assert.equal(modeAt(TUE, '07:19'), 'prep')
  assert.equal(modeAt(TUE, '07:20'), 'commute')
})

test('실제 기록이 시간보다 우선한다', () => {
  let s = St.recordEvent(empty, TUE, 'arrive', seoul(TUE, '08:40').getTime())
  assert.equal(modeAt(TUE, '08:45', s), 'morningWork')
  s = St.recordEvent(s, TUE, 'out', seoul(TUE, '17:30').getTime())
  assert.equal(modeAt(TUE, '17:35', s), 'goHome')
  s = St.recordEvent(s, TUE, 'home', seoul(TUE, '19:00').getTime())
  assert.equal(modeAt(TUE, '19:05', s), 'evening')
})

test('주말·공휴일은 휴일 모드', () => {
  assert.equal(modeAt('2026-12-19', '10:00'), 'offMorning')
  assert.equal(modeAt('2026-12-25', '15:00'), 'offDay')
  assert.equal(modeAt('2026-12-25', '19:00'), 'offEvening')
  const t = S.today({ now: seoul('2026-12-25', '10:00'), state: empty, base })
  assert.equal(t.resolved.reason, '성탄절')
})

test('근무 진행률: 점심 제외 8시간 기준', () => {
  const sched = St.effectiveSchedule(base, 'normal')
  assert.equal(S.workProgress(sched, 9 * 60).pct, 0)
  assert.equal(S.workProgress(sched, 12 * 60).pct, 37.5)
  assert.equal(S.workProgress(sched, 12 * 60 + 30).pct, 37.5) // 점심 중에는 멈춤
  assert.equal(S.workProgress(sched, 15 * 60).pct, 62.5)
  assert.equal(S.workProgress(sched, 18 * 60).pct, 100)
  assert.equal(S.workProgress(sched, 20 * 60).pct, 100)
  assert.equal(S.workProgress(sched, 8 * 60).workedMin, 0)
})

test('반차·야근 근무시간', () => {
  const am = St.effectiveSchedule(base, 'amHalf')
  assert.deepEqual([am.start, am.end, am.lunch], [840, 1080, false])
  assert.equal(S.workProgress(am, 1080).totalMin, 240)
  const pm = St.effectiveSchedule(base, 'pmHalf')
  assert.deepEqual([pm.start, pm.end, pm.lunch], [540, 840, true])
  assert.equal(S.workProgress(pm, 840).totalMin, 240)
  const late = St.effectiveSchedule(base, 'late')
  const p = S.workProgress(late, 20 * 60)
  assert.equal(p.pct, 100)
  assert.equal(p.overtimeMin, 120)
  assert.equal(modeAt(TUE, '19:00', St.setDayStatus(empty, TUE, 'late')), 'overtime')
})

test('재택은 출근 이동 없이 업무 시작까지 준비 모드', () => {
  const s = St.setDayStatus(empty, TUE, 'remote')
  assert.equal(modeAt(TUE, '08:00', s), 'prep')
  assert.equal(modeAt(TUE, '18:10', s), 'evening')
  const t = S.today({ now: seoul(TUE, '08:00'), state: s, base })
  assert.equal(t.late, null)
  assert.match(t.modeName, /재택/)
})

test('지각 위험 단계', () => {
  const sched = St.effectiveSchedule(base, 'normal')
  const at = hhmm => { const [h, m] = hhmm.split(':').map(Number); return S.lateness({ m: h * 60 + m, sched, base, travelMin: 90, events: {} }) }
  assert.equal(at('07:00').risk.key, 'relaxed') // 도착 08:30 → 여유 30
  assert.equal(at('07:20').risk.key, 'normal') // 08:50 → 10
  assert.equal(at('07:25').risk.key, 'caution') // 08:55 → 5
  assert.equal(at('07:28').risk.key, 'urgent') // 08:58 → 2
  assert.equal(at('07:31').risk.key, 'late')
  assert.equal(at('07:00').recommendedLeave, 7 * 60 + 20)
  // 출발 기록이 있으면 그 시각 기준
  const left = S.lateness({ m: 8 * 60, sched, base, travelMin: 90, events: { leave: seoul(TUE, '07:20').getTime() } })
  assert.equal(left.estArrive, 8 * 60 + 50)
  assert.equal(left.risk.key, 'normal')
})

test('통근 소요 추정: 3회 이상이면 개인 통계, 이상치 제외', () => {
  const log = [
    { date: '2026-12-08', go: 80 }, { date: '2026-12-09', go: 84 }, { date: '2026-12-10', go: 82 },
    { date: '2026-12-11', go: 200 }, // 이상치
    { date: '2026-10-01', go: 30 } // 30일 지남
  ]
  const e = S.commuteEstimate({ log, dir: 'go', todayKey: TUE, settingsMin: 90 })
  assert.equal(e.source, 'personal')
  assert.equal(e.minutes, 82)
  assert.equal(e.outliers, 1)
  const few = S.commuteEstimate({ log: log.slice(0, 2), dir: 'go', todayKey: TUE, settingsMin: 90 })
  assert.deepEqual([few.source, few.minutes], ['settings', 90])
})

test('주간 진행률: 공휴일·연차는 계획에서 빠진다', () => {
  // 2026-12-21(월) ~ 12-27(일), 12-25 성탄절
  const w = S.weekProgress({ state: empty, todayKey: '2026-12-23', m: 12 * 60, base })
  assert.equal(w.plannedMin, 4 * 480)
  assert.equal(w.workedMin, 2 * 480 + 180)
  assert.equal(w.workdaysLeft, 2) // 23일(진행 중), 24일
  const off = St.addPeriod(empty, 'off', '2026-12-24', '2026-12-24')
  const w2 = S.weekProgress({ state: off, todayKey: '2026-12-23', m: 12 * 60, base })
  assert.equal(w2.plannedMin, 3 * 480)
})

test('설정 병합: 손상된 값은 기본값으로', () => {
  const s = mergeSettings({ schedule: { start: '9:30', end: 'x', commuteMin: 70, marginMin: -3 }, places: { home: { lat: 37.5, lon: 127 }, work: { lat: 'a' } }, routeShortcuts: { toWork: ' 회사로 ' } })
  assert.equal(s.schedule.start, '09:30')
  assert.equal(s.schedule.end, '18:00')
  assert.equal(s.schedule.commuteMin, 70)
  assert.equal(s.schedule.marginMin, 10)
  assert.deepEqual(s.places.home, { name: '집', lat: 37.5, lon: 127 })
  assert.equal(s.places.work, null)
  assert.equal(s.routeShortcuts.toWork, '회사로')
  assert.deepEqual(validateSchedule(DEFAULT_SETTINGS.schedule), [])
  assert.ok(validateSchedule({ ...DEFAULT_SETTINGS.schedule, start: '19:00' }).length > 0)
})
