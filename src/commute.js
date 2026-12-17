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
