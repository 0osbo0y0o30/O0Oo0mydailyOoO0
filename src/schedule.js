// 시간대 모드, 근무 진행률, 지각 위험도, 통근 소요 추정 (순수 모듈)

const { resolveDay, effectiveSchedule, dayOf } = require('./state')
const { addDays, weekdayOf, seoulMinutesOfDay, seoulDateKey } = require('./time')

const MODE_NAMES = {
  night: '심야',
  prep: '출근 준비',
  commute: '출근 이동',
  morningWork: '오전 근무',
  lunch: '점심',
  afternoonWork: '오후 근무',
  offPrep: '퇴근 준비',
  overtime: '야근',
  goHome: '퇴근 이동',
  evening: '저녁',
  offMorning: '휴일 오전',
  offDay: '휴일',
  offEvening: '휴일 저녁'
}

/** 이벤트 시각(ms) → 그날 자정 이후 분 */
function evMin (ms) {
  return ms ? seoulMinutesOfDay(new Date(ms)) : null
}

/**
 * 지금 모드.
 * @param {object} p
 * @param {number} p.m 자정 이후 분
 * @param {object} p.resolved resolveDay 결과
 * @param {object} p.sched effectiveSchedule 결과
 * @param {object} p.base config.scheduleMinutes 결과
 * @param {object} p.events 오늘 기록
 * @param {number} p.travelMin 예상 편도 소요
 */
function computeMode ({ m, resolved, sched, base, events, travelMin }) {
  const ev = events || {}
  // 실제 기록이 시간보다 우선
  if (ev.out && !ev.home) return 'goHome'
  if (m < 300) return 'night'
  if (!resolved.workday) return m < 720 ? 'offMorning' : m < 1080 ? 'offDay' : 'offEvening'
  if (ev.home) return 'evening'

  const arrived = !!ev.arrive || m >= sched.start
  if (arrived) {
    if (m >= sched.end) {
      if (!sched.commute) return 'evening'
      return m < sched.end + travelMin + 30 ? 'goHome' : 'evening'
    }
    if (m >= sched.normalEnd) return 'overtime'
    if (m >= sched.normalEnd - 60) return 'offPrep'
    if (sched.lunch && m >= sched.lunchStart && m < sched.lunchEnd) return 'lunch'
    return m < (sched.lunch ? sched.lunchStart : 720) ? 'morningWork' : 'afternoonWork'
  }
  if (!sched.commute) return 'prep'
  const recLeave = sched.start - base.marginMin - travelMin
  const commuteFrom = Math.min(base.leave, recLeave)
  return ev.leave || m >= commuteFrom ? 'commute' : 'prep'
}

function overlap (a1, b1, a2, b2) {
  return Math.max(0, Math.min(b1, b2) - Math.max(a1, a2))
}

/** 오늘 근무 진행률 (점심 제외 실근무). 야근은 overtimeMin 으로 따로. */
function workProgress (sched, m) {
  const lunchIn = (a, b) => (sched.lunch ? overlap(a, b, sched.lunchStart, sched.lunchEnd) : 0)
  const total = (sched.normalEnd - sched.start) - lunchIn(sched.start, sched.normalEnd)
  const upto = Math.max(sched.start, Math.min(m, sched.normalEnd))
  const worked = (upto - sched.start) - lunchIn(sched.start, upto)
  const overtimeMin = sched.end > sched.normalEnd ? Math.max(0, Math.min(m, sched.end) - sched.normalEnd) : 0
  return {
    totalMin: total,
    workedMin: worked,
    pct: total > 0 ? Math.round((worked / total) * 1000) / 10 : 0,
    overtimeMin,
    remainingMin: Math.max(0, total - worked)
  }
}

/** 이번 주(월~일) 근무 진행. 공휴일·연차·반차는 resolveDay 로 반영. 지난 날은 계획대로 근무했다고 본다. */
function weekProgress ({ state, todayKey, m, base, extraHolidays }) {
  const wd = weekdayOf(todayKey)
  const monday = addDays(todayKey, -((wd + 6) % 7))
  let planned = 0
  let worked = 0
  let workdaysLeft = 0
  const days = []
  for (let i = 0; i < 7; i++) {
    const key = addDays(monday, i)
    const r = resolveDay(state, key, extraHolidays)
    const sched = effectiveSchedule(base, r.status)
    const p = r.workday ? workProgress(sched, key === todayKey ? m : key < todayKey ? 1440 : 0) : null
    const plan = p ? p.totalMin : 0
    const done = !p ? 0 : key < todayKey ? plan : key === todayKey ? p.workedMin : 0
    planned += plan
    worked += done
    if (r.workday && (key > todayKey || (key === todayKey && done < plan))) workdaysLeft++
    days.push({ key, workday: r.workday, status: r.status, plannedMin: plan, workedMin: done })
  }
  return { plannedMin: planned, workedMin: worked, pct: planned ? Math.round((worked / planned) * 1000) / 10 : 0, workdaysLeft, days }
}

