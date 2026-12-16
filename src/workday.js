// 근무시간 · 오늘 근무 상태(야근·반차·재택·연차 등) · 출퇴근 방향 판단 (순수 모듈 → Node 테스트)
//
// - 출퇴근 시간대는 근무시간에서 정한다: 출근 = 업무 시작 2시간 전 ~ 시작, 퇴근 = 업무 끝 ~ 2시간 뒤
//   (기본 09:00–18:00 → 출근 07:00–09:00, 퇴근 18:00–20:00). 반차·야근이면 같이 밀린다.
// - 하루짜리 상태(야근·반차·재택·출장·휴일 근무)는 그날만. 다음 날이면 '자동'으로 돌아간다.
// - 연차·휴가는 기간(시작일~종료일). 끝난 기간은 지운다.
// - 위치는 판단에만 쓰고 저장하지 않는다 (집·회사 근처인지, 이동 중인지).

const T = require('./time')
const { distanceM } = require('./transit/common')

const WINDOW_MIN = 120 // 출퇴근 시간대 길이
const LATE_MIN = 60 // 시간대가 끝난 뒤에도 "이동 중"으로 볼 여유
const NEAR_M = 400 // 집·회사 "근처" 반경
const MAX_ACCURACY_M = 1000 // 이보다 부정확한 위치는 쓰지 않는다

const STATUS = {
  auto: '자동',
  overtime: '야근',
  halfAm: '오전 반차',
  halfPm: '오후 반차',
  remote: '재택',
  trip: '출장',
  holidayWork: '휴일 근무'
}
const STATUS_ORDER = ['auto', 'overtime', 'halfAm', 'halfPm', 'remote', 'trip', 'holidayWork']

const DEFAULT_WORK = { start: '09:00', end: '18:00', lunchStart: '12:00', lunchEnd: '13:00' }

const hhmm = m => T.hm(((m % 1440) + 1440) % 1440)

/** 설정의 근무시간 정리 (잘못된 값은 기본값) */
function cleanWork (w) {
  const out = { ...DEFAULT_WORK }
  if (!w || typeof w !== 'object') return out
  for (const k of Object.keys(DEFAULT_WORK)) if (T.parseHHMM(w[k]) != null) out[k] = hhmm(T.parseHHMM(w[k]))
  const m = workMinutes(out)
  // 순서가 이상하면(끝이 시작보다 이르거나 점심이 근무시간 밖) 기본값
  if (!(m.start < m.lunchStart && m.lunchStart <= m.lunchEnd && m.lunchEnd < m.end)) return { ...DEFAULT_WORK }
  return out
}

function workMinutes (w) {
  return {
    start: T.parseHHMM(w.start),
    end: T.parseHHMM(w.end),
    lunchStart: T.parseHHMM(w.lunchStart),
    lunchEnd: T.parseHHMM(w.lunchEnd)
  }
}

/**
 * 저장된 오늘 상태 정리. 날짜가 지난 하루짜리 상태는 '자동'으로, 끝난 휴가 기간은 지운다.
 * @param {object|null} raw { date, status, endAt, leave:{from,to} }
 * @param {string} todayKey 'YYYY-MM-DD'
 * @returns {{ date, status, endAt:number|null, leave:{from,to}|null }}
 */
function cleanDay (raw, todayKey) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const okKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k)
  let status = STATUS[r.status] ? r.status : 'auto'
  if (r.date !== todayKey) status = 'auto'
  let endAt = Number.isFinite(r.endAt) && r.endAt >= 0 && r.endAt < 1440 ? r.endAt : null
  if (status !== 'overtime') endAt = null
  let leave = null
  if (r.leave && okKey(r.leave.from) && okKey(r.leave.to) && r.leave.from <= r.leave.to && r.leave.to >= todayKey) {
    leave = { from: r.leave.from, to: r.leave.to }
  }
  return { date: todayKey, status, endAt, leave }
}

const onLeave = (day, key) => !!(day && day.leave && day.leave.from <= key && key <= day.leave.to)

