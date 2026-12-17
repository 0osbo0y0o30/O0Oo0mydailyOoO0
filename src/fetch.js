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
