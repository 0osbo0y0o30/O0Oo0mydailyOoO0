// 출퇴근 교통 판단: 카카오 경로 + 실시간 도착을 합쳐 예상 도착·탈 차·지연을 계산 (순수 모듈)
//
// 데이터 종류를 항상 구분한다
//   realtime  : 실시간 도착정보로 탈 차를 정하고, 카카오 경로의 탑승 이후 시간을 더함
//   kakao     : 카카오 경로 소요시간만 (실시간 대기 미반영)
//   personal  : 내가 기록한 출퇴근 시간의 통계 (키·네트워크가 없을 때)
//   settings  : 설정한 편도 통근 시간 (키·네트워크·기록이 없을 때)

const K = require('./kakao')
const { routesFor } = require('./bus')
const { trainsFor } = require('./subway')
const { normRoute } = require('./common')

const SOURCE_LABEL = {
  realtime: '실시간 대기 반영',
  kakao: '카카오 경로 · 실시간 미반영',
  personal: '개인 통계 추정',
  settings: '설정값 추정'
}

const TO_WORK_MODES = ['prep', 'commute']
const TO_HOME_MODES = ['offPrep', 'overtime', 'goHome']

/**
 * 지금 교통 정보를 볼 방향. 필요 없으면 null.
 * @param {object} x schedule.today() 결과
 */
function transitNeed (x) {
  if (!x || !x.resolved || !x.resolved.workday || !x.sched || !x.sched.commute) return null
  if (TO_WORK_MODES.includes(x.mode)) {
    if (x.events && x.events.arrive) return null
    // 너무 이른 새벽에는 조회하지 않는다 (권장 출발 90분 전부터)
    if (x.mode === 'prep' && x.late && x.m < x.late.recommendedLeave - 90) return null
    return 'toWork'
  }
  if (TO_HOME_MODES.includes(x.mode)) return x.events && x.events.home ? null : 'toHome'
  return null
}

/** 한 정류장·역의 도착 정보를 화면용 줄로 */
function stopView (entry) {
  const { stop } = entry
  const v = { name: stop.name, kind: stop.kind, walkMin: stop.walkMin, error: entry.error || null, rows: [], fetchedAt: entry.fetchedAt || null }
  if (!entry.ok) return v
  if (stop.kind === 'bus') {
    for (const a of routesFor(entry.items, stop)) {
      v.rows.push({
        route: a.route,
        dest: a.dest,
        status: a.status,
        times: a.buses.map(b => ({ sec: b.sec, stopsAway: b.stopsAway, kind: 'realtime', last: !!b.last, seats: b.seats == null ? null : b.seats })),
        lastTm: a.lastTm || null
      })
    }
  } else {
    const trains = trainsFor(entry.items, stop)
    const row = { route: stop.lineName || (trains[0] && trains[0].line) || '지하철', dest: stop.dirLabel || '', status: trains.length ? 'run' : 'none', times: [] }
    for (const t of trains.slice(0, 3)) {
      if (t.sec == null) continue
      row.times.push({ sec: t.sec, kind: t.kind, last: t.last, dest: t.dest, express: t.express })
    }
    v.rows.push(row)
  }
  return v
}

