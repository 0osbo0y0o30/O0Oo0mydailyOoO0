// 교통·공휴일 데이터 가져오기 (Scriptable 전역 사용: Request)
//
// - 키는 secrets.js(Keychain)에서만 읽는다. 오류 문구는 safeMessage()로 키를 지운다.
// - 하루 호출 수를 세어 무료 한도 전에 멈춘다 (quota.js).
// - 카카오 경로 응답은 메모리에서만 쓰고 저장하지 않는다.
// - 위젯에서는 짧은 시간 제한, 여러 요청은 동시에.

const Sec = require('../secrets')
const K = require('./kakao')
const Sub = require('./subway')
const B = require('./bus')
const N = require('./notice')
const Q = require('./quota')
const H = require('../holidays')
const { publicApiError, distanceM } = require('./common')
const { withTimeout } = require('../data')
const { seoulDateKey, addDays } = require('../time')

const NOTICE_MAX_AGE_MS = 10 * 60 * 1000

/** 요청 하나. JSON이면 json, 아니면 text. 오류는 키가 지워진 한국어 문구 */
async function http (url, { headers, timeoutS = 10 } = {}) {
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
  let json = null
  try { json = JSON.parse(text) } catch (e) { /* XML 오류 응답 등 */ }
  if (json && Number(json.code) === -10) throw new Error('카카오 무료 사용량을 다 썼어요 (내일 다시 가능)')
  if (status === 401 || status === 403) {
    const m = json && (json.message || json.msg) ? String(json.message || json.msg) : ''
    if (/disabled|OPEN_MAP|not enabled|사용 설정/i.test(m)) throw new Error('카카오맵 사용 설정이 꺼져 있어요 (카카오디벨로퍼스 → 내 앱 → 카카오맵 → 상태 ON)')
    throw new Error('인증 실패 (키를 확인해 주세요)' + (m ? ' · ' + m.slice(0, 60) : ''))
  }
  if (status === 429) throw new Error('호출 한도를 넘었어요')
  if (!json) throw new Error(publicApiError(text) || ('응답 형식 오류' + (status ? ' (HTTP ' + status + ')' : '')))
  if (status && status >= 400) {
    const m = json.message || json.msg || json.errorType
    throw new Error(m ? String(m).slice(0, 80) : 'HTTP ' + status)
  }
  return json
}

/** 호출 수 세기 + 한도 확인을 묶은 도우미 */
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

async function stopArrivals (stop, keys, guard, nowMs, timeoutS) {
  const entry = { stop, ok: false, error: null, items: [], fetchedAt: null }
  try {
    if (stop.kind === 'subway') {
      if (!keys.seoulSubway) throw new Error('서울 지하철 키 없음')
      guard.take('subway')
      const r = Sub.parseArrivals(await http(Sub.arrivalUrl(keys.seoulSubway, stop.name), { timeoutS }), Date.now())
      if (!r.ok) throw new Error(r.error)
      entry.items = r.trains
    } else if (stop.provider === 'seoul') {
      if (!keys.dataGoKr) throw new Error('공공데이터포털 키 없음')
      guard.take('seoulBus')
      entry.items = B.parseSeoulArrivals(await http(B.seoulArrivalUrl(keys.dataGoKr, stop.id), { timeoutS }))
    } else {
      if (!keys.dataGoKr) throw new Error('공공데이터포털 키 없음')
      guard.take('ggBus')
      entry.items = B.parseGgArrivals(await http(B.ggArrivalUrl(keys.dataGoKr, stop.id), { timeoutS }))
    }
    entry.ok = true
    entry.fetchedAt = Date.now()
  } catch (e) {
    entry.error = Sec.safeMessage(e)
  }
  return entry
}

