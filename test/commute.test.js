'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const C = require('../src/commute')
const D = require('../src/workday')
const { addDays } = require('../src/time')

const T = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
const WORK = { start: '09:00', end: '18:00', lunchStart: '12:00', lunchEnd: '13:00' }
const TODAY = '2026-12-16' // 수요일
const plan = (status = 'auto', extra = {}) => D.dayPlan({ dateKey: TODAY, work: WORK, day: D.cleanDay({ date: TODAY, status, ...extra }, TODAY) })
const empty = () => C.cleanLog(null, TODAY)

test('단축어 입력 → 사건', () => {
  assert.equal(C.parseEvent('집 출발'), 'depHome')
  assert.equal(C.parseEvent('회사 도착'), 'arrWork')
  assert.equal(C.parseEvent('회사에서 출발 force'), 'depWork')
  assert.equal(C.parseEvent('집에 도착'), 'arrHome')
  assert.equal(C.parseEvent('arrHome'), 'arrHome')
  assert.equal(C.parseEvent('출근'), null)
  assert.equal(C.parseEvent('퇴근 force'), null)
  assert.equal(C.parseEvent(''), null)
})

test('기록 시간: 출근 사건은 05–12시, 퇴근 사건은 15시–다음 날 01시, 재택·쉬는 날은 안 함', () => {
  assert.equal(C.eventSkip('depHome', T('07:40'), plan()), null)
  assert.match(C.eventSkip('depHome', T('21:00'), plan()), /출근 기록 시간\(05:00–12:00\) 밖/)
  assert.equal(C.eventSkip('arrHome', T('19:10'), plan()), null)
  assert.match(C.eventSkip('depWork', T('10:00'), plan()), /퇴근 기록 시간/)
  assert.equal(C.eventSkip('depHome', T('07:40'), plan('remote')), '재택')
  // 오전 반차: 출근 시간대가 11:00–13:00 으로 밀림 → 12:30 도착도 기록
  assert.equal(C.eventSkip('arrWork', T('12:30'), plan('halfAm')), null)
})

test('기록 규칙: 출발은 나중 것, 도착은 처음 것, 직접 > 단축어 > 위치 추정', () => {
  const log = empty()
  const r = (kind, t, src, err) => C.record(log, { dateKey: TODAY, kind, min: T(t), src, err })
  assert.ok(r('depHome', '07:30', 'sc').changed)
  assert.ok(r('depHome', '07:36', 'sc').changed) // 잠깐 돌아왔다 다시 나감
  assert.equal(r('depHome', '07:20', 'loc', 5).changed, false) // 추정은 단축어를 덮지 않음
  assert.ok(r('arrWork', '08:30', 'sc').changed)
  assert.equal(r('arrWork', '08:40', 'sc').changed, false) // 처음 도착
  assert.match(r('depHome', '08:45', 'sc').why, /이미 회사 도착/)
  assert.ok(r('arrWork', '08:33', 'me').changed) // 직접은 항상
  assert.equal(r('arrWork', '08:20', 'sc').changed, false)
  assert.deepEqual(C.tripOf(log.days[TODAY], 'toWork'), { dep: T('07:36'), arr: T('08:33'), dur: 57, est: false, ok: true })
  assert.equal(C.dayText(log, TODAY), '출근 07:36→08:33 57분')
  assert.equal(C.dayShort(log, TODAY), '출근 57분')
  assert.ok(C.remove(log, TODAY, 'arrWork'))
  assert.equal(C.dayText(log, TODAY), '출근 07:36→')
  assert.equal(C.dayShort(log, TODAY), '출근 07:36 출발')
})

test('위치 추정: 본 곳이 바뀌면 그 사이 가운데 시각, 오차는 간격 절반', () => {
  const log = empty()
  const p = plan()
  const o = (t, where) => C.observe(log, { dateKey: TODAY, nowMin: T(t), where, plan: p })
  assert.deepEqual(o('07:10', 'home'), [])
  assert.deepEqual(o('07:20', 'home'), [])
  assert.deepEqual(o('07:40', 'away'), ['depHome'])
  assert.deepEqual(log.days[TODAY].e.depHome, { t: T('07:30'), src: 'loc', err: 10 })
  assert.deepEqual(o('08:10', 'away'), [])
  assert.deepEqual(o('08:30', 'work'), ['arrWork'])
  assert.deepEqual(log.days[TODAY].e.arrWork, { t: T('08:20'), src: 'loc', err: 10 })
  assert.equal(C.dayText(log, TODAY), '출근 07:30→08:20 50분 추정')
  // 저녁: 회사 → 집으로 한 번에 (가운데를 못 봄) → 오차가 커서 통계에 안 들어감
  o('18:10', 'work')
  assert.deepEqual(o('19:40', 'home'), ['depWork', 'arrHome'])
  assert.equal(C.tripOf(log.days[TODAY], 'toHome').ok, false)
  // 재택이면 아무것도 안 함
  const l2 = empty()
  assert.deepEqual(C.observe(l2, { dateKey: TODAY, nowMin: T('07:40'), where: 'away', plan: plan('remote') }), [])
  assert.deepEqual(l2.days, {})
})