/** 값 목록에서 중앙값 */
function median (vs) {
  const a = [...vs].sort((x, y) => x - y)
  const n = a.length
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2
}

/**
 * 예상 편도 소요 (실시간 경로가 없을 때): 개인 통계 → 설정값 순.
 * 최근 30일, 중앙값의 절반 미만 또는 1.5배 초과는 이상치로 뺀다.
 */
function commuteEstimate ({ log, dir, todayKey, settingsMin }) {
  const from = addDays(todayKey, -30)
  const vals = (log || []).filter(r => r.date >= from && r.date < todayKey && Number.isFinite(r[dir])).map(r => r[dir])
  if (vals.length >= 3) {
    const med = median(vals)
    const kept = vals.filter(v => v >= med * 0.5 && v <= med * 1.5)
    if (kept.length >= 3) {
      return { minutes: Math.round(kept.reduce((a, b) => a + b, 0) / kept.length), source: 'personal', count: kept.length, outliers: vals.length - kept.length }
    }
  }
  return { minutes: settingsMin, source: 'settings', count: vals.length, outliers: 0 }
}

const RISK = [
  { min: 15, key: 'relaxed', label: '여유', tone: 'ok', symbol: 'checkmark.circle' },
  { min: 10, key: 'normal', label: '정상', tone: 'ok', symbol: 'checkmark.circle' },
  { min: 5, key: 'caution', label: '주의', tone: 'caution', symbol: 'exclamationmark.circle' },
  { min: 0, key: 'urgent', label: '즉시 출발', tone: 'warm', symbol: 'figure.walk.motion' },
  { min: -Infinity, key: 'late', label: '지각 예상', tone: 'danger', symbol: 'exclamationmark.triangle' }
]

/**
 * 출근 지각 위험. 여유 = 업무 시작 − 예상 도착.
 * 아직 출발 전이면 "지금 출발하면" 기준, 출발 기록이 있으면 출발 시각 기준.
 */
function lateness ({ m, sched, base, travelMin, events }) {
  const targetArrive = sched.start - base.marginMin
  const recommendedLeave = targetArrive - travelMin
  const leftAt = evMin(events && events.leave)
  const estArrive = (leftAt != null ? leftAt : m) + travelMin
  const slack = sched.start - estArrive
  const risk = RISK.find(r => slack >= r.min)
  return { targetArrive, recommendedLeave, estArrive, slack, risk, departed: leftAt != null }
}

/** 오늘 기록 기반 예상 귀가 */
function homeEstimate ({ m, sched, travelMin, events }) {
  const outAt = evMin(events && events.out)
  const fromNow = m + travelMin
  return {
    onTime: sched.end + travelMin, // 정시 퇴근 시
    leaveNow: fromNow, // 지금 출발 시
    recorded: outAt != null ? outAt + travelMin : null
  }
}

/** 화면에 필요한 "오늘" 묶음 계산 */
function today ({ now, state, base, extraHolidays }) {
  const todayKey = seoulDateKey(now)
  const m = seoulMinutesOfDay(now)
  const resolved = resolveDay(state, todayKey, extraHolidays)
  const sched = effectiveSchedule(base, resolved.status)
  const events = dayOf(state, todayKey).events
  const go = commuteEstimate({ log: state.log, dir: 'go', todayKey, settingsMin: base.commuteMin })
  const back = commuteEstimate({ log: state.log, dir: 'back', todayKey, settingsMin: base.commuteMin })
  const mode = computeMode({ m, resolved, sched, base, events, travelMin: go.minutes })
  const tomorrowKey = addDays(todayKey, 1)
  const tomorrow = resolveDay(state, tomorrowKey, extraHolidays)
  let nextWorkKey = tomorrowKey
  for (let i = 0; i < 30 && !resolveDay(state, nextWorkKey, extraHolidays).workday; i++) nextWorkKey = addDays(nextWorkKey, 1)
  return {
    todayKey,
    m,
    resolved,
    sched,
    events,
    go,
    back,
    mode,
    modeName: (resolved.status === 'remote' && resolved.workday ? '재택 · ' : '') + MODE_NAMES[mode],
    progress: resolved.workday ? workProgress(sched, m) : null,
    week: weekProgress({ state, todayKey, m, base, extraHolidays }),
    late: resolved.workday && sched.commute ? lateness({ m, sched, base, travelMin: go.minutes, events }) : null,
    homeEta: resolved.workday && sched.commute ? homeEstimate({ m, sched, travelMin: back.minutes, events }) : null,
    tomorrowKey,
    tomorrow,
    tomorrowSched: effectiveSchedule(base, tomorrow.status),
    tomorrowLeave: effectiveSchedule(base, tomorrow.status).start - base.marginMin - go.minutes,
    nextWorkKey,
    toWake: ((base.wake - m) + 1440) % 1440,
    toBed: base.bed - m
  }
}

module.exports = {
  MODE_NAMES,
  RISK,
  computeMode,
  workProgress,
  weekProgress,
  commuteEstimate,
  lateness,
  homeEstimate,
  today,
  median
}