/**
 * 오늘 계획.
 * @param {object} p
 * @param {string} p.dateKey
 * @param {object} p.work 설정의 근무시간 (cleanWork 결과)
 * @param {object} p.day cleanDay 결과
 * @param {string|null} p.offReason 주말·공휴일이면 이유 (skipReasonOf)
 * @param {boolean} p.skipHolidays 쉬는 날엔 출퇴근 알림을 보내지 않음
 * @returns {{ dateKey, status, label:string|null, commute:boolean, start, end, windows:{toWork:[number,number], toHome:[number,number]}, why:string|null }}
 *   commute: 오늘 출퇴근을 하는지 (아니면 자동 알림 안 보냄), why: 안 하는 이유
 */
function dayPlan ({ dateKey, work, day, offReason = null, skipHolidays = true }) {
  const w = workMinutes(cleanWork(work))
  const d = day || { status: 'auto', endAt: null, leave: null }
  let start = w.start
  let end = w.end
  let label = null
  let commute = true
  let why = null
  const status = d.status || 'auto'
  if (status === 'overtime') {
    end = d.endAt != null && d.endAt > w.start ? d.endAt : w.end + 180
    label = `야근 · ${hhmm(end)} 퇴근`
  } else if (status === 'halfAm') {
    start = w.lunchEnd
    label = `오전 반차 · ${hhmm(start)} 출근`
  } else if (status === 'halfPm') {
    end = w.lunchStart
    label = `오후 반차 · ${hhmm(end)} 퇴근`
  } else if (status === 'remote') {
    label = '재택'; commute = false; why = '재택'
  } else if (status === 'trip') {
    label = '출장'; commute = false; why = '출장'
  } else if (status === 'holidayWork') {
    label = '휴일 근무'
  }
  if (onLeave(d, dateKey)) {
    label = '연차·휴가'; commute = false; why = '연차·휴가'
  } else if (offReason && status !== 'holidayWork' && commute) {
    if (skipHolidays) { commute = false; why = offReason }
  }
  return {
    dateKey,
    status,
    label,
    commute,
    why,
    start,
    end,
    windows: { toWork: [start - WINDOW_MIN, start], toHome: [end, end + WINDOW_MIN] }
  }
}

/** 지금이 그 방향의 출퇴근 시간대(+늦어진 경우 여유)인지 */
function inWindow (nowMin, plan, dir, before = 0, after = LATE_MIN) {
  const [a, b] = plan.windows[dir]
  return nowMin >= a - before && nowMin < b + after
}

/** 위치 → 'home' | 'work' | 'away' | null (위치 없음·부정확) */
function whereAmI (loc, places) {
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return null
  if (Number.isFinite(loc.accuracy) && loc.accuracy > MAX_ACCURACY_M) return null
  const near = p => p && distanceM(loc, p) <= NEAR_M
  if (near(places.work)) return 'work'
  if (near(places.home)) return 'home'
  return 'away'
}

/**
 * 보여 줄 방향.
 * 회사 근처 → 퇴근(야근이어도) / 집 근처 → 출근(반차로 늦게 나가도, 저녁이면 내일 출근) /
 * 이동 중 → 출퇴근 시간대로 / 위치 모름 → 근무 시작과 끝의 가운데 시각 전이면 출근
 */
function chooseDir (nowMin, plan, where) {
  if (where === 'work') return 'toHome'
  if (where === 'home') return 'toWork'
  if (where === 'away') {
    if (inWindow(nowMin, plan, 'toWork')) return 'toWork'
    if (inWindow(nowMin, plan, 'toHome')) return 'toHome'
  }
  return nowMin < (plan.start + plan.end) / 2 ? 'toWork' : 'toHome'
}

/** 위치를 확인할 때인지: 출근 시간대 시작 1시간 전 ~ 퇴근 시간대 끝 + 여유 중 출퇴근 시간대 근처 */
function wantsLocation (nowMin, plan) {
  if (!plan.commute) return false
  return inWindow(nowMin, plan, 'toWork', 60) || inWindow(nowMin, plan, 'toHome', 60)
}

