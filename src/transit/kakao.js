// 카카오 로컬(장소 검색)·대중교통 경로 (순수 모듈)
// 문서: https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api
//
// 정책: 대중교통 경로 응답(소요시간 포함)은 화면에 보일 때만 메모리에서 쓰고 파일에 저장하지 않는다.
//       (카카오 답변: API가 준 소요시간 자체를 저장하는 것은 허용되지 않음 → docs/verification.md)

const { asArray, sameName, normRoute, qs } = require('./common')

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
        guidance: String(sp.guidance || '')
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

/** 구간 이름: 버스 "5530", 여러 노선이면 "5530·3", 지하철 "4호선" */
function legName (leg) {
  const names = leg.vehicles.map(v => v.name)
  if (leg.type === 'SUBWAY') return names[0] || '지하철'
  if (!names.length) return '버스'
  return names.slice(0, 2).join('·') + (names.length > 2 ? ' 외' : '')
}

/** 경로의 첫 탑승 구간 위치 */
function firstLegIndex (route) {
  return route.steps.findIndex(s => s.type === 'BUS' || s.type === 'SUBWAY')
}

/**
 * 설정한 정류장·역과 경로의 첫 탑승 구간이 맞는지.
 * 버스: 정류장 이름이 같고, 설정 노선(비어 있으면 전체) 중 하나가 그 구간 차량에 있음.
 * 지하철: 역 이름이 같고, 노선 이름(예: 4호선)이 차량 이름에 포함.
 * @returns {string[]|null} 맞으면 탈 수 있는 노선 이름들 (지하철은 [lineName])
 */
function matchStop (leg, stop) {
  if (!leg || !stop || !leg.stops.length) return null
  if (leg.type === 'BUS' && stop.kind === 'bus') {
    if (!sameName(leg.stops[0], stop.name)) return null
    const legRoutes = leg.vehicles.map(v => normRoute(v.name))
    const wanted = (stop.routes && stop.routes.length ? stop.routes : leg.vehicles.map(v => v.name))
    const hit = wanted.filter(r => legRoutes.includes(normRoute(r)))
    return hit.length ? hit : null
  }
  if (leg.type === 'SUBWAY' && stop.kind === 'subway') {
    if (!sameName(leg.stops[0], stop.name)) return null
    const ln = normRoute(stop.lineName)
    const ok = leg.vehicles.some(v => normRoute(v.name).includes(ln) || ln.includes(normRoute(v.name)))
    return ok ? [stop.lineName] : null
  }
  return null
}

/**
 * 주 경로·대체 경로 고르기.
 * - 설정한 정류장·역에서 타는 경로 중 가장 빠른 것을 주 경로로 (없으면 전체 중 가장 빠른 것)
 * - 대체 경로: 첫 탑승 구간이 주 경로와 다른 것 중 빠른 순 최대 2개
 */
function pickRoutes (routes, stops) {
  const list = [...(routes || [])].sort((a, b) => a.totalSec - b.totalSec)
  if (!list.length) return { primary: null, match: null, alternatives: [] }
  let primary = null
  let match = null
  for (const r of list) {
    const leg = r.steps[firstLegIndex(r)]
    for (const s of stops || []) {
      const hit = matchStop(leg, s)
      if (hit) { primary = r; match = { stop: s, routes: hit }; break }
    }
    if (primary) break
  }
  if (!primary) primary = list[0]
  const firstKey = r => { const l = r.steps[firstLegIndex(r)]; return l ? l.type + ':' + l.stops[0] + ':' + legName(l) : 'walk' }
  const pk = firstKey(primary)
  const seen = new Set([pk])
  const alternatives = []
  for (const r of list) {
    if (r === primary) continue
    const k = firstKey(r)
    if (seen.has(k)) continue
    seen.add(k)
    alternatives.push(r)
    if (alternatives.length >= 2) break
  }
  return { primary, match, alternatives }
}

module.exports = { authHeader, searchUrl, parseSearch, routeUrl, parseRoute, legName, firstLegIndex, matchStop, pickRoutes, STATUS_TEXT }
