// My Daily 0.13.0 — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 `node tools/build.js` 를 실행하세요.
'use strict'
const __defs = {
  "agenda": function (module, exports, require) {
// 일정 경로 (순수 모듈 → Node 테스트)
//
// 미리 알림·캘린더 일정 중 사용자가 앱에서 "경로 등록"한 것에 목적지·출발지·여유시간을 붙인다.
// - 미리 알림은 Scriptable 로 위치를 읽을 수 없어(제목·메모·마감 시각만) 목적지는 앱에서 고른다.
// - 캘린더 일정은 장소 글자를 읽을 수 있어 검색어로 미리 넣는다.
// - 카카오 경로는 출발 시각 지정이 없어 "지금 조회 기준 소요시간"으로 출발 시각을 추정한다. 응답은 저장하지 않는다.
// 저장(plans.json, 이 아이폰에만): 일정 ID, 제목·시각(다시 읽지 못할 때 쓰려고), 목적지 이름·좌표, 출발지 방식, 여유시간.

const T = require('./time')
const D = require('./workday')

const ORIGIN = ['auto', 'home', 'work', 'here']
const ORIGIN_LABEL = { auto: '자동', home: '집', work: '회사', here: '지금 위치' }
const DEFAULT_MARGIN = 10
const HERE_WITHIN_MIN = 120 // 일정이 2시간 안이면 자동 출발지 = 지금 위치
const ROUTE_WITHIN_H = 24 // 24시간 안의 일정만 경로를 미리 계산 (호출 절약)
const KEEP_AFTER_MS = 86400000 // 지난 일정은 하루 뒤 지움
const LIST_DAYS = 7
const WIDGET_BEFORE_MIN = 90 // 권장 출발 90분 전부터 위젯에 일정 경로
const ALERT_KINDS = [15, 0] // 출발 15분 전, 출발 시각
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
    // 알림 예약 상태 (예약 시각·울림 표시), 미리 알림·캘린더에서 찾을 수 없음 표시
    const keep = o => {
      const r = {}
      for (const k of ALERT_KINDS) if (o && o[k] != null) r[k] = o[k]
      return Object.keys(r).length ? r : null
    }
    const alerts = keep(p.alerts)
    const sent = keep(p.sent)
    if (alerts) out.items[key].alerts = alerts
    if (sent) out.items[key].sent = sent
    if (p.gone === true) out.items[key].gone = true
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
      if (x.at !== p.at) { p.at = x.at; delete p.sent; changed = true } // 시각이 바뀌면 알림도 새로
      if (x.title !== p.title) { p.title = x.title; changed = true }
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

// ── 위젯·알림 ──


/**
 * 위젯에 일정 경로를 보여 줄지: 권장 출발 90분 전 ~ 일정 시각, 단 출퇴근 시간대에는 출퇴근 경로 우선
 * @param {object} trip { departAt, at }
 * @param {object|null} plan 오늘 dayPlan
 */
function widgetShowsTrip (trip, nowMs, plan, nowMin) {
  if (!trip || !trip.departAt || nowMs >= trip.at) return false
  if (trip.departAt - nowMs > WIDGET_BEFORE_MIN * 60000) return false
  if (plan && plan.commute && (D.inWindow(nowMin, plan, 'toWork', 0, 0) || D.inWindow(nowMin, plan, 'toHome', 0, 0))) return false
  return true
}

/** 알림 식별자 (같은 일정·같은 종류면 같은 값 → 다시 예약하면 바뀐 시각으로 덮어씀) */
const alertId = (key, kind) => `mydaily.trip.${key}.${kind}`

/**
 * 예약할 알림 정하기 (중복 방지). p.alerts = { 15: 예약 시각, 0: 예약 시각 }, p.sent = { 15: true }.
 * - 예약해 둔 시각이 지났으면 이미 울린 것으로 보고 다시 예약하지 않음
 * - 울릴 시각이 30초 안이거나 지났으면 예약하지 않음 (뒤늦게 울리지 않게)
 * - 그 밖에는 새로 계산한 시각으로 예약(덮어쓰기)
 * p 를 바꾼다.
 * @returns {{ schedule:[{kind, at}], changed:boolean }}
 */
function alertsToSchedule (p, departAt, nowMs) {
  const out = { schedule: [], changed: false }
  p.alerts = p.alerts || {}
  for (const kind of ALERT_KINDS) {
    if (p.sent && p.sent[kind]) continue
    const prev = p.alerts[kind]
    if (prev && prev <= nowMs) { p.sent = { ...(p.sent || {}), [kind]: true }; delete p.alerts[kind]; out.changed = true; continue }
    const at = departAt - kind * 60000
    if (at <= nowMs + 30000) continue
    out.schedule.push({ kind, at })
    if (prev !== at) { p.alerts[kind] = at; out.changed = true }
  }
  return out
}

/** 알림 문구 */
function alertText (trip, kind) {
  const title = (kind ? `${kind}분 후 출발 · ` : '지금 출발 · ') + trip.title
  const body = `${T.hm(T.seoulMinutesOfDay(new Date(trip.departAt)))} 출발 → ${T.hm(T.seoulMinutesOfDay(new Date(trip.at)))} ${trip.dest}\n${trip.from}에서 ${trip.totalMin}분 · 여유 ${trip.margin}분 · 카카오 예상(${T.hm(T.seoulMinutesOfDay(new Date(trip.fetchedAt)))} 조회 기준)`
  return { title, body }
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
  WIDGET_BEFORE_MIN,
  ALERT_KINDS,
  widgetShowsTrip,
  alertId,
  alertsToSchedule,
  alertText,
  itemLabel
}

  },
  "commute": function (module, exports, require) {
// 출퇴근 기록과 통계 (순수 모듈 → Node 테스트)
//
// 저장하는 것: 날짜별 네 가지 사건(집 출발·회사 도착·회사 출발·집 도착)의 시각(분)과 기록 방식뿐.
//   방식: 'sc' 단축어(위치 자동화) · 'loc' 위젯·앱이 본 위치로 추정 · 'me' 직접 입력
//   좌표·이동 경로는 저장하지 않는다. 추정에 쓰는 "마지막으로 본 곳"(집/회사/밖 + 시각)은 오늘 것만 둔다.
// 카카오 경로 응답은 여기 들어오지 않는다 (내가 실제로 이동한 시각만).

const T = require('./time')
const D = require('./workday')

const EVENTS = ['depHome', 'arrWork', 'depWork', 'arrHome']
const EVENT_LABEL = { depHome: '집 출발', arrWork: '회사 도착', depWork: '회사 출발', arrHome: '집 도착' }
const EVENT_DIR = { depHome: 'toWork', arrWork: 'toWork', depWork: 'toHome', arrHome: 'toHome' }
const SRC_LABEL = { sc: '단축어', loc: '위치 추정', me: '직접' }
const RANK = { loc: 1, sc: 2, me: 3 }
const KEEP_DAYS = 120
const ERR_MAX = 15 // 추정 오차(분)가 이보다 크면 통계에 넣지 않는다
const MIN_DUR = 5
const MAX_DUR = 240
const WD = ['일', '월', '화', '수', '목', '금', '토']

const pair = dir => dir === 'toWork' ? ['depHome', 'arrWork'] : ['depWork', 'arrHome']

/** 단축어 입력 글자 → 사건 | null ("집 출발", "회사 도착", "depHome" …) */
function parseEvent (text) {
  const s = String(text || '').replace(/\s+/g, '').toLowerCase()
  if (!s) return null
  for (const k of EVENTS) if (s.includes(k.toLowerCase())) return k
  if (/집(을)?(출발|떠남|떠날)/.test(s)) return 'depHome'
  if (/회사(에)?도착/.test(s)) return 'arrWork'
  if (/회사(를|에서)?(출발|떠남|떠날)/.test(s)) return 'depWork'
  if (/집(에)?도착/.test(s)) return 'arrHome'
  return null
}

/** 저장된 기록 정리: 형식이 이상한 값은 버리고, 오래된 날(120일)과 오늘이 아닌 날의 "마지막으로 본 곳"은 지운다 */
function cleanLog (raw, todayKey) {
  const out = { v: 1, days: {} }
  const days = raw && raw.days && typeof raw.days === 'object' ? raw.days : {}
  const oldest = T.addDays(todayKey, -(KEEP_DAYS - 1))
  for (const key of Object.keys(days).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < oldest || key > todayKey) continue
    const d = days[key] || {}
    const e = {}
    for (const k of EVENTS) {
      const v = d.e && d.e[k]
      if (v && Number.isFinite(v.t) && v.t >= 0 && v.t < 1440 && RANK[v.src]) {
        e[k] = { t: Math.round(v.t), src: v.src, err: Number.isFinite(v.err) && v.err > 0 ? Math.round(v.err) : 0 }
      }
    }
    const day = { e }
    if (key === todayKey && d.seen && ['home', 'work', 'away'].includes(d.seen.w) && Number.isFinite(d.seen.t)) day.seen = { w: d.seen.w, t: d.seen.t }
    if (Object.keys(e).length || day.seen) out.days[key] = day
  }
  return out
}

/**
 * 이 시각의 사건을 기록해도 되는지 (출퇴근하는 날, 그 방향 시간대 근처).
 * 출근 사건: 출근 시간대 2시간 전 ~ 3시간 뒤 / 퇴근 사건: 퇴근 시간대 3시간 전 ~ 5시간 뒤
 * @returns {string|null} 안 되는 이유
 */
function eventSkip (kind, nowMin, plan) {
  if (!plan.commute) return plan.why || '쉬는 날'
  const dir = EVENT_DIR[kind]
  const ok = dir === 'toWork' ? D.inWindow(nowMin, plan, dir, 120, 180) : D.inWindow(nowMin, plan, dir, 180, 300)
  if (ok) return null
  const [a, b] = plan.windows[dir]
  return dir === 'toWork'
    ? `출근 기록 시간(${D.hhmm(a - 120)}–${D.hhmm(b + 180)}) 밖`
    : `퇴근 기록 시간(${D.hhmm(a - 180)}–${D.hhmm(b + 300)}) 밖`
}

/**
 * 사건 하나 기록. 직접 입력 > 단축어 > 위치 추정 순으로 믿는다 (낮은 쪽이 높은 쪽을 덮지 않음).
 * - 출발: 같은 방법이면 나중 것(잠깐 나갔다 돌아온 경우), 이미 도착했으면 무시
 * - 도착: 같은 방법이면 처음 것, 출발보다 이르면 무시
 * 직접 입력은 항상 그대로 쓴다. 로그를 바꾼다.
 * @returns {{ changed:boolean, why:string|null }}
 */
function record (log, { dateKey, kind, min, src, err = 0 }) {
  if (!EVENTS.includes(kind) || !RANK[src] || !Number.isFinite(min)) return { changed: false, why: '잘못된 기록' }
  const day = log.days[dateKey] || (log.days[dateKey] = { e: {} })
  const ex = day.e[kind]
  const [dep, arr] = pair(EVENT_DIR[kind])
  if (src !== 'me') {
    if (ex && RANK[ex.src] > RANK[src]) return { changed: false, why: `이미 ${SRC_LABEL[ex.src]} 기록이 있어요` }
    if (kind === dep) {
      const a = day.e[arr]
      if (a && a.t <= min) return { changed: false, why: `이미 ${EVENT_LABEL[arr]} 기록이 있어요` }
    } else {
      if (ex && RANK[ex.src] === RANK[src]) return { changed: false, why: '처음 도착 시각을 그대로 둬요' }
      const d = day.e[dep]
      if (d && d.t > min) return { changed: false, why: `${EVENT_LABEL[dep]}보다 이른 시각이에요` }
    }
  }
  day.e[kind] = { t: Math.round(min), src, err: Math.max(0, Math.round(err)) }
  return { changed: true, why: null }
}

/** 사건 지우기 (직접) */
function remove (log, dateKey, kind) {
  const day = log.days[dateKey]
  if (!day || !day.e[kind]) return false
  delete day.e[kind]
  return true
}

/**
 * 위젯·앱·단축어가 위치를 볼 때마다: 지난번에 본 곳과 달라졌으면 그 사이를 출발·도착으로 추정.
 * 시각 = 두 번 본 시각의 가운데, 오차 = 그 간격의 절반. 집에서 바로 회사로 넘어갔으면(가운데를 못 봄)
 * 출발 = 마지막으로 집에서 본 시각, 도착 = 처음 회사에서 본 시각, 오차 = 간격 전체 → 통계에는 안 들어감.
 * @param {object} p { dateKey, nowMin, where:'home'|'work'|'away'|null, plan }
 * @returns {string[]} 기록된 사건
 */
function observe (log, { dateKey, nowMin, where, plan }) {
  if (!where || !plan || !plan.commute) return []
  const day = log.days[dateKey] || (log.days[dateKey] = { e: {} })
  const prev = day.seen
  day.seen = { w: where, t: nowMin }
  if (!prev || prev.w === where || nowMin <= prev.t) return []
  const gap = nowMin - prev.t
  const morning = nowMin < (plan.start + plan.end) / 2
  const [from, to] = morning ? ['home', 'work'] : ['work', 'home']
  const [dep, arr] = morning ? ['depHome', 'arrWork'] : ['depWork', 'arrHome']
  const out = []
  const put = (kind, min, err) => {
    if (eventSkip(kind, min, plan)) return
    if (record(log, { dateKey, kind, min, src: 'loc', err }).changed) out.push(kind)
  }
  if (prev.w === from && where === to) {
    put(dep, prev.t, gap)
    put(arr, nowMin, gap)
  } else if (prev.w === from) put(dep, prev.t + Math.round(gap / 2), Math.ceil(gap / 2))
  else if (where === to) put(arr, prev.t + Math.round(gap / 2), Math.ceil(gap / 2))
  return out
}

/** 하루 한 방향의 소요시간 { dep, arr, dur, est, ok } | null. ok: 통계에 넣을 만큼 정확한지 */
function tripOf (day, dir) {
  if (!day) return null
  const [a, b] = pair(dir)
  const d = day.e[a]
  const r = day.e[b]
  if (!d || !r || r.t <= d.t) return null
  const dur = r.t - d.t
  const est = d.src === 'loc' || r.src === 'loc'
  return { dep: d.t, arr: r.t, dur, est, ok: dur >= MIN_DUR && dur <= MAX_DUR && Math.max(d.err, r.err) <= ERR_MAX }
}

const mean = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null
function median (a) {
  const s = [...a].sort((x, y) => x - y)
  const n = s.length
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null
}

/**
 * 한 방향 통계 (최근 30일).
 * 튀는 날: 4번 이상 기록이 있을 때, 가운데 값에서 max(15분, 30%) 넘게 벗어난 날 → 평균에서 뺀다
 * @returns {{ n, avg7, n7, avg30, dep, arr, byWd:[{wd,label,avg,n}], outliers:[{date,dur}], recent:[{date,dur,est,out}] }}
 */
function stats (log, todayKey, dir) {
  const from = T.addDays(todayKey, -29)
  const from7 = T.addDays(todayKey, -6)
  const all = []
  for (const key of Object.keys(log.days).sort()) {
    if (key < from || key > todayKey) continue
    const t = tripOf(log.days[key], dir)
    if (t && t.ok) all.push({ date: key, ...t })
  }
  const med = median(all.map(x => x.dur))
  const band = med == null ? 0 : Math.max(15, Math.round(med * 0.3))
  for (const x of all) x.out = all.length >= 4 && Math.abs(x.dur - med) > band
  const normal = all.filter(x => !x.out)
  const last7 = normal.filter(x => x.date >= from7)
  const byWd = []
  for (const wd of [1, 2, 3, 4, 5, 6, 0]) {
    const xs = normal.filter(x => T.weekdayOf(x.date) === wd)
    if (xs.length) byWd.push({ wd, label: WD[wd], avg: mean(xs.map(x => x.dur)), n: xs.length })
  }
  return {
    n: normal.length,
    avg7: mean(last7.map(x => x.dur)),
    n7: last7.length,
    avg30: mean(normal.map(x => x.dur)),
    dep: mean(normal.map(x => x.dep)),
    arr: mean(normal.map(x => x.arr)),
    byWd,
    outliers: all.filter(x => x.out).map(x => ({ date: x.date, dur: x.dur })),
    recent: all.slice(-5).reverse().map(x => ({ date: x.date, dur: x.dur, est: x.est, out: x.out }))
  }
}

/** 권장 출발 등에 쓸 내 평균 소요시간(분): 튀는 날 뺀 30일 기록이 3번 이상일 때만, 아니면 null */
function personalMinutes (log, todayKey, dir) {
  const s = stats(log, todayKey, dir)
  return s.n >= 3 ? s.avg30 : null
}

/**
 * 경로 조회가 안 될 때 알림·앱에 넣을 한 줄 (개인 통계 추정). 기록이 모자라면 null.
 * 출근: 업무 시작에 맞춰 출발 시각 / 퇴근: 지금 출발하면 도착 시각
 */
function personalLine (log, todayKey, dir, plan, nowMin) {
  const m = personalMinutes(log, todayKey, dir)
  if (m == null) return null
  if (dir === 'toWork' && plan && nowMin < plan.start) {
    return `내 기록 평균 ${m}분 → ${D.hhmm(plan.start)} 도착하려면 ${D.hhmm(plan.start - m)} 출발 (개인 통계 추정)`
  }
  return `내 기록 평균 ${m}분 → 지금 출발하면 ${D.hhmm(nowMin + m)} 도착 (개인 통계 추정)`
}

const evText = v => v ? `${D.hhmm(v.t)}${v.err ? ` (±${v.err}분)` : ''}` : '–'

/** 사건 한 줄: "07:42 · 단축어" / "없음" */
function eventText (v) {
  return v ? `${evText(v)} · ${SRC_LABEL[v.src]}` : '없음'
}

/** 하루 요약 한 줄: "출근 07:42→08:39 57분 · 퇴근 18:05→" / null */
function dayText (log, dateKey) {
  const day = log.days[dateKey]
  if (!day) return null
  const parts = []
  for (const dir of ['toWork', 'toHome']) {
    const [a, b] = pair(dir)
    const d = day.e[a]
    const r = day.e[b]
    if (!d && !r) continue
    const t = tripOf(day, dir)
    parts.push(`${dir === 'toWork' ? '출근' : '퇴근'} ${d ? D.hhmm(d.t) : '?'}→${r ? D.hhmm(r.t) : ''}${t ? ` ${t.dur}분${t.est ? ' 추정' : ''}` : ''}`)
  }
  return parts.length ? parts.join(' · ') : null
}

/** 짧은 요약 (설정 값 칸): "출근 57분 · 퇴근 18:05 출발" / null */
function dayShort (log, dateKey) {
  const day = log.days[dateKey]
  if (!day) return null
  const parts = []
  for (const dir of ['toWork', 'toHome']) {
    const [a, b] = pair(dir)
    const name = dir === 'toWork' ? '출근' : '퇴근'
    const t = tripOf(day, dir)
    if (t) parts.push(`${name} ${t.dur}분`)
    else if (day.e[a]) parts.push(`${name} ${D.hhmm(day.e[a].t)} 출발`)
    else if (day.e[b]) parts.push(`${name} ${D.hhmm(day.e[b].t)} 도착`)
  }
  return parts.length ? parts.join(' · ') : null
}

/** 통계 화면 글 (여러 줄) */
function statsText (log, todayKey) {
  const lines = []
  for (const dir of ['toWork', 'toHome']) {
    const s = stats(log, todayKey, dir)
    const name = dir === 'toWork' ? '출근' : '퇴근'
    lines.push(`[${name}]`)
    if (!s.n && !s.outliers.length) { lines.push('아직 기록이 없어요'); lines.push(''); continue }
    lines.push(`최근 7일 평균 ${s.avg7 != null ? s.avg7 + '분' : '–'} (${s.n7}번) · 30일 평균 ${s.avg30 != null ? s.avg30 + '분' : '–'} (${s.n}번)`)
    if (s.dep != null) lines.push(`보통 ${D.hhmm(s.dep)} 출발 · ${D.hhmm(s.arr)} 도착`)
    if (s.byWd.length) lines.push('요일별: ' + s.byWd.map(w => `${w.label} ${w.avg}분`).join(' · '))
    if (s.outliers.length) lines.push('튀는 날(평균에서 뺌): ' + s.outliers.map(o => `${+o.date.slice(5, 7)}/${+o.date.slice(8)} ${o.dur}분`).join(' · '))
    lines.push('')
  }
  lines.push('추정 = 위젯·앱이 본 위치로 짐작한 시각')
  lines.push('오차 15분 넘는 추정·5분 미만·4시간 넘는 기록은 빼요')
  return lines.join('\n').trim()
}

/** 지난 날짜 입력: '12-16' → 올해(오늘보다 뒤면 작년) 'YYYY-MM-DD' | null */
function parsePastDate (text, todayKey) {
  let k = D.parseDateInput(text, todayKey)
  if (!k) return null
  while (k > todayKey) k = `${+k.slice(0, 4) - 1}${k.slice(4)}`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || T.addDays(k, 0) !== k) return null
  return k < T.addDays(todayKey, -(KEEP_DAYS - 1)) ? null : k
}

module.exports = {
  EVENTS,
  EVENT_LABEL,
  EVENT_DIR,
  SRC_LABEL,
  ERR_MAX,
  KEEP_DAYS,
  parseEvent,
  cleanLog,
  eventSkip,
  record,
  remove,
  observe,
  tripOf,
  stats,
  personalMinutes,
  personalLine,
  eventText,
  dayText,
  dayShort,
  statsText,
  parsePastDate
}

  },
  "config": function (module, exports, require) {
// 설정 기본값과 검증 (순수 모듈). 키는 여기 두지 않는다 (secrets.js / Keychain).
// 설정은 이 아이폰의 로컬 파일에만 저장된다 (집·회사 위치·경로는 저장소에 올리지 않음).

const { cleanPinned } = require('./route')
const { cleanWork, DEFAULT_WORK } = require('./workday')

const SETTINGS_VERSION = 3

const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  // 집·회사 { name, lat, lon } — 카카오 경로의 출발·도착
  places: { home: null, work: null },
  // 방향별 "내 경로" (카카오 결과에서 고른 것. 정류장·역 이름과 노선 이름만)
  routes: { toWork: null, toHome: null },
  // 주말·공휴일에는 자동 알림을 보내지 않음 (앱에서 "지금 보내기"는 항상 보냄)
  skipHolidays: true,
  // 위젯의 경로 카드를 누르면: 'app'(My Daily 경로 화면) | 'kakao'(카카오맵 경로)
  widgetTap: 'app',
  // 위젯 배경: 'default'(단색) | 'glass'(투명 — 배경화면이 비치고 iOS 가 유리 효과, iOS 27.2 이상)
  widgetBg: 'default',
  // 앱 화면: 'html'(카드 화면, WebView) | 'list'(예전 목록 화면)
  appView: 'html',
  // 근무시간 (출퇴근 시간대·반차·야근 계산 기준). 출근 시간대 = 시작 2시간 전~시작, 퇴근 = 끝~2시간 뒤
  work: { ...DEFAULT_WORK },
  // 출퇴근 시간대에 집·회사가 아닌 곳에 있으면 지금 위치에서 내 경로의 남은 구간으로 계산 (위치는 저장 안 함)
  liveRoute: true,
  // 위젯·앱이 출퇴근 시간대에 본 위치(집·회사·밖)로 출발·도착 시각을 추정해 기록 (좌표는 저장 안 함)
  logByLocation: true
}

function cleanPlace (p) {
  if (!p || typeof p !== 'object') return null
  const lat = Number(p.lat)
  const lon = Number(p.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { name: String(p.name || '').trim().slice(0, 30) || '장소', lat, lon }
}

/** 저장된 값(일부 손상·예전 형식 가능)을 기본값과 합친다 */
function mergeSettings (saved) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  if (!saved || typeof saved !== 'object') return out
  // 예전(0.1~0.2) 설정의 집·회사 위치는 그대로 가져온다
  if (saved.places && typeof saved.places === 'object') {
    out.places.home = cleanPlace(saved.places.home)
    out.places.work = cleanPlace(saved.places.work)
  }
  if (saved.routes && typeof saved.routes === 'object') {
    out.routes.toWork = cleanPinned(saved.routes.toWork)
    out.routes.toHome = cleanPinned(saved.routes.toHome)
  }
  if (typeof saved.skipHolidays === 'boolean') out.skipHolidays = saved.skipHolidays
  if (saved.widgetTap === 'kakao' || saved.widgetTap === 'app') out.widgetTap = saved.widgetTap
  if (saved.appView === 'html' || saved.appView === 'list') out.appView = saved.appView
  if (saved.widgetBg === 'glass' || saved.widgetBg === 'default') out.widgetBg = saved.widgetBg
  out.work = cleanWork(saved.work)
  if (typeof saved.liveRoute === 'boolean') out.liveRoute = saved.liveRoute
  if (typeof saved.logByLocation === 'boolean') out.logByLocation = saved.logByLocation
  return out
}

module.exports = { SETTINGS_VERSION, DEFAULT_SETTINGS, cleanPlace, mergeSettings }

  },
  "fetch": function (module, exports, require) {
// 경로·버스·지하철·공휴일·날씨 데이터 가져오기 (Scriptable 전역 사용: Request, Timer, Location)
//
// - 키는 secrets.js(Keychain)에서만 읽는다. 오류 문구는 safeMessage()로 키를 지운다.
// - 하루 호출 수를 세어 무료 한도 전에 멈춘다 (transit/quota.js).
// - 카카오 경로·실시간 도착 응답은 메모리에서만 쓰고 저장하지 않는다.

const Sec = require('./secrets')
const B = require('./transit/bus')
const K = require('./transit/kakao')
const Sub = require('./transit/subway')
const R = require('./route')
const { parseCoordinates, firstUrl } = require('./placeLink')
const Q = require('./transit/quota')
const H = require('./holidays')
const W = require('./weather')
const { publicApiError, distanceM, sameName, normRoute } = require('./transit/common')
const { seoulDateKey, seoulMinutesOfDay } = require('./time')
const D = require('./workday')

// Scriptable 에는 setTimeout 이 없으므로 Timer.schedule(ms, repeats, fn) 을 쓴다
// https://scriptable.app/docs/reference/timer/
function later (ms, fn) {
  if (typeof Timer !== 'undefined') return Timer.schedule(ms, false, fn)
  return setTimeout(fn, ms)
}
function cancel (t) {
  if (t && typeof t.invalidate === 'function') t.invalidate()
  else if (t) clearTimeout(t)
}
function withTimeout (promise, seconds, message) {
  let timer
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { timer = later(seconds * 1000, () => reject(new Error(message))) })
  ]).finally(() => cancel(timer))
}

/** 요청 하나 → JSON. 오류는 키가 지워진 한국어 문구 */
async function http (url, { headers, timeoutS = 10, prepare } = {}) {
  const req = new Request(url)
  req.timeoutInterval = timeoutS
  if (headers) req.headers = headers
  let text
  try {
    text = await withTimeout(req.loadString(), timeoutS + 1, '응답 시간 초과')
  } catch (e) {
    throw new Error(Sec.safeMessage(e).replace(/^Error:\s*/, '') || '네트워크 오류')
  }
  const status = req.response && req.response.statusCode
  if (prepare && typeof text === 'string') text = prepare(text)
  let json = null
  try { json = JSON.parse(text) } catch (e) { /* XML 오류 응답 등 */ }
  if (json && Number(json.code) === -10) throw new Error('카카오 무료 사용량을 다 썼어요 (내일 다시 가능)')
  if (status === 401 || status === 403) {
    const m = json && (json.message || json.msg) ? String(json.message || json.msg) : ''
    if (/disabled|OPEN_MAP|not enabled|사용 설정/i.test(m)) throw new Error('카카오맵 사용 설정이 꺼져 있어요 (카카오디벨로퍼스 → 내 앱 → 카카오맵 → 상태 ON)')
    throw new Error('인증 실패 (키·활용신청을 확인해 주세요)')
  }
  if (status === 429) throw new Error('호출 한도를 넘었어요')
  if (!json) throw new Error(publicApiError(text) || ('응답 형식 오류' + (status ? ' (HTTP ' + status + ')' : '')))
  if (status && status >= 400) throw new Error('HTTP ' + status)
  return json
}

/** 호출 수 세기 + 한도 확인 */
function quotaGuard (store, now) {
  const day = seoulDateKey(now)
  let q = store.loadQuota()
  let dirty = false
  return {
    take (api) {
      if (!Q.canCall(q, api, day)) throw new Error(`${Q.NAMES[api]} 오늘 호출 한도에 가까워 멈췄어요`)
      q = Q.count(q, api, day)
      dirty = true
    },
    save () { if (dirty) store.saveQuota(q) },
    usage: () => Q.usageText(q, day)
  }
}

function needKey (name = 'dataGoKr') {
  const key = Sec.get(name)
  if (!key) throw new Error(Sec.KEYS[name].label + '를 먼저 넣어 주세요')
  return key
}

const clean = e => Sec.safeMessage(e).replace(/^Error:\s*/, '')

// ── 경기 버스: 활용신청을 안 했으면 검색을 건너뛴다 ──
// 신청·인증 오류가 나면 7일 동안 경기 검색을 하지 않는다(호출 수 절약). 연결 테스트가 성공하면 바로 다시 쓴다.
const GG_OFF_MS = 7 * 86400000
const isAuthError = msg => /활용신청|등록되지 않은 인증키|SERVICE_ACCESS_DENIED|SERVICE_KEY_IS_NOT_REGISTERED/.test(String(msg))
function ggAllowed (store) {
  const a = store.loadApis ? store.loadApis() : null
  return !(a && a.ggOff && Date.now() - a.ggOff.at < GG_OFF_MS)
}
function ggResult (store, error) {
  if (!store.loadApis) return
  const a = store.loadApis() || {}
  if (error && isAuthError(error)) { a.ggOff = { at: Date.now(), reason: String(error).slice(0, 80) }; store.saveApis(a) } else if (!error && a.ggOff) { delete a.ggOff; store.saveApis(a) }
}

// ── 실시간 도착 1분 공유 ──
// 같은 정류장·역을 위젯 여러 개가 몇 초 간격으로 부르지 않게, 받은 도착 정보(받은 시각 포함)를 1분 동안만 기기에 둔다.
// 화면의 시각은 받은 시각 기준으로 계산하므로 다시 써도 시각이 밀리지 않는다. 1분 지난 것은 버린다.
const LIVE_MS = 60000
function liveCache (store) {
  const now = Date.now()
  const raw = (store.loadLive && store.loadLive()) || {}
  const data = {}
  for (const k of Object.keys(raw)) if (raw[k] && now - raw[k].at >= 0 && now - raw[k].at < LIVE_MS) data[k] = raw[k]
  let dirty = Object.keys(raw).length !== Object.keys(data).length
  return {
    get: k => data[k] ? data[k].v : null,
    put: (k, v) => { data[k] = { at: Date.now(), v }; dirty = true },
    save: () => { if (dirty && store.saveLive) store.saveLive(data) }
  }
}

// 탈 때까지 이보다 많이 남은 구간은 실시간을 부르지 않는다 (실시간은 보통 다음 차 2대 정도라 어차피 추정이 됨)
const REALTIME_AHEAD_MIN = { SUBWAY: 20, BUS: 30 }

/**
 * 현재 위치 (정류장 검색 정렬, 출퇴근 중 판단·지금 위치에서 경로에만 사용. 저장하지 않음)
 * accuracy: 수평 정확도(m), 모르면 null
 */
async function currentLocation (timeoutS = 6) {
  try {
    Location.setAccuracyToHundredMeters()
    const loc = await withTimeout(Location.current(), timeoutS, '위치 시간 초과')
    if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
      return { lat: loc.latitude, lon: loc.longitude, accuracy: Number.isFinite(loc.horizontalAccuracy) ? loc.horizontalAccuracy : null }
    }
  } catch (e) { /* 권한 거부·시간 초과 → 정렬 없이 */ }
  return null
}

/** 서울·경기 정류장 동시 검색 → 가까운 순 (near 가 있으면) */
async function searchBusStops (store, name, near, limit = 20) {
  const key = needKey()
  const guard = quotaGuard(store, new Date())
  const errors = []
  const run = async (api, url, parse) => {
    try {
      guard.take(api)
      return parse(await http(url, { timeoutS: 12 }))
    } catch (e) {
      errors.push((api === 'seoulBus' ? '서울: ' : '경기: ') + Sec.safeMessage(e).replace(/^Error:\s*/, ''))
      return []
    }
  }
  const gg = ggAllowed(store)
  const [a, b] = await Promise.all([
    run('seoulBus', B.seoulSearchUrl(key, name), B.parseSeoulStations),
    gg ? run('ggBus', B.ggSearchUrl(key, name), B.parseGgStations) : []
  ])
  guard.save()
  if (gg) ggResult(store, errors.find(e => e.startsWith('경기: ')) || null)
  // 경기 버스 API 를 신청하지 않은 경우: 서울에서 찾았으면 경기 오류는 보여 주지 않는다
  if (a.length) for (let i = errors.length - 1; i >= 0; i--) if (errors[i].startsWith('경기: ')) errors.splice(i, 1)
  const all = [...a, ...b].map(s => ({ ...s, distance: near ? distanceM(near, s) : null }))
  if (near) all.sort((x, y) => (x.distance == null ? 1e12 : x.distance) - (y.distance == null ? 1e12 : y.distance))
  return { stops: all.slice(0, limit), errors }
}

/** 키 연결 테스트 → [{ label, ok, message }] */
async function testKey (store, name) {
  const key = Sec.get(name)
  if (!key) return [{ label: '키', ok: false, message: '저장된 키가 없어요' }]
  const guard = quotaGuard(store, new Date())
  const results = []
  const t = async (label, api, fn) => {
    try {
      guard.take(api)
      results.push({ label, ok: true, message: await fn() })
    } catch (e) {
      results.push({ label, ok: false, message: clean(e) })
    }
  }
  if (name === 'kakao') {
    await t('장소 검색', 'kakaoSearch', async () => `검색 결과 ${K.parseSearch(await http(K.searchUrl('서울역'), { headers: K.authHeader(key) })).length}건`)
    await t('대중교통 경로', 'kakaoRoute', async () => {
      const r = K.parseRoute(await http(K.routeUrl({ lat: 37.5547, lon: 126.9707, name: '서울역' }, { lat: 37.4979, lon: 127.0276, name: '강남역' }), { headers: K.authHeader(key) }))
      if (!r.ok) throw new Error(r.error)
      return `경로 ${r.routes.length}개 (예시: 서울역→강남역)`
    })
  } else if (name === 'seoulSubway') {
    await t('실시간 지하철', 'subway', async () => {
      const r = Sub.parseArrivals(await http(Sub.arrivalUrl(key, '서울')), Date.now())
      if (!r.ok) throw new Error(r.error)
      return `서울역 도착 정보 ${r.trains.length}건`
    })
  } else {
    const year = Number(seoulDateKey(new Date()).slice(0, 4))
    await t('서울 버스', 'seoulBus', async () => `정류장 ${B.parseSeoulStations(await http(B.seoulSearchUrl(key, '서울역'))).length}곳 검색됨`)
    await t('경기 버스', 'ggBus', async () => `정류장 ${B.parseGgStations(await http(B.ggSearchUrl(key, '수원역'))).length}곳 검색됨`)
    const g = results[results.length - 1]
    ggResult(store, g.ok ? null : g.message)
    if (!g.ok && isAuthError(g.message)) g.message += ' → 경기 정류장 검색은 건너뛰어요 (서울만 쓰면 괜찮아요)'
    await t('공휴일(특일정보)', 'holiday', async () => `${year}년 공휴일 ${Object.keys(H.parseRestDe(await http(H.restDeUrl(key, year)))).length}일`)
  }
  guard.save()
  return results
}

// ── 장소 ──

/** 카카오 키워드 장소 검색 */
async function searchPlaces (store, query, near) {
  const key = needKey('kakao')
  const guard = quotaGuard(store, new Date())
  guard.take('kakaoSearch')
  guard.save()
  return K.parseSearch(await http(K.searchUrl(query, near), { headers: K.authHeader(key), timeoutS: 12 }))
}

/** 지도 앱 링크·좌표 글자 → { lat, lon, name? } | null */
async function resolvePlaceText (text) {
  const direct = parseCoordinates(text)
  if (direct) return direct
  const url = firstUrl(text)
  if (!url) return null
  try {
    const req = new Request(url)
    req.timeoutInterval = 10
    const body = await req.loadString()
    const finalUrl = (req.response && req.response.url) || ''
    const found = parseCoordinates(finalUrl) || parseCoordinates(String(body || '').slice(0, 300000))
    if (!found) return null
    if (!found.name) {
      const m = /<meta[^>]+property="og:title"[^>]+content="([^"]{1,60})"/.exec(String(body || ''))
      if (m) found.name = m[1].slice(0, 30)
    }
    return found
  } catch (e) {
    return null
  }
}

