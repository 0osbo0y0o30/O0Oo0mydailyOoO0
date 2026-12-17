// 일정 경로 (순수 모듈 → Node 테스트)
//
// 미리 알림·캘린더 일정 중 사용자가 앱에서 "경로 등록"한 것에 목적지·출발지·여유시간을 붙인다.
// - 미리 알림은 Scriptable 로 위치를 읽을 수 없어(제목·메모·마감 시각만) 목적지는 앱에서 고른다.
// - 캘린더 일정은 장소 글자를 읽을 수 있어 검색어로 미리 넣는다.
// - 카카오 경로는 출발 시각 지정이 없어 "지금 조회 기준 소요시간"으로 출발 시각을 추정한다. 응답은 저장하지 않는다.
// 저장(plans.json, 이 아이폰에만): 일정 ID, 제목·시각(다시 읽지 못할 때 쓰려고), 목적지 이름·좌표, 출발지 방식, 여유시간.

const T = require('./time')

const ORIGIN = ['auto', 'home', 'work', 'here']
const ORIGIN_LABEL = { auto: '자동', home: '집', work: '회사', here: '지금 위치' }
const DEFAULT_MARGIN = 10
const HERE_WITHIN_MIN = 120 // 일정이 2시간 안이면 자동 출발지 = 지금 위치
const ROUTE_WITHIN_H = 24 // 24시간 안의 일정만 경로를 미리 계산 (호출 절약)
const KEEP_AFTER_MS = 86400000 // 지난 일정은 하루 뒤 지움
const LIST_DAYS = 7
const WD = ['일', '월', '화', '수', '목', '금', '토']

