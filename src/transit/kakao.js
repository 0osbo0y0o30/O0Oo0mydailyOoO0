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