/** 탈 수 있는 차 후보 (가까운 순): [{ atMs, route, kind, last }] */
function boardingCandidates (entry, routeNames) {
  if (!entry || !entry.ok) return []
  const at = entry.fetchedAt || 0
  const out = []
  if (entry.stop.kind === 'bus') {
    const wanted = new Set((routeNames || []).map(normRoute))
    for (const a of routesFor(entry.items, entry.stop)) {
      if (wanted.size && !wanted.has(normRoute(a.route))) continue
      for (const b of a.buses) out.push({ atMs: at + b.sec * 1000, route: a.route, kind: 'realtime', last: !!b.last })
    }
  } else {
    for (const t of trainsFor(entry.items, entry.stop)) {
      if (t.sec != null) out.push({ atMs: at + t.sec * 1000, route: t.line, kind: t.kind, last: t.last, dest: t.dest })
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs)
}

const sumSec = steps => steps.reduce((s, x) => s + (x.sec || 0), 0)

/**
 * @param {object} p
 * @param {'toWork'|'toHome'} p.dir
 * @param {number} p.nowMs
 * @param {number} [p.originAtMs] 출발(했거나 할) 시각. 출발 기록이 있고 경로를 집·회사 기준으로 받았으면 그 시각
 * @param {object|null} p.route kakao.parseRoute 결과 (없으면 null)
 * @param {string|null} [p.routeError]
 * @param {Array} p.stops [{ stop, ok, error, items, fetchedAt }]
 * @param {{minutes:number, source:'personal'|'settings', count?:number}} p.fallback
 * @param {number|null} [p.baselineMin] 평소 소요(개인 통계가 있을 때만)
 * @param {number|null} [p.startMs] 업무 시작 (출근길만)
 * @param {number|null} [p.targetMs] 목표 도착 = 업무 시작 − 여유 (출근길만)
 * @param {Array} [p.notices] notice.relevantNotices 결과
 */
function planTrip (p) {
  const now = p.nowMs
  const origin = p.originAtMs != null ? p.originAtMs : now
  const configured = (p.stops || []).map(e => e.stop)
  const out = {
    dir: p.dir,
    title: p.dir === 'toWork' ? '출근길' : '퇴근길',
    route: null,
    alternatives: [],
    landingURL: null,
    routeError: p.routeError || (p.route && !p.route.ok ? p.route.error : null),
    eta: null,
    board: null,
    recommendedLeaveMs: null,
    delayMin: null,
    slower: false,
    stops: (p.stops || []).map(stopView),
    notices: p.notices || [],
    lastInfo: []
  }

  let primary = null
  let match = null
  if (p.route && p.route.ok) {
    const picked = K.pickRoutes(p.route.routes, configured)
    primary = picked.primary
    match = picked.match
    out.landingURL = p.route.landingURL
    out.route = {
      summary: primary.summary,
      totalMin: primary.totalMin,
      transfers: primary.transfers,
      fare: primary.fare,
      steps: primary.steps.filter(s => s.type !== 'WALKING' || s.min >= 1).map(s => ({ type: s.type, min: s.min, text: s.type === 'WALKING' ? `걷기 ${s.min}분` : `${K.legName(s)} ${s.stops[0] || ''} → ${s.stops[s.stops.length - 1] || ''} · ${s.min}분` })),
      usesMyStop: !!match
    }
    out.alternatives = picked.alternatives.map(r => ({ summary: r.summary, totalMin: r.totalMin, transfers: r.transfers }))
  }

  // 예상 도착
  const startedEarlier = origin < now - 60000
  if (primary) {
    const idx = K.firstLegIndex(primary)
    let done = false
    if (match && idx >= 0 && !startedEarlier) {
      const entry = (p.stops || []).find(e => e.stop === match.stop)
      const walkSec = sumSec(primary.steps.slice(0, idx))
      const rideSec = sumSec(primary.steps.slice(idx))
      const reach = now + walkSec * 1000
      const cand = boardingCandidates(entry, match.routes)
      const c = cand.find(x => x.atMs >= reach - 30000)
      if (c) {
        out.eta = { ms: c.atMs + rideSec * 1000, source: 'realtime' }
        out.board = { stop: match.stop.name, route: c.route, atMs: c.atMs, leaveByMs: c.atMs - walkSec * 1000, walkMin: Math.round(walkSec / 60), kind: c.kind, last: c.last }
        done = true
      }
    }
    if (!done) out.eta = { ms: origin + primary.totalSec * 1000, source: 'kakao' }
  } else {
    out.eta = { ms: origin + p.fallback.minutes * 60000, source: p.fallback.source }
    // 경로가 없어도 첫 정류장의 다음 차는 알려 준다 (걸어가는 시간은 설정값)
    const first = (p.stops || []).find(e => e.ok)
    if (first && !startedEarlier) {
      const walk = (Number(first.stop.walkMin) || 0) * 60000
      const c = boardingCandidates(first, first.stop.routes).find(x => x.atMs >= now + walk - 30000)
      if (c) out.board = { stop: first.stop.name, route: c.route, atMs: c.atMs, leaveByMs: c.atMs - walk, walkMin: Number(first.stop.walkMin) || 0, kind: c.kind, last: c.last }
    }
  }
  out.eta.label = SOURCE_LABEL[out.eta.source]
  out.travelMin = Math.round((out.eta.ms - origin) / 60000)

  // 권장 출발 (출근길, 출발 전): 목표 도착 − 카카오 경로 소요 (없으면 통계·설정값)
  if (p.dir === 'toWork' && p.targetMs != null) {
    const mins = primary ? primary.totalMin : p.fallback.minutes
    out.recommendedLeaveMs = p.targetMs - mins * 60000
    out.recommendedSource = primary ? 'kakao' : p.fallback.source
  }

  // 평소보다 느려졌는지: 개인 통계(있으면) 또는 카카오 경로 소요 대비
  const usual = p.baselineMin != null ? p.baselineMin : primary ? primary.totalMin : null
  if (usual != null && out.eta.source !== 'settings' && out.eta.source !== 'personal') {
    out.delayMin = out.travelMin - usual
    out.slower = out.delayMin >= 10
    out.usualMin = usual
    out.usualSource = p.baselineMin != null ? 'personal' : 'kakao'
  }

  // 막차 정보: 실시간 '막차' 표시 + 서울 버스 시간표 막차 시각
  for (const s of out.stops) {
    for (const r of s.rows) {
      if (r.times.some(t => t.last)) out.lastInfo.push({ text: `${r.route} 다음 차가 막차`, kind: 'realtime' })
      else if (r.lastTm) out.lastInfo.push({ text: `${r.route} 막차 ${r.lastTm}`, kind: 'timetable' })
    }
  }
  return out
}

/** 위젯 한 줄용 도착 문구: '4분 · 12분', '곧 도착', '운행 종료' */
function timesText (row, max = 2) {
  if (row.status === 'end') return '운행 종료'
  if (row.status === 'wait') return '출발 대기'
  if (!row.times.length) return '정보 없음'
  return row.times.slice(0, max).map(t => {
    const m = Math.floor(t.sec / 60)
    const s = m <= 0 ? '곧 도착' : m + '분'
    return (t.kind === 'estimated' ? '약 ' : '') + s + (t.last ? '(막차)' : '')
  }).join(' · ')
}

module.exports = { transitNeed, planTrip, stopView, boardingCandidates, timesText, SOURCE_LABEL, TO_WORK_MODES, TO_HOME_MODES }