/** 좌표 → '시 구 동' (확인용, 저장하지 않음) */
async function describePoint (lat, lon) {
  try {
    const g = (await withTimeout(Location.reverseGeocode(lat, lon, 'ko_KR'), 6, '주소 시간 초과'))[0]
    if (!g) return null
    return [g.administrativeArea, g.locality, g.subLocality, g.thoroughfare].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ')
  } catch (e) {
    return null
  }
}

// ── 경로 + 실시간 ──

/**
 * 한 번 실행하는 동안 쓰는 조회기. 같은 정류장·역은 한 번만 부른다.
 * @param {object} store
 * @param {number} timeoutS
 */
function createSession (store, timeoutS = 12) {
  const now = new Date()
  const guard = quotaGuard(store, now)
  const keys = { kakao: Sec.get('kakao'), seoulSubway: Sec.get('seoulSubway'), dataGoKr: Sec.get('dataGoKr') }
  const memo = new Map()
  const once = (k, fn) => { if (!memo.has(k)) memo.set(k, fn()); return memo.get(k) }
  const live = liveCache(store)
  const gg = ggAllowed(store)
  // 1분 안에 받은 실시간이 있으면 그것을 (호출 수에 안 셈), 없으면 받아서 1분 동안 둔다
  const shared = async (k, fn) => {
    const hit = live.get(k)
    if (hit) return hit
    const v = await fn()
    live.put(k, v)
    return v
  }

  async function routes (from, to) {
    if (!keys.kakao) throw new Error('카카오 키 없음')
    guard.take('kakaoRoute')
    // 경로 좌표(수천 개)는 첫 점만 남기고 버린다 → 메모리 절약 (단축어·위젯 실행은 메모리가 작음)
    const r = K.parseRoute(await http(K.routeUrl(from, to), { headers: K.authHeader(keys.kakao), timeoutS, prepare: K.slimRouteText }))
    if (!r.ok) throw new Error(r.error)
    return r
  }

  /** 카카오 정류장 이름 + 구간 시작 좌표 → 공공 API 정류장 { provider, id, name, no } | null */
  function findBusStop (name, near) {
    return once('find:' + name + ':' + (near ? near.lat.toFixed(3) + ',' + near.lon.toFixed(3) : ''), async () => {
      if (!keys.dataGoKr) throw new Error('공공데이터포털 키 없음')
      const q = String(name).replace(/\.\S*$/, '').slice(0, 20)
      const found = []
      const errs = []
      const apis = [['seoulBus', B.seoulSearchUrl(keys.dataGoKr, q), B.parseSeoulStations]]
      if (gg) apis.push(['ggBus', B.ggSearchUrl(keys.dataGoKr, q), B.parseGgStations])
      await Promise.all(apis.map(async ([api, url, parse]) => {
        try {
          guard.take(api)
          found.push(...parse(await http(url, { timeoutS })))
          if (api === 'ggBus') ggResult(store, null)
        } catch (e) {
          errs.push(clean(e))
          if (api === 'ggBus') ggResult(store, clean(e))
        }
      }))
      if (!found.length && errs.length === apis.length) throw new Error(errs[0])
      const list = found.map(s => ({ ...s, d: near ? distanceM(near, s) : null }))
        .filter(s => s.d == null || s.d < 300)
        .sort((a, b) => (sameName(b.name, name) - sameName(a.name, name)) || ((a.d == null ? 1e9 : a.d) - (b.d == null ? 1e9 : b.d)))
      const s = list[0]
      return s ? { provider: s.provider, id: s.id, name: s.name, no: s.no } : null
    })
  }

  function busArrivals (stop) {
    const k = 'bus:' + stop.provider + ':' + stop.id
    return once(k, () => shared(k, async () => {
      if (!keys.dataGoKr) throw new Error('공공데이터포털 키 없음')
      if (stop.provider === 'seoul') {
        guard.take('seoulBus')
        return { arrivals: B.parseSeoulArrivals(await http(B.seoulArrivalUrl(keys.dataGoKr, stop.id), { timeoutS })), fetchedAt: Date.now() }
      }
      guard.take('ggBus')
      return { arrivals: B.parseGgArrivals(await http(B.ggArrivalUrl(keys.dataGoKr, stop.id), { timeoutS })), fetchedAt: Date.now() }
    }))
  }

  /** → { trains, fetchedAt } (도착까지 초는 fetchedAt 기준) */
  function subwayArrivals (station) {
    const k = 'sub:' + Sub.stationQueryName(station)
    return once(k, () => shared(k, async () => {
      if (!keys.seoulSubway) throw new Error('지하철 키 없음')
      guard.take('subway')
      const fetchedAt = Date.now()
      const r = Sub.parseArrivals(await http(Sub.arrivalUrl(keys.seoulSubway, station), { timeoutS }), fetchedAt)
      if (!r.ok) throw new Error(r.notCovered ? '서울시 밖 역은 실시간 미제공' : r.error)
      return { trains: r.trains, fetchedAt }
    }))
  }

  /** 경로의 탑승 구간별 실시간 → [{ ok, times, error }] (pinned 가 있으면 저장된 정류장·노선 사용) */
  async function legRealtime (route, pinned) {
    // 구간마다 지금부터 탈 때까지(카카오 소요시간 기준) 몇 분인지
    const ahead = []
    let sec = 0
    for (const st of route.steps || []) {
      if (st.type === 'BUS' || st.type === 'SUBWAY') ahead.push(sec / 60)
      sec += st.sec || 0
    }
    return Promise.all(route.legs.map(async (leg, i) => {
      const saved = pinned && pinned.legs[i]
      // 한참 뒤에 탈 구간은 실시간을 부르지 않는다 (호출 수 절약)
      const lim = REALTIME_AHEAD_MIN[leg.type]
      if (lim && ahead[i] != null && ahead[i] > lim) {
        return { ok: false, times: [], error: `${lim}분 넘게 남아 카카오 시간 기준`, later: true, names: saved && saved.type === 'BUS' ? saved.names : null }
      }
      try {
        if (leg.type === 'SUBWAY') {
          const s = await subwayArrivals(leg.stops[0])
          return { ok: true, times: R.subwayTimes(s.trains, leg, s.fetchedAt) }
        }
        const stop = (saved && saved.stop) || await findBusStop(leg.stops[0], leg.start)
        if (!stop) throw new Error('정류장을 찾지 못함')
        const names = saved && saved.names.length ? saved.names : leg.vehicles.map(v => v.name)
        // 한 정류장이 여러 번호로 나뉜 곳은 묶은 정류장도 같이 조회해 합친다 (기본 정류장 실패 시에만 오류)
        const extra = saved && saved.stop ? (saved.extraStops || []) : []
        const b = await busArrivals(stop)
        const more = await Promise.all(extra.map(x => busArrivals(x).catch(() => null)))
        const got = [b, ...more.filter(Boolean)]
        const times = got.flatMap(x => R.busTimes(x.arrivals, names, x.fetchedAt)).sort((x, y) => x.at - y.at)
        // 고른 버스 중 이 정류장(번호) 도착 목록에 아예 없는 버스 → "도착정보 없음"으로 알려 준다
        const listed = got.flatMap(x => x.arrivals.map(a => normRoute(a.route)))
        const missing = names.length > 1 ? names.filter(n => !listed.includes(normRoute(n))) : []
        return { ok: true, times, names, missing }
      } catch (e) {
        return { ok: false, times: [], error: clean(e), names: saved && saved.type === 'BUS' ? saved.names : null }
      }
    }))
  }

  /** 정류장을 지나는 모든 노선 [{route, dest}] (서울: 도착 정보 목록, 경기: 경유 노선 목록) */
  function stopRouteInfo (stop) {
    return once('routes:' + stop.provider + ':' + stop.id, async () => {
      if (!keys.dataGoKr) throw new Error('공공데이터포털 키 없음')
      if (stop.provider === 'seoul') return (await busArrivals(stop)).arrivals.map(a => ({ route: a.route, dest: a.dest }))
      if (!gg) throw new Error('경기 버스 API 활용신청이 필요해요')
      guard.take('ggBus')
      return B.parseGgRoutes(await http(B.ggRoutesUrl(keys.dataGoKr, stop.id), { timeoutS }))
    })
  }
  const stopRoutes = async stop => (await stopRouteInfo(stop)).map(r => r.route)

  return { keys, routes, findBusStop, legRealtime, stopRoutes, stopRouteInfo, save: () => { guard.save(); live.save() }, usage: () => guard.usage() }
}

/** 방향별 출발·도착 장소 */
function endsFor (settings, dir) {
  const { home, work } = settings.places
  return dir === 'toWork' ? { from: home, to: work } : { from: work, to: home }
}

/**
 * 오늘 상황: 근무 계획(야근·반차 등) + (출퇴근 시간대면) 지금 위치 → 보여 줄 방향, 지금 위치에서 계산할지.
 * 위치는 이번 실행 동안만 쓰고 저장하지 않는다. 카카오에는 소수 넷째 자리(약 10m)로 줄여 보낸다.
 * @param {object} p
 * @param {'toWork'|'toHome'|null} p.dir 단축어·위젯 Parameter 로 정한 방향 (없으면 자동)
 * @param {boolean} p.allowLocation
 * @param {object} [p.memo] 앱 화면에서 위치를 1분 동안 다시 쓰려고 (이번 실행의 메모리에만)
 * @returns {Promise<{ plan, day, nowMin, where, dir, origin, offReason }>}
 */
async function situation ({ store, settings, now = new Date(), dir = null, allowLocation = true, timeoutS = 4, memo = null }) {
  const dateKey = seoulDateKey(now)
  const extra = await loadHolidays({ store, now, allowFetch: false }).catch(() => null)
  const offReason = H.skipReasonOf(dateKey, extra) || null
  const day = D.cleanDay(store.loadDay ? store.loadDay() : null, dateKey)
  const plan = D.dayPlan({ dateKey, work: settings.work, day, offReason, skipHolidays: settings.skipHolidays })
  const nowMin = seoulMinutesOfDay(now)
  let where = null
  let loc = null
  const { home, work } = settings.places
  if (allowLocation && settings.liveRoute && home && work && D.wantsLocation(nowMin, plan)) {
    if (memo && memo.at && Date.now() - memo.at < 60000) loc = memo.loc
    else {
      loc = await currentLocation(timeoutS)
      if (memo) { memo.at = Date.now(); memo.loc = loc }
    }
    where = D.whereAmI(loc, settings.places)
  }
  const d = dir || D.chooseDir(nowMin, plan, where)
  const round = v => Math.round(v * 1e4) / 1e4
  const origin = loc && settings.routes[d] && D.useHere(nowMin, plan, where, d) ? { lat: round(loc.lat), lon: round(loc.lon) } : null
  return { plan, day, nowMin, where, dir: d, origin, offReason }
}

/**
 * 어느 날의 근무 계획 (일정 출발지 자동 판단용). 오늘이면 오늘 상태(야근 등), 다른 날은 휴가 기간·공휴일만
 */
async function planFor ({ store, settings, dateKey, now = new Date() }) {
  const extra = await loadHolidays({ store, now, allowFetch: false }).catch(() => null)
  const today = seoulDateKey(now)
  const day = D.cleanDay(store.loadDay ? store.loadDay() : null, today)
  const d = dateKey === today ? day : { status: 'auto', endAt: null, leave: day.leave }
  return D.dayPlan({ dateKey, work: settings.work, day: d, offReason: H.skipReasonOf(dateKey, extra) || null, skipHolidays: true })
}

/**
 * 일정 경로: 출발지 → 목적지 카카오 추천 경로 하나 (지금 조회 기준 소요시간, 실시간 없음). 응답은 저장하지 않는다.
 * @returns {Promise<{ ok, error, route, landingURL, fetchedAt }>}
 */
async function tripRoute ({ store, from, to, timeoutS = 10 }) {
  const out = { ok: false, error: null, route: null, landingURL: null, fetchedAt: Date.now() }
  const ses = createSession(store, timeoutS)
  try {
    const r = await ses.routes(from, to)
    out.route = (r.routes || [])[0] || null
    out.landingURL = r.landingURL || null
    if (!out.route) throw new Error('경로 없음')
    out.ok = true
  } catch (e) {
    out.error = clean(e)
  }
  ses.save()
  return out
}

/**
 * 한 방향 경로 비교: 카카오 경로 → 내 경로·추천·최단 → 실시간 반영.
 * origin(지금 위치)이 있으면 먼저 지금 위치에서 조회해 내 경로의 남은 구간과 같은 경로를 쓴다.
 * 같은 경로가 없거나 조회가 안 되면 집·회사 기준으로 다시 조회한다 (hereNote 로 알림).
 * @param {object} p
 * @param {'all'|'main'} p.detail 'main' 이면 알림·위젯용으로 주 경로 하나만 실시간 조회
 * @param {{lat,lon}|null} p.origin
 * @returns {Promise<{ dir, ok, error, landingURL, list:[{key, labels, route, plan}], all, mineMissing, fromHere, hereNote, usage, fetchedAt }>}
 */
async function evaluate ({ store, settings, dir, detail = 'all', timeoutS = 12, origin = null }) {
  const out = { dir, ok: false, error: null, landingURL: null, list: [], all: [], mineMissing: false, fromHere: false, hereNote: null, usage: '', fetchedAt: Date.now() }
  const { from, to } = endsFor(settings, dir)
  if (!from || !to) { out.error = '앱에서 집·회사 위치를 먼저 지정해 주세요'; return out }
  const ses = createSession(store, timeoutS)
  const fromName = dir === 'toWork' ? '집' : '회사'
  const toPoint = { ...to, name: dir === 'toWork' ? '회사' : '집' }
  try {
    let pinned = settings.routes[dir]
    let r = null
    let c = null
    if (origin && pinned) {
      try {
        const here = await ses.routes({ ...origin, name: '지금 위치' }, toPoint)
        const m = R.matchFromHere(here.routes, pinned)
        if (m) {
          r = here
          pinned = m.pinned
          c = R.choices(here.routes, pinned, m.route)
          c.list.forEach(ch => { if (ch.route === m.route) ch.labels.splice(1, 0, '지금 위치에서') })
          out.fromHere = true
        } else out.hereNote = '지금 위치에서는 내 경로와 같은 경로가 없어 ' + fromName + ' 기준으로 보여 드려요'
      } catch (e) {
        out.hereNote = '지금 위치에서 조회가 안 돼(' + clean(e) + ') ' + fromName + ' 기준으로 보여 드려요'
      }
    }
    if (!r) {
      r = await ses.routes({ ...from, name: fromName }, toPoint)
      c = R.choices(r.routes, pinned)
    }
    out.landingURL = r.landingURL
    out.all = r.routes
    out.mineMissing = c.mineMissing
    const pinFor = ch => ch.labels.includes('내 경로') ? pinned : null
    const targets = detail === 'main' ? c.list.slice(0, 1) : c.list
    await Promise.all(targets.map(async ch => {
      const rt = await ses.legRealtime(ch.route, pinFor(ch))
      // 버스 구간: 버스마다 소요시간 (카카오 경로 목록에서, 메모리에서만)
      ch.route.legs.forEach((leg, i) => { if (leg.type === 'BUS' && rt[i]) rt[i].rides = R.busRideSecs(r.routes, leg.stops[0], leg.stops[leg.stops.length - 1]) })
      ch.plan = R.timeline(ch.route, rt, Date.now())
    }))
    out.list = c.list
    out.ok = true
  } catch (e) {
    out.error = clean(e)
  }
  ses.save()
  out.usage = ses.usage()
  return out
}

/**
 * 고른 카카오 경로를 "내 경로"로 저장할 형태로. 버스 구간은 공공 API 정류장을 찾아 둔다(이름·번호만).
 * @returns {Promise<{ pinned, unresolved:[구간 번호] }>}
 */
async function pinRoute (store, route) {
  const ses = createSession(store, 12)
  const pinned = R.signatureOf(route)
  const unresolved = []
  await Promise.all(route.legs.map(async (leg, i) => {
    if (leg.type !== 'BUS') return
    try {
      const s = await ses.findBusStop(leg.stops[0], leg.start)
      if (s) pinned.legs[i].stop = s
      else unresolved.push(i)
    } catch (e) { unresolved.push(i) }
  }))
  ses.save()
  return { pinned: R.cleanPinned(pinned), unresolved }
}

/** 내 경로 버스 구간에서 고를 수 있는 노선: 정류장(여러 곳이면 모두)을 지나는 모든 노선 (이름 순, 중복 없이) */
async function stopRouteNames (store, stops) {
  const list = (Array.isArray(stops) ? stops : [stops]).filter(Boolean)
  const ses = createSession(store, 10)
  try {
    const got = await Promise.all(list.map((s, i) => ses.stopRoutes(s).catch(e => { if (i === 0) throw e; return [] })))
    return [...new Set(got.flat().filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
  } finally {
    ses.save()
  }
}

/**
 * 같은 정류장 후보 (한 정류장이 데이터에서 여러 번호로 나뉜 곳).
 * 기준 정류장 이름으로 검색 → 이름이 같고 가까운(80m) 다른 번호들 + 각 정류장의 노선·방향.
 * @returns {Promise<{ located, list:[{provider,id,name,no,region,distance,routes:[{route,dest}]}], errors }>}
 */
async function sameStopCandidates (store, stop, radiusM = 80) {
  const r = await searchBusStops(store, stop.name, null, 300)
  const c = R.sameStopCandidates(r.stops, stop, radiusM)
  const ses = createSession(store, 10)
  try {
    await Promise.all(c.list.slice(0, 5).map(async s => {
      try { s.routes = await ses.stopRouteInfo(s) } catch (e) { s.routes = null }
    }))
  } finally { ses.save() }
  return { located: c.located, list: c.list.slice(0, 5), errors: r.errors }
}

/**
 * 특일정보 API 공휴일 (올해·내년). 30일마다 갱신. 키가 없거나 실패하면 저장된 목록·기본 목록.
 * @returns {object|null} { 'YYYY-MM-DD': 이름 }
 */
async function loadHolidays ({ store, now, allowFetch }) {
  const c = store.loadHolidays() || { years: {} }
  if (!c.years) c.years = {}
  const year = Number(seoulDateKey(now).slice(0, 4))
  const key = allowFetch ? Sec.get('dataGoKr') : null
  if (key) {
    const guard = quotaGuard(store, now)
    let changed = false
    for (const y of [year, year + 1]) {
      const got = c.years[y]
      if (got && now.getTime() - got.fetchedAt < 30 * 86400000) continue
      try {
        guard.take('holiday')
        const items = H.parseRestDe(await http(H.restDeUrl(key, y), { timeoutS: 8 }))
        // 0건이면 아직 발표 전 → 기본 목록 유지 (저장하지 않음)
        if (Object.keys(items).length) { c.years[y] = { fetchedAt: now.getTime(), items }; changed = true }
      } catch (e) { /* 다음에 다시 시도 */ }
    }
    guard.save()
    if (changed) store.saveHolidays(c)
  }
  const merged = {}
  for (const y of Object.keys(c.years)) Object.assign(merged, c.years[y].items || {})
  return Object.keys(merged).length ? merged : null
}


// 날씨 예보는 키가 필요 없고 저장 제한도 없어(Open-Meteo) 30분 동안 다시 쓴다. 6시간 넘은 자료는 버린다.
const WEATHER_FRESH_MS = 30 * 60000
const WEATHER_STALE_MS = 6 * 3600000

/** 날씨를 볼 곳: 집 → 회사 → (앱에서만) 지금 위치 */
function weatherPoint (settings) {
  const p = settings.places.home || settings.places.work
  return p ? { lat: p.lat, lon: p.lon, name: p.name } : null
}

/**
 * 예보 가져오기 (캐시 우선).
 * @returns {Promise<{ ok, pt, fetchedAt, stale, place, error }>}
 */
async function loadWeather ({ store, settings, timeoutS = 8, point, now = Date.now() }) {
  const where = point || weatherPoint(settings)
  if (!where) return { ok: false, error: '집·회사 위치가 없어요', pt: null }
  const cache = store.loadWeather()
  const same = cache && cache.pt && Math.abs(cache.lat - where.lat) < 0.01 && Math.abs(cache.lon - where.lon) < 0.01
  if (same && now - cache.fetchedAt < WEATHER_FRESH_MS) return { ok: true, pt: cache.pt, fetchedAt: cache.fetchedAt, stale: false, place: where.name || null }
  try {
    const pt = W.parseForecast(await http(W.forecastUrl(where), { timeoutS }))
    const fetchedAt = Date.now()
    store.saveWeather({ lat: where.lat, lon: where.lon, fetchedAt, pt })
    return { ok: true, pt, fetchedAt, stale: false, place: where.name || null }
  } catch (e) {
    if (same && now - cache.fetchedAt < WEATHER_STALE_MS) return { ok: true, pt: cache.pt, fetchedAt: cache.fetchedAt, stale: true, place: where.name || null, error: clean(e) }
    return { ok: false, error: clean(e), pt: null }
  }
}

module.exports = { planFor, tripRoute, situation, sameStopCandidates, stopRouteNames, loadWeather, weatherPoint, http, withTimeout, quotaGuard, currentLocation, searchBusStops, testKey, searchPlaces, resolvePlaceText, describePoint, createSession, endsFor, evaluate, pinRoute, loadHolidays }

  },
  "holidays": function (module, exports, require) {
// 공휴일·대체공휴일 기본 목록 (순수 모듈)
//
// 출처: 한국천문연구원 달력자료 https://astro.kasi.re.kr/life/post/calendarData?year=YYYY
//  - 2027·2028: 자료생성 V1.0a (2026-06-30). 우주항공청 월력요항 공식 발표 전 자료이므로
//    Phase 2에서 공공데이터포털 특일정보 API(키 필요)로 매년 갱신·보완한다.
//  - 2026: 이미 지난 날짜가 대부분이며 12월 25일만 영향이 있다.
// 주말과 겹치는 공휴일도 이름 표시를 위해 넣었다(근무일 판정에는 영향 없음).

const HOLIDAYS = {
  // 2026
  '2026-01-01': '1월 1일',
  '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '3·1절', '2026-03-02': '대체공휴일(3·1절)',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일(부처님오신날)',
  '2026-06-03': '전국동시지방선거',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절', '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일(개천절)',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',
  // 2027
  '2027-01-01': '1월 1일',
  '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '3·1절',
  '2027-05-01': '노동절', '2027-05-03': '대체공휴일(노동절)',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-07-17': '제헌절', '2027-07-19': '대체공휴일(제헌절)',
  '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)',
  '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)',
  '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '성탄절', '2027-12-27': '대체공휴일(성탄절)',
  // 2028
  '2028-01-01': '1월 1일',
  '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
  '2028-03-01': '3·1절',
  '2028-04-12': '국회의원선거일',
  '2028-05-01': '노동절',
  '2028-05-02': '부처님오신날',
  '2028-05-05': '어린이날',
  '2028-06-06': '현충일',
  '2028-07-17': '제헌절',
  '2028-08-15': '광복절',
  '2028-10-02': '추석 연휴', '2028-10-03': '추석·개천절', '2028-10-04': '추석 연휴', '2028-10-05': '대체공휴일',
  '2028-10-09': '한글날',
  '2028-12-25': '성탄절'
}

const COVERED_YEARS = [2026, 2027, 2028]

/** extra(API로 받은 목록)에 그 해가 들어 있는지 */
function extraHasYear (extra, year) {
  if (!extra) return false
  const p = year + '-'
  for (const k in extra) if (k.startsWith(p)) return true
  return false
}

/**
 * 'YYYY-MM-DD' → 공휴일 이름 또는 null.
 * extra 는 특일정보 API로 받은 목록(같은 형식). 그 해 자료가 있으면 API 자료를 기준으로 한다
 * (기본 목록은 공식 발표 전 자료라 바뀔 수 있음).
 */
function holidayName (dateKey, extra) {
  if (extra && extraHasYear(extra, dateKey.slice(0, 4))) return extra[dateKey] || null
  return HOLIDAYS[dateKey] || null
}

/** 특일정보 API getRestDeInfo 응답 → { 'YYYY-MM-DD': 이름 } (쉬는 날만) */
function parseRestDe (j) {
  const r = (j && (j.response || j)) || {}
  const h = r.header || {}
  if (h.resultCode != null && String(h.resultCode) !== '00') throw new Error(String(h.resultMsg || '공휴일 조회 실패'))
  let items = r.body && r.body.items
  items = items && items.item != null ? items.item : []
  if (!Array.isArray(items)) items = [items]
  const out = {}
  for (const it of items) {
    const d = String(it.locdate || '')
    if (!/^\d{8}$/.test(d) || String(it.isHoliday || 'Y') !== 'Y') continue
    out[d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8)] = String(it.dateName || '공휴일').trim()
  }
  return out
}

function restDeUrl (key, year) {
  const { qs } = require('./transit/common')
  return 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?' + qs({ serviceKey: key, solYear: year, numOfRows: 100, _type: 'json' })
}

/** 기본 목록이 이 해를 포함하는지 (없으면 "공휴일 정보 없음" 안내용) */
function isYearCovered (year, extra) {
  if (COVERED_YEARS.includes(year)) return true
  return !!extra && Object.keys(extra).some(k => k.startsWith(year + '-'))
}

/** fromKey 이후(포함) 가장 가까운 평일 공휴일 { key, name } */
function nextHoliday (fromKey, extra) {
  const all = { ...HOLIDAYS, ...(extra || {}) }
  const key = Object.keys(all).sort().find(k => {
    if (k < fromKey || !holidayName(k, extra)) return false
    const [y, m, d] = k.split('-').map(Number)
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    return wd !== 0 && wd !== 6
  })
  return key ? { key, name: holidayName(key, extra) } : null
}

/** 주말·공휴일이면 이유('주말' 또는 공휴일 이름), 아니면 null */
function skipReasonOf (dateKey, extra) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (wd === 0 || wd === 6) return '주말'
  return holidayName(dateKey, extra)
}

module.exports = { skipReasonOf, HOLIDAYS, COVERED_YEARS, holidayName, isYearCovered, nextHoliday, parseRestDe, restDeUrl, extraHasYear }

  },
  "main": function (module, exports, require) {
// My Daily 진입점. 로더가 run(ctx)를 호출한다.
//
// ctx (로더가 만들어 넘김):
//   loader:  { version, repo, branch }
//   code:    { version, hash }            지금 실행 중인 코드
//   update:  { latest, lastCheckAt, lastCheckError }
//   loadMethod: 'importModule' | 'function'
//   usedFallback: boolean
//   storageDir: string                    FileManager.local() 안의 My Daily 전용 폴더
//
// 실행 위치별 분기
//   단축어(자동화)  → 출근·퇴근 경로를 실시간으로 계산해 아이폰 알림 1개 (우산·큰 기온 변화가 있으면 날씨 한 줄)
//                    Parameter 필수: "출근" / "퇴근" / "자동"(위치·근무시간으로 판단), "force" 를 더하면 쉬는 날에도
//                    재택·연차·쉬는 날엔 안 보내고, 반차·야근이면 바뀐 시간대 밖의 알림은 건너뛴다
//                    (Parameter 가 비어 있으면 앱 실행과 구분할 수 없어 앱 화면이 열린다)
//   단축어 출퇴근 기록 → Parameter "집 출발" / "회사 도착" / "회사 출발" / "집 도착" (위치 자동화용). 시각만 기록, 알림 없음
//   위젯           → 그 방향의 "내 경로" 하나 (위젯 Parameter 에 "출근"/"퇴근" 고정 가능), 큰 위젯은 날씨 2줄 추가
//   공유 시트       → 지도 앱 장소 링크를 집·회사로 저장
//   앱             → 날씨(어제 비교·우산·옷차림), 경로 비교(내 경로·추천·최단), 내 경로 지정, 설정

const { createStore } = require('./store')
const { runApp, savePlaceFromText } = require('./ui/app')
const { buildWidget } = require('./ui/widget')
const K = require('./ui/kit')
const F = require('./fetch')
const R = require('./route')
const W = require('./weather')
const { kakaoRouteURL } = require('./placeLink')
const Q = require('./transit/quota')
const { skipReasonOf } = require('./holidays')
const { seoulDateKey, seoulMinutesOfDay } = require('./time')
const D = require('./workday')
const Sec = require('./secrets')
const C = require('./commute')
const A = require('./agenda')
const Tr = require('./trip')

// 단축어 실행은 시간·메모리 제한이 있으므로 요청마다 짧게 (카카오 1번 + 실시간 동시 → 약 15초 안)
const SHORTCUT_TIMEOUT_S = 7

/** 주말·공휴일 판정 (네트워크 없이: 받아 둔 공휴일 목록 또는 기본 목록) */
/** "재택" → "재택이라", "휴가" → "휴가라" (받침 여부) */
function ira (word) {
  const c = String(word).charCodeAt(String(word).length - 1)
  const batchim = c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0
  return word + (batchim ? '이라' : '라')
}

async function offDayFn (store) {
  const extra = await F.loadHolidays({ store, now: new Date(), allowFetch: false }).catch(() => null)
  return key => !!skipReasonOf(key, extra)
}

/** 알림용 날씨 한 줄. 실패하면 조용히 빼고 경로 알림은 그대로 보낸다 */
async function weatherLine (store, settings, dir, timeoutS) {
  try {
    const w = await F.loadWeather({ store, settings, timeoutS })
    if (!w.ok) return null
    return W.notifyLine(w.pt, Date.now(), dir, await offDayFn(store))
  } catch (e) { return null }
}

/** 경로 조회 → 알림. 방향마다 같은 identifier 라 새 알림이 이전 알림을 바꿔 쓴다 */
/**
 * 위젯: 등록 일정이 있으면 미리 알림·캘린더를 읽어 보고(결과 ok/오류만 apis.json → 설정에 표시)
 * 4시간 안의 다음 일정 출발 계획을 만든다 (그때만 카카오 1번). 실패해도 위젯에는 영향 없음
 */
async function widgetTrip (store, settings) {
  try {
    if (!Object.keys(Tr.loadPlans(store).items).length) return null
    const ag = await Tr.readAgenda(3)
    const apis = store.loadApis() || {}
    const errs = Object.values(ag.errors)
    apis.agendaWidget = { ok: errs.length < 2, error: errs.join(' / ') || null, at: Date.now() }
    store.saveApis(apis)
    return await Tr.nextTrip({ store, settings, agenda: ag, withinMin: 240, timeoutS: 5 })
  } catch (e) { return null }
}

/** 출퇴근 기록 불러오기 (정리해서) */
function loadLog (store, now = new Date()) {
  return C.cleanLog(store.loadCommute ? store.loadCommute() : null, seoulDateKey(now))
}

/**
 * 위치를 본 김에 출발·도착 추정 기록 (설정에서 끌 수 있음). 좌표는 넘기지 않고 집·회사·밖만.
 * 실패해도 화면·알림에는 영향 없음
 */
function observeWhere (store, settings, sit, now = new Date()) {
  try {
    if (!sit || !sit.where || !settings.logByLocation || !store.saveCommute) return
    const log = loadLog(store, now)
    C.observe(log, { dateKey: seoulDateKey(now), nowMin: sit.nowMin, where: sit.where, plan: sit.plan })
    store.saveCommute(log)
  } catch (e) { /* 기록 실패는 조용히 */ }
}

/** 경로 조회가 안 될 때 덧붙일 개인 통계 한 줄 (기록이 모자라면 null) */
function personalLine (store, dir, plan, now = new Date()) {
  try {
    return C.personalLine(loadLog(store, now), seoulDateKey(now), dir, plan, seoulMinutesOfDay(now))
  } catch (e) { return null }
}

/**
 * 단축어(위치 자동화)로 받은 출퇴근 사건 기록 → 단축어 결과 글
 * 쉬는 날·재택·시간대 밖이면 기록하지 않는다 ("force" 를 붙이면 시간대와 상관없이)
 */
async function recordShortcutEvent (store, kind, force) {
  const now = new Date()
  const sit = await F.situation({ store, settings: store.loadSettings(), now, allowLocation: false })
  const label = C.EVENT_LABEL[kind]
  if (!force) {
    const why = C.eventSkip(kind, sit.nowMin, sit.plan)
    if (why) return `${label}: 오늘은 ${ira(why)} 기록하지 않았어요`
  }
  const key = seoulDateKey(now)
  const log = loadLog(store, now)
  const r = C.record(log, { dateKey: key, kind, min: sit.nowMin, src: 'sc' })
  if (!r.changed) return `${label}: ${r.why}`
  store.saveCommute(log)
  const trip = C.tripOf(log.days[key], C.EVENT_DIR[kind])
  const avg = C.personalMinutes(log, key, C.EVENT_DIR[kind])
  return `${label} ${D.hhmm(sit.nowMin)} 기록` + (trip && /^arr/.test(kind) ? ` · ${trip.dur}분 걸림` + (avg != null ? ` (평균 ${avg}분)` : '') : '')
}

async function sendRouteAlert (store, dir, timeoutS = 12, origin = null, plan = null) {
  const settings = store.loadSettings()
  // 경로와 날씨를 동시에 (날씨는 캐시가 있으면 네트워크 없이)
  const [res, weather] = await Promise.all([
    F.evaluate({ store, settings, dir, detail: 'main', timeoutS, origin }),
    weatherLine(store, settings, dir, Math.min(5, timeoutS))
  ])
  const msg = R.buildMessage({
    weather,
    dir,
    nowMs: res.fetchedAt,
    error: res.ok ? null : res.error,
    main: res.list[0] || null,
    others: res.list.slice(1),
    mineMissing: res.mineMissing,
    fromHere: res.fromHere,
    hereNote: res.hereNote,
    personal: res.ok ? null : personalLine(store, dir, plan)
  })
  await notify(dir, msg.title, msg.body)
  return msg
}

async function notify (dir, title, body) {
  const id = 'mydaily.route.' + dir
  const n = new Notification()
  n.identifier = id
  n.threadIdentifier = id
  n.title = title
  n.body = body
  const base = URLScheme.forRunningScript()
  n.openURL = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + dir
  await n.schedule()
}

async function widgetView (store, fixedDir, family) {
  const settings = store.loadSettings()
  // 오늘 근무 상태 + (출퇴근 시간대면) 지금 위치 → 방향·지금 위치에서 계산할지
  const sit = await F.situation({ store, settings, dir: fixedDir, timeoutS: 4 }).catch(() => null)
  observeWhere(store, settings, sit)
  const dir = (sit && sit.dir) || fixedDir || R.dirOf(Date.now())
  const origin = sit ? sit.origin : null
  const v = { dir, message: null, mine: null, fetchedAt: Date.now(), weather: null, landingURL: null, kakaoURL: null, tap: settings.widgetTap, widgetBg: settings.widgetBg, fromHere: false, hereNote: null, dayLabel: sit ? sit.plan.label : null, plan: sit ? sit.plan : null }
  // 카카오맵 앱 길찾기 주소 (공식 URL Scheme). 웹 주소(landingURL)는 위젯에서 열리지 않을 때가 있어 앱 주소를 우선
  const ends = F.endsFor(settings, dir)
  v.kakaoURL = kakaoRouteURL(ends.from, ends.to)
  // 등록한 일정: 권장 출발 90분 전부터는 일정 경로를 보여 준다 (출퇴근 시간대에는 출퇴근 우선)
  const trip = await widgetTrip(store, settings)
  v.tripSoon = !!(trip && trip.departAt && trip.departAt - Date.now() <= 180 * 60000 && Date.now() < trip.at)
  // 날씨는 큰 위젯(세로로 긴 위젯 포함)에만
  const weather = family === 'large' || /^extraLarge/.test(family || '')
    ? F.loadWeather({ store, settings, timeoutS: 5 }).then(async w => w.ok ? { ...w, brief: W.brief(w.pt, Date.now(), await offDayFn(store)) } : w).catch(() => null)
    : Promise.resolve(null)
  if (trip && A.widgetShowsTrip(trip, Date.now(), sit ? sit.plan : null, seoulMinutesOfDay(new Date()))) {
    v.trip = trip
    v.fetchedAt = trip.fetchedAt
    if (trip.kakaoURL) v.kakaoURL = trip.kakaoURL
    v.weather = await weather
    return v
  }
  // 큰 위젯: 3시간 안의 일정은 한 줄로
  if (v.tripSoon && !trip.error) v.tripNote = `다음 일정 ${trip.title} · ${D.hhmm(seoulMinutesOfDay(new Date(trip.departAt)))} 출발 (추정)`
  if (!settings.routes[dir]) {
    v.message = '앱에서 ' + R.DIR_LABEL[dir] + ' 내 경로를 지정해 주세요'
    v.weather = await weather
    return v
  }
  const [res, w] = await Promise.all([F.evaluate({ store, settings, dir, detail: 'main', timeoutS: 6, origin }), weather])
  v.weather = w
  v.fetchedAt = res.fetchedAt
  v.landingURL = res.landingURL || null
  v.fromHere = !!res.fromHere
  v.hereNote = res.hereNote || null
  // 지금 위치에서 계산했으면 카카오맵도 지금 위치에서 (주소는 이번 실행에서만 만들고 저장 안 함)
  if (res.fromHere && origin) v.kakaoURL = kakaoRouteURL(origin, ends.to)
  if (!res.ok) v.message = '조회 불가 (' + res.error + ')'
  else if (res.mineMissing) v.message = '이번 조회에서 내 경로를 못 찾았어요. 눌러서 앱에서 확인해 주세요'
  else v.mine = res.list[0]
  return v
}

/**
 * 단축어 "Run Script" 로 실행됐는지. 단축어 동작은 Scriptable 앱 안에서 실행되므로 config.runsInApp 이
 * true 가 된다(공식 문서: "Shortcut actions run in the Scriptable app process"). 그래서 Parameter 로 구분한다.
 */
function fromShortcut () {
  return shortcutText() !== ''
}

/**
 * 단축어 입력을 글자로. 새 "Run Script" 동작의 Text 입력은 목록(["출근 force"])으로 올 수 있고,
 * 예전 동작은 글자로 온다. 사전이면 값들을 쓴다.
 */
function shortcutText () {
  const flat = v => v == null ? [] : Array.isArray(v) ? v.flatMap(flat) : typeof v === 'object' ? Object.values(v).flatMap(flat) : [String(v)]
  return flat(args.shortcutParameter).join(' ').trim()
}

function inputText () {
  const q = args.queryParameters || {}
  return [q.dir, q.force, q.mode, shortcutText(), config.runsInWidget ? args.widgetParameter : ''].filter(Boolean).join(' ')
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)
  const input = R.parseInput(inputText())
  let dir = input.dir || R.dirOf(Date.now())

  if (config.runsInWidget) {
    try {
      const v = await widgetView(store, input.dir, config.widgetFamily)
      dir = v.dir
      // 위젯의 새로고침 아이콘(setAction id 'refresh')으로 다시 그려졌는지 → 아래 줄에 "새로 고침함"
      v.manual = !!(args.widgetAction && args.widgetAction.id === 'refresh')
      v.refreshMin = v.plan ? D.refreshMinutes(seoulMinutesOfDay(new Date()), v.plan) : 60
      // 3시간 안에 출발할 일정이 있으면 10분마다 (실제 시각은 iOS 가 정함)
      if (v.tripSoon) v.refreshMin = Math.min(v.refreshMin, 10)
      Script.setWidget(buildWidget(v, config.widgetFamily))
    } catch (e) {
      Script.setWidget(buildWidget({ dir, message: '화면을 그리지 못했어요. 눌러서 앱에서 열어 주세요', mine: null, fetchedAt: Date.now() }, config.widgetFamily))
      throw e
    }
    return
  }

  const env = { ctx, store, settings: () => store.loadSettings(), saveSettings: s => store.saveSettings(s) }

  // 지도 앱 → 공유 → Run Script(My Daily) 로 받은 장소 링크 → 집·회사로 저장
  const shared = [...(args.urls || []), ...(args.plainTexts || [])].join(' ').trim()
  if (shared && /https?:\/\/|\d+\.\d+\s*,\s*\d+\.\d+/.test(shared) && !config.runsInApp && !fromShortcut()) {
    const i = await K.choose('My Daily 장소로 저장', ['집으로 저장', '회사로 저장'], shared.slice(0, 120))
    if (i >= 0 && await savePlaceFromText(env, i === 0 ? 'home' : 'work', shared)) await K.notice('저장했어요')
    return
  }

  if (config.runsInApp && !fromShortcut()) {
    // 공휴일 목록은 앱에서만 갱신 (단축어 실행은 가볍게)
    F.loadHolidays({ store, now: new Date(), allowFetch: true }).catch(() => null)
    const locMemo = {}
    await runApp({
      ...env,
      // 오늘 근무 상태 + (출퇴근 시간대면) 지금 위치 (위치는 1분 동안만 메모리에서 다시 씀)
      situation: async (d, allowLocation = true) => {
        const settings = store.loadSettings()
        const sit = await F.situation({ store, settings, dir: d, allowLocation, memo: locMemo })
        observeWhere(store, settings, sit)
        return sit
      },
      log: () => loadLog(store),
      agenda: () => Tr.readAgenda(),
      plans: () => Tr.loadPlans(store),
      savePlans: p => store.savePlans(p),
      removeAlerts: key => Tr.removeAlerts(key),
      agendaWidget: () => (store.loadApis() || {}).agendaWidget || null,
      saveLog: l => store.saveCommute(l),
      clearLog: () => store.removeCommute(),
      weather: async () => {
        const settings = store.loadSettings()
        let point = null
        if (!F.weatherPoint(settings)) {
          const loc = await F.currentLocation().catch(() => null)
          if (loc) point = { lat: loc.lat, lon: loc.lon, name: '지금 위치' }
        }
        const w = await F.loadWeather({ store, settings, point })
        return w.ok ? { ...w, brief: W.brief(w.pt, Date.now(), await offDayFn(store)) } : w
      },
      sendNow: d => sendRouteAlert(store, d),
      usage: () => Q.usageText(store.loadQuota(), seoulDateKey(new Date()))
    }, input.dir, (args.queryParameters || {}).section)
    return
  }

  // 단축어·자동화·Siri — 화면(알림창 등)을 절대 띄우지 않고, 짧게 끝내고, 오류도 알림으로
  try {
    // 위치 자동화의 출퇴근 사건 ("집 출발" 등) → 기록만 하고 끝 (알림 없음)
    const ev = C.parseEvent(shortcutText())
    if (ev) {
      Script.setShortcutOutput(await recordShortcutEvent(store, ev, input.force))
      return
    }
    // 오늘 근무 상태(쉬는 날·재택·연차·반차·야근) + 출퇴근 시간대면 지금 위치 (공휴일은 받아 둔 목록, 네트워크 없이)
    const settings = store.loadSettings()
    const sit = await F.situation({ store, settings, dir: input.dir, timeoutS: 4 })
    observeWhere(store, settings, sit)
    dir = sit.dir
    if (!input.force) {
      const why = D.shortcutSkip(sit.nowMin, sit.plan, input.dir)
      if (why) {
        const out = sit.plan.commute
          ? (sit.plan.label ? `오늘은 ${ira(why)} 이 시간 ${R.DIR_LABEL[dir]} 알림은 건너뛰었어요` : `${ira(why)} 알림을 건너뛰었어요 (근무시간은 앱 설정에서)`)
          : sit.offReason && why === sit.offReason ? `오늘은 쉬는 날(${why})이라 알림을 보내지 않았어요` : `오늘은 ${ira(why)} 알림을 보내지 않았어요`
        Script.setShortcutOutput(out)
        return
      }
    }
    const msg = await sendRouteAlert(store, dir, SHORTCUT_TIMEOUT_S, sit.origin, sit.plan)
    Script.setShortcutOutput(msg.title + '\n' + msg.body)
  } catch (e) {
    const m = 'My Daily 실행 오류 (' + Sec.safeMessage(e).replace(/^Error:\s*/, '') + ')'
    try { await notify(dir, R.DIR_LABEL[dir] + ' 경로', m) } catch (e2) { /* 알림도 실패 */ }
    Script.setShortcutOutput(m)
  }
}

