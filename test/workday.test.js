'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const D = require('../src/workday')
const { mergeSettings } = require('../src/config')

const T = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
const WORK = { start: '09:00', end: '18:00', lunchStart: '12:00', lunchEnd: '13:00' }
const plan = (status, extra = {}) => D.dayPlan({ dateKey: '2026-12-16', work: WORK, day: D.cleanDay({ date: '2026-12-16', status, ...extra }, '2026-12-16'), ...extra.opts })
const PLACES = { home: { lat: 37.5, lon: 127.0 }, work: { lat: 37.6, lon: 127.1 } }

test('근무시간 → 출퇴근 시간대: 출근 07–09, 퇴근 18–20', () => {
  const p = plan('auto')
  assert.deepEqual(p.windows, { toWork: [T('07:00'), T('09:00')], toHome: [T('18:00'), T('20:00')] })
  assert.equal(p.commute, true)
  assert.equal(p.label, null)
  assert.equal(D.windowText(p), '출근 07:00–09:00 · 퇴근 18:00–20:00')
})

test('야근·반차면 시간대가 밀리고, 재택·출장·휴가·쉬는 날은 출퇴근 없음', () => {
  const ot = plan('overtime', { endAt: T('21:30') })
  assert.deepEqual(ot.windows.toHome, [T('21:30'), T('23:30')])
  assert.equal(ot.label, '야근 · 21:30 퇴근')
  // 야근 시각을 안 정하면 3시간 뒤
  assert.equal(plan('overtime').end, T('21:00'))
  const am = plan('halfAm')
  assert.deepEqual(am.windows.toWork, [T('11:00'), T('13:00')])
  assert.equal(am.label, '오전 반차 · 13:00 출근')
  const pm = plan('halfPm')
  assert.deepEqual(pm.windows.toHome, [T('12:00'), T('14:00')])
  for (const s of ['remote', 'trip']) assert.equal(plan(s).commute, false)
  const leave = D.dayPlan({ dateKey: '2026-12-16', work: WORK, day: D.cleanDay({ leave: { from: '2026-12-15', to: '2026-12-17' } }, '2026-12-16') })
  assert.equal(leave.commute, false)
  assert.equal(leave.label, '연차·휴가')
  const off = D.dayPlan({ dateKey: '2026-12-19', work: WORK, day: null, offReason: '주말' })
  assert.equal(off.commute, false)
  assert.equal(off.why, '주말')
  // 휴일 근무면 쉬는 날에도 출퇴근, "쉬는 날에도 알림"을 켜면 그대로
  assert.equal(D.dayPlan({ dateKey: '2026-12-19', work: WORK, day: { status: 'holidayWork' }, offReason: '주말' }).commute, true)
  assert.equal(D.dayPlan({ dateKey: '2026-12-19', work: WORK, day: null, offReason: '주말', skipHolidays: false }).commute, true)
})

test('하루짜리 상태는 다음 날 자동으로, 끝난 휴가는 지운다', () => {
  const raw = { date: '2026-12-15', status: 'overtime', endAt: T('22:00'), leave: { from: '2026-12-10', to: '2026-12-12' } }
  const d = D.cleanDay(raw, '2026-12-16')
  assert.equal(d.status, 'auto')
  assert.equal(d.endAt, null)
  assert.equal(d.leave, null)
  assert.equal(D.cleanDay({ date: '2026-12-16', status: 'remote' }, '2026-12-16').status, 'remote')
  assert.equal(D.cleanDay({ date: '2026-12-16', status: 'nope' }, '2026-12-16').status, 'auto')
  assert.deepEqual(D.cleanDay({ leave: { from: '2026-12-20', to: '2026-12-24' } }, '2026-12-16').leave, { from: '2026-12-20', to: '2026-12-24' })
  assert.equal(D.cleanDay({ leave: { from: '2026-12-24', to: '2026-12-20' } }, '2026-12-16').leave, null)
})

test('방향: 회사 근처면 퇴근(야근이어도), 집 근처면 출근(반차여도), 이동 중이면 시간대로', () => {
  const p = plan('auto')
  assert.equal(D.whereAmI({ lat: 37.6005, lon: 127.1 }, PLACES), 'work')
  assert.equal(D.whereAmI({ lat: 37.5, lon: 127.0 }, PLACES), 'home')
  assert.equal(D.whereAmI({ lat: 37.55, lon: 127.05 }, PLACES), 'away')
  assert.equal(D.whereAmI({ lat: 37.55, lon: 127.05, accuracy: 3000 }, PLACES), null)
  assert.equal(D.whereAmI(null, PLACES), null)
  assert.equal(D.chooseDir(T('20:30'), p, 'work'), 'toHome')
  assert.equal(D.chooseDir(T('11:00'), plan('halfAm'), 'home'), 'toWork')
  assert.equal(D.chooseDir(T('08:00'), p, 'away'), 'toWork')
  assert.equal(D.chooseDir(T('19:00'), p, 'away'), 'toHome')
  // 위치 모름: 근무 시작과 끝의 가운데 시각(13:30) 기준, 오전 반차면 15:30
  assert.equal(D.chooseDir(T('13:00'), p, null), 'toWork')
  assert.equal(D.chooseDir(T('14:00'), p, null), 'toHome')
  assert.equal(D.chooseDir(T('15:00'), plan('halfAm'), null), 'toWork')
})