/**
 * "지금 위치에서" 경로를 쓸지: 이동 중이고, 그 방향 출퇴근 시간대(늦어진 경우 1시간 여유)일 때
 */
function useHere (nowMin, plan, where, dir) {
  return where === 'away' && plan.commute && inWindow(nowMin, plan, dir)
}

/**
 * 위젯 다시 그리기 요청 간격(분). 실제 시각은 iOS가 정한다.
 * 출퇴근 시간대(앞뒤 1시간) → 10분 / 심야 00–05시 → 120분 / 그 밖·출퇴근 안 하는 날 → 60분
 */
function refreshMinutes (nowMin, plan) {
  if (nowMin < 5 * 60) return 120
  if (!plan || !plan.commute) return 60
  return wantsLocation(nowMin, plan) ? 10 : 60
}

/**
 * 단축어(자동화) 알림을 보낼지. 쉬는 날·재택·연차면 안 보내고,
 * 그 방향 출퇴근 시간대(앞뒤 1시간) 밖이면 건너뛴다 → 반차·야근 날엔 시간대가 밀려 원래 시각 알림은 건너뛰고,
 * 야근용으로 만든 늦은 자동화는 평소엔 건너뛴다.
 * @returns {string|null} 건너뛰는 이유 (보내면 null)
 */
function shortcutSkip (nowMin, plan, dir) {
  if (!plan.commute) return plan.why || '쉬는 날'
  if (!dir || inWindow(nowMin, plan, dir, 60)) return null
  const [a, b] = plan.windows[dir]
  return plan.label || `${dir === 'toWork' ? '출근' : '퇴근'} 시간대(${hhmm(a - 60)}–${hhmm(b + 60)}) 밖`
}

/** '09:00-18:00' / '9:00 ~ 18:00' → [540, 1080] | null */
function parseRange (text) {
  const m = /^\s*(\d{1,2}:\d{2})\s*[-~–]\s*(\d{1,2}:\d{2})\s*$/.exec(String(text || ''))
  if (!m) return null
  const a = T.parseHHMM(m[1])
  const b = T.parseHHMM(m[2])
  return a != null && b != null && a < b ? [a, b] : null
}

/** '2026-12-24' / '12-24' / '12/24' / '12.24' → 'YYYY-MM-DD' (연도가 없으면 올해, 이미 지난 날이면 내년) | null */
function parseDateInput (text, todayKey) {
  const s = String(text || '').trim()
  let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(s)
  let y, mo, d
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3] } else {
    m = /^(\d{1,2})[-./](\d{1,2})$/.exec(s)
    if (!m) return null
    y = +todayKey.slice(0, 4); mo = +m[1]; d = +m[2]
  }
  const t = new Date(Date.UTC(y, mo - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null
  const pad = n => String(n).padStart(2, '0')
  let key = `${y}-${pad(mo)}-${pad(d)}`
  if (!/^\d{4}[-./]/.test(s) && key < todayKey) key = `${y + 1}-${pad(mo)}-${pad(d)}`
  return key
}

/** 화면용 한 줄: "출근 07:00–09:00 · 퇴근 18:00–20:00" 또는 "출퇴근 알림 없음 (재택)" */
function windowText (plan) {
  if (!plan.commute) return `출퇴근 알림 없음 (${plan.why || '쉬는 날'})`
  const r = ([a, b]) => `${hhmm(a)}–${hhmm(b)}`
  return `출근 ${r(plan.windows.toWork)} · 퇴근 ${r(plan.windows.toHome)}`
}

module.exports = {
  parseRange,
  parseDateInput,
  windowText,
  STATUS,
  STATUS_ORDER,
  DEFAULT_WORK,
  WINDOW_MIN,
  NEAR_M,
  cleanWork,
  workMinutes,
  cleanDay,
  dayPlan,
  inWindow,
  whereAmI,
  chooseDir,
  wantsLocation,
  useHere,
  refreshMinutes,
  shortcutSkip,
  hhmm
}
