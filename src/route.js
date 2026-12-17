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