async function loadNotices (store, key, guard, now, timeoutS) {
  const c = store.loadNotices()
  if (c && now.getTime() - c.fetchedAt < NOTICE_MAX_AGE_MS && Array.isArray(c.list)) return { list: c.list, fetchedAt: c.fetchedAt }
  const today = seoulDateKey(now).replace(/-/g, '')
  const yest = addDays(seoulDateKey(now), -1).replace(/-/g, '')
  guard.take('notice')
  const list = N.parseNotices(await http(N.noticeUrl(key, yest, today), { timeoutS }))
  store.saveNotices({ fetchedAt: now.getTime(), list })
  return { list, fetchedAt: now.getTime() }
}

/**
 * 한 방향(출근길·퇴근길) 교통 데이터.
 * @param {object} p
 * @param {'toWork'|'toHome'} p.dir
 * @param {{lat,lon,name}|null} p.from 경로 출발점
 * @param {{lat,lon,name}|null} p.to
 * @returns {Promise<{dir, route, routeError, stops, notices, noticeError, fetchedAt, keys, usage}>}
 */
async function loadTransit ({ store, settings, dir, from, to, inWidget, now }) {
  const timeoutS = inWidget ? 6 : 12
  const keys = { kakao: Sec.get('kakao'), seoulSubway: Sec.get('seoulSubway'), dataGoKr: Sec.get('dataGoKr') }
  const stops = (settings.transit && settings.transit[dir]) || []
  const guard = quotaGuard(store, now)
  const out = { dir, route: null, routeError: null, stops: [], notices: [], noticeError: null, fetchedAt: now.getTime(), keys: { kakao: !!keys.kakao, seoulSubway: !!keys.seoulSubway, dataGoKr: !!keys.dataGoKr } }

  const routeJob = (async () => {
    if (!keys.kakao) { out.routeError = '카카오 키 없음'; return }
    if (!from || !to) { out.routeError = '집·회사 위치를 먼저 지정해 주세요'; return }
    try {
      guard.take('kakaoRoute')
      out.route = K.parseRoute(await http(K.routeUrl(from, to), { headers: K.authHeader(keys.kakao), timeoutS }))
      if (!out.route.ok) out.routeError = out.route.error
    } catch (e) {
      out.routeError = Sec.safeMessage(e)
    }
  })()
  const stopJobs = stops.map(s => stopArrivals(s, keys, guard, now.getTime(), timeoutS))
  const subwayLines = stops.filter(s => s.kind === 'subway').map(s => s.lineName).filter(Boolean)
  const noticeJob = (async () => {
    if (!keys.dataGoKr || !subwayLines.length) return
    try {
      const r = await loadNotices(store, keys.dataGoKr, guard, now, timeoutS)
      out.notices = N.relevantNotices(r.list, subwayLines, now.getTime())
    } catch (e) {
      out.noticeError = Sec.safeMessage(e)
    }
  })()

  const [, entries] = await Promise.all([routeJob, Promise.all(stopJobs), noticeJob])
  out.stops = entries
  guard.save()
  out.usage = guard.usage()
  return out
}

// ── 설정 화면용 검색 ──

async function searchPlaces (store, query, near) {
  const key = Sec.get('kakao')
  if (!key) throw new Error('카카오 키를 먼저 넣어 주세요')
  const guard = quotaGuard(store, new Date())
  guard.take('kakaoSearch')
  guard.save()
  return K.parseSearch(await http(K.searchUrl(query, near), { headers: K.authHeader(key), timeoutS: 12 }))
}

/** 서울·경기 정류장 동시 검색 → 가까운 순 (near 가 있으면) */
async function searchBusStops (store, name, near) {
  const key = Sec.get('dataGoKr')
  if (!key) throw new Error('공공데이터포털 키를 먼저 넣어 주세요')
  const guard = quotaGuard(store, new Date())
  const errors = []
  const run = async (api, url, parse) => {
    try {
      guard.take(api)
      return parse(await http(url, { timeoutS: 12 }))
    } catch (e) {
      errors.push((api === 'seoulBus' ? '서울: ' : '경기: ') + Sec.safeMessage(e))
      return []
    }
  }
  const [a, b] = await Promise.all([
    run('seoulBus', B.seoulSearchUrl(key, name), B.parseSeoulStations),
    run('ggBus', B.ggSearchUrl(key, name), B.parseGgStations)
  ])
  guard.save()
  const all = [...a, ...b].map(s => ({ ...s, distance: near ? distanceM(near, s) : null }))
  if (near) all.sort((x, y) => (x.distance == null ? 1e12 : x.distance) - (y.distance == null ? 1e12 : y.distance))
  return { stops: all.slice(0, 20), errors }
}