module.exports = { run, sendRouteAlert, widgetView }

  },
  "placeLink": function (module, exports, require) {
// 지도 앱 공유 링크·글자에서 좌표 읽기 (순수 모듈)
//
// 지원 형식
// - Apple 지도: maps.apple.com/place?coordinate=위도,경도&name=…  (공식: Unified Map URLs)
//               옛 형식 ll=위도,경도 / q=이름, frame 의 center=위도,경도
// - 카카오맵:   map.kakao.com/link/map/이름,위도,경도  (공식: 지도 URL)
// - 네이버 지도: …?lat=위도&lng=경도  또는  c=경도,위도,…  (c 가 웹 메르카토르 미터 단위면 변환)
// - 구글 지도:  …/@위도,경도,…
// - 그냥 글자: "37.5665, 126.9780"
// 단축 링크(maps.apple/p/…, naver.me/…, kko.to/…)는 앱에서 한 번 열어 최종 주소를 받아 다시 읽는다.

function valid (lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
}

/** 한국 범위로 보아 순서가 뒤집혔으면 바로잡는다 */
function order (a, b) {
  if (valid(a, b) && !(a > 120 && a < 135 && b > 30 && b < 45)) return { lat: a, lon: b }
  return { lat: b, lon: a }
}

function mercatorToWgs84 (x, y) {
  const lon = (x / 6378137) * (180 / Math.PI)
  const lat = (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * (180 / Math.PI)
  return { lat, lon }
}

function decode (s) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch (e) { return s }
}

function param (text, name) {
  const m = new RegExp('[?&]' + name + '=([^&#\\s]+)').exec(text)
  return m ? decode(m[1]) : null
}

const NUM = '(-?\\d{1,3}\\.\\d+)'

/**
 * @param {string} text 공유 링크나 글자
 * @returns {{lat:number, lon:number, name:string|null, source:string}|null}
 */
function parseCoordinates (text) {
  if (!text) return null
  const t = String(text)
  const nameParam = param(t, 'name') || param(t, 'q')
  const name = nameParam && !/^-?\d/.test(nameParam) ? nameParam.slice(0, 30) : null
  let m

  // Apple: coordinate= / ll= / center= / sll=
  for (const key of ['coordinate', 'll', 'center', 'sll']) {
    const v = param(t, key)
    if (v && (m = new RegExp('^' + NUM + ',\\s*' + NUM).exec(v))) {
      const p = order(Number(m[1]), Number(m[2]))
      if (valid(p.lat, p.lon)) return { ...p, name, source: 'apple' }
    }
  }
  // 카카오맵 지도 URL: /link/map/이름,위도,경도  또는 /link/to/이름,위도,경도
  if ((m = new RegExp('map\\.kakao\\.com/link/(?:map|to|from)/([^/,?#]+),' + NUM + ',' + NUM).exec(t))) {
    return { lat: Number(m[2]), lon: Number(m[3]), name: decode(m[1]).slice(0, 30), source: 'kakao' }
  }
  if ((m = new RegExp('map\\.kakao\\.com/link/(?:map|to)/' + NUM + ',' + NUM).exec(t))) {
    return { lat: Number(m[1]), lon: Number(m[2]), name: null, source: 'kakao' }
  }
  // 네이버: lat= & lng=
  const lat = param(t, 'lat'); const lng = param(t, 'lng') || param(t, 'lon')
  if (lat && lng && valid(Number(lat), Number(lng))) return { lat: Number(lat), lon: Number(lng), name, source: 'naver' }
  // 네이버: c=x,y,... (경위도 또는 웹 메르카토르)
  const c = param(t, 'c')
  if (c && (m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(c))) {
    const x = Number(m[1]); const y = Number(m[2])
    const p = Math.abs(x) > 1000 ? mercatorToWgs84(x, y) : order(y, x)
    if (valid(p.lat, p.lon)) return { lat: p.lat, lon: p.lon, name, source: 'naver' }
  }
  // 구글: /@위도,경도
  if ((m = new RegExp('/@' + NUM + ',' + NUM).exec(t))) return { lat: Number(m[1]), lon: Number(m[2]), name, source: 'google' }
  // 페이지 안의 "latitude": 37.1, "longitude": 127.1
  if ((m = new RegExp('"lat(?:itude)?"\\s*:\\s*"?' + NUM + '"?\\s*,\\s*"(?:lng|lon|longitude)"\\s*:\\s*"?' + NUM).exec(t))) {
    return { lat: Number(m[1]), lon: Number(m[2]), name, source: 'page' }
  }
  // 그냥 숫자 두 개
  if ((m = new RegExp('(?:^|[^\\d.])' + NUM + '\\s*,\\s*' + NUM + '(?:[^\\d.]|$)').exec(t))) {
    const p = order(Number(m[1]), Number(m[2]))
    if (valid(p.lat, p.lon)) return { ...p, name: null, source: 'text' }
  }
  return null
}

/** 글자에서 첫 번째 링크 */
function firstUrl (text) {
  const m = /https?:\/\/[^\s<>"']+/.exec(String(text || ''))
  return m ? m[0] : null
}

/**
 * 카카오맵 앱 대중교통 길찾기 (공식 URL Scheme, 카카오맵 6.0.0+):
 * kakaomap://route?sp=위도,경도&ep=위도,경도&by=publictransit
 * 출처: https://apis.map.kakao.com/ios_v2/docs/getting-started/urlscheme/
 * 좌표는 기기 안 설정에서만 읽고, 이 주소는 저장하지 않는다.
 */
function kakaoRouteURL (from, to) {
  const ok = p => p && valid(Number(p.lat), Number(p.lon))
  if (!ok(from) || !ok(to)) return null
  const c = p => Number(p.lat).toFixed(6) + ',' + Number(p.lon).toFixed(6)
  return 'kakaomap://route?sp=' + c(from) + '&ep=' + c(to) + '&by=publictransit'
}

module.exports = { parseCoordinates, firstUrl, mercatorToWgs84, kakaoRouteURL }

  },
  "route": function (module, exports, require) {
// 경로 고르기(내 경로 · 추천 · 최단) + 실시간 반영 계산 (순수 모듈 → Node 테스트)
//
// - 카카오 경로 목록은 매번 새로 받는다(저장 금지). "내 경로"로 저장하는 것은 사용자가 고른
//   구간의 종류·탑승/하차 정류장 이름·노선 이름뿐이다(소요시간·좌표는 저장하지 않음).
// - 데이터 종류를 항상 구분한다: 실시간(버스·지하철 도착 정보) / 추정(카카오 소요시간 기준) / 조회 불가.

const { sameName, normRoute, distanceM } = require('./transit/common')
const { legName } = require('./transit/kakao')
const T = require('./time')

const DIR_LABEL = { toWork: '출근', toHome: '퇴근' }
const MAX_LEGS = 6

const isLeg = s => s && (s.type === 'BUS' || s.type === 'SUBWAY')

/** 카카오 경로 → 저장할 "내 경로" (이름만) */
function signatureOf (route) {
  return {
    legs: route.legs.map(l => ({
      type: l.type,
      from: l.stops[0] || '',
      to: l.stops[l.stops.length - 1] || '',
      names: l.vehicles.map(v => v.name).slice(0, 10)
    })),
    summary: route.summary
  }
}

/** 저장된 "내 경로" 검증·정리. 이상하면 null */
function cleanPinned (p) {
  if (!p || !Array.isArray(p.legs) || !p.legs.length || p.legs.length > MAX_LEGS) return null
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n)
  const legs = []
  for (const l of p.legs) {
    if (!l || (l.type !== 'BUS' && l.type !== 'SUBWAY')) return null
    const leg = { type: l.type, from: str(l.from, 40), to: str(l.to, 40), names: Array.isArray(l.names) ? l.names.map(n => str(n, 20)).filter(Boolean).slice(0, 10) : [] }
    if (!leg.from) return null
    const okStop = s => s && (s.provider === 'seoul' || s.provider === 'gg') && str(s.id, 20)
    const pick = s => ({ provider: s.provider, id: str(s.id, 20), name: str(s.name, 40), no: str(s.no, 10) })
    if (l.type === 'BUS' && okStop(l.stop)) {
      leg.stop = pick(l.stop)
      // 한 정류장이 데이터에서 여러 번호로 나뉜 곳: 같이 조회할 정류장 (최대 2곳)
      const seen = [leg.stop.provider + ':' + leg.stop.id]
      const extra = (Array.isArray(l.extraStops) ? l.extraStops : []).filter(okStop).map(pick)
        .filter(x => { const k = x.provider + ':' + x.id; if (seen.includes(k)) return false; seen.push(k); return true }).slice(0, 2)
      if (extra.length) leg.extraStops = extra
    }
    legs.push(leg)
  }
  return { legs, summary: str(p.summary, 80) || legs.map(l => l.names[0] || '').join(' → ') }
}

function namesOverlap (a, b) {
  const x = (a || []).map(normRoute)
  return (b || []).some(n => x.includes(normRoute(n)))
}

/** 이번 조회 결과에서 "내 경로" 찾기. 정류장·역 순서가 같으면 같은 경로로 본다(노선이 겹치면 우선) */
function findPinned (routes, pinned) {
  if (!pinned || !pinned.legs || !pinned.legs.length) return null
  const cand = (routes || []).filter(r => r.legs.length === pinned.legs.length &&
    r.legs.every((l, i) => l.type === pinned.legs[i].type && sameName(l.stops[0], pinned.legs[i].from) && sameName(l.stops[l.stops.length - 1], pinned.legs[i].to)))
  if (!cand.length) return null
  const score = r => r.legs.filter((l, i) => namesOverlap(l.vehicles.map(v => v.name), pinned.legs[i].names)).length
  cand.sort((a, b) => score(b) - score(a) || a.totalSec - b.totalSec)
  return cand[0]
}

/**
 * 지금 위치에서 받은 경로 중 "내 경로의 남은 구간"과 같은 것.
 * 경로의 탑승 구간들이 내 경로 뒤쪽 구간들과 차례로 같아야 한다(종류·하차 정류장·역, 둘째 구간부터는 탑승 정류장도).
 * 첫 구간은 타는 곳이 달라도 노선이 같으면 인정 (예: 같은 버스의 다른 정류장, 같은 호선의 다음 역).
 * 다른 노선을 끼워 넣은 경로는 내 경로가 아니므로 고르지 않는다. 같은 것이 여럿이면 빨리 도착하는 것.
 * @returns {{ route, pinned, skipped:number }|null} pinned: 남은 구간만의 내 경로(실시간 조회용), skipped: 이미 지난 구간 수
 */
function matchFromHere (routes, pinned) {
  if (!pinned || !pinned.legs || !pinned.legs.length) return null
  const n = pinned.legs.length
  const hits = []
  for (const r of routes || []) {
    const k = r.legs.length
    if (!k || k > n) continue
    const off = n - k
    const ok = r.legs.every((l, j) => {
      const p = pinned.legs[off + j]
      if (l.type !== p.type || !sameName(l.stops[l.stops.length - 1], p.to)) return false
      if (sameName(l.stops[0], p.from)) return true
      return j === 0 && namesOverlap(l.vehicles.map(v => v.name), p.names.length ? p.names : [])
    })
    if (ok) hits.push({ r, off })
  }
  if (!hits.length) return null
  hits.sort((a, b) => a.r.totalSec - b.r.totalSec)
  const { r, off } = hits[0]
  const legs = pinned.legs.slice(off).map((p, j) => {
    // 첫 구간을 다른 곳에서 타면 저장된 정류장 번호는 쓰지 않는다(이름으로 다시 찾음). 고른 버스는 그대로
    if (j === 0 && !sameName(r.legs[0].stops[0], p.from)) return { type: p.type, from: r.legs[0].stops[0], to: p.to, names: p.names }
    return p
  })
  return { route: r, pinned: { legs, summary: pinned.summary }, skipped: off }
}

/**
 * 보여 줄 경로들. 같은 경로면 이름을 합친다("추천 · 최단").
 * @returns {{ list:[{key, labels, route}], mineMissing:boolean }}
 */
function choices (routes, pinned, found) {
  const list = []
  const add = (key, label, r) => {
    if (!r) return
    const ex = list.find(c => c.route === r)
    if (ex) ex.labels.push(label)
    else list.push({ key, labels: [label], route: r })
  }
  const mine = found !== undefined ? found : findPinned(routes, pinned)
  add('mine', '내 경로', mine)
  add('recommended', '추천', (routes || [])[0])
  add('fastest', '최단', [...(routes || [])].sort((a, b) => a.totalSec - b.totalSec)[0])
  return { list, mineMissing: !!(pinned && pinned.legs && pinned.legs.length && !mine) }
}

// ── 실시간 도착 → 절대 시각 목록 ──

/** 버스 도착(bus.js 결과) 중 이 구간 노선만 → [{at, last}] */
function busTimes (arrivals, names, fetchedAt) {
  const want = (names || []).map(normRoute)
  const out = []
  for (const a of arrivals || []) {
    if (want.length && !want.includes(normRoute(a.route))) continue
    for (const b of a.buses) out.push({ at: fetchedAt + b.sec * 1000, last: !!b.last, route: a.route })
  }
  return out.sort((x, y) => x.at - y.at)
}

/**
 * 지하철 도착(subway.js 결과) 중 이 구간 방향만 → [{at, last}]
 * 방향은 "다음 역 방면"으로 고른다 (예: 'X행 - 다음역방면'). 노선 이름이 맞으면 그 노선만.
 */
function subwayTimes (trains, step, nowMs) {
  const next = step.stops[1] || step.stops[step.stops.length - 1]
  const lineNames = (step.vehicles || []).map(v => normRoute(v.name))
  let list = (trains || []).filter(t => t.sec != null)
  const byLine = list.filter(t => lineNames.some(n => n && (n.includes(normRoute(t.line)) || normRoute(t.line).includes(n))))
  if (byLine.length) list = byLine
  const toward = t => {
    const m = /-\s*(.+?)\s*방면/.exec(t.heading)
    return m ? m[1] : ''
  }
  list = list.filter(t => next && sameName(toward(t), next))
  return list.map(t => ({ at: nowMs + t.sec * 1000, last: !!t.last })).sort((x, y) => x.at - y.at)
}

/**
 * 실시간으로 보이는 차들의 간격으로 t 이후 첫 차를 추정. 2대 이상, 간격 2~30분일 때만.
 * 막차가 보이면 추정하지 않는다.
 */
function projectByHeadway (times, t) {
  if (!times || times.length < 2 || times.some(x => x.last)) return null
  const a = times[times.length - 2].at
  const b = times[times.length - 1].at
  const gap = b - a
  if (gap < 2 * 60000 || gap > 30 * 60000) return null
  const k = Math.ceil((t - b) / gap)
  return b + Math.max(1, k) * gap
}

/**
 * 지금 출발 기준 시간표 만들기.
 * @param {object} route 카카오 경로
 * @param {Array} rt 구간(탑승 구간)별 실시간 { ok, times:[{at,last}], error }
 * @returns {{ leaveBy, arriveAt, minutes, firstRealtime, legs:[{type, name, from, to, boardAt, kind, note, last}] }}
 */
function timeline (route, rt, nowMs) {
  let t = nowMs
  let walkBefore = 0
  let firstBoard = null
  let li = 0
  const legs = []
  for (const step of route.steps) {
    if (!isLeg(step)) {
      t += step.sec * 1000
      if (firstBoard == null) walkBefore += step.sec * 1000
      continue
    }
    const r = rt && rt[li]
    li++
    let board = t
    let kind = 'estimated'
    let note = null
    let last = false
    let name = legName(step)
    let alt = null
    let ride = step.sec * 1000
    // 내 경로에 버스를 여러 개 골라 둔 구간: 이름은 고른 버스들, 실시간이면 실제로 탈 버스
    if (r && r.names && r.names.length > 1) name = r.names.slice(0, 2).join('·') + (r.names.length > 2 ? ' 외' : '')
    if (r && r.ok) {
      const nx = r.times.find(x => x.at >= t - 30000)
      if (nx) {
        board = Math.max(t, nx.at); kind = 'realtime'; last = nx.last
        if (nx.route) {
          // 고른 버스가 여럿이면 버스마다 (탈 시각 + 그 버스 소요시간) → 먼저 "도착하는" 버스를 탄다.
          // 소요시간은 카카오 경로 목록에서 같은 구간의 그 버스(rides), 없으면 이 경로의 소요시간
          const rideOf = n => ((r.rides || {})[normRoute(n)] || step.sec) * 1000
          const firsts = []
          for (const x of r.times) if (x.at >= t - 30000 && x.route && !firsts.some(f => normRoute(f.route) === normRoute(x.route))) firsts.push(x)
          const opts = firsts.map(x => ({ x, board: Math.max(t, x.at), end: Math.max(t, x.at) + rideOf(x.route) })).sort((a, b) => a.end - b.end || a.board - b.board)
          const best = opts[0]
          board = best.board; last = best.x.last; ride = rideOf(best.x.route)
          name = best.x.route
          // 다른 버스 (예: 다음 200 22:46 → 23:10 도착)
          const o = opts[1]
          if (o) alt = { name: o.x.route, at: o.board, endDelta: o.end - best.end }
        }
      } else {
        // 실시간 목록(보통 다음 2대)보다 늦게 도착 → 배차 간격으로 이어서 추정
        const g = projectByHeadway(r.times, t)
        if (g) { board = g; note = '배차 간격 추정' } else note = '다음 차 정보 없음'
      }
    } else {
      note = r && r.error ? r.error : '실시간 없음'
    }
    if (firstBoard == null) firstBoard = board
    const missing = r && r.ok && Array.isArray(r.missing) && r.missing.length ? r.missing : null
    legs.push({ type: step.type, name, alt, missing, vtype: ((step.vehicles || [])[0] || {}).type || '', from: step.stops[0] || '', to: step.stops[step.stops.length - 1] || '', boardAt: board, kind, note, last })
    t = board + ride
  }
  // 다른 버스를 탔을 때 도착 시각 (뒤 구간은 같다고 보고 차이만큼 이동 → 추정)
  for (const l of legs) if (l.alt && l.alt.endDelta != null) l.alt.arriveAt = t + l.alt.endDelta
  const firstRealtime = !!legs[0] && legs[0].kind === 'realtime'
  return {
    leaveBy: firstRealtime ? firstBoard - walkBefore : nowMs,
    arriveAt: t,
    minutes: Math.round((t - nowMs) / 60000),
    firstRealtime,
    legs
  }
}

// ── 문구 ──

const hm = ms => T.formatTime(new Date(ms))

function headline (plan, nowMs) {
  if (!plan.firstRealtime) return `지금 출발하면 ${hm(plan.arriveAt)} 도착 (추정, ${plan.minutes}분)`
  const leave = plan.leaveBy - nowMs < 60000 ? '지금 출발' : `${hm(plan.leaveBy)} 출발`
  const est = plan.legs.some(l => l.kind !== 'realtime') ? ', 일부 추정' : ''
  return `${leave} → ${hm(plan.arriveAt)} 도착 (${Math.round((plan.arriveAt - nowMs) / 60000)}분${est})`
}

function legLine (l) {
  const what = l.type === 'SUBWAY' ? l.name : '버스 ' + l.name
  const tag = l.kind === 'realtime' ? (l.last ? ' 막차' : '') : ' 추정'
  return `${what} · ${l.from} ${hm(l.boardAt)}${tag}` + (l.alt ? ` (${altText(l.alt)})` : '')
}

/** 다른 버스 한 줄: "다음 200 22:46 → 23:10 도착" */
function altText (alt) {
  return `다음 ${alt.name} ${hm(alt.at)}` + (alt.arriveAt ? ` → ${hm(alt.arriveAt)} 도착` : '')
}

/** 카카오 경로 목록에서 같은 탑승·하차 정류장 버스 구간의 버스별 소요시간(초) { 정규화 이름: 초 } */
function busRideSecs (routes, from, to) {
  const out = {}
  for (const r of routes || []) {
    for (const l of r.legs || []) {
      if (l.type !== 'BUS' || !sameName(l.stops[0], from) || !sameName(l.stops[l.stops.length - 1], to)) continue
      for (const v of l.vehicles) {
        const k = normRoute(v.name)
        if (k && l.sec > 0 && (!out[k] || l.sec < out[k])) out[k] = l.sec
      }
    }
  }
  return out
}

/**
 * 버스 구간 후보: 카카오 경로 목록 전체에서 같은 탑승·하차 정류장인 버스 구간의 노선 이름을 모은다.
 * (카카오는 같은 정류장에서 버스만 다른 경로를 따로 보여 줄 때가 많다)
 */
function busCandidates (routes, from, to) {
  const out = []
  for (const r of routes || []) {
    for (const l of r.legs || []) {
      if (l.type !== 'BUS' || !sameName(l.stops[0], from) || !sameName(l.stops[l.stops.length - 1], to)) continue
      for (const v of l.vehicles) if (v.name && !out.some(n => normRoute(n) === normRoute(v.name))) out.push(v.name)
    }
  }
  return out
}

/** 내 경로의 한 버스 구간에 탈 버스 목록 바꾸기 → 새 pinned (검증 거침) */
function setLegNames (pinned, i, names) {
  const p = JSON.parse(JSON.stringify(pinned))
  if (!p.legs[i] || p.legs[i].type !== 'BUS') return cleanPinned(p)
  p.legs[i].names = [...new Set((names || []).map(n => String(n).trim()).filter(Boolean))].slice(0, 10)
  const c = cleanPinned(p)
  if (c) c.summary = c.legs.map(l => l.type === 'BUS' && l.names.length > 1 ? l.names.slice(0, 2).join('·') : (l.names[0] || '')).join(' → ')
  return c
}

/** 버스 구간이 조회할 정류장들: 기본 정류장 + 같이 묶은 정류장 */
function legStops (leg) {
  return leg && leg.stop ? [leg.stop, ...(leg.extraStops || [])] : []
}

/** 버스 구간에 같이 조회할 정류장 지정 (빈 목록이면 묶음 해제) */
function setLegStops (pinned, i, extraStops) {
  const p = JSON.parse(JSON.stringify(pinned))
  if (p.legs[i] && p.legs[i].type === 'BUS') p.legs[i].extraStops = extraStops || []
  const c = cleanPinned(p)
  if (c && pinned.summary) c.summary = pinned.summary
  return c
}

/**
 * 같은 정류장 후보: 검색 결과 중 기준 정류장과 이름이 같고 radiusM 안인 다른 번호들 (가까운 순).
 * 길 건너편도 섞일 수 있어 자동으로 묶지 않고 사람이 고르게 한다.
 * @param {Array<{provider,id,name,no,lat,lon}>} found
 * @param {{provider,id,name}} base
 */
function sameStopCandidates (found, base, radiusM = 80) {
  const me = (found || []).find(s => s.provider === base.provider && s.id === base.id)
  const list = (found || []).filter(s => !(s.provider === base.provider && s.id === base.id) && sameName(s.name, base.name))
    .map(s => ({ ...s, distance: me && Number.isFinite(me.lat) && Number.isFinite(s.lat) ? distanceM(me, s) : null }))
  return {
    located: !!me,
    list: list.filter(s => s.distance == null ? !me : s.distance <= radiusM).sort((a, b) => (a.distance || 0) - (b.distance || 0))
  }
}

// 노선 색 (서울 지하철 공식 노선색, 서울 버스 유형색). 색은 꾸밈일 뿐, 노선 이름 글자를 항상 같이 쓴다.
const SUBWAY_COLORS = [
  [/^1호선/, '#0052A4'], [/^2호선/, '#00A84D'], [/^3호선/, '#EF7C1C'], [/^4호선/, '#00A5DE'], [/^5호선/, '#996CAC'],
  [/^6호선/, '#CD7C2F'], [/^7호선/, '#747F00'], [/^8호선/, '#E6186C'], [/^9호선/, '#BDB092'],
  [/신분당/, '#D4003B'], [/수인|분당/, '#F5A200'], [/경의|중앙/, '#77C4A3'], [/공항/, '#0090D2'], [/경춘/, '#0C8E72'],
  [/우이/, '#B0CE18'], [/신림/, '#6789CA'], [/김포/, '#A17800'], [/서해/, '#81A914'], [/GTX/i, '#9A6292'], [/에버라인|용인/, '#56AD2D'], [/의정부/, '#FDA600'], [/인천\s*1/, '#7CA8D5'], [/인천\s*2/, '#ED8B00']
]
const BUS_COLORS = { trunk: '#3D5BAB', branch: '#53B332', express: '#E60012', circle: '#F2B70A', other: '#6B7A8F' }

/** 버스 유형: 카카오 vehicles[].type 글자 → 없으면 서울 번호 규칙(3자리 간선, 4자리 지선, 9xxx 광역, 지명+숫자 마을) */
function busKind (name, vtype) {
  const t = String(vtype || '')
  if (/광역|직행|좌석|급행|공항/.test(t)) return 'express'
  if (/간선/.test(t)) return 'trunk'
  if (/지선|마을|일반/.test(t)) return 'branch'
  if (/순환/.test(t)) return 'circle'
  const n = String(name || '').split('·')[0]
  if (/^9\d{3}$/.test(n) || /^M\d/.test(n)) return 'express'
  if (/^\d{3}$/.test(n)) return 'trunk'
  if (/^\d{4}$/.test(n) || /^[가-힣]+\d+$/.test(n)) return 'branch'
  return 'other'
}

/** 배지: { label, color } — 지하철 "2", "신분당", 버스 번호 */
function lineStyle (l) {
  if (l.type === 'SUBWAY') {
    const hit = SUBWAY_COLORS.find(([re]) => re.test(l.name))
    const m = /^(\d)호선/.exec(l.name)
    return { label: m ? m[1] : l.name.replace(/선$/, ''), color: hit ? hit[1] : '#6B7A8F' }
  }
  return { label: l.name, color: BUS_COLORS[busKind(l.name, l.vtype)] }
}

/** 구간 상태 글자: 실시간 / 막차 / 추정 */
function kindLabel (l) {
  return l.kind === 'realtime' ? (l.last ? '막차' : '실시간') : '추정'
}

/** 경로 카드 머리글: "퇴근 · 내 경로" / 지금 위치에서면 "퇴근 중 · 지금 위치에서" */
function headLabel (dir, fromHere) {
  return fromHere ? `${DIR_LABEL[dir]} 중 · 지금 위치에서` : `${DIR_LABEL[dir]} · 내 경로`
}

function dirOf (nowMs) {
  return T.seoulMinutesOfDay(new Date(nowMs)) < 14 * 60 ? 'toWork' : 'toHome'
}

/** 단축어 입력 → { force, dir } ('force', '출근', '퇴근', '자동', 'toWork', 'toHome' 등, 섞어도 됨) */
function parseInput (v) {
  const s = String(v || '').toLowerCase()
  return {
    force: /force|now|지금|강제/.test(s),
    dir: /towork|출근|work\b/.test(s) ? 'toWork' : /tohome|퇴근|home\b/.test(s) ? 'toHome' : null
  }
}

/**
 * 알림 문구.
 * @param {object} p
 * @param {'toWork'|'toHome'} p.dir
 * @param {number} p.nowMs
 * @param {string|null} p.error 경로 자체를 못 받은 이유
 * @param {{key, labels, route, plan}|null} p.main 알림에 자세히 보여 줄 경로 (내 경로, 없으면 추천)
 * @param {Array} p.others 나머지 경로(카카오 예상만)
 * @param {boolean} p.mineMissing
 */
function buildMessage ({ dir, nowMs, error, main, others, mineMissing, weather, hereNote, personal }) {
  const label = DIR_LABEL[dir]
  if (error || !main) {
    const body = '경로 조회 불가' + (error ? ` (${error})` : '') + (personal ? '\n' + personal : '') + (weather ? '\n' + weather : '')
    return { title: `${label} 경로 · ${hm(nowMs)}`, body, ok: false }
  }
  const lines = []
  if (hereNote) lines.push(hereNote)
  if (mineMissing) lines.push('이번 조회에서 내 경로를 못 찾아 추천 경로로 보여 드려요')
  lines.push(headline(main.plan, nowMs))
  if (weather) lines.push(weather)
  for (const l of main.plan.legs) lines.push(legLine(l))
  const o = (others || []).map(c => `${c.labels.join('·')} ${hm(nowMs + c.route.totalSec * 1000)}`)
  if (o.length) lines.push(`참고: ${o.join(' · ')} 도착 (카카오 예상)`)
  return { title: `${label} · ${main.labels.join('·')} · ${hm(nowMs)}`, body: lines.join('\n'), ok: true }
}

module.exports = { matchFromHere, headLabel, altText, busRideSecs, legStops, setLegStops, sameStopCandidates, busCandidates, setLegNames, busKind, lineStyle, kindLabel, projectByHeadway, DIR_LABEL, MAX_LEGS, signatureOf, cleanPinned, findPinned, choices, busTimes, subwayTimes, timeline, headline, legLine, dirOf, parseInput, buildMessage }

  },
  "secrets": function (module, exports, require) {
// API 키 보관 (Scriptable Keychain). 키는 이 아이폰의 암호화된 Keychain에만 저장한다.
// 화면에는 "저장됨/없음"만 보이고 값은 절대 표시하지 않는다. 오류 문구는 redact() 를 거친다.
// https://scriptable.app/docs/reference/keychain/

const { redact } = require('./transit/common')

const KEYS = {
  kakao: {
    id: 'mydaily.key.kakao',
    label: '카카오 REST API 키',
    use: '경로 · 장소 검색',
    check: v => /^[0-9a-f]{32}$/i.test(v) ? null : '카카오 REST API 키는 보통 영문·숫자 32자예요. 다른 키(JavaScript 키 등)를 넣지 않았는지 확인해 주세요.'
  },
  seoulSubway: {
    id: 'mydaily.key.seoulSubway',
    label: '서울 실시간 지하철 인증키',
    use: '지하철 실시간 (서울 안의 역)',
    check: v => /^[0-9A-Za-z]{20,}$/.test(v) ? null : '서울 열린데이터광장 "실시간 지하철" 인증키는 영문·숫자로만 되어 있어요.'
  },
  dataGoKr: {
    id: 'mydaily.key.dataGoKr',
    label: '공공데이터포털 인증키',
    use: '버스 실시간 · 정류장 찾기 · 공휴일',
    check: v => v.length >= 20 ? null : '공공데이터포털 "일반 인증키(Decoding)"를 그대로 붙여넣어 주세요.'
  }
}

// 예전 버전에서 쓰던 키 (지금은 없음). 생기면 앱에서 지울 수 있다.
const LEGACY_KEYS = {}

function kc () {
  return typeof Keychain !== 'undefined' ? Keychain : null
}

function get (name) {
  const k = kc()
  const id = KEYS[name] && KEYS[name].id
  if (!k || !id) return null
  try {
    if (!k.contains(id)) return null
    const v = k.get(id)
    return v ? String(v) : null
  } catch (e) {
    return null
  }
}

function has (name) {
  return !!get(name)
}

/** 저장. 앞뒤 공백·줄바꿈 제거. 형식이 의심스러우면 경고 문구를 돌려준다(저장은 함) */
function set (name, value) {
  const v = String(value || '').replace(/\s+/g, '')
  if (!v) throw new Error('비어 있어요')
  kc().set(KEYS[name].id, v)
  return KEYS[name].check(v)
}

function remove (name) {
  const k = kc()
  if (k && k.contains(KEYS[name].id)) k.remove(KEYS[name].id)
}

function removeAll () {
  for (const n of Object.keys(KEYS)) remove(n)
}

function legacyIds () {
  const k = kc()
  return k ? Object.values(LEGACY_KEYS).filter(id => { try { return k.contains(id) } catch (e) { return false } }) : []
}

function removeLegacy () {
  const k = kc()
  for (const id of legacyIds()) k.remove(id)
}

/** 저장된 모든 키 값 (오류 문구에서 지우기용) */
function allValues () {
  const k = kc()
  const legacy = legacyIds().map(id => { try { return k.get(id) } catch (e) { return null } })
  return [...Object.keys(KEYS).map(get), ...legacy].filter(Boolean)
}

/** 오류를 화면에 보여도 되는 문구로 */
function safeMessage (e) {
  return redact(String((e && e.message) || e || '알 수 없는 오류'), allValues()).slice(0, 140)
}

module.exports = { KEYS, LEGACY_KEYS, get, has, set, remove, removeAll, legacyIds, removeLegacy, allValues, safeMessage }

  },
  "status": function (module, exports, require) {
// 로더 상태 → 화면 문구 (순수 함수)

/**
 * @param {{latest?:{hash:string,version:string}, lastCheckError?:string|null, lastCheckAt?:number}|undefined} update
 * @param {{hash:string, version:string}} code 지금 실행 중인 코드
 * @returns {{text:string, level:'ok'|'info'|'warn'}}
 */
function updateStatusText (update, code) {
  const u = update || {}
  if (u.latest && u.latest.hash && u.latest.hash !== code.hash) {
    return { text: `새 버전 ${u.latest.version} 있음 · 앱에서 열면 설치`, level: 'warn' }
  }
  if (u.lastCheckError) {
    return { text: '확인 실패 · 받아 둔 버전으로 실행', level: 'warn' }
  }
  if (u.latest) return { text: '최신 버전', level: 'ok' }
  return { text: '아직 확인 안 함', level: 'info' }
}

module.exports = { updateStatusText }

  },
  "store": function (module, exports, require) {
// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')

// live: 버스·지하철 실시간 도착 1분 공유 (위젯 여러 개가 같이 씀, 1분 지나면 버림. 카카오 경로는 저장하지 않음)
// apis: 쓸 수 없는 API 표시 (경기 버스 활용신청 안 함 등)
// commute: 출퇴근 기록 (날짜별 집 출발·회사 도착·회사 출발·집 도착 시각과 기록 방식만, 좌표 없음, 120일)
// plans: 경로를 붙인 일정 (일정 ID·제목·시각, 목적지 이름·좌표, 출발지 방식, 여유시간. 지난 일정은 하루 뒤 삭제)
// day: 오늘 근무 상태(야근·반차 등)·휴가 기간 (날짜와 상태만, 위치 없음)
// quota: 오늘 API 호출 횟수(숫자만) · holidays: 특일정보 API 공휴일 목록 · weather: Open-Meteo 예보(30분 재사용)
const FILES = { settings: 'settings.json', quota: 'quota.json', holidays: 'holidays.json', weather: 'weather.json', day: 'day.json', commute: 'commute.json', plans: 'plans.json', live: 'live.json', apis: 'apis.json' }
// 예전 버전(0.1~0.2)이 남긴 파일: 출퇴근 기록·날씨·공지 임시 저장
const LEGACY = ['state.json', 'weather-cache.json', 'notice-cache.json']

function createStore (fm, dir) {
  const path = name => fm.joinPath(dir, name)
  function read (name) {
    try {
      if (fm.fileExists(path(name))) return JSON.parse(fm.readString(path(name)))
    } catch (e) { /* 손상된 파일은 없는 것으로 */ }
    return null
  }
  function write (name, obj) {
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true)
    fm.writeString(path(name), JSON.stringify(obj))
  }
  function remove (name) {
    if (fm.fileExists(path(name))) fm.remove(path(name))
  }
  return {
    loadSettings: () => mergeSettings(read(FILES.settings)),
    saveSettings: s => write(FILES.settings, s),
    loadQuota: () => read(FILES.quota),
    saveQuota: q => write(FILES.quota, q),
    loadHolidays: () => read(FILES.holidays),
    saveHolidays: h => write(FILES.holidays, h),
    loadWeather: () => read(FILES.weather),
    saveWeather: w => write(FILES.weather, w),
    loadLive: () => read(FILES.live),
    saveLive: d => write(FILES.live, d),
    loadApis: () => read(FILES.apis),
    saveApis: d => write(FILES.apis, d),
    loadDay: () => read(FILES.day),
    saveDay: d => write(FILES.day, d),
    loadCommute: () => read(FILES.commute),
    saveCommute: d => write(FILES.commute, d),
    removeCommute: () => remove(FILES.commute),
    loadPlans: () => read(FILES.plans),
    savePlans: d => write(FILES.plans, d),
    resetSettings: () => remove(FILES.settings),
    hasLegacy: () => LEGACY.some(n => fm.fileExists(path(n))),
    removeLegacy: () => LEGACY.forEach(remove)
  }
}