const firstLine = s => String(s || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || ''

/** Scriptable Reminder → 일정 | null (시각 없는 것·완료된 것 제외) */
function fromReminder (r) {
  if (!r || !r.dueDate || r.dueDateIncludesTime === false || r.isCompleted) return null
  const at = new Date(r.dueDate).getTime()
  if (!Number.isFinite(at)) return null
  return { key: 'rem:' + r.identifier, src: 'rem', title: String(r.title || '(제목 없음)').slice(0, 60), at, place: null, hint: firstLine(r.notes).slice(0, 60) }
}

/** Scriptable CalendarEvent → 일정 | null (종일 일정 제외). 반복 일정은 같은 ID라 날짜를 붙인다 */
function fromEvent (e) {
  if (!e || !e.startDate || e.isAllDay) return null
  const at = new Date(e.startDate).getTime()
  if (!Number.isFinite(at)) return null
  return { key: 'cal:' + e.identifier + '@' + T.seoulDateKey(new Date(at)), src: 'cal', title: String(e.title || '(제목 없음)').slice(0, 60), at, place: firstLine(e.location).slice(0, 60) || null, hint: firstLine(e.notes).slice(0, 60) }
}

/** 고를 수 있는 일정: 30분 전에 시작한 것부터 7일 뒤까지, 시각 순 */
function candidates (items, nowMs, days = LIST_DAYS) {
  return (items || []).filter(x => x && x.at >= nowMs - 30 * 60000 && x.at <= nowMs + days * 86400000).sort((a, b) => a.at - b.at)
}

function cleanPoint (p) {
  if (!p || !Number.isFinite(+p.lat) || !Number.isFinite(+p.lon)) return null
  return { name: String(p.name || '목적지').slice(0, 40), lat: +p.lat, lon: +p.lon }
}

/** 저장된 등록 정리: 지난 지 하루 넘은 일정·형식이 이상한 값은 버린다 */
function cleanPlans (raw, nowMs) {
  const out = { v: 1, items: {} }
  const items = raw && raw.items && typeof raw.items === 'object' ? raw.items : {}
  for (const key of Object.keys(items)) {
    const p = items[key] || {}
    const dest = cleanPoint(p.dest)
    if (!/^(rem|cal):/.test(key) || !dest || !Number.isFinite(p.at) || p.at < nowMs - KEEP_AFTER_MS) continue
    out.items[key] = {
      key,
      title: String(p.title || '').slice(0, 60),
      at: p.at,
      dest,
      origin: ORIGIN.includes(p.origin) ? p.origin : 'auto',
      margin: Number.isFinite(p.margin) && p.margin >= 0 && p.margin <= 120 ? Math.round(p.margin) : DEFAULT_MARGIN
    }
  }
  return out
}

/** 일정 등록 (목적지 고른 뒤) */
function register (plans, item, dest) {
  plans.items[item.key] = { key: item.key, title: item.title, at: item.at, dest: cleanPoint(dest), origin: 'auto', margin: DEFAULT_MARGIN }
  return plans.items[item.key]
}

/**
 * 다시 읽은 일정으로 제목·시각을 맞춘다 (미리 알림에서 시각을 바꾼 경우, 반복 미리 알림이 다음 회차로 간 경우).
 * 읽기에 실패한 쪽(okSrc 에 없는 rem/cal)은 저장된 값을 그대로 쓴다.
 * 다 읽었는데 없는 등록(지워짐·완료)은 gone 으로 표시
 */
function sync (plans, items, okSrc = ['rem', 'cal']) {
  if (!items) return false
  let changed = false
  const byKey = new Map(items.map(x => [x.key, x]))
  for (const p of Object.values(plans.items)) {
    if (!okSrc.includes(p.key.slice(0, 3))) continue // 그쪽을 못 읽었으면 그대로 둔다
    const x = byKey.get(p.key)
    if (x) {
      if (x.at !== p.at || x.title !== p.title) { p.at = x.at; p.title = x.title; changed = true }
      if (p.gone) { delete p.gone; changed = true }
    } else if (!p.gone) { p.gone = true; changed = true }
  }
  return changed
}

/** 다음 등록 일정 (지워진·완료된 것 빼고, 시작 30분 뒤까지) | null */
function next (plans, nowMs) {
  return Object.values(plans.items).filter(p => !p.gone && p.at >= nowMs - 30 * 60000).sort((a, b) => a.at - b.at)[0] || null
}

/** 목적지 검색어: 캘린더 장소 > 메모 첫 줄 > 제목 */
function searchQuery (item) {
  return (item.place || item.hint || item.title || '').replace(/\d{1,2}:\d{2}/g, '').trim().slice(0, 40)
}

/**
 * 자동 출발지: 2시간 안이면 지금 위치(있으면), 그 날 근무 시간 안이면 회사, 아니면 집
 * @param {object} plan 그 날의 dayPlan (출퇴근하는 날인지, 근무 시작·끝)
 */
function autoOrigin (at, nowMs, plan, hereOk) {
  if (hereOk && at - nowMs <= HERE_WITHIN_MIN * 60000) return 'here'
  const min = T.seoulMinutesOfDay(new Date(at))
  if (plan && plan.commute && min > plan.start && min <= plan.end) return 'work'
  return 'home'
}

/** 출발지 방식 → 실제 출발 방식 ('auto' 를 풀어서) */
function resolveOrigin (p, nowMs, plan, hereOk) {
  const o = p.origin === 'auto' ? autoOrigin(p.at, nowMs, plan, hereOk) : p.origin
  return o === 'here' && !hereOk ? autoOrigin(p.at, nowMs, plan, false) : o
}

/** 권장 출발 시각(ms) = 일정 시각 − 여유 − 소요시간 */
function departAt (at, totalMin, margin) {
  return at - (margin + totalMin) * 60000
}

/** 경로를 미리 계산할 만큼 가까운지 (24시간 안) */
function routeDue (at, nowMs) {
  return at - nowMs <= ROUTE_WITHIN_H * 3600000
}

/** "오늘 14:00" / "내일 09:30" / "12/19(금) 14:00" */
function whenText (at, nowMs) {
  const k = T.seoulDateKey(new Date(at))
  const today = T.seoulDateKey(new Date(nowMs))
  const hm = T.hm(T.seoulMinutesOfDay(new Date(at)))
  if (k === today) return `오늘 ${hm}`
  if (k === T.addDays(today, 1)) return `내일 ${hm}`
  return `${+k.slice(5, 7)}/${+k.slice(8)}(${WD[T.weekdayOf(k)]}) ${hm}`
}

/** 목록 한 줄: "오늘 14:00 병원 · 경로 있음" */
function itemLabel (item, nowMs, registered) {
  return `${whenText(item.at, nowMs)} ${item.title}${registered ? ' · 경로 있음' : ''}`
}

module.exports = {
  ORIGIN,
  ORIGIN_LABEL,
  DEFAULT_MARGIN,
  ROUTE_WITHIN_H,
  fromReminder,
  fromEvent,
  candidates,
  cleanPlans,
  register,
  sync,
  next,
  searchQuery,
  autoOrigin,
  resolveOrigin,
  departAt,
  routeDue,
  whenText,
  itemLabel
}
