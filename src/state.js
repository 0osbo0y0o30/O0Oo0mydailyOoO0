// 근무 상태·출퇴근 기록 (순수 모듈)
//
// state = {
//   days:    { 'YYYY-MM-DD': { status: 'auto'|..., events: { leave, arrive, out, home } (epoch ms) } },
//   periods: [ { type: 'off'|'remote'|'trip', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } ],
//   log:     [ { date, go?, back? } ]   // 사용자가 직접 기록한 통근 소요시간(분). 카카오 응답이 아님.
// }
// 날짜별로 저장하므로 "당일 예외"는 다음 날 자동으로 'auto' 가 된다(초기화).

const { holidayName } = require('./holidays')
const { weekdayOf, addDays } = require('./time')

const STATUS_LABELS = {
  auto: '자동',
  remote: '재택',
  amHalf: '오전 반차',
  pmHalf: '오후 반차',
  off: '연차·휴가',
  late: '야근',
  trip: '출장',
  holidayWork: '휴일 근무'
}
const PERIOD_TYPES = ['off', 'remote', 'trip']
const EVENT_ORDER = ['leave', 'arrive', 'out', 'home']
const EVENT_LABELS = { leave: '집 출발', arrive: '회사 도착', out: '퇴근 출발', home: '귀가' }
const LOG_LIMIT = 180
const DAY_KEEP = 60

function emptyState () {
  return { days: {}, periods: [], log: [] }
}

function normalizeState (s) {
  const out = emptyState()
  if (!s || typeof s !== 'object') return out
  if (s.days && typeof s.days === 'object') {
    for (const [k, v] of Object.entries(s.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v) continue
      const events = {}
      for (const e of EVENT_ORDER) if (Number.isFinite(v.events && v.events[e])) events[e] = v.events[e]
      out.days[k] = { status: STATUS_LABELS[v.status] ? v.status : 'auto', events }
    }
  }
  if (Array.isArray(s.periods)) {
    out.periods = s.periods.filter(p => p && PERIOD_TYPES.includes(p.type) &&
      /^\d{4}-\d{2}-\d{2}$/.test(p.from) && /^\d{4}-\d{2}-\d{2}$/.test(p.to) && p.from <= p.to)
  }
  if (Array.isArray(s.log)) out.log = s.log.filter(r => r && typeof r.date === 'string').slice(-LOG_LIMIT)
  return out
}

function dayOf (state, dateKey) {
  return state.days[dateKey] || { status: 'auto', events: {} }
}

/**
 * 날짜의 근무 형태를 우선순위대로 결정한다.
 * 1) 사용자가 그날 직접 고른 상태  2) 기간 설정(휴가·재택·출장)  3) 실제 출발·도착 기록
 * 4) 공휴일·주말  5) 기본 근무일
 */
function resolveDay (state, dateKey, extraHolidays) {
  const day = dayOf(state, dateKey)
  const holiday = holidayName(dateKey, extraHolidays)
  const wd = weekdayOf(dateKey)
  const calendarOff = wd === 0 || wd === 6 || !!holiday
  const calendarReason = holiday || (wd === 0 ? '일요일' : wd === 6 ? '토요일' : null)

  if (day.status && day.status !== 'auto') {
    return { status: day.status, workday: day.status !== 'off', source: 'user', reason: '직접 선택: ' + STATUS_LABELS[day.status], holiday }
  }
  const period = state.periods.find(p => p.from <= dateKey && dateKey <= p.to)
  if (period) {
    return { status: period.type, workday: period.type !== 'off', source: 'period', reason: `기간 설정: ${STATUS_LABELS[period.type]} (~${period.to.slice(5).replace('-', '/')})`, holiday }
  }
  if (calendarOff && (day.events.leave || day.events.arrive)) {
    return { status: 'holidayWork', workday: true, source: 'events', reason: '출근 기록이 있어 근무일로 판단', holiday }
  }
  if (calendarOff) return { status: 'off', workday: false, source: 'calendar', reason: calendarReason, holiday }
  return { status: 'normal', workday: true, source: 'default', reason: '기본 근무일', holiday }
}

/**
 * 상태에 맞춘 그날의 근무시간(분). sch 는 config.scheduleMinutes() 결과.
 * 반차는 4시간 근무: 오전 반차 = 종료 4시간 전 시작, 오후 반차 = 시작부터 4시간(점심 끼면 점심만큼 연장).
 */