module.exports = { createStore, FILES, LEGACY }

  },
  "time": function (module, exports, require) {
// 시간 관련 순수 함수 (Scriptable 전역에 의존하지 않음 → Node에서 테스트 가능)
//
// 한국은 서머타임이 없으므로 Asia/Seoul = 항상 UTC+9 로 계산한다.
// Intl 시간대 지원 여부에 기대지 않기 위해 오프셋을 직접 더한 뒤 UTC 필드를 읽는다.

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000
const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토']

function pad2 (n) {
  return String(n).padStart(2, '0')
}

/** Date → 서울 기준 { year, month(1-12), day, hour, minute, second, weekday(0=일) } */
function seoulParts (date) {
  const d = new Date(date.getTime() + SEOUL_OFFSET_MS)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay()
  }
}

/** 서울 날짜 키 'YYYY-MM-DD' (기록·당일 예외 초기화의 기준) */
function seoulDateKey (date) {
  const p = seoulParts(date)
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
}

/** '12월 15일 (화)' */
function formatKoreanDate (date) {
  const p = seoulParts(date)
  return `${p.month}월 ${p.day}일 (${WEEKDAYS_KO[p.weekday]})`
}

/** '07:05' (24시간제) */
function formatTime (date, withSeconds = false) {
  const p = seoulParts(date)
  return `${pad2(p.hour)}:${pad2(p.minute)}` + (withSeconds ? ':' + pad2(p.second) : '')
}

/** 'HH:MM' → 자정 기준 분. 형식이 틀리면 null */
function parseHHMM (text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null
  return h * 60 + min
}

/** 서울 기준 자정 이후 경과 분 */
function seoulMinutesOfDay (date) {
  const p = seoulParts(date)
  return p.hour * 60 + p.minute
}

/** 몇 분 전/후를 사람이 읽기 쉬운 말로: '방금', '5분 전', '2시간 전', '1일 전' */
function formatAgo (from, now) {
  const diffMin = Math.floor((now.getTime() - from.getTime()) / 60000)
  if (diffMin < 1) return '방금'
  if (diffMin < 60) return `${diffMin}분 전`
  const h = Math.floor(diffMin / 60)
  if (h < 24) return `${h}시간 전`
  return `${Math.floor(h / 24)}일 전`
}

/** 'YYYY-MM-DD' + 자정 이후 분 → 그 서울 시각의 epoch ms */
function msAtSeoul (dateKey, minutes) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - SEOUL_OFFSET_MS + minutes * 60000
}

/** 'YYYY-MM-DD' 에 n일 더하기 */
function addDays (dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`
}

/** 'YYYY-MM-DD' 의 요일 (0=일) */
function weekdayOf (dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** 분 → 'HH:MM' (24시간 넘으면 다음 날로 감김) */
function hm (minutes) {
  const v = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`
}

/** 분 → '1시간 20분' / '45분' */
function durationText (minutes) {
  const v = Math.max(0, Math.round(minutes))
  if (v < 60) return `${v}분`
  return `${Math.floor(v / 60)}시간` + (v % 60 ? ` ${v % 60}분` : '')
}

/** '12월 15일 (화)' 형식을 dateKey 로 */
function formatDateKey (dateKey) {
  const [, m, d] = dateKey.split('-').map(Number)
  return `${m}월 ${d}일 (${WEEKDAYS_KO[weekdayOf(dateKey)]})`
}

module.exports = {
  msAtSeoul,
  addDays,
  weekdayOf,
  hm,
  durationText,
  formatDateKey,
  SEOUL_OFFSET_MS,
  WEEKDAYS_KO,
  seoulParts,
  seoulDateKey,
  formatKoreanDate,
  formatTime,
  parseHHMM,
  seoulMinutesOfDay,
  formatAgo
}

  },
  "transit/bus": function (module, exports, require) {
// 버스 정류장 검색·실시간 도착 (순수 모듈)
// 서울: 공공데이터포털 "서울특별시_정류소정보조회" (getStationByName, getStationByUid) — resultType=json 지원
//       https://www.data.go.kr/data/15000303/openapi.do
// 경기: 공공데이터포털 "경기도_정류소 조회"·"경기도_버스도착정보 조회" v2 — format=json
//       https://www.data.go.kr/data/15080666/openapi.do , https://www.data.go.kr/data/15080346/openapi.do

const { asArray, qs, normRoute } = require('./common')

const SEOUL = 'http://ws.bus.go.kr/api/rest/stationinfo'
const GG_STATION = 'https://apis.data.go.kr/6410000/busstationservice/v2'
const GG_ARRIVAL = 'https://apis.data.go.kr/6410000/busarrivalservice/v2'

const seoulSearchUrl = (key, name) => SEOUL + '/getStationByName?' + qs({ serviceKey: key, stSrch: name, resultType: 'json' })
const seoulArrivalUrl = (key, arsId) => SEOUL + '/getStationByUid?' + qs({ serviceKey: key, arsId, resultType: 'json' })
const ggSearchUrl = (key, name) => GG_STATION + '/getBusStationListv2?' + qs({ serviceKey: key, keyword: name, format: 'json' })
const ggRoutesUrl = (key, stationId) => GG_STATION + '/getBusStationViaRouteListv2?' + qs({ serviceKey: key, stationId, format: 'json' })
const ggArrivalUrl = (key, stationId) => GG_ARRIVAL + '/getBusArrivalListv2?' + qs({ serviceKey: key, stationId, format: 'json' })

const SEOUL_HEADER = {
  0: null,
  1: '시스템 오류',
  2: '잘못된 요청',
  3: '정류소를 찾을 수 없어요',
  4: '결과가 없어요',
  6: '실시간 정보를 읽을 수 없어요',
  7: '결과가 없어요',
  8: '운행이 끝났어요'
}

function seoulBody (j) {
  const r = (j && (j.ServiceResult || j)) || {}
  const h = r.msgHeader || {}
  const code = Number(h.headerCd)
  const items = asArray(r.msgBody && r.msgBody.itemList)
  return { code, msg: h.headerMsg, items }
}

function ggBody (j, listKey) {
  const r = (j && (j.response || j)) || {}
  const h = r.msgHeader || {}
  const code = Number(h.resultCode)
  const items = asArray(r.msgBody && r.msgBody[listKey])
  return { code, msg: h.resultMessage, items }
}

/** 서울 정류장 검색 결과 → [{ provider:'seoul', id:arsId, name, no, lat, lon, region }] */
function parseSeoulStations (j) {
  const b = seoulBody(j)
  if (b.code && b.code !== 4 && b.code !== 7 && !b.items.length) throw new Error(SEOUL_HEADER[b.code] || String(b.msg || '서울 정류장 검색 실패'))
  return b.items.map(it => ({
    provider: 'seoul',
    id: String(it.arsId || ''),
    no: String(it.arsId || ''),
    name: String(it.stNm || ''),
    lat: Number(it.tmY),
    lon: Number(it.tmX),
    region: '서울'
  })).filter(s => s.id && s.id !== '0' && s.name)
}

/** 경기 정류장 검색 결과 */
function parseGgStations (j) {
  const b = ggBody(j, 'busStationList')
  if (b.code && b.code !== 4 && !b.items.length) throw new Error(String(b.msg || '경기 정류장 검색 실패'))
  return b.items.map(it => ({
    provider: 'gg',
    id: String(it.stationId || ''),
    no: it.mobileNo ? String(it.mobileNo).trim() : '',
    name: String(it.stationName || ''),
    lat: Number(it.y),
    lon: Number(it.x),
    region: String(it.regionName || '경기')
  })).filter(s => s.id && s.name)
}

/** 경기 정류장 경유 노선 (설정 화면 노선 고르기) */
function parseGgRoutes (j) {
  const b = ggBody(j, 'busRouteList')
  return b.items.map(it => ({ route: String(it.routeName == null ? '' : it.routeName), dest: String(it.routeDestName || '') })).filter(r => r.route)
}

/**
 * 서울 도착 메시지 → { sec, stopsAway, status }
 * 예: '2분후[2번째 전]', '3분12초후[1번째 전]', '곧 도착', '운행종료', '출발대기', '회차대기'
 */
function parseArrMsg (msg) {
  const s = String(msg || '').trim()
  if (!s) return { sec: null, stopsAway: null, status: 'none' }
  if (/운행\s*종료/.test(s)) return { sec: null, stopsAway: null, status: 'end' }
  if (/출발\s*대기|회차\s*대기|차고지/.test(s)) return { sec: null, stopsAway: null, status: 'wait' }
  if (/곧\s*도착/.test(s)) return { sec: 30, stopsAway: 0, status: 'run' }
  const m = /(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?\s*후/.exec(s)
  const st = /\[(\d+)\s*번째/.exec(s)
  if (m && (m[1] || m[2])) return { sec: Number(m[1] || 0) * 60 + Number(m[2] || 0), stopsAway: st ? Number(st[1]) : null, status: 'run' }
  return { sec: null, stopsAway: st ? Number(st[1]) : null, status: 'unknown' }
}

/**
 * 서울 정류장 도착 → [{ route, dest, buses:[{sec, stopsAway, last, full}], status, firstTm, lastTm, term }]
 */
function parseSeoulArrivals (j) {
  const b = seoulBody(j)
  if (b.code && !b.items.length) throw new Error(SEOUL_HEADER[b.code] || String(b.msg || '서울 버스 도착 정보 실패'))
  return b.items.map(it => {
    const buses = []
    let status = 'run'
    for (const n of [1, 2]) {
      const a = parseArrMsg(it['arrmsg' + n])
      if (n === 1 && a.status !== 'run' && a.status !== 'unknown') status = a.status
      let sec = a.sec
      if (sec == null && a.status !== 'end' && a.status !== 'wait' && Number(it['traTime' + n]) > 0) sec = Number(it['traTime' + n])
      if (sec != null) buses.push({ sec, stopsAway: a.stopsAway, last: String(it['isLast' + n]) === '1', full: String(it['isFullFlag' + n]) === '1' })
    }
    return {
      route: String(it.rtNm || it.busRouteAbrv || ''),
      dest: String(it.adirection || ''),
      buses,
      status: buses.length ? 'run' : status === 'run' ? 'none' : status,
      firstTm: hhmmOf(it.firstTm),
      lastTm: hhmmOf(it.lastTm),
      term: Number(it.term || it.Term) || null
    }
  }).filter(r => r.route)
}

/** 경기 정류장 도착 */
function parseGgArrivals (j) {
  const b = ggBody(j, 'busArrivalList')
  if (b.code && b.code !== 4 && !b.items.length) throw new Error(String(b.msg || '경기 버스 도착 정보 실패'))
  return b.items.map(it => {
    const buses = []
    for (const n of [1, 2]) {
      const p = it['predictTime' + n]
      if (p === '' || p == null || !Number.isFinite(Number(p))) continue
      const seats = Number(it['remainSeatCnt' + n])
      buses.push({ sec: Number(p) * 60, stopsAway: Number(it['locationNo' + n]) || null, last: false, seats: Number.isFinite(seats) && seats >= 0 ? seats : null })
    }
    const flag = String(it.flag || '')
    return {
      route: String(it.routeName == null ? '' : it.routeName),
      dest: String(it.routeDestName || ''),
      buses,
      status: buses.length ? 'run' : flag === 'STOP' ? 'end' : flag === 'WAIT' ? 'wait' : 'none'
    }
  }).filter(r => r.route)
}

function hhmmOf (v) {
  const s = String(v || '').replace(/\D/g, '')
  if (s.length < 4) return null
  return s.slice(0, 2) + ':' + s.slice(2, 4)
}

/** 설정한 노선만 (비어 있으면 전부) */
function routesFor (arrivals, stop) {
  const want = (stop.routes || []).map(normRoute)
  if (!want.length) return arrivals
  return arrivals.filter(a => want.includes(normRoute(a.route)))
}

module.exports = {
  seoulSearchUrl,
  seoulArrivalUrl,
  ggSearchUrl,
  ggRoutesUrl,
  ggArrivalUrl,
  parseSeoulStations,
  parseGgStations,
  parseGgRoutes,
  parseArrMsg,
  parseSeoulArrivals,
  parseGgArrivals,
  routesFor
}

  },
  "transit/common": function (module, exports, require) {
// 교통 모듈 공통 도구 (순수 모듈)

/** 응답에서 한 건이면 객체, 여러 건이면 배열, 없으면 빈 값으로 오는 목록을 항상 배열로 */
function asArray (v) {
  if (v == null || v === '') return []
  return Array.isArray(v) ? v : [v]
}

/** 이름 비교용: 공백·괄호 내용·점·'역' 꼬리 제거, 소문자 */
function normName (s) {
  return String(s || '')
    .replace(/\(.*?\)/g, '')
    .replace(/[\s.·,\-_/]/g, '')
    .replace(/역$/, '')
    .toLowerCase()
}

/** 두 이름이 같은 곳을 가리키는지 (한쪽이 다른 쪽을 포함, 2글자 이상) */
function sameName (a, b) {
  const x = normName(a)
  const y = normName(b)
  if (x.length < 2 || y.length < 2) return x === y && x.length > 0
  return x === y || x.includes(y) || y.includes(x)
}

/** 노선 번호 비교용: 영숫자·한글만 */
function normRoute (s) {
  return String(s == null ? '' : s).replace(/[^0-9A-Za-z가-힣]/g, '').toLowerCase()
}

/** 공공 API 인증키: 이미 URL 인코딩된 키(Encoding 키)는 그대로, 아니면 인코딩 */
function encodeKey (key) {
  const k = String(key || '').trim()
  return /%[0-9A-Fa-f]{2}/.test(k) ? k : encodeURIComponent(k)
}

function qs (params) {
  return Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => k + '=' + (k === 'serviceKey' ? encodeKey(v) : encodeURIComponent(String(v))))
    .join('&')
}

/** 두 좌표 사이 거리(m) */
function distanceM (a, b) {
  if (!a || !b) return null
  const R = 6371000
  const rad = d => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.sqrt(h)))
}

/**
 * 오류 문구에서 비밀 값(키)을 지운다. 화면·로그에 키가 새지 않도록 모든 오류 메시지는 이 함수를 거친다.
 * @param {string} text
 * @param {string[]} secrets 지울 값들(키 원문)
 */
function redact (text, secrets) {
  let s = String(text == null ? '' : text)
  for (const v of secrets || []) {
    if (!v || String(v).length < 6) continue
    const raw = String(v)
    for (const form of [raw, encodeURIComponent(raw), encodeKey(raw)]) s = s.split(form).join('••••')
  }
  s = s.replace(/(serviceKey=)[^&\s"'<]+/gi, '$1••••')
  s = s.replace(/(KakaoAK\s+)\S+/gi, '$1••••')
  s = s.replace(/(\/api\/subway\/)[^/]+/gi, '$1••••')
  return s
}

/** 공공데이터포털 게이트웨이 오류(XML/JSON)를 한국어 한 줄로 */
function publicApiError (text) {
  const s = String(text || '')
  const pick = re => { const m = re.exec(s); return m ? m[1].trim() : null }
  const reason = pick(/<returnReasonCode>\s*(\d+)\s*<\/returnReasonCode>/) || pick(/"returnReasonCode"\s*:\s*"?(\d+)/)
  const auth = pick(/<returnAuthMsg>([^<]+)<\/returnAuthMsg>/) || pick(/<errMsg>([^<]+)<\/errMsg>/)
  const map = {
    12: '서비스가 없거나 주소가 바뀌었어요',
    20: '이 API의 활용신청이 필요해요 (공공데이터포털에서 "활용신청")',
    22: '오늘 호출 한도를 넘었어요',
    30: '등록되지 않은 인증키예요 (승인 직후라면 1시간쯤 기다려 주세요)',
    31: '인증키 사용 기간이 끝났어요',
    32: '등록되지 않은 IP예요'
  }
  if (reason && map[Number(reason)]) return map[Number(reason)]
  if (/SERVICE_KEY_IS_NOT_REGISTERED/i.test(s)) return map[30]
  if (/SERVICE_ACCESS_DENIED/i.test(s)) return map[20]
  if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(s)) return map[22]
  if (auth) return auth
  return null
}

module.exports = { asArray, normName, sameName, normRoute, encodeKey, qs, distanceM, redact, publicApiError }

  },
  "transit/kakao": function (module, exports, require) {
// 카카오 로컬(장소 검색)·대중교통 경로 (순수 모듈)
// 문서: https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api
//
// 정책: 대중교통 경로 응답(소요시간 포함)은 화면에 보일 때만 메모리에서 쓰고 파일에 저장하지 않는다.
//       (카카오 답변: API가 준 소요시간 자체를 저장하는 것은 허용되지 않음 → docs/verification.md)

const { asArray, qs } = require('./common')

const BASE = 'https://dapi.kakao.com'

function authHeader (key) {
  return { Authorization: 'KakaoAK ' + String(key || '').trim() }
}

/** 키워드 장소 검색. near 가 있으면 그 근처(20km)를 우선 */
function searchUrl (query, near) {
  const p = { query, size: 15 }
  if (near) Object.assign(p, { x: near.lon, y: near.lat, radius: 20000, sort: 'accuracy' })
  return BASE + '/v2/local/search/keyword.json?' + qs(p)
}

function parseSearch (j) {
  return asArray(j && j.documents).map(d => ({
    id: String(d.id || ''),
    name: String(d.place_name || ''),
    address: String(d.road_address_name || d.address_name || ''),
    category: String(d.category_group_name || ''),
    lat: Number(d.y),
    lon: Number(d.x),
    distance: d.distance ? Number(d.distance) : null
  })).filter(p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon))
}

/** 대중교통 경로. 출발시각 지정 파라미터는 없다 (지금 기준) */
function routeUrl (from, to) {
  return BASE + '/v2/routing/publictraffic?' + qs({
    start_x: from.lon, start_y: from.lat, end_x: to.lon, end_y: to.lat,
    s_name: from.name || '출발', e_name: to.name || '도착'
  })
}

const STATUS_TEXT = {
  STARTNODES_NULL: '출발지 근처에 정류장·역이 없어요',
  ENDNODES_NULL: '도착지 근처에 정류장·역이 없어요',
  EQUAL_POINTS: '출발지와 도착지가 같아요',
  INVALID_REQUEST: '잘못된 요청이에요',
  NO_RESULTS: '대중교통 경로가 없어요'
}

/**
 * @returns {{ ok:boolean, error?:string, landingURL?:string, routes:Array }}
 *  route: { type, totalMin, transfers, fare, steps:[{type, min, sec, stops, vehicles, guidance}], legs, summary }
 */
function parseRoute (j) {
  if (!j || j.status !== 'OK') return { ok: false, error: STATUS_TEXT[j && j.status] || '경로를 받지 못했어요', routes: [] }
  const routes = asArray(j.routes).map(r => {
    const p = r.properties || {}
    const steps = asArray(r.steps).map(s => {
      const sp = s.properties || {}
      const sec = Number(sp.time) || 0
      return {
        type: String(sp.type || ''),
        sec,
        min: Math.round(sec / 60),
        distance: Number(sp.distance) || 0,
        stops: asArray(sp.stops).map(x => String(x.name || '')).filter(Boolean),
        vehicles: asArray(sp.vehicles).map(v => ({ name: String(v.name || ''), type: String(v.type || '') })).filter(v => v.name),
        guidance: String(sp.guidance || ''),
        // 구간 시작 좌표 (탑승 정류장 찾기에만 메모리에서 사용, 저장 안 함)
        start: startPoint(s.path)
      }
    })
    const legs = steps.filter(s => s.type === 'BUS' || s.type === 'SUBWAY')
    return {
      type: String(p.type || ''),
      totalSec: Number(p.totalTime) || 0,
      totalMin: Math.round((Number(p.totalTime) || 0) / 60),
      transfers: Number(p.transfers) || 0,
      fare: p.fare && Number.isFinite(Number(p.fare.value)) ? Number(p.fare.value) : null,
      steps,
      legs,
      summary: legs.map(legName).join(' → ') || '도보'
    }
  }).filter(r => r.totalSec > 0)
  return { ok: routes.length > 0, error: routes.length ? null : STATUS_TEXT.NO_RESULTS, landingURL: (j.properties && j.properties.landingURL) || null, routes }
}

/**
 * 응답 글자에서 경로 좌표 목록을 첫 점만 남기고 줄인다 (JSON.parse 전에).
 * "points":[[x,y],[x,y],...] → "points":[[x,y]]
 */
function slimRouteText (text) {
  return String(text).replace(/("points"\s*:\s*\[\s*\[[^\]]*\])(?:\s*,\s*\[[^\]]*\])*/g, '$1')
}

function startPoint (path) {
  const p = path && Array.isArray(path.points) && path.points[0]
  if (!p || !Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))) return null
  return { lon: Number(p[0]), lat: Number(p[1]) }
}

/** 구간 이름: 버스 "5530", 여러 노선이면 "5530·3", 지하철 "4호선" */
function legName (leg) {
  const names = leg.vehicles.map(v => v.name)
  if (leg.type === 'SUBWAY') return names[0] || '지하철'
  if (!names.length) return '버스'
  return names.slice(0, 2).join('·') + (names.length > 2 ? ' 외' : '')
}

module.exports = { slimRouteText, authHeader, searchUrl, parseSearch, routeUrl, parseRoute, legName, STATUS_TEXT }

  },
  "transit/quota": function (module, exports, require) {
// 하루 호출 횟수 관리 (순수 모듈). 무료 한도를 넘지 않도록 우리 쪽에서 먼저 멈춘다.
// 저장하는 것은 "오늘 몇 번 불렀는지" 숫자뿐이다 (응답 내용은 저장하지 않음).

// 공식 한도보다 낮게 잡는다 (docs/verification.md)
const LIMITS = {
  kakaoRoute: 800, // 카카오 대중교통 경로: 일 1,000건
  kakaoSearch: 3000, // 카카오 키워드 검색: 일 100,000건
  subway: 800, // 서울 실시간 지하철: 일 1,000건
  seoulBus: 800, // 서울 정류소정보조회(개발계정): 일 1,000건
  ggBus: 800, // 경기 버스도착·정류소(개발계정): 일 1,000건 기준으로 보수적으로
  holiday: 50 // 특일정보
}

const NAMES = {
  kakaoRoute: '카카오 경로',
  kakaoSearch: '카카오 장소 검색',
  subway: '서울 지하철 실시간',
  seoulBus: '서울 버스',
  ggBus: '경기 버스',
  holiday: '공휴일'
}

function fresh (q, dateKey) {
  return q && q.date === dateKey && q.counts ? q : { date: dateKey, counts: {} }
}

function canCall (q, api, dateKey) {
  return (fresh(q, dateKey).counts[api] || 0) < (LIMITS[api] || 500)
}

/** 새 객체를 돌려준다 */
function count (q, api, dateKey, n = 1) {
  const f = fresh(q, dateKey)
  return { date: dateKey, counts: { ...f.counts, [api]: (f.counts[api] || 0) + n } }
}

function usageText (q, dateKey) {
  const f = fresh(q, dateKey)
  const parts = Object.keys(LIMITS).filter(k => f.counts[k]).map(k => `${NAMES[k]} ${f.counts[k]}/${LIMITS[k]}`)
  return parts.length ? parts.join(' · ') : '오늘 호출 없음'
}

module.exports = { LIMITS, NAMES, canCall, count, usageText }

  },
  "transit/subway": function (module, exports, require) {
// 서울 열린데이터광장 실시간 지하철 도착정보 (순수 모듈)
// 문서: https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do
// - 서울시 밖 역 구간은 제공되지 않는다 (예: 광명, 서동탄, 춘천 등)
// - recptnDt(정보 생성 시각)와 지금의 차이만큼 열차가 더 왔다고 보정해야 한다

const { asArray, normRoute } = require('./common')

const LINES = {
  1001: '1호선', 1002: '2호선', 1003: '3호선', 1004: '4호선', 1005: '5호선', 1006: '6호선', 1007: '7호선', 1008: '8호선', 1009: '9호선',
  1061: '중앙선', 1063: '경의중앙선', 1065: '공항철도', 1067: '경춘선', 1075: '수인분당선', 1077: '신분당선',
  1081: '경강선', 1092: '우이신설선', 1093: '서해선', 1094: '신림선', 1032: 'GTX-A'
}

function lineName (subwayId) {
  return LINES[Number(subwayId)] || (subwayId ? subwayId + '호선' : '지하철')
}

/** 역 이름 정리: 끝의 '역' 제거 (서울역은 '서울'), 괄호 제거 */
function stationQueryName (name) {
  let s = String(name || '').replace(/\(.*?\)/g, '').trim()
  s = s.replace(/\s+/g, '')
  if (s.length > 1 && s.endsWith('역')) s = s.slice(0, -1)
  return s
}

function arrivalUrl (key, station) {
  return 'http://swopenAPI.seoul.go.kr/api/subway/' + encodeURIComponent(String(key || '').trim()) +
    '/json/realtimeStationArrival/0/30/' + encodeURIComponent(stationQueryName(station))
}

/** '2026-12-15 08:01:02' 또는 '2026-12-15 08:01:02.0' (한국 시각) → ms */
function parseKstDateTime (s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s || ''))
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6])
}

/**
 * 한 열차의 남은 시간(초)과 정보 종류.
 * barvlDt(초)가 있으면 실시간, 없으면 도착 메시지·상태 코드로 추정.
 */
function etaOf (it, nowMs) {
  const recMs = parseKstDateTime(it.recptnDt)
  const lag = recMs ? Math.max(0, Math.round((nowMs - recMs) / 1000)) : 0
  const code = String(it.arvlCd || '')
  const msg = String(it.arvlMsg2 || '')
  const b = Number(it.barvlDt)
  if (code === '2') return { sec: null, kind: 'gone', lag } // 당역 출발 → 이미 떠남
  if (code === '0' || code === '1') return { sec: 0, kind: 'realtime', lag }
  if (Number.isFinite(b) && b > 0) return { sec: Math.max(0, b - lag), kind: 'realtime', lag }
  const mm = /(\d+)\s*분\s*(?:(\d+)\s*초)?\s*후/.exec(msg)
  if (mm) return { sec: Math.max(0, Number(mm[1]) * 60 + Number(mm[2] || 0) - lag), kind: 'realtime', lag }
  const ss = /(\d+)\s*초\s*후/.exec(msg)
  if (ss) return { sec: Math.max(0, Number(ss[1]) - lag), kind: 'realtime', lag }
  // 전역 상태: 3 전역출발, 4 전역진입, 5 전역도착 → 대략 1.5~2.5분
  const near = { 3: 90, 4: 150, 5: 120 }[code]
  if (near != null) return { sec: Math.max(0, near - lag), kind: 'estimated', lag }
  const st = /\[(\d+)\]\s*번째\s*전역/.exec(msg)
  if (st) return { sec: Math.max(0, Number(st[1]) * 120 + 60 - lag), kind: 'estimated', lag }
  return { sec: null, kind: 'unknown', lag }
}

/**
 * @returns {{ ok:boolean, error?:string, notCovered?:boolean, trains:Array }}
 *  train: { subwayId, line, updn, heading, dest, sec, kind, msg, last, express, recMs }
 */
function parseArrivals (j, nowMs) {
  const err = (j && (j.errorMessage || j)) || {}
  const list = asArray(j && j.realtimeArrivalList)
  if (!list.length) {
    const code = String(err.code || '')
    if (code === 'INFO-200') return { ok: false, notCovered: true, error: '이 역은 실시간 정보가 없어요 (서울시 밖 역이거나 이름이 달라요)', trains: [] }
    if (code === 'INFO-100') return { ok: false, error: '인증키가 올바르지 않아요', trains: [] }
    if (/ERROR-33[67]|트래픽/.test(code + (err.message || ''))) return { ok: false, error: '오늘 호출 한도를 넘었어요', trains: [] }
    return { ok: false, error: err.message ? String(err.message).slice(0, 60) : '도착 정보를 받지 못했어요', trains: [] }
  }
  const trains = list.map(it => {
    const e = etaOf(it, nowMs)
    return {
      subwayId: String(it.subwayId || ''),
      line: lineName(it.subwayId),
      updn: String(it.updnLine || ''),
      heading: String(it.trainLineNm || ''),
      dest: String(it.bstatnNm || ''),
      sec: e.sec,
      kind: e.kind,
      msg: String(it.arvlMsg2 || ''),
      last: String(it.lstcarAt || '') === '1',
      express: /급행|특급/.test(String(it.btrainSttus || '')),
      recMs: parseKstDateTime(it.recptnDt)
    }
  }).filter(t => t.kind !== 'gone')
  trains.sort((a, b) => (a.sec == null ? 1e9 : a.sec) - (b.sec == null ? 1e9 : b.sec))
  return { ok: true, trains }
}

/** 이 역에서 고를 수 있는 노선·방향 목록 (설정 화면용) */
function directionsOf (trains) {
  const map = new Map()
  for (const t of trains) {
    const k = t.subwayId + '|' + t.updn
    if (!map.has(k)) {
      const toward = (/-\s*(.+?)방면/.exec(t.heading) || [])[1]
      map.set(k, { subwayId: t.subwayId, line: t.line, updn: t.updn, label: `${t.line} ${t.updn}${toward ? ' · ' + toward + ' 방면' : t.dest ? ' · ' + t.dest + '행' : ''}` })
    }
  }
  return [...map.values()]
}

/** 설정한 노선·방향의 열차만, 가까운 순 */
function trainsFor (trains, stop) {
  return trains.filter(t => (!stop.subwayId || normRoute(t.subwayId) === normRoute(stop.subwayId)) && (!stop.updn || t.updn === stop.updn))
}

