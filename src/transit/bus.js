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