function effectiveSchedule (sch, status) {
  let start = sch.start
  let end = sch.end
  if (status === 'amHalf') start = sch.end - 240
  if (status === 'pmHalf') {
    end = sch.start + 240
    if (sch.lunchStart < end && sch.lunchEnd > sch.start) end += sch.lunchEnd - sch.lunchStart
  }
  if (status === 'late') end = sch.overtimeEnd
  const lunch = sch.lunchStart >= start && sch.lunchEnd <= end
  return {
    start,
    end,
    normalEnd: status === 'late' ? sch.end : end,
    lunch,
    lunchStart: sch.lunchStart,
    lunchEnd: sch.lunchEnd,
    commute: !['remote', 'trip', 'off'].includes(status)
  }
}

function clone (s) {
  return JSON.parse(JSON.stringify(s))
}

function setDayStatus (state, dateKey, status) {
  if (!STATUS_LABELS[status]) throw new Error('알 수 없는 상태: ' + status)
  const s = clone(state)
  s.days[dateKey] = { ...dayOf(s, dateKey), status }
  return s
}

function upsertLog (s, dateKey) {
  const d = dayOf(s, dateKey).events
  const span = (a, b) => (d[a] && d[b] ? Math.round((d[b] - d[a]) / 60000) : null)
  const valid = v => (v != null && v >= 5 && v <= 300 ? v : undefined)
  const entry = { date: dateKey, go: valid(span('leave', 'arrive')), back: valid(span('out', 'home')) }
  s.log = s.log.filter(r => r.date !== dateKey)
  if (entry.go != null || entry.back != null) s.log.push(entry)
  s.log.sort((a, b) => (a.date < b.date ? -1 : 1))
  s.log = s.log.slice(-LOG_LIMIT)
}

/** 출퇴근 이벤트 기록 (같은 종류를 다시 누르면 시각을 덮어씀) */
function recordEvent (state, dateKey, type, ms) {
  if (!EVENT_ORDER.includes(type)) throw new Error('알 수 없는 기록: ' + type)
  const s = clone(state)
  const d = dayOf(s, dateKey)
  s.days[dateKey] = { ...d, events: { ...d.events, [type]: ms } }
  upsertLog(s, dateKey)
  return s
}

/** 기록 하나 지우기 (type 생략 시 가장 마지막 기록) */
function removeEvent (state, dateKey, type) {
  const s = clone(state)
  const d = dayOf(s, dateKey)
  const target = type || [...EVENT_ORDER].reverse().find(e => d.events[e])
  if (!target || !d.events[target]) return { state: s, removed: null }
  const events = { ...d.events }
  delete events[target]
  s.days[dateKey] = { ...d, events }
  upsertLog(s, dateKey)
  return { state: s, removed: target }
}

function addPeriod (state, type, from, to) {
  if (!PERIOD_TYPES.includes(type)) throw new Error('알 수 없는 기간 종류: ' + type)
  if (!(from <= to)) throw new Error('시작일이 종료일보다 늦어요')
  const s = clone(state)
  s.periods.push({ type, from, to })
  s.periods.sort((a, b) => (a.from < b.from ? -1 : 1))
  return s
}

function removePeriod (state, index) {
  const s = clone(state)
  s.periods.splice(index, 1)
  return s
}

/** 오래된 날짜 기록과 끝난 기간을 정리 (통근 소요 log 는 유지) */
function prune (state, todayKey) {
  const s = clone(state)
  const cutoff = addDays(todayKey, -DAY_KEEP)
  for (const k of Object.keys(s.days)) if (k < cutoff) delete s.days[k]
  s.periods = s.periods.filter(p => p.to >= addDays(todayKey, -7))
  return s
}

/** 다음에 누를 만한 기록 버튼 (모드와 이미 한 기록 기준) */
function nextEvent (events, resolved, mode) {
  if (!resolved.workday || !effectiveCommute(resolved.status)) return null
  if (!events.leave && !events.arrive && ['prep', 'commute'].includes(mode)) return 'leave'
  if (!events.arrive && ['prep', 'commute', 'morningWork'].includes(mode)) return 'arrive'
  if (!events.out && ['morningWork', 'lunch', 'afternoonWork', 'offPrep', 'goHome', 'overtime'].includes(mode)) return 'out'
  if (events.out && !events.home) return 'home'
  return null
}

function effectiveCommute (status) {
  return !['remote', 'trip', 'off'].includes(status)
}

module.exports = {
  STATUS_LABELS,
  PERIOD_TYPES,
  EVENT_ORDER,
  EVENT_LABELS,
  emptyState,
  normalizeState,
  dayOf,
  resolveDay,
  effectiveSchedule,
  setDayStatus,
  recordEvent,
  removeEvent,
  addPeriod,
  removePeriod,
  prune,
  nextEvent
}