module.exports = { LINES, lineName, stationQueryName, arrivalUrl, parseKstDateTime, etaOf, parseArrivals, directionsOf, trainsFor }

  },
  "trip": function (module, exports, require) {
// 일정 경로: 미리 알림·캘린더 읽기, 다음 일정 출발 계산, 출발 알림 예약 (Scriptable 전역 사용)
// 앱(다음 일정 카드)·위젯(출발 90분 전부터)이 같이 쓴다. 판단 규칙은 agenda.js (순수 함수).

const A = require('./agenda')
const F = require('./fetch')
const R = require('./route')
const Sec = require('./secrets')
const { kakaoRouteURL } = require('./placeLink')
const { seoulDateKey } = require('./time')

const PLACE_LABEL = { home: '집', work: '회사' }

/**
 * 미리 알림(시각 있는 미완료)·캘린더 일정(종일 제외)을 30분 전 ~ 7일 뒤까지 읽는다.
 * 처음 읽을 때 iOS 가 접근 허용을 묻는다. 한쪽이 안 되면 그쪽 오류만 남기고 나머지는 쓴다.
 * @returns {Promise<{ items, errors:{rem?, cal?} }>}
 */
async function readAgenda (timeoutS = 8) {
  const now = Date.now()
  const from = new Date(now - 30 * 60000)
  const to = new Date(now + 7 * 86400000)
  const out = { items: [], errors: {} }
  const one = async (name, fn, map) => {
    try {
      if (typeof fn !== 'function') throw new Error('이 실행에서는 쓸 수 없음')
      const list = await F.withTimeout(fn(), timeoutS, '시간 초과')
      out.items.push(...(list || []).map(map).filter(Boolean))
    } catch (e) { out.errors[name] = Sec.safeMessage(e) }
  }
  await Promise.all([
    one('rem', typeof Reminder !== 'undefined' && (() => Reminder.incompleteDueBetween(from, to)), A.fromReminder),
    one('cal', typeof CalendarEvent !== 'undefined' && (() => CalendarEvent.between(from, to)), A.fromEvent)
  ])
  out.items = A.candidates(out.items, now)
  return out
}

/** 경로 등록한 일정 (정리해서) */
function loadPlans (store) {
  return A.cleanPlans(store.loadPlans ? store.loadPlans() : null, Date.now())
}

/** 다시 읽은 일정으로 맞추기. 지워졌거나 완료된 일정의 예약 알림은 지운다 */
async function syncPlans (store, plans, agenda) {
  if (!agenda) return
  let changed = A.sync(plans, agenda.items, ['rem', 'cal'].filter(k => !agenda.errors[k]))
  for (const p of Object.values(plans.items)) {
    if (p.gone && p.alerts) {
      await removeAlerts(p.key)
      delete p.alerts
      changed = true
    }
  }
  if (changed) store.savePlans(plans)
}

/** 이 일정의 예약 알림 지우기 */
async function removeAlerts (key) {
  try { await Notification.removePending(A.ALERT_KINDS.map(k => A.alertId(key, k))) } catch (e) { /* 없음 */ }
}

/**
 * 다음 등록 일정의 출발 계획. withinMin 안의 일정이면 카카오 추천 경로(지금 조회 기준 소요시간)로 권장 출발을 계산한다.
 * 경로 응답은 이번 실행의 화면·알림에만 쓰고 저장하지 않는다.
 * @param {object} p
 * @param {object|null} p.agenda readAgenda 결과 (없으면 저장된 제목·시각)
 * @param {number} p.withinMin 이 시간 안의 일정만 경로 계산 (앱 24시간, 위젯 4시간)
 * @returns {Promise<object|null>} { key, title, when, at, dest, margin, fetchedAt, later?, error?, from, totalMin, departAt, legs, kakaoURL }
 */
async function nextTrip ({ store, settings, agenda = null, withinMin = A.ROUTE_WITHIN_H * 60, timeoutS = 10 }) {
  const plans = loadPlans(store)
  if (!Object.keys(plans.items).length) return null
  await syncPlans(store, plans, agenda)
  const now = Date.now()
  const p = A.next(plans, now)
  if (!p) return null
  const out = { key: p.key, title: p.title, when: A.whenText(p.at, now), at: p.at, dest: p.dest.name, margin: p.margin, fetchedAt: now }
  if (p.at - now > withinMin * 60000) { out.later = true; return out }
  if (!Sec.has('kakao')) { out.error = '카카오 키를 먼저 넣어 주세요'; return out }
  const plan = await F.planFor({ store, settings, dateKey: seoulDateKey(new Date(p.at)) }).catch(() => null)
  const wantHere = p.origin === 'here' || (p.origin === 'auto' && p.at - now <= 120 * 60000)
  const here = wantHere ? await F.currentLocation(Math.min(6, timeoutS)).catch(() => null) : null
  const o = A.resolveOrigin(p, now, plan, !!here)
  const round = v => Math.round(v * 1e4) / 1e4
  const from = o === 'here' ? { lat: round(here.lat), lon: round(here.lon), name: '지금 위치' } : settings.places[o] ? { ...settings.places[o], name: PLACE_LABEL[o] } : null
  out.from = A.ORIGIN_LABEL[o] + (p.origin === 'auto' ? ' (자동)' : '')
  if (!from) { out.error = `${PLACE_LABEL[o]} 위치를 먼저 지정해 주세요`; return out }
  const r = await F.tripRoute({ store, from, to: p.dest, timeoutS })
  if (!r.ok) { out.error = r.error; return out }
  out.totalMin = r.route.totalMin
  out.departAt = A.departAt(p.at, r.route.totalMin, p.margin)
  out.legs = R.timeline(r.route, [], Math.max(out.departAt, now)).legs
  out.kakaoURL = kakaoRouteURL(from, p.dest) || r.landingURL
  await scheduleAlerts(store, plans, p, out)
  return out
}

/**
 * 출발 15분 전·출발 시각 알림 예약 (같은 식별자 → 다시 계산하면 바뀐 시각으로 덮어씀, 이미 울린 건 다시 안 보냄)
 */
async function scheduleAlerts (store, plans, p, trip) {
  try {
    const now = Date.now()
    const r = A.alertsToSchedule(p, trip.departAt, now)
    const base = URLScheme.forRunningScript()
    for (const a of r.schedule) {
      const n = new Notification()
      const t = A.alertText(trip, a.kind)
      n.identifier = A.alertId(p.key, a.kind)
      n.threadIdentifier = 'mydaily.trip'
      n.title = t.title
      n.body = t.body
      n.openURL = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'section=trip'
      n.setTriggerDate(new Date(a.at))
      await n.schedule()
    }
    if (r.changed) store.savePlans(plans)
  } catch (e) { /* 알림 실패는 화면에 영향 없음 */ }
}

module.exports = { readAgenda, loadPlans, nextTrip, removeAlerts }

  },
  "ui/app": function (module, exports, require) {
// 앱 화면 (Scriptable 앱에서 My Daily 를 눌렀을 때) — 날씨·경로 비교·내 경로 지정·설정
// Scriptable 전역 사용: UITable, Alert, Safari, Location, Pasteboard

const K = require('./kit')
const Sec = require('../secrets')
const F = require('../fetch')
const R = require('../route')
const W = require('../weather')
const { kakaoRouteURL } = require('../placeLink')
const { updateStatusText } = require('../status')
const { formatTime, seoulDateKey, seoulMinutesOfDay, addDays, parseHHMM } = require('../time')
const D = require('../workday')
const C = require('../commute')
const A = require('../agenda')

const DOCS = 'https://github.com/0osbo0y0o30/O0Oo0mydailyOoO0/blob/main/docs/'
const PLACE_LABEL = { home: '집', work: '회사' }
const KEY_ORDER = ['kakao', 'seoulSubway', 'dataGoKr']

const hm = ms => formatTime(new Date(ms))
// 메뉴·확인창: 카드 화면에서는 화면 안 시트(env.ui), 목록 화면에서는 iOS 알림창(K)
const U = env => env.ui || K
const routeTitle = r => `${r.summary} · ${r.totalMin}분 · 환승 ${r.transfers}회`

// ── 장소 ──

async function savePlacePoint (env, which, p) {
  const label = PLACE_LABEL[which]
  const lat = Math.round(p.lat * 1e5) / 1e5
  const lon = Math.round(p.lon * 1e5) / 1e5
  const where = await F.describePoint(lat, lon)
  for (;;) {
    const i = await U(env).choose(label + ' 위치 확인', ['이 위치로 저장', '지도에서 확인하기'],
      (p.name ? p.name + '\n' : '') + (where || '주소 확인 불가') + '\n(좌표는 이 아이폰에만 저장돼요)')
    if (i < 0) return false
    if (i === 1) { Safari.open('https://map.kakao.com/link/map/' + encodeURIComponent(p.name || label) + ',' + lat + ',' + lon); continue }
    break
  }
  const name = await U(env).ask(label + ' 이름', '화면에 보일 짧은 이름', p.name || label)
  if (name == null) return false
  const s = env.settings()
  s.places[which] = { name: name.trim().slice(0, 30) || label, lat, lon }
  env.saveSettings(s)
  return true
}

async function savePlaceFromText (env, which, text) {
  const p = await F.resolvePlaceText(text)
  if (!p) {
    await U(env).notice('좌표를 찾지 못했어요',
      '이 링크에는 위치 좌표가 없어요.\n\nApple 지도에서 장소 → 공유 → "복사"로 받은 링크가 가장 잘 돼요. 카카오 키를 넣었다면 "이름으로 검색"을 써 보세요.')
    return false
  }
  return savePlacePoint(env, which, p)
}

async function editPlace (env, which) {
  const label = PLACE_LABEL[which]
  const s = env.settings()
  const cur = s.places[which]
  const opts = ['지도 앱 링크 붙여넣기', '지금 있는 곳으로 지정']
  if (Sec.has('kakao')) opts.push('이름으로 검색 (카카오)')
  if (cur) opts.push('지우기')
  const i = await U(env).choose(label + ' 위치', opts, '지도 앱에 저장해 둔 ' + label + ' → 공유 → 복사 한 뒤 "링크 붙여넣기"를 고르세요.')
  if (i < 0) return
  const op = opts[i]
  if (op === '지도 앱 링크 붙여넣기') {
    let clip = ''
    try { clip = Pasteboard.pasteString() || '' } catch (e) { /* 클립보드 없음 */ }
    const text = await U(env).ask(label + ' 링크', '복사한 지도 링크를 붙여넣으세요 (좌표 "37.5, 127.0" 도 돼요)', /https?:|\d+\.\d+/.test(clip) ? clip : '', '링크 또는 좌표')
    if (text) await savePlaceFromText(env, which, text)
  } else if (op === '지금 있는 곳으로 지정') {
    let loc
    try {
      Location.setAccuracyToBest()
      loc = await Location.current()
    } catch (e) {
      await U(env).notice('위치를 가져오지 못했어요', '설정 앱 → 개인정보 보호 및 보안 → 위치 서비스 → Scriptable 에서 위치 접근을 허용해 주세요.')
      return
    }
    await savePlacePoint(env, which, { lat: loc.latitude, lon: loc.longitude })
  } else if (op === '이름으로 검색 (카카오)') {
    const q = await U(env).ask(label + ' 검색', '장소·건물·주소 이름', '', '검색어')
    if (!q || !q.trim()) return
    const near = which === 'work' ? s.places.home : s.places.work
    let list
    try { list = await F.searchPlaces(env.store, q.trim(), near) } catch (e) { await U(env).notice('검색 실패', Sec.safeMessage(e)); return }
    if (!list.length) { await U(env).notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return }
    const j = await U(env).choose(label + ' 고르기', list.map(p => `${p.name} · ${p.address}`))
    if (j >= 0) await savePlacePoint(env, which, list[j])
  } else if (await U(env).confirm(label + ' 위치 지우기', '저장된 위치를 지울까요?', '지우기', true)) {
    s.places[which] = null
    env.saveSettings(s)
  }
}

// ── 키 ──

async function keyMenu (env, name) {
  const info = Sec.KEYS[name]
  const has = Sec.has(name)
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('키 받는 방법 (안내 문서)')
  const i = await U(env).choose(info.label, opts, (has ? '저장됨 (값은 보여 주지 않아요)' : '아직 없어요') + '\n쓰는 곳: ' + info.use)
  if (i < 0) return
  const op = opts[i]
  if (op === '키 넣기' || op === '키 바꾸기') {
    const v = await U(env).askSecret(info.label, '복사한 키를 붙여넣어 주세요. 이 아이폰의 Keychain 에만 저장돼요.')
    if (v == null) return
    try {
      const warn = Sec.set(name, v)
      await U(env).notice('저장했어요', (warn ? warn + '\n\n' : '') + '"연결 테스트"로 확인해 보세요.')
    } catch (e) {
      await U(env).notice('저장하지 못했어요', Sec.safeMessage(e))
    }
  } else if (op === '연결 테스트') {
    const r = await F.testKey(env.store, name)
    const fail = r.filter(x => !x.ok).length
    await U(env).notice(fail ? `${fail}개 실패` : '모두 성공', r.map(x => `${x.ok ? '성공' : '실패'} · ${x.label}: ${x.message}`).join('\n') + (fail ? '\n\n방금 신청했다면 1시간쯤 뒤 다시 해 보세요.' : ''))
  } else if (op === '키 삭제') {
    if (await U(env).confirm('키 삭제', info.label, '삭제', true)) Sec.remove(name)
  } else {
    Safari.open(DOCS + 'setup-02-api-keys.md')
  }
}

// ── 경로 ──


/**
 * 버스 구간에서 탈 버스 고르기 (여러 개). 고른 버스 중 먼저 (목적지에) 도착하는 차로 계산한다.
 * 후보: 지금 고른 것 + 카카오 경로에 나온 같은 정류장 버스 + 정류장을 지나는 모든 노선
 * @returns {Promise<string[]|null>} 취소하면 null
 */
async function pickBuses (env, from, stops, current, kakaoNames) {
  let stopNames = []
  let err = null
  const stop = stops[0]
  if (stop) { try { stopNames = await F.stopRouteNames(env.store, stops) } catch (e) { err = Sec.safeMessage(e) } }
  const all = []
  for (const n of [...current, ...kakaoNames, ...stopNames]) if (n && !all.includes(n)) all.push(n)
  const sel = new Set(current)
  // 직접 넣은 버스: 카카오 경로에도, 정류장 노선 목록에도 없는 것 → 해제하면 목록에서도 지운다
  const manual = n => stopNames.length > 0 && !kakaoNames.includes(n) && !stopNames.includes(n)
  const where = stops.map(s => s.name + (s.no ? ` (${s.no})` : '')).join(', ')
  for (;;) {
    const opts = [`완료 (${sel.size}개 선택)`, ...all.map(n => `${sel.has(n) ? '● ' : '○ '}${n}${kakaoNames.includes(n) ? ' · 카카오 경로' : ''}${manual(n) ? ' · 직접 입력 (누르면 지우기)' : stopNames.length && !stopNames.includes(n) ? ' · 이 번호 도착정보 없음' : ''}`), '+ 목록에 없는 버스 직접 입력']
    const msg = `${from} 에서 탈 버스를 모두 고르세요. 누를 때마다 넣고 빼요. 다 고르면 맨 위 "완료".\n고른 버스 중 먼저 도착하는 차로 계산해요.` +
      (stop ? `\n조회 정류장: ${where}\n타는 버스가 목록에 없으면 정류장 번호가 다를 수 있어요 → "정류장 바꾸기"나 "같은 정류장 묶기"` : '\n(정류장을 찾지 못해 카카오 경로의 버스만 보여요)') + (err ? `\n(정류장 노선 목록 조회 실패: ${err})` : '')
    const i = await U(env).choose('탈 버스 고르기', opts, msg)
    if (i < 0) return null
    if (i === opts.length - 1) {
      const t = await U(env).ask('버스 번호 입력', '예: 마을버스 이름이나 번호', '', '버스 번호')
      const n = t && t.trim().slice(0, 20)
      if (n && !all.includes(n)) all.push(n)
      if (n) sel.add(n)
      continue
    }
    if (i === 0) {
      if (sel.size) return all.filter(n => sel.has(n))
      await U(env).notice('하나 이상 골라 주세요')
      continue
    }
    const n = all[i - 1]
    if (sel.has(n)) {
      sel.delete(n)
      if (manual(n)) all.splice(all.indexOf(n), 1)
    } else sel.add(n)
  }
}

const WIDGET_HINT = '\n\n위젯은 다음 갱신 때 바뀌어요. 바로 보려면 위젯 오른쪽 아래 ⟳ 를 누르세요.'

/**
 * 내 경로 버스 구간 메뉴. 지금 설정을 보여 주고, 바꾸기·빼기·풀기를 각각 따로 고를 수 있게 한다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function busLegMenu (env, state, i) {
  const route = env.settings().routes[state.dir]
  const leg = route && route.legs[i]
  if (!leg || leg.type !== 'BUS') return false
  const extra = leg.extraStops || []
  const no = s => s.no ? ` (${s.no})` : ''
  const ui = U(env)
  const opts = []
  const acts = []
  const add = (label, fn) => { opts.push(label); acts.push(fn) }
  const save = fn => { const n = env.settings(); n.routes[state.dir] = fn(n.routes[state.dir]); env.saveSettings(n) }

  add(`탈 버스 고르기 (지금 ${leg.names.join('·') || '없음'})`, async () => {
    const kakao = R.busCandidates(state.result && state.result.all, leg.from, leg.to)
    const names = await pickBuses(env, leg.from, R.legStops(leg), leg.names, kakao)
    if (!names) return false
    save(p => R.setLegNames(p, i, names))
    await ui.notice('저장했어요', `탈 버스: ${names.join(', ')}` + WIDGET_HINT)
    return true
  })
  // 버스가 둘 이상이면 하나씩 바로 빼기 (직접 넣은 버스 포함)
  if (leg.names.length > 1) {
    for (const n of leg.names) {
      add(`버스 빼기: ${n}`, async () => {
        save(p => R.setLegNames(p, i, leg.names.filter(x => x !== n)))
        await ui.notice('뺐어요', `${n} 을(를) 뺐어요. 남은 버스: ${leg.names.filter(x => x !== n).join(', ')}` + WIDGET_HINT)
        return true
      })
    }
  }
  add('정류장 바꾸기 (번호로 고르기)', async () => {
    let r
    try { r = await F.searchBusStops(env.store, leg.from.replace(/\.\S*$/, ''), null, 40) } catch (e) { await ui.notice('찾지 못했어요', Sec.safeMessage(e)); return false }
    const list = r.stops.filter(s => !leg.stop || !(s.provider === leg.stop.provider && s.id === leg.stop.id)).sort((a, b) => String(a.no).localeCompare(String(b.no)))
    if (!list.length) { await ui.notice('다른 정류장이 없어요', r.stops.length ? '같은 이름의 다른 번호가 없어요.' : (r.errors.join(', ') || '검색 결과 없음')); return false }
    const j = await ui.choose('정류장 고르기', list.map(s => `${s.name}${no(s)} · ${s.region}`),
      `지금: ${leg.stop ? leg.stop.name + no(leg.stop) : '없음'}\n카카오맵 경로에 나온 정류장 번호(예: 정류장 이름 옆 다섯 자리)와 같은 것을 고르세요.` + (extra.length ? '\n바꾸면 묶은 정류장은 풀려요.' : ''))
    if (j < 0) return false
    const s = list[j]
    save(p => { const c = JSON.parse(JSON.stringify(p)); c.legs[i].stop = { provider: s.provider, id: s.id, name: s.name, no: s.no }; c.legs[i].extraStops = []; return R.cleanPinned(c) })
    await ui.notice('바꿨어요', `${s.name}${no(s)} 의 도착정보로 조회해요. 탈 버스가 맞는지 "탈 버스 고르기"에서 확인하세요.` + WIDGET_HINT)
    return true
  })
  if (leg.stop && extra.length < 2) {
    add('같은 정류장 묶기 (번호가 나뉜 곳)', async () => {
      let r
      try { r = await F.sameStopCandidates(env.store, leg.stop) } catch (e) { await ui.notice('찾지 못했어요', Sec.safeMessage(e)); return false }
      const cand = r.list.filter(s => !extra.some(x => x.provider === s.provider && x.id === s.id))
      if (!cand.length) {
        await ui.notice('묶을 정류장이 없어요', `"${leg.stop.name}" 과 이름이 같은 다른 번호가 80m 안에 없어요.` + (r.errors.length ? `\n(${r.errors.join(', ')})` : ''))
        return false
      }
      const routesText = s => !s.routes ? '노선 조회 실패' : s.routes.slice(0, 4).map(x => x.route + (x.dest ? `→${x.dest}` : '')).join(', ') + (s.routes.length > 4 ? ` 외 ${s.routes.length - 4}` : '')
      const j = await ui.choose('같은 정류장 고르기', cand.map(s => `${s.name}${no(s)}${s.distance != null ? ' · ' + Math.round(s.distance) + 'm' : ''} — ${routesText(s)}`),
        `지금 정류장: ${leg.stop.name}${no(leg.stop)}\n길 건너편도 같은 이름이라 섞여 나와요. 노선 방향(→)이 지금 정류장과 같은지, 카카오맵의 정류장 번호와 같은지 확인하고 고르세요.`)
      if (j < 0) return false
      const s = cand[j]
      save(p => R.setLegStops(p, i, [...extra, { provider: s.provider, id: s.id, name: s.name, no: s.no }]))
      await ui.notice('묶었어요', `${leg.stop.name}${no(leg.stop)} 과 ${s.name}${no(s)} 의 도착정보를 합쳐서 먼저 도착하는 차로 계산해요. 이 정류장에만 서는 버스는 "탈 버스 고르기"에서 추가하세요.` + WIDGET_HINT)
      return true
    })
  }
  // 묶은 정류장은 하나씩 풀기
  for (const x of extra) {
    add(`묶음 풀기: ${x.name}${no(x)}`, async () => {
      save(p => R.setLegStops(p, i, extra.filter(y => !(y.provider === x.provider && y.id === x.id))))
      await ui.notice('풀었어요', `이제 ${R.legStops({ stop: leg.stop, extraStops: extra.filter(y => y !== x) }).map(s => s.name + no(s)).join(', ')} 만 조회해요.` + WIDGET_HINT)
      return true
    })
  }
  const msg = leg.stop
    ? `조회하는 정류장: ${R.legStops(leg).map(s => s.name + no(s)).join(', ')}\n탈 버스: ${leg.names.join(', ') || '없음'}`
    : '정류장을 찾지 못한 구간이에요. "정류장 바꾸기"로 골라 주세요.'
  const k = await ui.choose(`버스 · ${leg.from}`, opts, msg)
  if (k < 0) return false
  return acts[k]()
}

/** 카카오 경로 하나를 이 방향의 "내 경로"로 저장 */
async function pin (env, dir, route, allRoutes) {
  if (!Sec.has('dataGoKr') && route.legs.some(l => l.type === 'BUS')) {
    if (!await U(env).confirm('버스 실시간 없이 저장할까요?', '공공데이터포털 키가 없어 버스 정류장을 찾을 수 없어요. 키를 넣은 뒤 다시 지정하면 버스 실시간이 나와요.', '그래도 저장')) return false
  }
  const { pinned, unresolved } = await F.pinRoute(env.store, route)
  if (!pinned) { await U(env).notice('저장하지 못했어요'); return false }
  // 자동으로 못 찾은 버스 정류장은 직접 고르기
  for (const i of unresolved) {
    const leg = route.legs[i]
    let r
    try { r = await F.searchBusStops(env.store, leg.stops[0].replace(/\.\S*$/, ''), leg.start) } catch (e) { r = { stops: [], errors: [Sec.safeMessage(e)] } }
    if (!r.stops.length) continue
    const opts = r.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.region}${s.distance != null ? ' · ' + Math.round(s.distance) + 'm' : ''}`)
    const j = await U(env).choose(`"${leg.stops[0]}" 정류장 고르기`, opts, `버스 ${leg.vehicles.map(v => v.name).join('·')} 타는 정류장을 골라 주세요. 길 건너편은 번호가 달라요.`)
    if (j >= 0) { const s = r.stops[j]; pinned.legs[i].stop = { provider: s.provider, id: s.id, name: s.name, no: s.no } }
  }
  // 버스 구간마다 탈 버스 고르기 (같은 정류장에서 여러 버스를 탈 수 있을 때)
  let saved = R.cleanPinned(pinned)
  for (let i = 0; saved && i < saved.legs.length; i++) {
    const leg = saved.legs[i]
    if (leg.type !== 'BUS') continue
    const kakao = R.busCandidates(allRoutes || [route], leg.from, leg.to)
    if (!leg.stop && kakao.length <= leg.names.length) continue
    const names = await pickBuses(env, leg.from, R.legStops(leg), leg.names, kakao)
    if (names) saved = R.setLegNames(saved, i, names)
  }
  const s = env.settings()
  s.routes[dir] = saved
  env.saveSettings(s)
  const miss = pinned.legs.filter(l => l.type === 'BUS' && !l.stop).length
  await U(env).notice(`${R.DIR_LABEL[dir]} 내 경로로 저장했어요`, (saved ? saved.summary : pinned.summary) + (miss ? `\n\n버스 정류장 ${miss}곳을 못 찾아 그 구간은 "추정"으로 나와요.` : ''))
  return true
}

async function choiceMenu (env, state, ch) {
  const isMine = ch.labels.includes('내 경로')
  const opts = []
  if (!isMine) opts.push('이 경로를 내 경로로 지정')
  const ends = F.endsFor(env.settings(), state.dir)
  const kakao = kakaoRouteURL(ends.from, ends.to) || (state.result && state.result.landingURL)
  if (kakao) opts.push('카카오맵에서 열기')
  if (!opts.length) return false
  const i = await U(env).choose(ch.labels.join(' · '), opts, routeTitle(ch.route))
  if (i < 0) return false
  if (opts[i] === '카카오맵에서 열기') { Safari.open(kakao); return false }
  return pin(env, state.dir, ch.route, state.result && state.result.all)
}

/** "내 경로" 줄: 다른 경로로 바꾸기 / 해제. 바뀌면 true */
async function mineMenu (env, state) {
  const ui = U(env)
  const pinned = env.settings().routes[state.dir]
  if (!pinned) { await ui.notice('내 경로가 없어요', '위 경로 카드를 누르거나 "전체 경로에서 고르기"로 지정하세요.'); return false }
  const i = await ui.choose(`${R.DIR_LABEL[state.dir]} 내 경로`, ['전체 경로에서 다시 고르기', '내 경로 해제'], pinned.summary + '\n버스·정류장만 바꾸려면 아래 "버스 · 정류장" 줄을 누르세요.')
  if (i < 0) return false
  if (i === 0) return pickFromAll(env, state)
  if (!await ui.confirm('내 경로 해제', pinned.summary, '해제', true)) return false
  const n = env.settings(); n.routes[state.dir] = null; env.saveSettings(n)
  return true
}

async function pickFromAll (env, state) {
  const all = (state.result && state.result.all) || []
  if (!all.length) { await U(env).notice('먼저 경로를 조회해 주세요'); return false }
  const i = await U(env).choose(`${R.DIR_LABEL[state.dir]} 경로 ${all.length}개`, all.map(routeTitle), '내가 실제로 타는 환승 경로를 고르세요. 버스 번호가 여러 개인 구간은 그중 아무거나 타는 것으로 봐요.')
  if (i < 0) return false
  return pin(env, state.dir, all[i], all)
}

const KIND_TONE = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

/** 경로 하나의 머리 줄: 큰 글자 "11:27 출발 → 12:35 도착", 아래 "내 경로 · 최단 · 5530 → 2호선 · 52분", 오른쪽 남은 시간 */
function planRow (table, ch, nowMs, onSelect) {
  const p = ch.plan
  const meta = `${ch.labels.join(' · ')} · ${ch.route.summary}`
  if (!p) {
    return K.cells(table, [{ text: `${hm(nowMs + ch.route.totalSec * 1000)} 도착`, size: 19, weight: 'bold', sub: `${meta} · 카카오 예상 ${ch.route.totalMin}분`, w: 100 }], { height: 64, onSelect, bg: 'card' })
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  const left = Math.round((p.leaveBy - nowMs) / 60000)
  const go = p.firstRealtime ? (left >= 1 ? `${hm(p.leaveBy)} 출발` : '지금 출발') : '지금 출발'
  const right = p.firstRealtime && left >= 1
    ? { text: `${left}분 후`, sub: '출발까지', tone: left < 5 ? 'danger' : 'accent' }
    : { text: est ? '추정' : '지금', sub: est ? '카카오 소요시간' : '출발', tone: est ? 'caution' : 'danger' }
  return K.cells(table, [
    { text: `${go} → ${hm(p.arriveAt)} 도착`, size: 19, weight: 'bold', sub: `${meta} · ${p.minutes}분${est ? ' · 일부 추정' : ''}`, w: 76 },
    { ...right, size: 17, weight: 'bold', right: true, w: 24 }
  ], { height: 66, onSelect, bg: 'card' })
}

/** 구간 한 줄: 노선(노선색 글자) · 탑승 정류장 · 시각 · 실시간/추정 */
function legRow (table, l) {
  const st = R.lineStyle(l)
  const kind = R.kindLabel(l)
  const name = l.type === 'SUBWAY' ? l.name : '버스 ' + l.name
  K.cells(table, [
    { text: '▍' + name, size: 14, weight: 'bold', tone: st.color, w: 30 },
    { text: l.from, size: 14, sub: l.alt ? R.altText(l.alt) : l.missing ? `${l.missing.join('·')} 도착정보 없음` : l.kind !== 'realtime' && l.note ? l.note : null, w: 44 },
    { text: hm(l.boardAt), size: 15, weight: 'semibold', tone: l.kind === 'realtime' ? 'ink' : 'sub', right: true, w: 14 },
    { text: kind, size: 12, weight: 'semibold', tone: KIND_TONE[kind], right: true, w: 12 }
  ], { height: l.kind !== 'realtime' && l.note || l.alt || l.missing ? 44 : 36, bg: 'card' })
}

function renderResult (table, env, state, reload) {
  const res = state.result
  if (state.loading) { K.line(table, '경로 조회 중…', { small: true }); return }
  if (!res) return
  if (!res.ok) { K.line(table, '경로 조회 불가 (' + res.error + ')', { tone: 'danger', height: 56 }); return }
  if (res.mineMissing) K.line(table, '이번 조회에서 내 경로를 못 찾았어요 (카카오 경로 목록에 없음)', { tone: 'caution', small: true, height: 50 })
  res.list.forEach((ch, i) => {
    if (i) K.space(table, 14)
    planRow(table, ch, res.fetchedAt, async () => { if (await choiceMenu(env, state, ch)) await reload(true) })
    if (ch.plan) for (const l of ch.plan.legs) legRow(table, l)
  })
  K.line(table, `${hm(res.fetchedAt)} 조회 · 경로를 누르면 내 경로 지정·카카오맵\n실시간: 버스·지하철 도착 정보 / 추정: 카카오 소요시간 기준`, { small: true, height: 50 })
}

// ── 날씨 ──

const TONE_WORD = { warm: '높음', cold: '낮음', same: '비슷' }

function renderWeather (table, state) {
  const wx = state.weather
  K.header(table, '날씨', wx && wx.place ? wx.place + ' 기준' : null)
  if (!wx) { K.line(table, state.weatherLoading ? '날씨 조회 중…' : '날씨 정보 없음', { small: true }); return }
  if (!wx.ok) { K.line(table, '날씨 조회 불가 (' + wx.error + ')', { tone: 'danger', height: 50 }); return }
  const b = wx.brief
  const h = b.headline
  const tone = h.tone === 'same' ? 'ink' : h.tone
  K.cells(table, [
    { text: `${W.deg(b.now.temp)} ${b.now.sky.word}`, size: 24, weight: 'bold', sub: `지금 · 체감 ${W.deg(b.now.feel)}${b.now.wind != null ? ' · 바람 ' + Math.round(b.now.wind) + 'm/s' : ''}`, w: 60 },
    { text: `${W.deg(b.hi)} / ${W.deg(b.lo)}`, size: 17, weight: 'semibold', sub: `${b.dayLabel} 최고 / 최저`, right: true, w: 40 }
  ], { height: 66 })
  K.line(table, (h.tone === 'warm' ? '▲ ' : h.tone === 'cold' ? '▼ ' : '= ') + h.text, { bold: true, tone })
  K.cells(table, [
    { text: b.umbrella.label, size: 16, weight: b.umbrella.level >= 1 ? 'bold' : null, tone: b.umbrella.level >= 2 ? 'cold' : 'ink', sub: b.umbrella.items.length ? b.umbrella.items.map(i => `${i.name} ${W.UMBRELLA[i.state].label.replace(/ (권장|주의)$/, '')}`).join(' · ') + (b.rain ? ' · ' + b.rain.text : '') : '남은 시간대 없음', w: 100 }
  ], { height: 56 })
  if (b.outfit) K.line(table, b.outfit.lines[0], { bold: true, sub: b.outfit.lines[1], height: 56 })
  for (const r of b.table) {
    const diff = r.diff == null ? '' : `${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}° ${TONE_WORD[r.tone]}`
    K.cells(table, [
      { text: `${b.dayLabel} ${r.name}`, size: 14, tone: 'sub', w: 44 },
      { text: W.deg(r.cur), size: 16, weight: 'semibold', right: true, w: 18 },
      { text: `${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}`, size: 13, tone: 'sub', right: true, w: 20 },
      { text: diff, size: 13, weight: 'semibold', tone: r.tone === 'same' ? 'sub' : r.tone, right: true, w: 18 }
    ], { height: 38 })
  }
  K.line(table, `Open-Meteo 예보 · ${hm(wx.fetchedAt)} 조회${wx.stale ? ' (지난 자료)' : ''} · 어제 값은 관측이 아닌 모델값`, { small: true, height: 40 })
}

function render (env, table, state) {
  table.removeAllRows()
  const s = env.settings()
  const reload = async (refetch) => { if (refetch) await load(env, table, state); else render(env, table, state) }
  const run = fn => async () => { await fn(); render(env, table, state) }
  const dirLabel = R.DIR_LABEL[state.dir]
  const pinned = s.routes[state.dir]

  if (state.mode === 'settings') { renderSettings(env, table, state, s, run); table.reload(); return }
  // 위젯 날씨 카드로 열면 날씨를 맨 위에
  if (state.section === 'weather') { renderWeather(table, state); K.space(table) }
  K.header(table, '경로', '출퇴근 · 버스·지하철 실시간')
  K.cells(table, [
    { text: state.dir === 'toWork' ? '출근  집 → 회사' : '퇴근  회사 → 집', size: 17, weight: 'bold', sub: '누르면 방향 바꾸기', w: 70 },
    { text: '새로 조회', size: 15, weight: 'semibold', tone: 'accent', right: true, w: 30 }
  ], {
    height: 56,
    onSelect: async () => {
      const i = await K.choose('경로', [`${state.dir === 'toWork' ? '퇴근' : '출근'}으로 바꾸기`, '지금 방향 새로 조회'])
      if (i < 0) return
      if (i === 0) { state.dir = state.dir === 'toWork' ? 'toHome' : 'toWork'; state.result = null }
      await load(env, table, state)
    }
  })
  renderResult(table, env, state, reload)
  if (state.section !== 'weather') { K.space(table); renderWeather(table, state) }

  K.space(table)
  K.header(table, `${dirLabel} 내 경로`)
  K.kv(table, '내 경로', pinned ? pinned.summary : '미지정', {
    tone: pinned ? 'ink' : 'sub',
    note: pinned ? '알림·위젯에 이 경로가 나와요. 누르면 바꾸기·해제' : '위 경로를 누르거나 아래에서 골라 지정',
    onSelect: async () => { if (await mineMenu(env, state)) await load(env, table, state); else render(env, table, state) }
  })
  if (pinned) {
    pinned.legs.forEach((leg, i) => {
      if (leg.type !== 'BUS') return
      const extra = (leg.extraStops || []).length
      K.kv(table, `버스 · ${leg.from}${extra ? ` (+${extra}곳)` : ''}`, leg.names.join(' · ') || '–', {
        note: (leg.names.length > 1 ? '먼저 도착하는 차로 계산' : '탈 버스 추가') + (extra ? ' · 묶은 정류장도 같이 조회' : '') + ' · 누르면 메뉴',
        onSelect: run(async () => busLegMenu(env, state, i))
      })
    })
  }
  K.action(table, '전체 경로에서 내 경로 고르기', async () => { if (await pickFromAll(env, state)) await load(env, table, state) })
  K.action(table, `지금 ${dirLabel} 알림 보내기`, run(async () => { state.last = await env.sendNow(state.dir) }), { sub: '알림이 잘 오는지 확인' })
  if (state.last) K.line(table, state.last.title + '\n' + state.last.body, { small: true, height: Math.min(260, 36 + state.last.body.split('\n').length * 18) })

  renderSettings(env, table, state, s, run)
  table.reload()
}

/** 설정 구획들 (목록 화면 아래쪽, 카드 화면의 "설정") */
function renderSettings (env, table, state, s, run) {
  if (state.mode === 'settings') K.header(table, '설정', '닫으면 카드 화면으로 돌아가요')
  K.space(table)
  K.header(table, '장소')
  for (const w of ['home', 'work']) {
    K.kv(table, PLACE_LABEL[w], s.places[w] ? s.places[w].name : '미지정', { tone: s.places[w] ? 'ink' : 'danger', onSelect: run(() => editPlace(env, w)) })
  }

  K.space(table)
  K.header(table, '근무', '출퇴근 시간대·반차·야근 계산 기준')
  K.kv(table, '오늘 근무', state.today ? state.today.label : '확인 중', {
    note: (state.today ? state.today.detail + ' · ' : '') + '야근·반차·재택·휴가는 누르면 바꾸기',
    onSelect: run(async () => { if (await dayMenu(env)) state.today = await homeActions(env).today() })
  })
  K.kv(table, '근무시간', `${s.work.start}–${s.work.end}`, { note: '출근 시간대: 시작 2시간 전~시작 · 퇴근: 끝~2시간 뒤', onSelect: run(async () => { if (await workMenu(env, 'hours')) state.today = await homeActions(env).today() }) })
  K.kv(table, '점심시간', `${s.work.lunchStart}–${s.work.lunchEnd}`, { note: '반차 계산에 써요', onSelect: run(async () => { if (await workMenu(env, 'lunch')) state.today = await homeActions(env).today() }) })
  K.kv(table, '이동 중엔 지금 위치에서', s.liveRoute ? '켜짐' : '꺼짐', {
    note: '출퇴근 시간대에 집·회사 밖이면 내 경로의 남은 구간으로 계산 · 위치는 저장 안 함',
    onSelect: run(async () => { const n = env.settings(); n.liveRoute = !n.liveRoute; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, '출퇴근 기록', '단축어·위치로 자동 · 좌표는 저장 안 함')
  const ls = logSummary(env)
  K.kv(table, '오늘', ls.short || '없음', { note: ls.today || '누르면 보기·고치기 (지난 날도)', onSelect: run(() => logMenu(env)) })
  K.kv(table, '통계', ls.avg || '기록 모으는 중', { note: '최근 30일 평균 · 요일별 · 튀는 날 빼고', onSelect: run(() => statsMenu(env)) })
  K.kv(table, '위치로 자동 추정', s.logByLocation ? '켜짐' : '꺼짐', {
    note: '위젯·앱이 출퇴근 시간대에 본 집·회사·밖으로 시각 짐작',
    onSelect: run(async () => { const n = env.settings(); n.logByLocation = !n.logByLocation; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, 'API 키')
  for (const n of KEY_ORDER) {
    const has = Sec.has(n)
    K.kv(table, Sec.KEYS[n].label, has ? '저장됨' : '없음', { tone: has ? 'ok' : 'danger', note: Sec.KEYS[n].use, onSelect: run(() => keyMenu(env, n)) })
  }

  K.space(table)
  K.header(table, '알림')
  K.kv(table, '주말·공휴일엔 알림 안 보냄', s.skipHolidays ? '켜짐' : '꺼짐', {
    note: '자동 실행일 때만. "지금 알림 보내기"는 항상 보내요',
    onSelect: run(async () => { const n = env.settings(); n.skipHolidays = !n.skipHolidays; env.saveSettings(n) })
  })
  K.action(table, '출퇴근 시간 자동 알림 만들기 (단축어 안내)', () => Safari.open(DOCS + 'setup-03-shortcuts.md'))

  K.space(table)
  K.header(table, '위젯')
  K.kv(table, '경로 카드를 누르면', s.widgetTap === 'kakao' ? '카카오맵 경로' : 'My Daily 경로 화면', {
    note: '누르면 바꾸기 · 날씨 카드는 항상 My Daily 날씨',
    onSelect: run(async () => { const n = env.settings(); n.widgetTap = n.widgetTap === 'kakao' ? 'app' : 'kakao'; env.saveSettings(n) })
  })
  K.kv(table, '위젯 배경', s.widgetBg === 'glass' ? '투명(유리)' : '기본', {
    note: require('./widget').glassSupported() ? '누르면 바꾸기 · 위젯은 다음 갱신이나 ⟳ 때 바뀌어요' : 'iOS 27.2 이상에서만 투명(유리) · 지금은 기본으로 보여요',
    onSelect: run(async () => { const n = env.settings(); n.widgetBg = n.widgetBg === 'glass' ? 'default' : 'glass'; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, '앱 화면')
  K.kv(table, '앱을 열면', s.appView === 'list' ? '목록 화면' : '카드 화면', {
    note: '누르면 바꾸기 · 다음에 앱을 열 때부터 적용',
    onSelect: run(async () => { const n = env.settings(); n.appView = n.appView === 'list' ? 'html' : 'list'; env.saveSettings(n) })
  })

  if (env.store.hasLegacy()) {
    K.space(table)
    K.action(table, '예전 버전 데이터 지우기', run(async () => {
      if (!await K.confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨·공지 임시 저장을 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
    }), { destructive: true, sub: '이제 쓰지 않는 기록이 남아 있어요' })
  }

  K.space(table)
  K.header(table, '정보')
  const ctx = env.ctx || {}
  const st = updateStatusText(ctx.update, ctx.code || {})
  K.kv(table, '버전', (ctx.code && ctx.code.version) || '–')
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : st.level === 'ok' ? 'ok' : 'sub' })
  K.kv(table, '로더', (ctx.loader && ctx.loader.version) || '–', { note: ctx.usedFallback ? '받아 둔 버전으로 실행 중' : null })
  K.kv(table, '오늘 호출 수', env.usage())
}

async function load (env, table, state) {
  const s = env.settings()
  if (!s.places.home || !s.places.work || !Sec.has('kakao')) {
    state.result = { ok: false, error: !Sec.has('kakao') ? '카카오 키를 먼저 넣어 주세요' : '집·회사 위치를 먼저 지정해 주세요', list: [] }
    render(env, table, state)
    return
  }
  state.loading = true
  render(env, table, state)
  try {
    const sit = env.situation ? await env.situation(state.dir).catch(() => null) : null
    state.result = await F.evaluate({ store: env.store, settings: s, dir: state.dir, detail: 'all', origin: sit ? sit.origin : null })
  } finally {
    state.loading = false
  }
  render(env, table, state)
}

/**
 * 오늘 근무 상태 고르기 (야근·반차·재택·출장·휴일 근무 / 연차·휴가 기간).
 * 하루짜리 상태는 날짜와 함께 저장되어 다음 날 자동으로 '자동'이 된다. 위치는 저장하지 않는다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function dayMenu (env) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const day = D.cleanDay(env.store.loadDay(), today)
  const w = env.settings().work
  const m = D.workMinutes(w)
  const opts = [
    '자동 (평소대로)',
    '야근 (퇴근 시각 입력)',
    `오전 반차 (${w.lunchEnd} 출근)`,
    `오후 반차 (${w.lunchStart} 퇴근)`,
    '재택 (출퇴근 알림 끔)',
    '출장 (출퇴근 알림 끔)',
    '휴일 근무 (쉬는 날에도 출퇴근)',
    day.leave ? `연차·휴가 기간 바꾸기 (${day.leave.from} ~ ${day.leave.to})` : '연차·휴가 기간 정하기'
  ]
  if (day.leave) opts.push('연차·휴가 기간 지우기')
  const now = D.STATUS[day.status] + (day.status === 'overtime' && day.endAt != null ? ' ' + D.hhmm(day.endAt) : '')
  const i = await ui.choose('오늘 근무', opts, `지금: ${now}\n하루짜리 상태는 내일 자동으로 돌아가요`)
  if (i < 0) return false
  if (i === 8) {
    if (!await ui.confirm('휴가 기간 지우기', `${day.leave.from} ~ ${day.leave.to}`, '지우기', true)) return false
    env.store.saveDay({ ...day, leave: null })
    return true
  }
  if (i === 7) {
    const cur = day.leave || { from: today, to: today }
    const from = D.parseDateInput(await ui.ask('휴가 첫날', '예: 12-24 (연도 없으면 올해)', cur.from.slice(5)), today)
    if (!from) { await ui.notice('날짜를 12-24 처럼 넣어 주세요'); return false }
    const to = D.parseDateInput(await ui.ask('휴가 마지막 날', '하루면 첫날과 같게', (cur.to >= from ? cur.to : from).slice(5)), from)
    if (!to || to < from) { await ui.notice('마지막 날은 첫날과 같거나 뒤여야 해요'); return false }
    env.store.saveDay({ ...day, leave: { from, to } })
    return true
  }
  const status = D.STATUS_ORDER[i]
  let endAt = null
  if (status === 'overtime') {
    const t = await ui.ask('야근 퇴근 시각', `예: 21:00 (업무 시작 ${w.start} 뒤)`, D.hhmm(Math.min(m.end + 180, 1440)))
    if (t == null) return false
    endAt = require('../time').parseHHMM(t)
    if (endAt == null || endAt <= m.start) { await ui.notice('시각을 21:00 처럼 넣어 주세요'); return false }
    if (endAt >= 1440) endAt = 1439
  }
  env.store.saveDay({ ...day, date: today, status, endAt })
  return true
}

// ── 출퇴근 기록 ──

const logOf = env => env.log ? env.log() : C.cleanLog(env.store.loadCommute ? env.store.loadCommute() : null, seoulDateKey(new Date()))
const saveLog = (env, l) => env.saveLog ? env.saveLog(l) : env.store.saveCommute(l)
const shortDate = k => `${+k.slice(5, 7)}/${+k.slice(8)}`

/**
 * 출퇴근 기록 보기·고치기. 오늘(또는 고른 날)의 네 사건을 지금 시각·직접 입력으로 바꾸거나 지운다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function logMenu (env, dateKey = null) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const key = dateKey || today
  let changed = false
  for (;;) {
    const log = logOf(env)
    const day = log.days[key] || { e: {} }
    const opts = C.EVENTS.map(k => `${C.EVENT_LABEL[k]}  ${C.eventText(day.e[k])}`)
    opts.push(key === today ? '다른 날 기록 보기·고치기' : '오늘로 돌아가기')
    const msg = (C.dayText(log, key) || '기록 없음') + '\n단축어 > 직접 고친 값 > 위치 추정 순으로 믿어요'
    const i = await ui.choose(`출퇴근 기록 · ${key === today ? '오늘' : shortDate(key)}`, opts, msg)
    if (i < 0) return changed
    if (i === 4) {
      if (key !== today) return (await logMenu(env, today)) || changed
      const k = C.parsePastDate(await ui.ask('어느 날', '예: 12-16 (최근 120일)', shortDate(addDays(today, -1)).replace('/', '-')), today)
      if (!k) { await ui.notice('날짜를 12-16 처럼 넣어 주세요 (최근 120일)'); continue }
      return (await logMenu(env, k)) || changed
    }
    const kind = C.EVENTS[i]
    const cur = day.e[kind]
    const sub = [key === today ? '지금 시각으로' : null, '시각 입력', cur ? '지우기' : null].filter(Boolean)
    const j = await ui.choose(C.EVENT_LABEL[kind], sub, cur ? `지금: ${C.eventText(cur)}` : '기록 없음')
    if (j < 0) continue
    const what = sub[j]
    if (what === '지우기') {
      C.remove(log, key, kind)
    } else {
      let min
      if (what === '지금 시각으로') min = seoulMinutesOfDay(new Date())
      else {
        const t = await ui.ask(`${C.EVENT_LABEL[kind]} 시각`, '예: 07:42', cur ? D.hhmm(cur.t) : '')
        if (t == null) continue
        min = parseHHMM(t)
        if (min == null || min >= 1440) { await ui.notice('시각을 07:42 처럼 넣어 주세요'); continue }
      }
      C.record(log, { dateKey: key, kind, min, src: 'me' })
      const e = log.days[key].e
      const [a, b] = C.EVENT_DIR[kind] === 'toWork' ? ['depHome', 'arrWork'] : ['depWork', 'arrHome']
      if (e[a] && e[b] && e[b].t <= e[a].t) await ui.notice('도착이 출발보다 이르거나 같아서 소요시간은 계산하지 않아요')
    }
    saveLog(env, log)
    changed = true
  }
}

/** 통계 보기 (최근 30일, 튀는 날 뺌) */
async function statsMenu (env) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const i = await ui.choose('출퇴근 통계 · 최근 30일', ['확인', '기록 모두 지우기'], C.statsText(logOf(env), today))
  if (i !== 1) return false
  if (!await ui.confirm('기록 모두 지우기', '출퇴근 기록과 통계를 모두 지워요. 되돌릴 수 없어요.', '지우기', true)) return false
  if (env.clearLog) env.clearLog(); else env.store.removeCommute()
  return true
}

/** 설정·홈에 보여 줄 한 줄 요약 */
function logSummary (env) {
  const today = seoulDateKey(new Date())
  const log = logOf(env)
  const w = C.stats(log, today, 'toWork')
  const h = C.stats(log, today, 'toHome')
  const avg = (name, s) => s.avg30 != null ? `${name} ${s.avg30}분` : null
  return {
    today: C.dayText(log, today),
    short: C.dayShort(log, today),
    avg: [avg('출근', w), avg('퇴근', h)].filter(Boolean).join(' · ') || null
  }
}

// ── 일정 경로 (미리 알림·캘린더) ──

/** 읽기 오류 → 안내 한 줄 */
function agendaErrorText (errors) {
  const e = errors || {}
  if (e.rem && e.cal) return '미리 알림·캘린더를 읽지 못했어요. 설정 앱 → Scriptable → 미리 알림·캘린더 접근을 허용해 주세요'
  if (e.rem) return '미리 알림을 읽지 못했어요 (설정 앱 → Scriptable → 미리 알림)'
  if (e.cal) return '캘린더를 읽지 못했어요 (설정 앱 → Scriptable → 캘린더 → 전체 접근)'
  return ''
}

/** 목적지 고르기: 카카오 장소 검색(일정 장소·메모·제목으로 미리 채움) 또는 집·회사 */
async function pickDest (env, item, current) {
  const ui = U(env)
  const s = env.settings()
  const opts = ['장소 검색 (카카오)']
  if (s.places.home) opts.push('집')
  if (s.places.work) opts.push('회사')
  const i = await ui.choose('목적지', opts, item.place ? `일정 장소: ${item.place}` : '미리 알림의 위치는 읽을 수 없어 여기서 골라요')
  if (i < 0) return null
  if (opts[i] === '집') return { ...s.places.home, name: '집' }
  if (opts[i] === '회사') return { ...s.places.work, name: '회사' }
  if (!Sec.has('kakao')) { await ui.notice('카카오 키가 필요해요', '설정 → API 키에서 카카오 키를 넣어 주세요'); return null }
  const q = await ui.ask('목적지 검색', '장소·건물·주소 이름', current || A.searchQuery(item), '검색어')
  if (!q || !q.trim()) return null
  let list
  try { list = await F.searchPlaces(env.store, q.trim(), s.places.home || s.places.work) } catch (e) { await ui.notice('검색 실패', Sec.safeMessage(e)); return null }
  if (!list.length) { await ui.notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return null }
  const j = await ui.choose('목적지 고르기', list.map(p => `${p.name} · ${p.address}`))
  return j >= 0 ? { name: list[j].name, lat: list[j].lat, lon: list[j].lon } : null
}

/** 등록한 일정 고치기: 목적지 · 출발지 · 여유시간 · 해제 */
async function editPlan (env, key) {
  const ui = U(env)
  const plans = env.plans()
  const p = plans.items[key]
  if (!p) return false
  const opts = [`목적지 바꾸기 (${p.dest.name})`, `출발지: ${A.ORIGIN_LABEL[p.origin]}`, `여유시간: ${p.margin}분`, '경로 등록 해제']
  const j = await ui.choose(p.title || '일정', opts, A.whenText(p.at, Date.now()) + (p.gone ? '\n미리 알림·캘린더에서 찾을 수 없어요 (지워졌거나 완료)' : ''))
  if (j < 0) return false
  if (j === 0) {
    const d = await pickDest(env, { title: p.title, place: null, hint: '' }, p.dest.name)
    if (!d) return false
    p.dest = d
  } else if (j === 1) {
    const os = ['자동 (2시간 안이면 지금 위치, 근무 중이면 회사, 아니면 집)', '집', '회사', '지금 위치 (출발할 때 있는 곳)']
    const k = await ui.choose('출발지', os, `지금: ${A.ORIGIN_LABEL[p.origin]}`)
    if (k < 0) return false
    p.origin = A.ORIGIN[k]
  } else if (j === 2) {
    const t = await ui.ask('여유시간 (분)', '일정 시각보다 몇 분 먼저 도착할지 (0~120)', String(p.margin))
    const n = Number(String(t || '').trim())
    if (t == null) return false
    if (!Number.isInteger(n) || n < 0 || n > 120) { await ui.notice('0~120 사이 숫자로 넣어 주세요'); return false }
    p.margin = n
  } else {
    if (!await ui.confirm('경로 등록 해제', `${p.title}\n미리 알림·캘린더 일정은 그대로 남아요`, '해제', true)) return false
    delete plans.items[key]
    if (env.removeAlerts) await env.removeAlerts(key)
  }
  // 목적지·출발지·여유가 바뀌면 출발 시각이 달라지므로 알림을 새로
  if (plans.items[key]) delete plans.items[key].sent
  env.savePlans(plans)
  return true
}

/**
 * 일정 고르기 → 등록(목적지 고르기) 또는 고치기
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function agendaMenu (env) {
  const ui = U(env)
  if (!env.agenda) { await ui.notice('일정 경로', '이 화면에서는 쓸 수 없어요'); return false }
  const now = Date.now()
  const ag = await env.agenda()
  const plans = env.plans()
  const err = agendaErrorText(ag.errors)
  const okSrc = ['rem', 'cal'].filter(k => !ag.errors[k])
  if (A.sync(plans, ag.items, okSrc)) env.savePlans(plans)
  // 목록 = 7일 안 일정 + (목록에 없는) 등록해 둔 일정
  const list = ag.items.map(x => ({ x, reg: !!plans.items[x.key] }))
  for (const p of Object.values(plans.items)) if (!ag.items.some(x => x.key === p.key)) list.push({ x: { key: p.key, title: p.title, at: p.at }, reg: true, gone: p.gone })
  list.sort((a, b) => a.x.at - b.x.at)
  if (!list.length) { await ui.notice('일정 경로', (err ? err + '\n\n' : '') + '앞으로 7일 안에 시각이 있는 미리 알림·캘린더 일정이 없어요'); return false }
  const i = await ui.choose('일정 경로', list.map(e => A.itemLabel(e.x, now, e.reg) + (e.gone ? ' (찾을 수 없음)' : '')), err || '경로를 붙일 일정을 고르세요\n7일 안, 시각이 있는 미리 알림·캘린더 일정')
  if (i < 0) return false
  const { x, reg } = list[i]
  if (reg) return editPlan(env, x.key)
  const dest = await pickDest(env, x)
  if (!dest) return false
  A.register(plans, x, dest)
  env.savePlans(plans)
  await ui.notice('등록했어요', `${x.title}\n목적지 ${dest.name} · 출발지 자동 · 여유 ${A.DEFAULT_MARGIN}분\n일정 24시간 전부터 홈에 출발 시각이 나와요`)
  return true
}

/** 다음 등록 일정의 출발 계획 (홈 카드, 24시간 안이면 경로 계산·출발 알림 예약) */
async function nextTrip (env) {
  if (!env.plans) return null
  const ag = env.agenda ? await env.agenda().catch(() => null) : null
  return require('../trip').nextTrip({ store: env.store, settings: env.settings(), agenda: ag })
}

/** 근무시간·점심시간 바꾸기 ('hours' | 'lunch') */
async function workMenu (env, which) {
  const ui = U(env)
  const s = env.settings()
  const w = s.work
  const lunch = which === 'lunch'
  const cur = lunch ? `${w.lunchStart}-${w.lunchEnd}` : `${w.start}-${w.end}`
  const t = await ui.ask(lunch ? '점심시간' : '근무시간', lunch ? '반차 계산에 써요 (오전 반차 = 점심 끝에 출근)' : '출근 시간대 = 시작 2시간 전~시작\n퇴근 시간대 = 끝~2시간 뒤', cur, '09:00-18:00')
  if (t == null) return false
  const r = D.parseRange(t)
  if (!r) { await ui.notice('09:00-18:00 처럼 넣어 주세요'); return false }
  const next = lunch ? { ...w, lunchStart: D.hhmm(r[0]), lunchEnd: D.hhmm(r[1]) } : { ...w, start: D.hhmm(r[0]), end: D.hhmm(r[1]) }
  const cleaned = D.cleanWork(next)
  if (JSON.stringify(cleaned) !== JSON.stringify(next)) { await ui.notice('점심시간은 근무시간 안에 있어야 해요'); return false }
  s.work = cleaned
  env.saveSettings(s)
  return true
}

/** 카드 화면(HTML)에서 쓰는 동작들 */
function homeActions (env) {
  const kakaoOf = state => {
    const ends = F.endsFor(env.settings(), state.dir)
    return kakaoRouteURL(ends.from, ends.to) || (state.result && state.result.landingURL)
  }
  return {
    async load (state) {
      const s = env.settings()
      if (!s.places.home || !s.places.work || !Sec.has('kakao')) {
        return { ok: false, error: !Sec.has('kakao') ? '카카오 키를 먼저 넣어 주세요 (오른쪽 위 설정)' : '집·회사 위치를 먼저 지정해 주세요 (오른쪽 위 설정)', list: [] }
      }
      // 출퇴근 시간대에 이동 중이면 지금 위치에서 (위치는 이번 실행에서만, 1분 동안 다시 씀)
      const sit = env.situation ? await env.situation(state.dir).catch(() => null) : null
      const res = await F.evaluate({ store: env.store, settings: s, dir: state.dir, detail: 'all', origin: sit ? sit.origin : null })
      // 경로를 못 받으면 내 기록 평균으로 (개인 통계 추정 표시)
      if (!res.ok) {
        try { res.personal = C.personalLine(logOf(env), seoulDateKey(new Date()), state.dir, sit ? sit.plan : null, seoulMinutesOfDay(new Date())) } catch (e) { /* 없음 */ }
      }
      return res
    },
    // 오늘 근무 상태 한 줄 { label, detail }
    async today () {
      const sit = env.situation ? await env.situation(null, false).catch(() => null) : null
      if (!sit) return null
      const rec = logSummary(env).today
      return { label: sit.plan.label || '평소 근무', detail: D.windowText(sit.plan), rec: rec ? '오늘 ' + rec : null }
    },
    day: () => dayMenu(env),
    work: which => workMenu(env, which),
    log: () => logMenu(env),
    agenda: () => agendaMenu(env),
    trip: key => editPlan(env, key),
    nextTrip: () => nextTrip(env).catch(e => ({ error: Sec.safeMessage(e) })),
    tripKakao (t) { if (t && t.kakaoURL) Safari.open(t.kakaoURL) },
    stats: () => statsMenu(env),
    weather: () => env.weather ? env.weather().catch(e => ({ ok: false, error: Sec.safeMessage(e) })) : Promise.resolve({ ok: false, error: '날씨 없음' }),
    choice: (state, i) => state.result && state.result.list[i] ? choiceMenu(env, state, state.result.list[i]) : false,
    bus: (state, i) => busLegMenu(env, state, i),
    pickAll: state => pickFromAll(env, state),
    unpin: state => mineMenu(env, state),
    async kakao (state) {
      const u = kakaoOf(state)
      if (u) Safari.open(u)
      else await U(env).notice('집·회사 위치를 먼저 지정해 주세요')
    },
    notify: dir => env.sendNow(dir),
    // ── 카드 화면 안 설정 ──
    settingsInfo () {
      const s = env.settings()
      const ctx = env.ctx || {}
      const st = updateStatusText(ctx.update, ctx.code || {})
      return {
        places: { home: s.places.home ? s.places.home.name : null, work: s.places.work ? s.places.work.name : null },
        keys: KEY_ORDER.map(n => ({ name: n, label: Sec.KEYS[n].label, use: Sec.KEYS[n].use, has: Sec.has(n) })),
        skipHolidays: s.skipHolidays,
        widgetTap: s.widgetTap,
        widgetBg: s.widgetBg,
        glassOk: require('./widget').glassSupported(),
        appView: s.appView,
        work: s.work,
        liveRoute: s.liveRoute,
        logByLocation: s.logByLocation,
        log: logSummary(env),
        plans: env.plans ? Object.keys(env.plans().items).length : null,
        agendaWidget: env.agendaWidget ? env.agendaWidget() : null,
        version: (ctx.code && ctx.code.version) || '–',
        update: st,
        loader: (ctx.loader && ctx.loader.version) || '–',
        usage: env.usage ? env.usage() : '',
        legacy: !!(env.store.hasLegacy && env.store.hasLegacy())
      }
    },
    // 경로 조회에 영향을 주는 설정이 바뀌었는지 보려고 (집·회사·내 경로·키)
    routeKey () {
      const s = env.settings()
      return JSON.stringify([s.places, s.routes, s.liveRoute]) + KEY_ORDER.map(n => Sec.has(n)).join()
    },
    place: which => editPlace(env, which),
    key: name => keyMenu(env, name),
    toggle (what) {
      const n = env.settings()
      if (what === 'skip') n.skipHolidays = !n.skipHolidays
      if (what === 'tap') n.widgetTap = n.widgetTap === 'kakao' ? 'app' : 'kakao'
      if (what === 'view') n.appView = n.appView === 'list' ? 'html' : 'list'
      if (what === 'live') n.liveRoute = !n.liveRoute
      if (what === 'bg') n.widgetBg = n.widgetBg === 'glass' ? 'default' : 'glass'
      if (what === 'logloc') n.logByLocation = !n.logByLocation
      env.saveSettings(n)
    },
    docs: () => Safari.open(DOCS + 'setup-03-shortcuts.md'),
    async legacy () {
      if (!await U(env).confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨·공지 임시 저장을 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
    }
  }
}

async function runApp (env, dir, section) {
  // 방향: 단축어·알림·위젯에서 정해 왔으면 그대로, 아니면 근무 상태·위치로
  if (!dir && env.situation) dir = await env.situation(null).then(x => x.dir, () => null)
  dir = dir || R.dirOf(Date.now())
  // 카드 화면 (WebView). 없거나 실패하면 목록 화면으로
  if (env.settings().appView !== 'list' && typeof WebView !== 'undefined') {
    try {
      await require('./home').runHome(env, homeActions(env), dir, section)
      return
    } catch (e) {
      console.error('카드 화면 실패, 목록 화면으로: ' + Sec.safeMessage(e))
    }
  }
  const table = new UITable()
  table.showSeparators = true
  const state = { section: section === 'weather' ? 'weather' : 'route', dir, result: null, last: null, loading: false, weather: null, weatherLoading: !!env.weather }
  render(env, table, state)
  const shown = table.present(false)
  const wx = env.weather
    ? env.weather().catch(e => ({ ok: false, error: Sec.safeMessage(e) })).then(w => { state.weather = w; state.weatherLoading = false; render(env, table, state) })
    : null
  homeActions(env).today().then(t => { state.today = t; render(env, table, state) }, () => null)
  await load(env, table, state)
  await wx
  await shown
}

module.exports = { runApp, render, savePlaceFromText }

  },
  "ui/home": function (module, exports, require) {
// 앱 홈 화면 — HTML 카드 화면 (Scriptable WebView)
//
// 구성: 방향 탭 · 날씨 카드 · 경로 카드(내 경로·추천·최단) · 내 경로 관리 카드 · 설정
// 규칙: 카드는 한 겹, 카드 안에는 노선 배지 같은 작은 표식만. 색만으로 상태를 구분하지 않는다
// (실시간/추정/막차 글자, 화살표 + "추워요" 같은 글자). 이모지 없음, 아이콘은 SVG.
//
// 화면과 스크립트 사이: 누를 수 있는 곳에 data-a="동작" 을 달고,
// evaluateJavaScript(…, true) 로 누름을 기다렸다가 completion(동작) 으로 받는다.
// 화면은 처음 한 번만 loadHTML, 그다음은 본문만 바꾼다(__render). 판 번호(data-ver)로 옛 화면에 기다림이 붙지 않게.
// 키·좌표는 화면에 넣지 않는다 (정류장·역 이름, 시각만).
//
// 문서: https://scriptable.app/docs/reference/webview

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')
const { inkOn } = require('./widget')

const hm = ms => formatTime(new Date(ms))

function esc (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

const ICON = {
  refresh: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="15" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  up: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 2v8M2.5 6.5 6 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  same: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4.5h8M2 7.5h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 12 20" width="12" height="20" aria-hidden="true"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  chevron: '<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true"><path d="M1.5 1.5 6.5 7l-5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
}

const CSS = `
:root{--bg:#F2F2F7;--card:#FFFFFF;--line:#E5E5EA;--ink:#1C1C1E;--sub:#6C6C70;--accent:#4B49C9;--ok:#1E7B34;--caution:#7A5600;--danger:#C4231A;--warm:#B24A00;--cold:#0A5BC4;--chip:#EEEEF3;--seg:#E3E3E8;--onaccent:#FFFFFF}
@media (prefers-color-scheme:dark){:root{--bg:#000000;--card:#1C1C1E;--line:#38383A;--ink:#F2F2F7;--sub:#AEAEB2;--accent:#A5A3FF;--ok:#30D158;--caution:#FFD60A;--danger:#FF6961;--warm:#FF9F0A;--cold:#64B5FF;--chip:#2C2C2E;--seg:#1C1C1E;--onaccent:#1C1C1E}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.35 -apple-system,system-ui,sans-serif;padding:16px 16px 40px}
.top{display:flex;align-items:center;gap:10px;margin:4px 0 14px}
.seg{flex:1;display:flex;background:var(--seg);border-radius:12px;padding:3px}
.seg b{flex:1;text-align:center;padding:8px 0;border-radius:9px;font-weight:600;color:var(--sub)}
.seg b.on{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.ib{width:40px;height:40px;border-radius:12px;background:var(--card);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;color:var(--sub)}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:12px}
.card[data-a]:active,.row[data-a]:active,.ib:active,.btn:active,.busy{opacity:.55}
.h{font-size:13px;font-weight:600;color:var(--accent);margin:0 0 6px;display:flex;justify-content:space-between;align-items:center}
.h small{font-weight:400;color:var(--sub)}
.big{font-size:30px;font-weight:700;letter-spacing:-.5px;line-height:1.1}
.sub{color:var(--sub);font-size:14px}
.tiny{color:var(--sub);font-size:12px}
.flex{display:flex;align-items:center;gap:8px}
.sp{flex:1}
.pill{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--chip);color:var(--ink);margin-right:4px}
.pill.mine{background:var(--accent);color:var(--onaccent)}
.count{text-align:right}
.count b{display:block;font-size:22px;font-weight:700;color:var(--accent)}
.count.hot b{color:var(--danger)}
.legs{margin-top:12px;border-top:1px solid var(--line);padding-top:8px}
.leg{display:flex;align-items:center;gap:8px;padding:5px 0}
.badge{font-size:12px;font-weight:700;padding:2px 7px;border-radius:6px;min-width:24px;text-align:center;white-space:nowrap}
.leg .st{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.leg .t{font-weight:600;font-variant-numeric:tabular-nums}
.leg .k{width:38px;text-align:right;font-size:12px;font-weight:600}
.alt{font-size:12px;color:var(--sub);margin:-2px 0 2px 40px}
.est{color:var(--sub)}
.ok{color:var(--ok)}.caution{color:var(--caution)}.danger{color:var(--danger)}.warm{color:var(--warm)}.cold{color:var(--cold)}.same{color:var(--sub)}
.temp{font-size:44px;font-weight:700;letter-spacing:-1px;line-height:1}
.wx{display:grid;grid-template-columns:1fr auto;gap:2px 12px;margin-top:12px;font-size:14px}
.wx span:nth-child(even){text-align:right;font-variant-numeric:tabular-nums}
.note{margin-top:10px;font-size:15px}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;column-gap:8px;align-items:center;padding:11px 0;border-top:1px solid var(--line)}
.row:first-of-type{border-top:0}
.row .l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .v{color:var(--sub);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:62vw}
.row .n{grid-column:1/-1;margin-top:2px;font-size:12px;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .n.full{font-size:15px;white-space:pre-line}
.row svg{color:var(--sub)}
.row .v.ok{color:var(--ok)}.row .v.danger{color:var(--danger)}.row .v.caution{color:var(--caution)}
.btns{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.btn{flex:1;min-width:120px;text-align:center;padding:11px 8px;border-radius:12px;background:var(--chip);font-weight:600;font-size:15px}
.msg{padding:14px 16px;border-radius:14px;background:var(--card);border:1px solid var(--line);margin-bottom:12px}
.dim{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;z-index:9;animation:fade .18s ease-out}
.sheet{width:100%;max-height:84vh;overflow:auto;background:var(--card);border-radius:22px 22px 0 0;padding:10px 16px calc(16px + env(safe-area-inset-bottom));animation:up .22s cubic-bezier(.2,.8,.2,1)}
@keyframes up{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}
@keyframes fade{from{background:rgba(0,0,0,0)}}
.sheet .grab{width:38px;height:5px;border-radius:3px;background:var(--line);margin:0 auto 14px}
.sheet .tt{font-weight:700;font-size:19px;letter-spacing:-.3px;padding:0 4px}
.sheet .mm{color:var(--sub);font-size:14px;white-space:pre-line;margin:6px 4px 0;line-height:1.45}
.sheet .mm.box{background:var(--chip);color:var(--ink);border-radius:14px;padding:12px 14px;margin:12px 0 0;font-size:14px}
.sheet .ops{background:var(--chip);border-radius:16px;overflow:hidden;margin-top:14px}
.sheet .op{display:flex;align-items:center;gap:12px;padding:13px 14px;font-size:16px}
.sheet .op+.op{border-top:1px solid var(--line)}
.sheet .op:active,.sheet .op.busy{background:var(--line);opacity:1}
.sheet .op .ot{flex:1;min-width:0}
.sheet .op .ot b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sheet .op .ot span{display:block;font-size:12.5px;color:var(--sub);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sheet .op svg{color:var(--sub);flex:none}
.sheet .op .no{flex:none;width:26px;height:26px;border-radius:8px;background:var(--card);color:var(--accent);font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center}
.sheet .op .ck{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--line);color:transparent;display:flex;align-items:center;justify-content:center}
.sheet .op .ck.on{background:var(--accent);border-color:var(--accent);color:var(--onaccent)}
.sheet .op .ck svg{color:inherit}
.sheet .op.red b,.sheet .op.red .no{color:var(--danger)}
.sheet .btn1{display:block;text-align:center;padding:14px;border-radius:14px;font-size:17px;font-weight:600;margin-top:10px}
.sheet .ok1{background:var(--accent);color:var(--onaccent)}
.sheet .cx{background:var(--chip);color:var(--accent)}
.sheet .btn1:active{opacity:.6}
.sheet input{width:100%;font-size:17px;padding:13px 14px;border-radius:14px;border:1px solid var(--line);background:var(--chip);color:var(--ink);margin-top:14px;outline:none}
.sheet input:focus{border-color:var(--accent)}
.today{display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:14px;background:var(--card);border:1px solid var(--line);margin:-4px 0 14px}
.today b{font-weight:600}
.today svg{color:var(--sub)}
.today[data-a]:active{opacity:.55}
.foot{font-size:12px;color:var(--sub);text-align:center;margin-top:16px;line-height:1.6}
`

// 남은 시간 표시를 1분마다 갱신 (화면을 다시 그리지 않아도)
const PAGE_JS = `
window.__render=function(h,v){document.getElementById('root').innerHTML=h;document.body.setAttribute('data-ver',String(v));window.__q=null;tick()};
document.addEventListener('click',function(e){var el=e.target.closest('[data-a]');if(!el)return;var a=el.getAttribute('data-a');if(a==='noop')return;if(a==='sheetok'){var i=document.getElementById('sheetin');a='sheetok:'+(i?i.value:'')}el.classList.add('busy');if(window.__cb){var cb=window.__cb;window.__cb=null;cb(a)}else if(!window.__q){window.__q=a}});
function tick(){var n=Date.now();document.querySelectorAll('[data-leave]').forEach(function(el){var m=Math.round((+el.dataset.leave-n)/60000);var b=el.querySelector('b');if(m>=1){b.textContent=m+'분 후';el.classList.toggle('hot',m<5)}else{b.textContent='지금';el.classList.add('hot')}})}
tick();setInterval(tick,15000);
`

const KIND_CLASS = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

function badge (l) {
  const st = R.lineStyle(l)
  return `<span class="badge" style="background:${st.color};color:${inkOn(st.color)}">${esc(st.label)}</span>`
}

function legHTML (l) {
  const kind = R.kindLabel(l)
  const est = l.kind !== 'realtime'
  return `<div class="leg">${badge(l)}<span class="st${est ? ' est' : ''}">${esc(l.from)}</span><span class="t${est ? ' est' : ''}">${hm(l.boardAt)}</span><span class="k ${KIND_CLASS[kind]}">${kind}</span></div>` +
    (l.alt ? `<div class="alt">${esc(R.altText(l.alt))}</div>` : est && l.note ? `<div class="alt">${esc(l.note)}</div>` : '') +
    (l.missing ? `<div class="alt caution">${esc(l.missing.join('·'))} 도착정보 없음 (이 정류장 번호에 없음)</div>` : '')
}

function routeCard (ch, i, nowMs) {
  const pills = ch.labels.map(x => `<span class="pill${x === '내 경로' ? ' mine' : ''}">${esc(x)}</span>`).join('')
  const p = ch.plan
  if (!p) {
    return `<div class="card" data-a="choice:${i}"><div>${pills}</div><div class="big" style="margin-top:8px">${hm(nowMs + ch.route.totalSec * 1000)} 도착</div><div class="sub">${esc(ch.route.summary)} · 카카오 예상 ${ch.route.totalMin}분</div></div>`
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  const live = p.firstRealtime && p.leaveBy - nowMs >= 60000
  const go = live ? `${hm(p.leaveBy)} 출발` : '지금 출발'
  const right = live
    ? `<div class="count" data-leave="${p.leaveBy}"><b>${Math.round((p.leaveBy - nowMs) / 60000)}분 후</b><span class="tiny">출발까지</span></div>`
    : `<div class="count"><b style="color:var(--${est ? 'caution' : 'danger'})">${est ? '추정' : '지금'}</b><span class="tiny">${est ? '카카오 소요시간' : '출발'}</span></div>`
  return `<div class="card" data-a="choice:${i}">
<div class="flex"><div>${pills}</div></div>
<div class="flex" style="margin-top:8px"><div class="sp"><div class="big${live ? '' : ' danger'}">${go}</div>
<div class="sub">${hm(p.arriveAt)} 도착 · ${p.minutes}분${est ? ' · 일부 추정' : ''}</div></div>${right}</div>
<div class="legs">${p.legs.map(legHTML).join('')}</div></div>`
}

/**
 * 다음 일정 카드 (등록한 일정이 있을 때). t: app.js nextTrip() 결과
 * 출발 시각은 카카오 소요시간(지금 조회 기준) 추정 → 항상 "추정" 표시
 */
function tripCard (t, nowMs) {
  if (!t) return ''
  if (!t.title) return t.error ? `<div class="msg danger">다음 일정을 불러오지 못했어요 (${esc(t.error)})</div>` : ''
  const head = `<div class="h">다음 일정<small>${t.departAt ? '카카오 예상 · 지금 조회 기준' : ''}</small></div>`
  const name = `<div style="font-weight:600">${esc(t.title)}</div><div class="sub">${esc(t.when)} · ${esc(t.dest)}</div>`
  let body
  if (t.later) body = '<div class="sub" style="margin-top:10px">일정 24시간 전부터 출발 시각을 계산해요</div>'
  else if (t.error) body = `<div class="danger" style="margin-top:10px">경로 조회 불가 (${esc(t.error)})</div>`
  else {
    const late = t.departAt <= nowMs
    const right = late
      ? '<div class="count hot"><b>지금</b><span class="tiny">늦을 수 있어요</span></div>'
      : `<div class="count" data-leave="${t.departAt}"><b>${Math.round((t.departAt - nowMs) / 60000)}분 후</b><span class="tiny">출발까지</span></div>`
    body = `<div class="flex" style="margin-top:10px"><div class="sp"><div class="big${late ? ' danger' : ''}">${late ? '지금 출발' : hm(t.departAt) + ' 출발'}</div>
<div class="sub">${esc(t.from)}에서 ${t.totalMin}분 · 여유 ${t.margin}분</div></div>${right}</div>
<div class="legs">${(t.legs || []).map(legHTML).join('')}</div>`
  }
  const btns = `<div class="btns">${t.kakaoURL ? '<div class="btn" data-a="tripKakao">카카오맵에서 열기</div>' : ''}<div class="btn" data-a="trip">일정 고치기</div></div>`
  return `<div class="card">${head}${name}${body}${btns}</div>`
}

function weatherCard (wx) {
  if (!wx) return '<div class="msg sub">날씨 조회 중…</div>'
  if (!wx.ok) return `<div class="msg danger">날씨 조회 불가 (${esc(wx.error)})</div>`
  const b = wx.brief
  const h = b.headline
  const arrow = h.tone === 'warm' ? ICON.up : h.tone === 'cold' ? ICON.down : ICON.same
  const um = b.umbrella
  const umItems = um.items.length ? um.items.map(i => `${i.name} ${W.UMBRELLA[i.state].label.replace(/ (권장|주의)$/, '')}`).join(' · ') : ''
  const rows = b.table.map(r => {
    const diff = r.diff == null ? '' : ` <span class="${r.tone}">(${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}°)</span>`
    return `<span class="sub">${esc(r.name)}</span><span><b>${W.deg(r.cur)}</b> <span class="sub">${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}</span>${diff}</span>`
  }).join('')
  return `<div class="card" id="weather">
<div class="h">날씨<small>${esc(wx.place ? wx.place + ' 기준 · ' : '')}${hm(wx.fetchedAt)} 조회${wx.stale ? ' (지난 자료)' : ''}</small></div>
<div class="flex"><span class="temp">${W.deg(b.now.temp)}</span><div class="sp"><div style="font-weight:600">${esc(b.now.sky.word)}</div><div class="sub">체감 ${W.deg(b.now.feel)}${b.now.wind != null ? ' · 바람 ' + Math.round(b.now.wind) + 'm/s' : ''}</div></div>
<div style="text-align:right"><div style="font-weight:600">${W.deg(b.hi)} / ${W.deg(b.lo)}</div><div class="tiny">${esc(b.dayLabel)} 최고 / 최저</div></div></div>
<div class="note ${h.tone}" style="font-weight:600">${arrow} ${esc(h.text)}</div>
<div class="note"><span style="font-weight:600" class="${um.level >= 2 ? 'cold' : ''}">${esc(um.label)}</span>${umItems ? ` <span class="sub">· ${esc(umItems)}</span>` : ''}${b.rain ? ` <span class="sub">· ${esc(b.rain.text)}</span>` : ''}</div>
${b.outfit ? `<div class="note">${esc(b.outfit.lines[0])}<div class="sub">${esc(b.outfit.lines[1] || '')}</div></div>` : ''}
<div class="wx">${rows}</div>
<div class="tiny" style="margin-top:8px">Open-Meteo 예보 · ${b.evening ? '내일과 오늘' : '오늘과 어제'} 같은 시각 비교 · 어제 값은 관측이 아닌 모델값</div></div>`
}

function mineCard (settings, dir, state) {
  const pinned = settings.routes[dir]
  const label = R.DIR_LABEL[dir]
  const rows = []
  rows.push(rowHTML({ a: 'unpin', label: '내 경로', value: pinned ? pinned.summary : '미지정', note: pinned ? '누르면 다시 고르기·해제' : null }))
  if (pinned) {
    pinned.legs.forEach((leg, i) => {
      if (leg.type !== 'BUS') return
      const extra = (leg.extraStops || []).length
      const nos = R.legStops(leg).map(x => x.no).filter(Boolean).join('+')
      // 정류장 이름은 길 수 있어 설명 줄로 (제목이 잘리지 않게)
      rows.push(rowHTML({ a: 'bus:' + i, label: '버스', value: leg.names.join(' · ') || '–', note: (nos ? nos + (extra ? ` 묶음` : '') + ' · ' : '') + leg.from }))
    })
  }
  return `<div class="card"><div class="h">${label} 내 경로<small>알림·위젯에 나오는 경로</small></div>${rows.join('')}
<div class="btns"><span class="btn" data-a="pickAll">전체 경로에서 고르기</span><span class="btn" data-a="kakao">카카오맵에서 열기</span><span class="btn" data-a="notify">${label} 알림 보내기</span></div>
${state.last ? `<div class="tiny" style="margin-top:10px;white-space:pre-line">${esc(state.last.title + '\n' + state.last.body)}</div>` : ''}</div>`
}

/**
 * 목록 줄: 제목 · 값 · (누르는 줄이면 >) 한 줄, 설명은 그 아래 한 줄(전체 폭).
 * 값은 오른쪽에 통째로 (길면 그 줄 안에서만 줄임표). 설명은 제목 칸에 끼워 넣지 않아 갑자기 줄바꿈되지 않는다.
 */
function rowHTML ({ a, label, value, tone, note, chevron = !!a }) {
  return `<div class="row"${a ? ` data-a="${a}"` : ''}><span class="l">${esc(label)}</span><span class="v${tone ? ' ' + tone : ''}">${esc(value)}</span>${chevron ? ICON.chevron : '<span></span>'}${note ? `<div class="n">${esc(note)}</div>` : ''}</div>`
}

/** 화면 안 시트 (iOS 알림창 대신. 웹 화면 위에 다른 화면을 띄우지 않으려고) */
/** 선택지 글자 → [굵은 줄, 작은 설명]: "야근 (퇴근 시각 입력)" / "오늘 13:00 치과 · 경로 있음" */
function optionParts (o) {
  const s = String(o).trim()
  const m = /^(.+?)\s*\(([^()]+)\)$/.exec(s)
  if (m) return [m[1], m[2]]
  const i = s.indexOf(' · ')
  if (i > 0) return [s.slice(0, i), s.slice(i + 3)]
  const j = s.indexOf('  ')
  if (j > 0) return [s.slice(0, j), s.slice(j).trim()]
  return [s, '']
}

const RED_WORDS = /지우기|해제|삭제|모두 지우기/

/** 화면 안 시트 (iOS 알림창 대신. 웹 화면 위에 다른 화면을 띄우지 않으려고) */
function sheetHTML (sh) {
  if (!sh) return ''
  // 긴 안내(통계 등 여러 줄)는 상자에
  const long = sh.message && String(sh.message).split('\n').length > 3
  const head = `<div class="grab"></div><div class="tt">${esc(sh.title)}</div>${sh.message ? `<div class="mm${long ? ' box' : ''}">${esc(sh.message)}</div>` : ''}`
  let body = ''
  if (sh.kind === 'ask' || sh.kind === 'secret') {
    body = `<input id="sheetin" ${sh.kind === 'secret' ? 'type="password" ' : ''}value="${esc(sh.current || '')}" placeholder="${esc(sh.placeholder || '')}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="btn1 ok1" data-a="sheetok">${esc(sh.okLabel || '저장')}</div>`
  } else if (sh.options.length === 1 && !sh.destructive) {
    // 확인 하나뿐(안내): 큰 버튼
    body = `<div class="btn1 ok1" data-a="sheet:0">${esc(sh.options[0])}</div>`
  } else {
    const ops = sh.options.map((o, i) => {
      // 여러 개 고르는 목록("● 고름 / ○ 안 고름")은 동그라미 체크, 나머지는 번호
      const mk = /^([●○])\s*/.exec(String(o))
      const [main, note] = optionParts(mk ? String(o).slice(mk[0].length) : o)
      const red = (sh.destructive && i === 0) || RED_WORDS.test(main)
      const lead = mk ? `<span class="ck${mk[1] === '●' ? ' on' : ''}" aria-label="${mk[1] === '●' ? '고름' : '안 고름'}">${ICON.check}</span>` : `<span class="no">${i + 1}</span>`
      return `<div class="op${red ? ' red' : ''}" data-a="sheet:${i}">${lead}<span class="ot"><b>${esc(main)}</b>${note ? `<span>${esc(note)}</span>` : ''}</span>${mk ? '' : ICON.chevron}</div>`
    }).join('')
    body = `<div class="ops">${ops}</div>`
  }
  const cancel = sh.noCancel ? '' : '<div class="btn1 cx" data-a="sheet:-1">취소</div>'
  return `<div class="dim" data-a="sheet:-1"><div class="sheet" data-a="noop">${head}${body}${cancel}</div></div>`
}

/** 설정 화면 본문 (순수 함수). info: app.js homeActions.settingsInfo() — 키 값은 없고 "저장됨/없음"만 */
function settingsBody (info) {
  const row = (a, label, value, tone, note) => rowHTML({ a, label, value, tone, note })
  const card = (title, rows, sub) => `<div class="card"><div class="h">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${rows.join('')}</div>`
  const plain = (label, value, tone) => rowHTML({ label, value, tone })
  // 긴 값(오늘 호출 수 등): 제목 아래 줄에 통째로
  const long = (label, value) => `<div class="row"><span class="l">${esc(label)}</span><span></span><span></span><div class="n full">${esc(value)}</div></div>`
  const up = info.update || {}
  return [
    `<div class="top"><span class="ib" data-a="back" aria-label="뒤로">${ICON.back}</span><div class="sp" style="font-size:20px;font-weight:700">설정</div></div>`,
    card('장소', [row('set:home', '집', info.places.home || '미지정', info.places.home ? '' : 'danger'), row('set:work', '회사', info.places.work || '미지정', info.places.work ? '' : 'danger')], '좌표는 이 아이폰에만'),
    info.work ? card('근무', [
      row('day', '오늘 근무', info.today ? info.today.label : '평소 근무', '', '야근·반차·재택·출장·휴가'),
      row('work:hours', '근무시간', `${info.work.start}–${info.work.end}`, '', '출퇴근 시간대: 시작 2시간 전 · 끝 2시간 뒤'),
      row('work:lunch', '점심시간', `${info.work.lunchStart}–${info.work.lunchEnd}`, '', '반차 계산에 써요'),
      row('tog:live', '이동 중엔 지금 위치에서', info.liveRoute ? '켜짐' : '꺼짐', '', '출퇴근 중 집·회사 밖일 때 · 위치 저장 안 함')
    ], '출퇴근 시간대 기준') : '',
    info.plans != null ? card('일정 경로', [
      row('agenda', '미리 알림·캘린더 일정', info.plans ? `${info.plans}개 등록` : '등록 없음', '', '경로 붙일 일정 고르기 · 홈 위 달력 버튼과 같아요'),
      rowHTML({ label: '위젯에서 일정 읽기', value: info.agendaWidget ? (info.agendaWidget.ok ? '확인됨' : '안 됨') : '아직 모름', tone: info.agendaWidget ? (info.agendaWidget.ok ? 'ok' : 'caution') : '', note: info.agendaWidget && !info.agendaWidget.ok ? info.agendaWidget.error : '등록 일정이 있으면 위젯이 갱신될 때 확인해요' })
    ], '이 아이폰에만 저장') : '',
    info.log ? card('출퇴근 기록', [
      row('log', '오늘', info.log.short || '없음', '', info.log.today || '누르면 보기·고치기 (지난 날도)'),
      row('stats', '통계', info.log.avg || '기록 모으는 중', '', '최근 30일 평균 · 요일별 · 튀는 날 빼고'),
      row('tog:logloc', '위치로 자동 추정', info.logByLocation ? '켜짐' : '꺼짐', '', '출퇴근 시간대에 본 집·회사·밖으로 짐작')
    ], '좌표는 저장 안 함') : '',
    card('API 키', info.keys.map(k => row('key:' + k.name, k.label, k.has ? '저장됨' : '없음', k.has ? 'ok' : 'danger', k.use)), '값은 보여 주지 않아요'),
    card('알림', [row('tog:skip', '주말·공휴일엔 알림 안 보냄', info.skipHolidays ? '켜짐' : '꺼짐', '', '자동 실행일 때만'), row('docs', '출퇴근 시간 자동 알림 만들기', '안내', '', '단축어 설정 문서')]),
    card('위젯', [
      row('tog:tap', '경로 카드를 누르면', info.widgetTap === 'kakao' ? '카카오맵 경로' : '앱 경로 화면', '', '날씨 카드는 항상 My Daily 날씨'),
      row('tog:bg', '위젯 배경', info.widgetBg === 'glass' ? '투명(유리)' : '기본', '', info.glassOk ? '배경화면이 비치는 유리 효과' : '투명(유리)은 iOS 27.2 이상에서만')
    ]),
    card('앱 화면', [row('tog:view', '앱을 열면', info.appView === 'list' ? '목록 화면' : '카드 화면', '', '다음에 앱을 열 때부터')]),
    info.legacy ? card('정리', [row('legacy', '예전 버전 데이터 지우기', '', 'danger', '이제 쓰지 않는 기록')]) : '',
    card('정보', [plain('버전', info.version), plain('업데이트', up.text || '–', up.level === 'warn' ? 'caution' : up.level === 'ok' ? 'ok' : ''), plain('로더', info.loader), long('오늘 호출 수', (info.usage || '–').split(' · ').join('\n'))])
  ].join('\n')
}

/**
 * 홈 화면 본문 (순수 함수) — 처음엔 homeHTML 로 통째로, 그다음부터는 __render 로 본문만 바꾼다
 * @param {object} state { dir, section, result, loading, weather, last }
 * @param {object} settings
 * @param {number} nowMs
 */
function homeBody (state, settings, nowMs) {
  if (state.view === 'settings' && state.info) return settingsBody(state.info) + '\n' + sheetHTML(state.sheet)
  const res = state.result
  const parts = []
  parts.push(`<div class="top"><div class="seg"><b data-a="dir:toWork" class="${state.dir === 'toWork' ? 'on' : ''}">출근</b><b data-a="dir:toHome" class="${state.dir === 'toHome' ? 'on' : ''}">퇴근</b></div>
<span class="ib" data-a="refresh" aria-label="새로고침">${ICON.refresh}</span><span class="ib" data-a="agenda" aria-label="일정 경로">${ICON.cal}</span><span class="ib" data-a="settings" aria-label="설정">${ICON.gear}</span></div>`)
  // 오늘 근무 상태 (누르면 야근·반차 등 고르기)
  if (state.today) parts.push(`<div class="today" data-a="day"><div class="sp"><span class="tiny">오늘 근무</span> <b>${esc(state.today.label)}</b><div class="tiny">${esc(state.today.detail)}</div>${state.today.rec ? `<div class="tiny">${esc(state.today.rec)}</div>` : ''}</div>${ICON.chevron}</div>`)
  const routes = []
  const fromHere = res && res.fromHere && !state.loading
  const ends = state.dir === 'toWork' ? (fromHere ? '지금 위치 → 회사' : '집 → 회사') : (fromHere ? '지금 위치 → 집' : '회사 → 집')
  routes.push(`<div class="h" style="margin:2px 4px 8px">${ends}<small>${res && res.fetchedAt && !state.loading ? hm(res.fetchedAt) + ' 조회' : ''}</small></div>`)
  if (state.loading) routes.push('<div class="msg sub">경로 조회 중…</div>')
  else if (res && !res.ok) {
    routes.push(`<div class="msg danger">경로 조회 불가 (${esc(res.error)})</div>`)
    if (res.personal) routes.push(`<div class="msg caution">${esc(res.personal)}</div>`)
  }
  else if (res) {
    if (res.hereNote) routes.push(`<div class="msg caution">${esc(res.hereNote)}</div>`)
    if (res.mineMissing) routes.push('<div class="msg caution">이번 조회에서 내 경로를 못 찾았어요 (카카오 경로 목록에 없음)</div>')
    res.list.forEach((ch, i) => routes.push(routeCard(ch, i, res.fetchedAt || nowMs)))
  }
  const wx = weatherCard(state.weather)
  // 다음 일정: 출발이 3시간 안이면 맨 위, 아니면 경로 아래
  const trip = tripCard(state.trip, nowMs)
  const soon = state.trip && (state.section === 'trip' || (state.trip.departAt && state.trip.departAt - nowMs <= 3 * 3600000))
  if (soon) parts.push(trip)
  if (state.section === 'weather') parts.push(wx, ...routes)
  else parts.push(...routes, wx)
  if (!soon) parts.push(trip)
  parts.push(mineCard(settings, state.dir, state))
  parts.push('<div class="foot">경로 카드를 누르면 내 경로 지정·카카오맵<br>실시간: 버스·지하철 도착 정보 · 추정: 카카오 소요시간 기준</div>')
  parts.push(sheetHTML(state.sheet))
  return parts.join('\n')
}

/** 홈 화면 HTML 전체 (처음 한 번) */
function homeHTML (state, settings, nowMs, ver = 0) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta name="color-scheme" content="light dark"><style>${CSS}</style></head><body data-ver="${ver}"><div id="root">${homeBody(state, settings, nowMs)}</div><script>${PAGE_JS}</script></body></html>`
}

/**
 * 누름 기다리기 (페이지 쪽은 PAGE_JS 의 클릭 처리).
 * - 화면 판(ver)이 기대와 다르면 바로 '__retry' (아직 새 본문이 안 들어간 경우)
 * - 기다리는 동안 이미 누른 게 있으면 그것을 바로 돌려준다
 * - 흐리게 해 둔 곳(취소한 메뉴 등)은 원래대로
 */
const waitJS = ver => `(function(){var b=document.body;if(!b||b.getAttribute('data-ver')!=='${ver}'||!window.__render){completion('__retry');return}
document.querySelectorAll('.busy').forEach(function(x){x.classList.remove('busy')});
if(window.__q){var a=window.__q;window.__q=null;completion(a);return}
window.__cb=completion})()`

const pause = ms => new Promise(resolve => typeof Timer !== 'undefined' ? Timer.schedule(ms, false, resolve) : setTimeout(resolve, ms))

/**
 * 홈 화면 실행 (Scriptable). 화면을 닫으면 끝난다.
 * 화면은 처음 한 번만 loadHTML 하고, 그다음은 본문만 바꾼다(evaluateJavaScript → __render).
 * 페이지를 새로 불러오지 않으므로 "불러오는 중에 누름 기다리기가 옛 페이지에 붙는" 문제가 없다.
 * @param {object} act app.js homeActions
 */
async function runHome (env, act, dir, section) {
  const state = { section: section === 'weather' || section === 'trip' ? section : 'route', dir, result: null, loading: true, weather: null, last: null }
  const wv = new WebView()
  let ver = 0
  await wv.loadHTML(homeHTML(state, env.settings(), Date.now(), ver))
  let closed = false
  const shown = wv.present(true).then(() => { closed = true; return 'close' })
  const draw = async () => {
    ver++
    const js = `__render(${JSON.stringify(homeBody(state, env.settings(), Date.now()))}, ${ver})`
    await wv.evaluateJavaScript(js).catch(() => null)
  }
  const waitTap = async () => {
    for (let n = 0; n < 30; n++) {
      if (closed) return 'close'
      const a = await Promise.race([shown, wv.evaluateJavaScript(waitJS(ver), true).catch(() => '__retry')])
      if (a !== '__retry') return a
      await pause(200)
      await draw()
    }
    return 'close'
  }
  // 메뉴·확인창을 화면 안 시트로 (app.js 의 메뉴 함수들이 env.ui 를 쓴다)
  const sheet = async sh => {
    state.sheet = sh
    await draw()
    const a = await waitTap()
    state.sheet = null
    if (a === 'close') { closed = true; return { i: -1 } }
    await draw()
    const [k, v] = String(a).split(/:(.*)/s)
    if (k === 'sheet') return { i: Number(v) }
    if (k === 'sheetok') return { i: 0, value: v }
    return { i: -1 }
  }
  env.ui = {
    choose: async (title, options, message) => (await sheet({ title, message, options })).i,
    confirm: async (title, message, okLabel = '확인', destructive = false) => (await sheet({ title, message, options: [okLabel], destructive })).i === 0,
    notice: async (title, message) => { await sheet({ title, message, options: ['확인'], noCancel: true }) },
    ask: async (title, message, current, placeholder) => { const r = await sheet({ kind: 'ask', title, message, current, placeholder }); return r.i === 0 ? r.value : null },
    // 키 입력: 가려진 칸. 값은 바로 Keychain 으로 가고 화면에는 다시 넣지 않는다
    askSecret: async (title, message) => { const r = await sheet({ kind: 'secret', title, message, placeholder: '키 붙여넣기' }); return r.i === 0 ? r.value : null }
  }
  try {
    return await homeLoop()
  } finally {
    delete env.ui
  }

  async function homeLoop () {
    const today = () => (act.today ? act.today() : Promise.resolve(null)).then(t => { state.today = t }, () => null)
    const td = today()
    const wx = act.weather().then(w => { state.weather = w }, e => { state.weather = { ok: false, error: String((e && e.message) || e) } })
    const loadTrip = () => (act.nextTrip ? act.nextTrip() : Promise.resolve(null)).then(t => { state.trip = t }, () => null)
    const tp = loadTrip()
    // 경로 조회는 방향별로 이번 실행 동안만 기억 (90초 안에 방향을 다시 바꾸면 다시 부르지 않음). 저장은 안 함
    const memo = {}
    const loadRoute = async (force = true) => {
      const m = memo[state.dir]
      if (!force && m && Date.now() - m.at < 90000) { state.result = m.result; return }
      state.loading = true
      await draw()
      try { state.result = await act.load(state) } finally { state.loading = false }
      memo[state.dir] = { at: Date.now(), result: state.result }
    }
    const reloadAll = async () => { for (const k of Object.keys(memo)) delete memo[k]; await loadRoute() }
    await loadRoute()
    await wx
    await td
    await tp
    for (;;) {
      if (closed) break
      if (state.view === 'settings') state.info = { ...act.settingsInfo(), today: state.today }
      await draw()
      const a = await waitTap()
      if (a === 'close' || closed) break
      const [name, arg] = String(a).split(':')
      if (name === 'settings') { state.view = 'settings'; state.keyBefore = act.routeKey() } else if (name === 'back') {
        state.view = 'home'
        // 집·회사·키·내 경로가 바뀌었을 때만 다시 조회
        if (act.routeKey() !== state.keyBefore) await reloadAll()
      } else if (name === 'day') {
        // 근무 상태가 바뀌면 시간대·지금 위치 계산이 달라지므로 다시 조회 (설정 화면에서는 돌아갈 때)
        if (await act.day()) { await today(); if (state.view === 'settings') state.keyBefore = null; else await reloadAll() }
      } else if (name === 'work') { if (await act.work(arg)) { await today(); state.keyBefore = null } } else if (name === 'set') await act.place(arg)
      else if (name === 'key') await act.key(arg)
      else if (name === 'tog') act.toggle(arg)
      else if (name === 'docs') act.docs()
      else if (name === 'agenda') { if (await act.agenda()) await loadTrip() } else if (name === 'trip') { if (state.trip && await act.trip(state.trip.key)) await loadTrip() } else if (name === 'tripKakao') act.tripKakao(state.trip)
      else if (name === 'log') { if (await act.log()) await today() } else if (name === 'stats') await act.stats()
      else if (name === 'legacy') await act.legacy()
      else if (name === 'dir') { if (arg !== state.dir) { state.dir = arg; state.result = null; await loadRoute(false) } } else if (name === 'refresh') await Promise.all([loadRoute(), loadTrip()])
      else if (name === 'choice') { if (await act.choice(state, Number(arg))) await reloadAll() } else if (name === 'bus') { const k = act.routeKey(); await act.bus(state, Number(arg)); if (act.routeKey() !== k) await loadRoute() }
      else if (name === 'pickAll') { if (await act.pickAll(state)) await reloadAll() } else if (name === 'unpin') { if (await act.unpin(state)) await reloadAll() } else if (name === 'kakao') await act.kakao(state)
      else if (name === 'notify') state.last = await act.notify(state.dir)
    }
    return { dir: state.dir }
  }
}

module.exports = { settingsBody, homeHTML, homeBody, runHome, esc, waitJS }

  },
  "ui/kit": function (module, exports, require) {
// 앱 화면 공통 도구 (Scriptable 전역 사용: UITable, UITableRow, UITableCell, Alert, Color, Font)

const PALETTE = {
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  // 다크 모드: 기본 줄(검정)과 경로 덩어리·구획 제목 띠가 확실히 다르게. 띠는 보라 기운으로 색 자체를 바꾼다
  card: ['#F2F2F7', '#26262B'],
  band: ['#E4E3F7', '#2F2D66'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF']
}

function color (name) {
  if (typeof name === 'string' && name[0] === '#') return new Color(name)
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

/** 제목 줄 */
function header (table, title, subtitle) {
  const r = new UITableRow()
  r.isHeader = true
  r.height = subtitle ? 62 : 46
  r.backgroundColor = color('band')
  const c = r.addText(title, subtitle || null)
  c.titleFont = Font.boldSystemFont(20)
  if (subtitle) { c.subtitleFont = Font.systemFont(13); c.subtitleColor = color('sub') }
  table.addRow(r)
  return r
}

/** 왼쪽 이름, 오른쪽 값 */
function kv (table, label, value, opts = {}) {
  const r = new UITableRow()
  r.height = opts.note ? 56 : 44
  const l = r.addText(label, opts.note || null)
  l.widthWeight = 50
  l.titleFont = Font.systemFont(15)
  if (opts.note) { l.subtitleFont = Font.systemFont(12); l.subtitleColor = color('sub') }
  const v = r.addText(value == null ? '–' : String(value))
  v.widthWeight = 50
  v.rightAligned()
  v.titleFont = Font.semiboldSystemFont(15)
  v.titleColor = color(opts.tone || 'ink')
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

function fontOf (size, weight) {
  return weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
}

/**
 * 여러 칸 한 줄. cells: [{ text, sub, size, weight, tone, w(비율), right }]
 * tone 은 팔레트 이름 또는 '#RRGGBB'
 */
function cells (table, list, opts = {}) {
  const r = new UITableRow()
  r.height = opts.height || 44
  for (const c of list) {
    const cell = r.addText(String(c.text == null ? '–' : c.text), c.sub || null)
    if (c.w) cell.widthWeight = c.w
    if (c.right) cell.rightAligned()
    cell.titleFont = fontOf(c.size || 15, c.weight)
    cell.titleColor = color(c.tone || 'ink')
    if (c.sub) { cell.subtitleFont = fontOf(c.subSize || 12, c.subWeight); cell.subtitleColor = color(c.subTone || 'sub') }
  }
  if (opts.bg) r.backgroundColor = color(opts.bg)
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 한 줄 문장 (여러 줄 허용) */
function line (table, s, opts = {}) {
  const r = new UITableRow()
  r.height = opts.height || 44
  const c = r.addText(s, opts.sub || null)
  c.titleFont = opts.bold ? Font.semiboldSystemFont(15) : Font.systemFont(opts.small ? 13 : 15)
  c.titleColor = color(opts.tone || (opts.small ? 'sub' : 'ink'))
  if (opts.sub) { c.subtitleFont = Font.systemFont(12); c.subtitleColor = color('sub') }
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 누르는 줄 (파란 글자) */
function action (table, title, onSelect, opts = {}) {
  return line(table, title, { ...opts, tone: opts.destructive ? 'danger' : 'accent', bold: true, onSelect })
}

function space (table, h = 20) {
  const r = new UITableRow()
  r.height = h
  table.addRow(r)
}

async function confirm (title, message, okLabel = '확인', destructive = false) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  if (destructive) a.addDestructiveAction(okLabel)
  else a.addAction(okLabel)
  a.addCancelAction('취소')
  return (await a.presentAlert()) === 0
}

async function notice (title, message) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  a.addAction('확인')
  await a.presentAlert()
}

/** 선택지 시트. 취소하면 -1 */
async function choose (title, options, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  for (const o of options) a.addAction(o)
  a.addCancelAction('취소')
  return a.presentSheet()
}

/** 글자 입력. 취소하면 null */
async function ask (title, message, current, placeholder) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addTextField(placeholder || '', current || '')
  a.addAction('저장')
  a.addCancelAction('취소')
  if ((await a.presentAlert()) === -1) return null
  return a.textFieldValue(0)
}

/** 비밀 글자 입력 (가려진 칸). 취소하면 null */
async function askSecret (title, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addSecureTextField('키', '')
  a.addAction('저장')
  a.addCancelAction('취소')
  if ((await a.presentAlert()) === -1) return null
  return a.textFieldValue(0)
}

module.exports = { askSecret, cells, header, kv, line, action, space, confirm, notice, choose, ask, color }

  },
  "ui/widget": function (module, exports, require) {
// 홈 화면 위젯 — "내 경로" 하나, 큰 위젯은 날씨 포함
// Scriptable 전역 사용: ListWidget, WidgetStack, Color, Font, SFSymbol, Size, URLScheme
//
// 규칙: 카드는 한 겹(구획 단위), 카드 안에는 노선 배지 같은 작은 표식만. 색만으로 상태를 구분하지 않는다
// (노선 배지에는 번호 글자, 구간마다 "실시간/추정/막차" 글자), 이모지 없음.
// 카드마다 누르면 가는 곳이 다르다: 날씨 카드 → 앱 날씨, 경로 카드 → 앱 경로(설정에 따라 카카오맵 경로).
// 작은 위젯은 iOS 제한으로 위젯 전체가 한 곳으로만 간다.
//
//   ┌ 날씨 카드 ───────────────────────┐   (큰 위젯 이상)
//   │ 5° 이슬비 · 오늘 최고 5° 최저 4°  │
//   │ = 어제와 비슷해요       우산 필요 │
//   └──────────────────────────────────┘
//   ┌ 경로 카드 ───────────────────────┐
//   │ 출근 · 내 경로                    │
//   │ 11:27 출발          출발까지 8:41 │
//   │ 12:35 도착 · 일부 추정            │
//   │ [100·200] 정류장      11:27 실시간 │
//   └──────────────────────────────────┘
//   교통 11:18 · 날씨 11:07 조회          ⟳   (새로고침 아이콘, 오른쪽 아래)

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')

const PALETTE = {
  // 다크 모드: 바탕은 더 어둡게, 카드는 더 밝게 + 테두리로 구획이 보이게
  bg: ['#FFFFFF', '#000000'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2'],
  card: ['#F2F2F7', '#232326'],
  line: ['#E5E5EA', '#48484A'],
  btn: ['#E5E5EA', '#3A3A3C']
}
// 투명(유리) 배경: 배경화면이 비치고 iOS 가 유리 효과를 입힌다. 카드·버튼은 반투명으로(배경을 가리지 않게),
// 배경화면 밝기를 알 수 없으므로 보조 글자는 대비를 높인다. [밝은 색, 어두운 색, 밝은 투명도, 어두운 투명도]
const GLASS_PALETTE = {
  sub: ['#3A3A3C', '#D1D1D6'],
  // 글자가 배경화면에 묻히지 않게 카드는 꽤 불투명하게 (밝게: 흰색 72%, 어둡게: 거의 검정 62%)
  card: ['#FFFFFF', '#1C1C1E', 0.72, 0.62],
  // 카드 가장자리(세로 테두리 포함)가 보이게 테두리를 진하게
  line: ['#FFFFFF', '#FFFFFF', 0.95, 0.32],
  btn: ['#FFFFFF', '#1C1C1E', 0.72, 0.62]
}
let glass = false
const KIND_TONE = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

function color (name) {
  const p = (glass && GLASS_PALETTE[name]) || PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0], p[2] == null ? 1 : p[2]), new Color(p[1], p[3] == null ? 1 : p[3]))
}

/**
 * 투명 배경을 쓸 수 있는지: Scriptable ListWidget.backgroundStyle = "transparent" 는 iOS 27.2 이상
 * https://scriptable.app/docs/reference/listwidget
 */
function glassSupported () {
  try {
    const v = String(Device.systemVersion()).split('.').map(Number)
    return v[0] > 27 || (v[0] === 27 && (v[1] || 0) >= 2)
  } catch (e) { return false }
}

function font (size, weight) {
  return weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
}

function text (parent, s, size, weight, tone, lines = 1) {
  const t = parent.addText(String(s))
  t.font = font(size, weight)
  t.textColor = typeof tone === 'object' && tone ? tone : color(tone || 'ink')
  t.lineLimit = lines
  t.minimumScaleFactor = 0.7
  return t
}

const hm = ms => formatTime(new Date(ms))

function symbol (parent, name, size, tone) {
  const sym = SFSymbol.named(name) || SFSymbol.named('questionmark.circle')
  sym.applyFont(Font.systemFont(size))
  const img = parent.addImage(sym.image)
  img.imageSize = new Size(size + 2, size + 2)
  img.tintColor = color(tone || 'ink')
  return img
}

/** 밝은 노선색(노랑 등) 위에는 검은 글자 */
function inkOn (hex) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#1C1C1E' : '#FFFFFF'
}

/** 노선 배지: 노선색 둥근 칸 + 번호 */
function badge (parent, l, size) {
  const st = R.lineStyle(l)
  const b = parent.addStack()
  b.backgroundColor = new Color(st.color)
  b.cornerRadius = 5
  b.setPadding(1, 5, 1, 5)
  b.centerAlignContent()
  text(b, st.label, size, 'bold', new Color(inkOn(st.color)))
  return b
}

/** 구간 한 줄: [배지] 정류장 ……… 11:52 추정. withAlt 면 다른 버스의 다음 차를 작은 글자로 한 줄 더 */
function legRow (w, l, withAlt) {
  const row = w.addStack()
  row.centerAlignContent()
  badge(row, l, 11)
  row.addSpacer(6)
  const realtime = l.kind === 'realtime'
  text(row, l.from, 13, null, realtime ? 'ink' : 'sub')
  row.addSpacer()
  text(row, hm(l.boardAt), 14, 'semibold', realtime ? 'ink' : 'sub')
  row.addSpacer(5)
  const kind = R.kindLabel(l)
  const tag = row.addStack()
  tag.size = new Size(30, 0)
  tag.addSpacer()
  text(tag, kind, 10, 'semibold', KIND_TONE[kind])
  if (withAlt && (l.alt || l.missing)) {
    const a = w.addStack()
    a.setPadding(0, 2, 0, 0)
    text(a, l.alt ? R.altText(l.alt) : `${l.missing.join('·')} 도착정보 없음`, 11, null, 'sub')
  }
  return row
}

/** 큰 글자 줄: 왼쪽 출발(또는 도착) 시각, 오른쪽 남은 시간 카운트다운. 둘째 줄 내용을 돌려준다 */
function hero (w, v, size) {
  const p = v.mine.plan
  const row = w.addStack()
  row.centerAlignContent()
  if (!p.firstRealtime) {
    text(row, `${hm(p.arriveAt)} 도착`, size, 'bold', 'ink')
    return ['지금 출발 기준 · 추정', 'caution']
  }
  const left = p.leaveBy - Date.now()
  const soon = left < 60000
  text(row, soon ? '지금 출발' : `${hm(p.leaveBy)} 출발`, size, 'bold', soon ? 'danger' : 'ink')
  if (!soon) {
    // 카운트다운: 위젯이 다시 그려지지 않아도 iOS가 줄여 준다 (WidgetDate 타이머 표시)
    row.addSpacer()
    const right = row.addStack()
    right.layoutVertically()
    const lab = right.addStack()
    lab.addSpacer()
    text(lab, '출발까지', 10, null, 'sub')
    const d = right.addDate(new Date(p.leaveBy))
    d.applyTimerStyle()
    d.rightAlignText()
    d.font = Font.semiboldSystemFont(size >= 26 ? 20 : 15)
    d.textColor = color(left < 5 * 60000 ? 'danger' : 'accent')
    d.lineLimit = 1
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  return [`${hm(p.arriveAt)} 도착${est ? ' · 일부 추정' : ''}`, 'sub']
}

/**
 * 일정 경로 큰 글자 줄: "13:08 출발" + 출발까지 타이머 (출발 시각이 지났으면 "지금 출발").
 * 출발 시각은 카카오 소요시간(조회 시점 기준) 추정 → 둘째 줄에 "추정"
 */
function tripHero (w, t, size) {
  const row = w.addStack()
  row.centerAlignContent()
  const left = t.departAt - Date.now()
  const late = left < 60000
  text(row, late ? '지금 출발' : `${hm(t.departAt)} 출발`, size, 'bold', late ? 'danger' : 'ink')
  if (!late) {
    row.addSpacer()
    const right = row.addStack()
    right.layoutVertically()
    const lab = right.addStack()
    lab.addSpacer()
    text(lab, '출발까지', 10, null, 'sub')
    const d = right.addDate(new Date(t.departAt))
    d.applyTimerStyle()
    d.rightAlignText()
    d.font = Font.semiboldSystemFont(size >= 26 ? 20 : 15)
    d.textColor = color(left < 15 * 60000 ? 'danger' : 'accent')
    d.lineLimit = 1
  }
  return [`${hm(t.at)} ${t.dest} · ${t.totalMin}분 · 추정`, late ? 'danger' : 'caution']
}

/** 일정 경로 카드 내용 */
function tripBody (c, t, family) {
  const medium = family === 'medium'
  const tall = /^extraLarge/.test(family || '')
  const head = c.addStack()
  head.centerAlignContent()
  symbol(head, 'calendar', 12, 'accent')
  head.addSpacer(4)
  text(head, `일정 · ${t.title}`, 13, 'semibold', 'accent')
  head.addSpacer()
  c.addSpacer(medium ? 2 : 4)
  if (t.error) {
    text(c, `${hm(t.at)} ${t.title}`, 15, 'semibold', 'ink')
    text(c, `경로 조회 불가 (${t.error})`, 12, null, 'danger', 2)
    return
  }
  const line2 = tripHero(c, t, medium ? 24 : 30)
  text(c, line2[0], medium ? 12 : 14, 'semibold', line2[1])
  c.addSpacer(medium ? 4 : 8)
  const legs = (t.legs || []).slice(0, tall ? 8 : medium ? 2 : 4)
  legs.forEach((l, i) => { legRow(c, l, false); if (i < legs.length - 1) c.addSpacer(medium ? 1 : 5) })
  if (!medium) {
    c.addSpacer(4)
    text(c, `${t.from}에서 · 여유 ${t.margin}분 · 카카오 예상`, 11, null, 'sub')
  }
}

/** 날씨 2줄: '3° 맑음 · 오늘 8° / -2°' / '어제보다 4°C 추워요 …… 우산 필요 없음' */
function weatherRows (w, wx, extra) {
  if (!wx || !wx.ok) {
    text(w, '날씨 조회 불가' + (wx && wx.error ? ` (${wx.error})` : ''), 12, null, 'sub')
    return
  }
  const b = wx.brief
  const r1 = w.addStack()
  r1.centerAlignContent()
  symbol(r1, b.now.sky.symbol, 18, 'ink')
  r1.addSpacer(6)
  text(r1, W.deg(b.now.temp), 22, 'bold', 'ink')
  r1.addSpacer(6)
  text(r1, `${b.now.sky.word} · ${b.dayLabel} 최고 ${W.deg(b.hi)} 최저 ${W.deg(b.lo)}`, 13, null, 'sub')
  w.addSpacer(2)
  const r2 = w.addStack()
  r2.centerAlignContent()
  const h = b.headline
  symbol(r2, h.tone === 'warm' ? 'arrow.up' : h.tone === 'cold' ? 'arrow.down' : 'equal', 11, h.tone)
  r2.addSpacer(4)
  text(r2, h.text, 13, 'semibold', h.tone)
  r2.addSpacer()
  symbol(r2, b.umbrella.symbol, 12, b.umbrella.level >= 2 ? 'cold' : 'sub')
  r2.addSpacer(3)
  text(r2, b.umbrella.label, 13, b.umbrella.level >= 1 ? 'semibold' : null, b.umbrella.level >= 2 ? 'cold' : b.umbrella.level >= 1 ? 'ink' : 'sub')
  if (extra && b.outfit) {
    w.addSpacer(2)
    text(w, [b.outfit.lines[0], b.rain && b.rain.text].filter(Boolean).join(' · '), 12, null, 'sub')
  }
}

/** 팔레트 색을 옅게 (아이콘 칸 바탕) */
function tint (name, alpha) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0], alpha), new Color(p[1], alpha))
}

/** 아이콘 칸(둥근 네모, 옅은 색 바탕) + 제목·설명 두 줄 */
function infoRow (w, sym, tone, title, sub, titleTone) {
  const row = w.addStack()
  row.centerAlignContent()
  const tile = row.addStack()
  tile.size = new Size(30, 30)
  tile.cornerRadius = 8
  tile.backgroundColor = tint(tone === 'sub' ? 'sub' : tone, 0.18)
  tile.centerAlignContent()
  tile.addSpacer()
  symbol(tile, sym, 15, tone)
  tile.addSpacer()
  row.addSpacer(10)
  const col = row.addStack()
  col.layoutVertically()
  text(col, title, 14, 'semibold', titleTone || 'ink')
  if (sub) text(col, sub, 12, null, 'sub')
  row.addSpacer()
  return row
}

/** 세로 스택 안에서 가운데 맞춘 한 줄 */
function center (col, fill) {
  const line = col.addStack()
  line.centerAlignContent()
  line.addSpacer()
  fill(line)
  line.addSpacer()
  return line
}

/** 큰 위젯 아래쪽: 우산 시간대·옷차림. 세로로 긴 위젯은 시간대 비교표까지 */
function weatherDetail (w, wx, tall) {
  if (!wx || !wx.ok) return
  const b = wx.brief
  text(w, `${b.dayLabel} 날씨`, 12, 'semibold', 'accent')
  w.addSpacer(6)
  // 아이콘 칸 + 제목·설명 2줄 (우산 / 옷차림). 색만으로 구분하지 않게 제목 글자에 상태를 쓴다
  const u = b.umbrella
  const where = u.items.filter(i => W.UMBRELLA[i.state].level >= 1).map(i => i.name).join('·')
  const umbTone = u.level >= 2 ? 'cold' : u.level >= 1 ? 'accent' : 'sub'
  infoRow(w, u.symbol, umbTone, u.label, u.level >= 1 ? [where, b.rain && b.rain.text].filter(Boolean).join(' · ') : (b.rain ? b.rain.text : '비 소식 없음'), u.level >= 2 ? 'cold' : 'ink')
  if (b.outfit) {
    w.addSpacer(6)
    infoRow(w, 'tshirt', 'accent', b.outfit.lines[0], b.outfit.lines[1] || '', 'ink')
  }
  if (!tall) return
  w.addSpacer(10)
  text(w, b.evening ? '내일과 오늘 같은 시각' : '오늘과 어제 같은 시각', 12, 'semibold', 'accent')
  w.addSpacer(6)
  // 시각 4칸 (아침·점심·저녁·밤): 하늘 아이콘 · 기온 · 전날보다 ↑/↓ 몇 도 (색 + 화살표 + 글자)
  const row = w.addStack()
  row.topAlignContent()
  b.table.forEach((r, i) => {
    if (i) row.addSpacer()
    const col = row.addStack()
    col.layoutVertically()
    col.centerAlignContent()
    const [label, time] = r.name.split(' ')
    center(col, c => text(c, label, 12, 'semibold', 'ink'))
    center(col, c => text(c, time || '', 10, null, 'sub'))
    col.addSpacer(4)
    center(col, c => symbol(c, r.sky ? r.sky.symbol : 'questionmark.circle', 18, 'ink'))
    // 비 올 확률 30% 이상만 (칸 높이를 맞추려고 없으면 빈 줄)
    center(col, c => text(c, r.pop != null && r.pop >= 30 ? `${Math.round(r.pop)}%` : ' ', 10, 'semibold', 'cold'))
    center(col, c => text(c, W.deg(r.cur), 17, 'bold', 'ink'))
    center(col, c => {
      if (r.diff == null) { text(c, '–', 11, null, 'sub'); return }
      const n = Math.round(Math.abs(r.diff))
      if (r.tone !== 'same') { symbol(c, r.tone === 'warm' ? 'arrow.up' : 'arrow.down', 9, r.tone); c.addSpacer(1) }
      text(c, r.tone === 'same' ? '비슷' : `${n}°`, 11, 'semibold', r.tone === 'same' ? 'sub' : r.tone)
    })
    center(col, c => text(c, `${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}`, 10, null, 'sub'))
  })
}

/** 카드 하나: 옅은 회색 둥근 상자 (가로로 꽉 차게). 누르면 url 로 */
function card (w, url, pad) {
  const outer = w.addStack()
  outer.backgroundColor = color('card')
  outer.borderColor = color('line')
  outer.borderWidth = glass ? 1.5 : 1
  // 위젯 모서리(약 22pt)와 같은 중심의 곡선이 되도록: 카드 곡률 ≈ 위젯 곡률 − 바깥 여백(8)
  outer.cornerRadius = 15
  outer.setPadding(pad, pad + 4, pad, pad + 4)
  if (url) outer.url = url
  const inner = outer.addStack()
  inner.layoutVertically()
  outer.addSpacer()
  return inner
}

/**
 * 새로고침 아이콘 (iOS 17·최신 Scriptable). 글자 없이 화살표 아이콘만.
 * setAction: 스택 내용(아이콘)을 버튼 모양으로 쓰고, 누르면 위젯에서 스크립트를 다시 실행한다.
 * setAction 이 없는 버전은 글자 버튼(addRefreshButton)으로, 둘 다 없으면 false.
 */
function refreshIcon (parent, size = 26) {
  const b = parent.addStack()
  if (typeof b.setAction === 'function') {
    // 카카오맵 위젯처럼 회색 동그라미 버튼: 누르는 동안 iOS 가 버튼을 흐리게 해 눌린 게 보인다
    b.size = new Size(size, size)
    b.cornerRadius = size / 2
    b.backgroundColor = color('btn')
    b.centerAlignContent()
    b.addSpacer()
    symbol(b, 'arrow.clockwise', Math.round(size * 0.46), 'ink')
    b.addSpacer()
    b.setAction('새로고침', { id: 'refresh' })
    return true
  }
  if (typeof parent.addRefreshButton !== 'function') return false
  parent.addRefreshButton('↻')
  return true
}

/** 맨 아래 줄: 왼쪽 조회 시각, 오른쪽 아래 새로고침 아이콘 */
function footer (w, label, inset = 0, manual = false, size = 26) {
  const f = w.addStack()
  f.centerAlignContent()
  if (inset) f.setPadding(0, inset, 0, inset - 2)
  const t = f.addStack()
  t.centerAlignContent()
  f.addSpacer()
  const ok = refreshIcon(f, size)
  if (manual) {
    // 새로고침 아이콘으로 방금 다시 조회함: 체크 표시 + 초까지 + 강조색 (다음 자동 갱신 때 원래대로)
    symbol(t, 'checkmark.circle.fill', 10, 'accent')
    t.addSpacer(3)
    text(t, `새로 고침함 ${formatTime(new Date(), true)}` + (label ? ' · ' + label : ''), 10, 'semibold', 'accent')
    return
  }
  text(t, label + (ok ? '' : ' · 갱신은 iOS가 정해요'), 10, null, 'sub')
}

/** 경로 카드 내용. 중간 위젯은 줄 수를 아낀다 */
function routeBody (c, v, family) {
  const medium = family === 'medium'
  const tall = /^extraLarge/.test(family || '')
  const head = c.addStack()
  head.centerAlignContent()
  text(head, R.headLabel(v.dir, v.fromHere), 13, 'semibold', 'accent')
  const p = v.mine && v.mine.plan
  if (medium && p) {
    // 중간 위젯: 도착 시각을 머리 줄에
    const est = p.legs.some(l => l.kind !== 'realtime')
    text(head, ` · ${hm(p.arriveAt)} 도착${est ? ' · 일부 추정' : ''}`, 11, null, 'sub')
  }
  head.addSpacer()
  // 지금 위치에서 내 경로를 못 찾아 출발지 기준으로 계산한 경우 (큰 위젯만, 한 줄)
  if (v.hereNote && !medium) text(c, `지금 위치에선 내 경로 없음 · ${v.dir === 'toWork' ? '집' : '회사'} 기준`, 11, null, 'caution')
  else if (v.tripNote && !medium) text(c, v.tripNote, 11, null, 'caution')
  c.addSpacer(medium ? 2 : 4)
  if (v.message || !p) {
    text(c, v.message || '앱에서 내 경로를 지정해 주세요', 15, 'semibold', 'ink', 3)
    return
  }
  const line2 = hero(c, v, medium ? 24 : 30)
  if (!medium || !p.firstRealtime) text(c, line2[0], medium ? 12 : 14, 'semibold', line2[1])
  c.addSpacer(medium ? 4 : 8)
  const legs = p.legs.slice(0, tall ? 8 : medium ? 3 : 4)
  legs.forEach((l, i) => { legRow(c, l, !medium); if (i < legs.length - 1) c.addSpacer(medium ? 1 : 5) })
}

/**
 * @param {object} v
 * @param {'toWork'|'toHome'} v.dir
 * @param {string|null} v.message 경로 대신 보여 줄 안내 (내 경로 없음·오류)
 * @param {{plan, route}|null} v.mine
 * @param {number} v.fetchedAt
 * @param {object|null} v.weather 큰 위젯용 { ok, brief, fetchedAt, stale, error }
 * @param {string} family small|medium|large|extraLarge|extraLargePortrait
 */
function buildWidget (v, family) {
  glass = v.widgetBg === 'glass' && glassSupported()
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  // 투명(유리): 배경화면이 비치고 홈 화면 모양에 따라 iOS 가 유리 효과·테두리를 입힌다
  if (glass) w.backgroundStyle = 'transparent'
  const base = URLScheme.forRunningScript()
  const appURL = section => base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + v.dir + (section ? '&section=' + section : '')
  // 카카오맵: 앱 길찾기 주소(kakaomap://) 우선, 없으면 응답의 웹 주소
  const kakaoURL = v.kakaoURL || v.landingURL
  const routeURL = v.tap === 'kakao' && kakaoURL ? kakaoURL : appURL('route')
  const small = family === 'small'
  const medium = family === 'medium'
  // 세로로 긴 위젯(extraLargePortrait 등)은 큰 위젯 + 날씨 비교표
  const tall = /^extraLarge/.test(family || '')
  const large = family === 'large' || tall

  if (small) {
    // 작은 위젯: 카드 없이, 위젯 전체가 경로 화면(또는 카카오맵)으로
    w.url = v.trip ? (v.tap === 'kakao' && v.trip.kakaoURL ? v.trip.kakaoURL : appURL('trip')) : routeURL
    text(w, v.trip ? `일정 · ${v.trip.title}` : R.headLabel(v.dir, v.fromHere), 12, 'semibold', 'accent')
    w.addSpacer(2)
    if (v.trip) {
      if (v.trip.error) text(w, `경로 조회 불가 (${v.trip.error})`, 13, 'semibold', 'danger', 3)
      else {
        const line2 = tripHero(w, v.trip, 22)
        text(w, `${hm(v.trip.at)} · ${v.trip.totalMin}분 · 추정`, 12, 'semibold', line2[1])
        const l = (v.trip.legs || [])[0]
        if (l) {
          w.addSpacer(4)
          const row = w.addStack()
          row.centerAlignContent()
          badge(row, l, 10)
          row.addSpacer(4)
          text(row, l.from, 11, null, 'sub')
        }
      }
    } else if (v.message || !v.mine) {
      text(w, v.message || '앱에서 내 경로를 지정해 주세요', 13, 'semibold', 'ink', 4)
    } else {
      const line2 = hero(w, v, 22)
      text(w, line2[0], 12, 'semibold', line2[1])
      const l = v.mine.plan.legs[0]
      if (l) {
        w.addSpacer(4)
        const row = w.addStack()
        row.centerAlignContent()
        badge(row, l, 10)
        row.addSpacer(4)
        text(row, l.from, 11, null, 'sub')
      }
    }
    w.addSpacer()
    // 오늘 근무 상태(야근·반차 등)는 앞 낱말만 ("야근 · 20:10 조회")
    const tag = v.dayLabel ? v.dayLabel.split(' · ')[0] + ' · ' : ''
    footer(w, v.manual ? '' : `${tag}${hm(v.fetchedAt)} 조회`, 0, v.manual)
  } else {
    w.url = appURL()
    w.setPadding(8, 8, medium ? 6 : 8, 8)
    if (large) {
      weatherRows(card(w, appURL('weather'), 10), v.weather, !tall)
      w.addSpacer(8)
    }
    if (v.trip) tripBody(card(w, v.tap === 'kakao' && v.trip.kakaoURL ? v.trip.kakaoURL : appURL('trip'), medium ? 7 : 10), v.trip, family)
    else routeBody(card(w, routeURL, medium ? 7 : 10), v, family)
    if (tall && v.weather && v.weather.ok) {
      w.addSpacer(8)
      weatherDetail(card(w, appURL('weather'), 10), v.weather, true)
    }
    w.addSpacer()
    const wx = large && v.weather && v.weather.ok ? ` · 날씨 ${hm(v.weather.fetchedAt)}${v.weather.stale ? ' (지난 자료)' : ''}` : ''
    // 오늘 근무 상태가 있으면 앞에 ("야근 · 21:00 퇴근 · 교통 20:10 조회")
    footer(w, `${v.dayLabel ? v.dayLabel + ' · ' : ''}${v.trip ? '일정 경로' : '교통'} ${hm(v.fetchedAt)}${wx} 조회`, 6, v.manual, medium ? 22 : 26)
  }
  // 출퇴근 시간대에는 10분, 그 밖에는 드물게 갱신을 요청 (실제 시각은 iOS가 결정)
  w.refreshAfterDate = new Date(Date.now() + (v.refreshMin || 10) * 60000)
  return w
}

module.exports = { buildWidget, inkOn, glassSupported }

  },
  "weather": function (module, exports, require) {
// 날씨: Open-Meteo 요청 주소, 응답 정리, 어제 비교, 우산, 옷차림 (순수 모듈 — Scriptable 전역 없음)
//
// 공식 문서: https://open-meteo.com/en/docs
// - 키 불필요. past_days=1 의 어제 값은 관측이 아니라 예보 모델값 → 화면에 "모델값"으로 구분 표시
// - 판단 규칙표: docs/rules-weather.md

const { msAtSeoul, hm, seoulDateKey, seoulMinutesOfDay, addDays, weekdayOf } = require('./time')

const HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_speed_10m']
const HOURLY_KEYS = ['T', 'F', 'P', 'R', 'C', 'W']
const DAILY = ['temperature_2m_max', 'temperature_2m_min', 'uv_index_max']
const DAILY_KEYS = ['hi', 'lo', 'uvmax']

// 저녁 모드 시작 (이후엔 내일 날씨를 우선)
const EVENING_FROM = 19 * 60 + 30

function forecastUrl (p) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(3) + '&longitude=' + p.lon.toFixed(3) +
    '&hourly=' + HOURLY.join(',') + '&daily=' + DAILY.join(',') +
    '&past_days=1&forecast_days=2&timezone=Asia%2FSeoul&timeformat=unixtime&wind_speed_unit=ms'
}

const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)

/** 예보 응답 → 정리된 자료 (저장 가능한 작은 형태) */
function parseForecast (d) {
  if (!d || !d.hourly || !Array.isArray(d.hourly.time) || !d.hourly.time.length) throw new Error('예보 응답에 시간별 자료가 없어요')
  const o = { t0: d.hourly.time[0], daily: { t: (d.daily && d.daily.time) || [] } }
  HOURLY.forEach((name, i) => { o[HOURLY_KEYS[i]] = (d.hourly[name] || []).map(round1) })
  DAILY.forEach((name, i) => { o.daily[DAILY_KEYS[i]] = ((d.daily && d.daily[name]) || []).map(round1) })
  return o
}

/** 시간별 값 (가장 가까운 정시) */
function at (pt, key, ms) {
  if (!pt || !pt[key]) return null
  const v = pt[key][Math.round((ms / 1000 - pt.t0) / 3600)]
  return v == null ? null : v
}

function dailyAt (pt, key, dateKey) {
  if (!pt || !pt.daily || !pt.daily[key]) return null
  const s = msAtSeoul(dateKey, 0) / 1000
  const i = pt.daily.t.findIndex(t => Math.abs(t - s) < 3 * 3600)
  const v = i < 0 ? null : pt.daily[key][i]
  return v == null ? null : v
}

// ── 날씨 코드 (WMO) ──
const isSnowCode = c => (c >= 71 && c <= 77) || c === 85 || c === 86
const isFreezingCode = c => [56, 57, 66, 67].includes(c)

function sky (c, night) {
  if (c == null) return { word: '정보 없음', symbol: 'questionmark.circle' }
  if (c === 0) return { word: '맑음', symbol: night ? 'moon.stars' : 'sun.max' }
  if (c === 1) return { word: '대체로 맑음', symbol: night ? 'moon' : 'sun.max' }
  if (c === 2) return { word: '구름 조금', symbol: night ? 'cloud.moon' : 'cloud.sun' }
  if (c === 3) return { word: '흐림', symbol: 'cloud' }
  if (c === 45 || c === 48) return { word: '안개', symbol: 'cloud.fog' }
  if (isFreezingCode(c)) return { word: '어는 비', symbol: 'cloud.sleet' }
  if (c >= 51 && c <= 55) return { word: '이슬비', symbol: 'cloud.drizzle' }
  if (c === 65) return { word: '강한 비', symbol: 'cloud.heavyrain' }
  if (c >= 61 && c <= 64) return { word: '비', symbol: 'cloud.rain' }
  if (isSnowCode(c)) return { word: '눈', symbol: 'cloud.snow' }
  if (c >= 80 && c <= 82) return { word: '소나기', symbol: 'cloud.rain' }
  if (c >= 95) return { word: '뇌우', symbol: 'cloud.bolt.rain' }
  return { word: '흐림', symbol: 'cloud' }
}

// ── 어제보다 오늘 ──
const toneOf = diff => diff == null ? 'same' : diff >= 1.5 ? 'warm' : diff <= -1.5 ? 'cold' : 'same'

/**
 * 지금 vs 어제 같은 시각. 저녁(evening)이면 "내일 아침 07:30 vs 오늘 아침 07:30".
 * @returns {{ text, tone, diff, feelDiff, windy }}
 */
function compareHeadline (pt, nowMs, evening) {
  const today = seoulDateKey(new Date(nowMs))
  const tomorrow = addDays(today, 1)
  const [aMs, bMs] = evening ? [msAtSeoul(today, 450), msAtSeoul(tomorrow, 450)] : [nowMs - 86400000, nowMs]
  const a = at(pt, 'T', aMs); const b = at(pt, 'T', bMs)
  const fa = at(pt, 'F', aMs); const fb = at(pt, 'F', bMs)
  const wind = at(pt, 'W', bMs); const windY = at(pt, 'W', aMs)
  if (a == null || b == null) return { text: evening ? '내일 아침 비교 불가' : '어제 기온 확인 불가', tone: 'same', diff: null, feelDiff: null, windy: false }
  const diff = b - a
  const feelDiff = fa != null && fb != null ? fb - fa : null
  const windy = wind != null && wind >= 7 && (windY == null || wind - windY >= 2)
  const n = Math.round(Math.abs(diff))
  let text
  if (Math.abs(diff) < 1.5 || n === 0) {
    if (windy) text = '기온은 비슷하지만 바람이 강해요'
    else if (feelDiff != null && Math.abs(feelDiff) >= 3) text = `기온은 비슷하지만 체감은 ${Math.round(Math.abs(feelDiff))}°C ${feelDiff < 0 ? '낮아요' : '높아요'}`
    else text = evening ? '내일 아침은 오늘과 비슷해요' : '어제와 비슷한 기온이에요'
  } else {
    text = (evening ? '내일 아침은 오늘보다 ' : '어제보다 ') + n + '°C ' + (diff < 0 ? '추워요' : '따뜻해요')
  }
  return { text, tone: toneOf(diff), diff, feelDiff, windy }
}

/** 07:30·12:00·18:00·21:00 비교표 (그날 vs 전날) */
function compareTable (pt, dayKey) {
  const prevKey = addDays(dayKey, -1)
  return [[450, '아침 7:30'], [720, '점심 12:00'], [1080, '저녁 18:00'], [1260, '밤 21:00']].map(([min, name]) => {
    const prev = at(pt, 'T', msAtSeoul(prevKey, min))
    const cur = at(pt, 'T', msAtSeoul(dayKey, min))
    const diff = prev != null && cur != null ? cur - prev : null
    // 그 시각 하늘 (아이콘용). 18시 이후·6시 전은 밤 아이콘
    const night = min >= 1080 || min < 360
    let s = sky(at(pt, 'C', msAtSeoul(dayKey, min)), night)
    const pop = at(pt, 'P', msAtSeoul(dayKey, min))
    // 하늘 코드는 구름이어도 비 올 확률이 60% 이상이면 비 아이콘 (우산 줄과 어긋나지 않게)
    if (pop != null && pop >= 60 && !/rain|drizzle|snow|sleet|bolt/.test(s.symbol)) s = { word: '비 가능성 높음', symbol: night ? 'cloud.moon.rain' : 'cloud.rain' }
    return { name, min, prev, cur, diff, tone: toneOf(diff), sky: s, pop }
  })
}

// ── 우산 ──
const UMBRELLA = {
  unknown: { level: -1, label: '확인 불가', symbol: 'questionmark.circle' },
  none: { level: 0, label: '우산 필요 없음', symbol: 'umbrella' },
  folding: { level: 1, label: '접이식 우산 권장', symbol: 'umbrella' },
  need: { level: 2, label: '우산 필요', symbol: 'umbrella.fill' },
  heavy: { level: 3, label: '강한 비 주의', symbol: 'cloud.heavyrain' },
  snow: { level: 4, label: '눈·결빙 주의', symbol: 'snowflake' }
}

/** 한 시간대(from~to 분)의 우산 판단 */
function umbrellaWindow (pt, dateKey, from, to) {
  let pop = 0; let sum = 0; let peak = 0; let snow = false; let cold = 99; let seen = false
  for (let v = Math.floor(from / 60) * 60; v < to; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const p = at(pt, 'P', ms); const r = at(pt, 'R', ms); const c = at(pt, 'C', ms); const t = at(pt, 'T', ms)
    if (p == null && r == null && c == null) continue
    seen = true
    pop = Math.max(pop, p || 0)
    sum += r || 0
    peak = Math.max(peak, r || 0)
    if (isSnowCode(c) || isFreezingCode(c)) snow = true
    if (t != null) cold = Math.min(cold, t)
  }
  if (!seen) return 'unknown'
  const wet = sum >= 0.1 || pop >= 30
  if (wet && (snow || cold <= 0)) return 'snow'
  if (peak >= 5) return 'heavy'
  if (pop >= 60 || sum >= 1) return 'need'
  if (wet) return 'folding'
  return 'none'
}

/** 바깥에 있는 시간대. 평일: 출근길·점심·퇴근길, 주말: 오전·오후·저녁 */
function windowsFor (dateKey, offDay) {
  return offDay
    ? [['오전', 540, 720], ['오후', 720, 1080], ['저녁', 1080, 1320]]
    : [['출근길', 420, 540], ['점심', 720, 780], ['퇴근길', 1080, 1200]]
}

/** 시간대들 중 가장 심한 단계 (오늘이면 이미 지난 시간대는 뺀다) */
function umbrella (pt, dateKey, { offDay = false, fromMin = 0, only } = {}) {
  const items = windowsFor(dateKey, offDay)
    .filter(([name, , to]) => to > fromMin && (!only || only.includes(name)))
    .map(([name, from, to]) => ({ name, from, to, state: umbrellaWindow(pt, dateKey, Math.max(from, fromMin), to) }))
  const known = items.filter(i => i.state !== 'unknown')
  const worst = known.length ? known.reduce((a, b) => (UMBRELLA[b.state].level > UMBRELLA[a.state].level ? b : a)).state : (items.length ? 'unknown' : 'none')
  return { state: worst, ...UMBRELLA[worst], items }
}

/** 비·눈이 시작·끝나는 예상 시각 (fromMin 이후, 그날 안) */
function rainSpan (pt, dateKey, fromMin) {
  let start = null; let end = null
  for (let v = Math.floor(fromMin / 60) * 60; v < 1440; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const wet = (at(pt, 'P', ms) || 0) >= 50 || (at(pt, 'R', ms) || 0) >= 0.3
    if (wet && start == null) start = v
    else if (!wet && start != null && end == null) end = v
  }
  if (start == null) return null
  return { start, end, text: hm(start) + (end != null ? '~' + hm(end) : '부터') + ' 비·눈' }
}

// ── 옷차림 ──
const WEAR_TABLE = [
  [28, '민소매·반팔, 얇은 옷'],
  [23, '반팔, 얇은 셔츠'],
  [20, '얇은 긴팔, 가디건'],
  [17, '얇은 니트, 맨투맨'],
  [12, '재킷, 가디건'],
  [9, '트렌치코트, 점퍼'],
  [5, '코트, 니트, 내복'],
  [0, '두꺼운 코트, 목도리'],
  [-Infinity, '패딩, 장갑, 목도리']
]
const wearFor = feel => WEAR_TABLE.find(([min]) => feel >= min)[1]

/** 옷차림 2줄: 바깥 시간대의 가장 낮은 체감온도 + 상황 한 줄 */
function outfit ({ feels, feelsYesterday, range, umbrellaState, uvMax }) {
  const fs = (feels || []).filter(v => v != null)
  if (!fs.length) return null
  const fMin = Math.min(...fs)
  const ys = (feelsYesterday || []).filter(v => v != null)
  const fd = ys.length ? fMin - Math.min(...ys) : null
  let second
  if (umbrellaState === 'snow') second = '눈·결빙, 미끄럽지 않은 신발'
  else if (umbrellaState === 'heavy' || umbrellaState === 'need') second = '비 예보, 방수되는 신발'
  else if (fd != null && fd <= -4) second = '어제보다 한 겹 더 입으세요'
  else if (fd != null && fd >= 4) second = '어제보다 가볍게 입어도 돼요'
  else if (range != null && range >= 10) second = `일교차 ${Math.round(range)}°C, 겉옷 챙기세요`
  else if (uvMax != null && uvMax >= 6) second = '자외선 강함, 차단제 챙기세요'
  else second = '어제와 비슷하게 입으면 돼요'
  return { lines: [wearFor(fMin) + ' 추천', second], feelMin: fMin, feelDiff: fd }
}

const deg = v => v == null ? '–' : Math.round(v) + '°'

/**
 * 화면·알림에 쓸 요약 하나. 저녁(19:30~)에는 내일 기준.
 * @param {object} pt parseForecast 결과
 * @param {number} nowMs
 * @param {(dateKey) => boolean} [isOffDay] 주말·공휴일 판정 (없으면 토·일만)
 */
function brief (pt, nowMs, isOffDay) {
  const nowMin = seoulMinutesOfDay(new Date(nowMs))
  const today = seoulDateKey(new Date(nowMs))
  const evening = nowMin >= EVENING_FROM
  const day = evening ? addDays(today, 1) : today
  const off = isOffDay ? !!isOffDay(day) : [0, 6].includes(weekdayOf(day))
  const fromMin = evening ? 0 : nowMin
  const hour = Math.floor(nowMin / 60)
  const tempNow = at(pt, 'T', nowMs)
  const umb = umbrella(pt, day, { offDay: off, fromMin })
  const hi = dailyAt(pt, 'hi', day); const lo = dailyAt(pt, 'lo', day)
  const range = hi != null && lo != null ? hi - lo : null
  const outside = umb.items.length ? umb.items : windowsFor(day, off).map(([name, from, to]) => ({ name, from, to }))
  const feelAt = (key, w) => [w.from, (w.from + w.to) / 2].map(m => at(pt, 'F', msAtSeoul(key, m)))
  const wear = outfit({
    feels: outside.flatMap(w => feelAt(day, w)),
    feelsYesterday: outside.flatMap(w => feelAt(addDays(day, -1), w)),
    range,
    umbrellaState: umb.state,
    uvMax: dailyAt(pt, 'uvmax', day)
  })
  return {
    evening,
    dayKey: day,
    dayLabel: evening ? '내일' : '오늘',
    offDay: off,
    now: { temp: tempNow, feel: at(pt, 'F', nowMs), sky: sky(at(pt, 'C', nowMs), hour < 6 || hour >= 19), wind: at(pt, 'W', nowMs) },
    headline: compareHeadline(pt, nowMs, evening),
    hi,
    lo,
    table: compareTable(pt, day),
    umbrella: umb,
    rain: rainSpan(pt, day, fromMin),
    outfit: wear
  }
}

/** '3° 맑음 · 최고 8° 최저 -2°' */
function nowLine (b) {
  return `${deg(b.now.temp)} ${b.now.sky.word} · ${b.dayLabel} 최고 ${deg(b.hi)} 최저 ${deg(b.lo)}`
}

/** 우산 한 줄: '우산 필요 · 퇴근길 · 18:00~21:00 비·눈' */
function umbrellaLine (b) {
  const u = b.umbrella
  if (u.level < 1) return u.label
  const names = u.items.filter(i => UMBRELLA[i.state].level >= 1).map(i => i.name)
  return [u.label, names.join('·'), b.rain && b.rain.text].filter(Boolean).join(' · ')
}

/**
 * 알림에 붙일 날씨 한 줄. 우산이 필요하거나 어제와 3°C 이상 다를 때(또는 바람·체감 차이)만, 아니면 null.
 * 퇴근 알림은 퇴근길 우산만 본다.
 */
function notifyLine (pt, nowMs, dir, isOffDay) {
  const b = brief(pt, nowMs, isOffDay)
  const parts = []
  const h = b.headline
  if (!b.evening && h.diff != null && (Math.abs(h.diff) >= 3 || h.windy || (h.feelDiff != null && Math.abs(h.feelDiff) >= 3 && Math.abs(h.diff) < 1.5))) parts.push(h.text)
  const today = seoulDateKey(new Date(nowMs))
  const u = dir === 'toHome'
    ? umbrella(pt, today, { offDay: false, fromMin: seoulMinutesOfDay(new Date(nowMs)), only: ['퇴근길'] })
    : b.evening ? null : b.umbrella
  if (u && u.level >= 1) parts.push(umbrellaLine({ ...b, umbrella: u }))
  if (!parts.length) return null
  return `날씨 ${deg(b.now.temp)} · ` + parts.join(' · ')
}

module.exports = {
  EVENING_FROM,
  forecastUrl,
  parseForecast,
  at,
  dailyAt,
  sky,
  toneOf,
  compareHeadline,
  compareTable,
  UMBRELLA,
  umbrellaWindow,
  windowsFor,
  umbrella,
  rainSpan,
  WEAR_TABLE,
  wearFor,
  outfit,
  brief,
  nowLine,
  umbrellaLine,
  notifyLine,
  deg
}

  },
  "workday": function (module, exports, require) {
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

  }
}
const __cache = {}
function __resolve (fromId, request) {
  if (!request.startsWith('.')) return request.replace(/\.js$/, '')
  const parts = fromId.split('/').slice(0, -1)
  for (const seg of request.replace(/\.js$/, '').split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  const id = parts.join('/')
  return (__defs[id] || !__defs[id + '/index']) ? id : id + '/index'
}
function __makeRequire (fromId) {
  return function (request) {
    const id = __resolve(fromId, request)
    if (!__defs[id]) throw new Error('My Daily 모듈을 찾을 수 없습니다: ' + request)
    if (!__cache[id]) {
      const m = { exports: {} }
      __cache[id] = m
      __defs[id](m, m.exports, __makeRequire(id))
    }
    return __cache[id].exports
  }
}
module.exports = __makeRequire('')('./main')
/* MYDAILY-BUNDLE-END */