test('지금 위치에서 계산: 이동 중 + 그 방향 시간대(끝나고 1시간 여유)', () => {
  const p = plan('auto')
  assert.equal(D.useHere(T('08:10'), p, 'away', 'toWork'), true)
  assert.equal(D.useHere(T('09:50'), p, 'away', 'toWork'), true)
  assert.equal(D.useHere(T('10:10'), p, 'away', 'toWork'), false)
  assert.equal(D.useHere(T('19:00'), p, 'away', 'toHome'), true)
  assert.equal(D.useHere(T('19:00'), p, 'work', 'toHome'), false)
  assert.equal(D.useHere(T('14:00'), p, 'away', 'toHome'), false)
  // 야근하면 퇴근 시간대도 밀림
  assert.equal(D.useHere(T('19:00'), plan('overtime', { endAt: T('21:00') }), 'away', 'toHome'), false)
  assert.equal(D.useHere(T('21:30'), plan('overtime', { endAt: T('21:00') }), 'away', 'toHome'), true)
  assert.equal(D.useHere(T('08:00'), plan('remote'), 'away', 'toWork'), false)
  // 위치는 시간대 근처에서만 확인
  assert.equal(D.wantsLocation(T('12:00'), p), false)
  assert.equal(D.wantsLocation(T('06:10'), p), true)
})

test('위젯 갱신 간격: 출퇴근 시간대(앞뒤 1시간)만 10분, 그 밖 60분, 심야 120분', () => {
  const p = plan('auto')
  assert.equal(D.refreshMinutes(T('07:00'), p), 10)
  assert.equal(D.refreshMinutes(T('18:00'), p), 10)
  assert.equal(D.refreshMinutes(T('12:00'), p), 60)
  assert.equal(D.refreshMinutes(T('02:00'), p), 120)
  assert.equal(D.refreshMinutes(T('07:00'), plan('remote')), 60)
  assert.equal(D.refreshMinutes(T('21:00'), plan('overtime', { endAt: T('21:00') })), 10)
})

test('단축어 알림: 재택·쉬는 날엔 안 보내고, 반차·야근은 바뀐 시간대 밖이면 건너뜀', () => {
  assert.equal(D.shortcutSkip(T('07:30'), plan('auto'), 'toWork'), null)
  // 평소: 시간대 앞뒤 1시간(06:00–10:00, 17:00–21:00) 안이면 보내고, 밖이면(야근용 21시 자동화 등) 건너뜀
  assert.equal(D.shortcutSkip(T('06:00'), plan('auto'), 'toWork'), null)
  assert.equal(D.shortcutSkip(T('17:50'), plan('auto'), 'toHome'), null)
  assert.equal(D.shortcutSkip(T('21:00'), plan('auto'), 'toHome'), '퇴근 시간대(17:00–21:00) 밖')
  assert.equal(D.shortcutSkip(T('07:30'), plan('remote'), 'toWork'), '재택')
  assert.equal(D.shortcutSkip(T('07:30'), plan('halfAm'), 'toWork'), '오전 반차 · 13:00 출근')
  assert.equal(D.shortcutSkip(T('11:30'), plan('halfAm'), 'toWork'), null)
  assert.equal(D.shortcutSkip(T('18:00'), plan('overtime', { endAt: T('21:00') }), 'toHome'), '야근 · 21:00 퇴근')
  assert.equal(D.shortcutSkip(T('20:30'), plan('overtime', { endAt: T('21:00') }), 'toHome'), null)
  // 오후 반차: 12:00 퇴근이면 18:00 퇴근 알림은 필요 없음
  assert.equal(D.shortcutSkip(T('14:30'), plan('halfPm'), 'toHome'), null)
  assert.equal(D.shortcutSkip(T('18:00'), plan('halfPm'), 'toHome'), '오후 반차 · 12:00 퇴근')
})

test('근무시간 입력·검증, 설정 기본값', () => {
  assert.deepEqual(D.parseRange('9:00 ~ 18:30'), [540, 1110])
  assert.equal(D.parseRange('18:00-09:00'), null)
  assert.equal(D.parseRange('아홉시'), null)
  assert.deepEqual(D.cleanWork({ start: '10:00', end: '19:00', lunchStart: '12:30', lunchEnd: '13:30' }), { start: '10:00', end: '19:00', lunchStart: '12:30', lunchEnd: '13:30' })
  // 점심이 근무시간 밖 → 기본값
  assert.deepEqual(D.cleanWork({ start: '13:00', end: '18:00', lunchStart: '12:00', lunchEnd: '13:00' }), D.DEFAULT_WORK)
  assert.equal(D.parseDateInput('12-24', '2026-12-16'), '2026-12-24')
  assert.equal(D.parseDateInput('1/5', '2026-12-16'), '2027-01-05')
  assert.equal(D.parseDateInput('2026-02-30', '2026-12-16'), null)
  const s = mergeSettings({})
  assert.deepEqual(s.work, D.DEFAULT_WORK)
  assert.equal(s.liveRoute, true)
  assert.equal(mergeSettings({ liveRoute: false, work: { start: 'x' } }).liveRoute, false)
})