test('정리: 120일 넘은 날·형식 이상한 값·지난 날의 "마지막으로 본 곳"은 버림', () => {
  const raw = {
    days: {
      [addDays(TODAY, -200)]: { e: { depHome: { t: 450, src: 'sc' } } },
      [addDays(TODAY, -1)]: { e: { depHome: { t: 450, src: 'sc' }, arrWork: { t: 'x', src: 'sc' } }, seen: { w: 'work', t: 600 } },
      [TODAY]: { e: {}, seen: { w: 'home', t: 420, lat: 37.5 } },
      bad: {}
    }
  }
  const log = C.cleanLog(raw, TODAY)
  assert.deepEqual(Object.keys(log.days), [addDays(TODAY, -1), TODAY])
  assert.deepEqual(log.days[addDays(TODAY, -1)], { e: { depHome: { t: 450, src: 'sc', err: 0 } } })
  assert.deepEqual(log.days[TODAY].seen, { w: 'home', t: 420 })
})

function filled (durs, { start = '07:30', est = false } = {}) {
  const log = empty()
  durs.forEach((d, i) => {
    if (d == null) return
    const key = addDays(TODAY, -i)
    C.record(log, { dateKey: key, kind: 'depHome', min: T(start), src: est ? 'loc' : 'sc', err: est ? 20 : 0 })
    C.record(log, { dateKey: key, kind: 'arrWork', min: T(start) + d, src: 'sc' })
  })
  return log
}

test('통계: 7·30일 평균, 요일별, 튀는 날은 평균에서 뺌', () => {
  // 오늘(수)부터 거꾸로: 50, 52, 54, 100(튐), 48, 50, 56, (8일 전) 52
  const log = filled([50, 52, 54, 100, 48, 50, 56, 52])
  const s = C.stats(log, TODAY, 'toWork')
  assert.deepEqual(s.outliers, [{ date: addDays(TODAY, -3), dur: 100 }])
  assert.equal(s.n7, 6)
  assert.equal(s.avg7, 52) // (50+52+54+48+50+56)/6 = 51.67
  assert.equal(s.avg30, 52)
  assert.equal(s.n, 7)
  assert.equal(s.dep, T('07:30'))
  assert.deepEqual(s.byWd.find(w => w.label === '수'), { wd: 3, label: '수', avg: 51, n: 2 })
  assert.equal(C.personalMinutes(log, TODAY, 'toWork'), 52)
  assert.equal(C.personalMinutes(log, TODAY, 'toHome'), null)
  const txt = C.statsText(log, TODAY)
  assert.match(txt, /\[출근\]\n최근 7일 평균 52분 \(6번\) · 30일 평균 52분 \(7번\)/)
  assert.match(txt, /튀는 날\(평균에서 뺌\): 12\/13 100분/)
  assert.match(txt, /\[퇴근\]\n아직 기록이 없어요/)
})

test('통계: 오차 큰 추정·너무 짧은/긴 기록은 빼고, 3번 미만이면 개인 평균 없음', () => {
  assert.equal(C.stats(filled([50, 50, 50], { est: true }), TODAY, 'toWork').n, 0)
  assert.equal(C.stats(filled([3, 300, 50]), TODAY, 'toWork').n, 1)
  assert.equal(C.personalMinutes(filled([50, 52]), TODAY, 'toWork'), null)
})

test('개인 통계 한 줄: 출근은 업무 시작에 맞춘 출발 시각, 퇴근은 지금 출발 시 도착', () => {
  const log = filled([50, 52, 54])
  assert.equal(C.personalLine(log, TODAY, 'toWork', plan(), T('07:00')), '내 기록 평균 52분 → 09:00 도착하려면 08:08 출발 (개인 통계 추정)')
  assert.equal(C.personalLine(log, TODAY, 'toWork', plan(), T('09:30')), '내 기록 평균 52분 → 지금 출발하면 10:22 도착 (개인 통계 추정)')
  assert.equal(C.personalLine(empty(), TODAY, 'toWork', plan(), T('07:00')), null)
})

test('지난 날 입력: 연도 없으면 오늘 이전으로, 120일 넘으면 안 받음', () => {
  assert.equal(C.parsePastDate('12-15', TODAY), '2026-12-15')
  assert.equal(C.parsePastDate('12-20', TODAY), null) // 작년 12-20 은 120일 넘음
  assert.equal(C.parsePastDate('11-01', TODAY), '2026-11-01')
  assert.equal(C.parsePastDate('12/16', TODAY), TODAY)
  assert.equal(C.parsePastDate('13-01', TODAY), null)
})