/** 정류장을 지나는 노선 목록 (노선 고르기) */
async function busRoutesAt (store, stop) {
  const key = Sec.get('dataGoKr')
  const guard = quotaGuard(store, new Date())
  try {
    if (stop.provider === 'seoul') {
      guard.take('seoulBus')
      return B.parseSeoulArrivals(await http(B.seoulArrivalUrl(key, stop.id), { timeoutS: 12 })).map(a => ({ route: a.route, dest: a.dest }))
    }
    guard.take('ggBus')
    return B.parseGgRoutes(await http(B.ggRoutesUrl(key, stop.id), { timeoutS: 12 }))
  } finally {
    guard.save()
  }
}

/** 지하철역의 노선·방향 목록 */
async function subwayDirections (store, name) {
  const key = Sec.get('seoulSubway')
  if (!key) throw new Error('서울 지하철 키를 먼저 넣어 주세요')
  const guard = quotaGuard(store, new Date())
  guard.take('subway')
  guard.save()
  const r = Sub.parseArrivals(await http(Sub.arrivalUrl(key, name), { timeoutS: 12 }), Date.now())
  if (!r.ok) return { ok: false, error: r.error, notCovered: !!r.notCovered, dirs: [] }
  return { ok: true, dirs: Sub.directionsOf(r.trains), name: Sub.stationQueryName(name) }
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
      results.push({ label, ok: false, message: Sec.safeMessage(e) })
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
    await t('서울 버스', 'seoulBus', async () => `정류장 ${B.parseSeoulStations(await http(B.seoulSearchUrl(key, '서울역'))).length}곳 검색됨`)
    await t('경기 버스', 'ggBus', async () => `정류장 ${B.parseGgStations(await http(B.ggSearchUrl(key, '수원역'))).length}곳 검색됨`)
    await t('공휴일(특일정보)', 'holiday', async () => `${new Date().getFullYear()}년 공휴일 ${Object.keys(H.parseRestDe(await http(H.restDeUrl(key, new Date().getFullYear())))).length}일`)
    await t('지하철 공지(서울교통공사)', 'notice', async () => {
      const d = seoulDateKey(new Date()).replace(/-/g, '')
      return `오늘 공지 ${N.parseNotices(await http(N.noticeUrl(key, d, d))).length}건`
    })
  }
  guard.save()
  return results
}

/**
 * 특일정보 API 공휴일 (올해·내년). 앱에서만 갱신, 30일마다. 위젯은 저장된 목록만 쓴다.
 * @returns {object|null} { 'YYYY-MM-DD': 이름 }
 */
async function loadHolidays ({ store, now, allowFetch }) {
  const c = store.loadHolidays() || { years: {} }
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
        const items = H.parseRestDe(await http(H.restDeUrl(key, y), { timeoutS: 10 }))
        // 0건이면 아직 발표 전 → 기본 목록 유지 (저장하지 않음)
        if (Object.keys(items).length) { c.years[y] = { fetchedAt: now.getTime(), items }; changed = true }
      } catch (e) { /* 다음에 다시 시도 */ }
    }
    guard.save()
    if (changed) store.saveHolidays(c)
  }
  const merged = {}
  for (const y of Object.keys(c.years || {})) Object.assign(merged, c.years[y].items || {})
  return Object.keys(merged).length ? merged : null
}

module.exports = { http, loadTransit, searchPlaces, searchBusStops, busRoutesAt, subwayDirections, testKey, loadHolidays }
