// 버스·공휴일 데이터 가져오기 (Scriptable 전역 사용: Request, Timer, Location)
//
// - 키는 secrets.js(Keychain)에서만 읽는다. 오류 문구는 safeMessage()로 키를 지운다.
// - 하루 호출 수를 세어 무료 한도 전에 멈춘다 (transit/quota.js). 응답 내용은 저장하지 않는다.

const Sec = require('./secrets')
const B = require('./transit/bus')
const Q = require('./transit/quota')
const H = require('./holidays')
const { publicApiError, distanceM } = require('./transit/common')
const { seoulDateKey } = require('./time')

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
async function http (url, { timeoutS = 10 } = {}) {
  const req = new Request(url)
  req.timeoutInterval = timeoutS
  let text
  try {
    text = await withTimeout(req.loadString(), timeoutS + 1, '응답 시간 초과')
  } catch (e) {
    throw new Error(Sec.safeMessage(e).replace(/^Error:\s*/, '') || '네트워크 오류')
  }
  const status = req.response && req.response.statusCode
  let json = null
  try { json = JSON.parse(text) } catch (e) { /* XML 오류 응답 등 */ }
  if (status === 401 || status === 403) throw new Error('인증 실패 (키·활용신청을 확인해 주세요)')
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

function needKey () {
  const key = Sec.get('dataGoKr')
  if (!key) throw new Error('공공데이터포털 키를 먼저 넣어 주세요')
  return key
}

/** 정류장 한 곳의 실시간 도착 → { stop, ok, error, arrivals, fetchedAt } */
async function stopArrivals (stop, key, guard, timeoutS) {
  const entry = { stop, ok: false, error: null, arrivals: [], fetchedAt: null }
  try {
    if (!key) throw new Error('공공데이터포털 키 없음')
    if (stop.provider === 'seoul') {
      guard.take('seoulBus')
      entry.arrivals = B.parseSeoulArrivals(await http(B.seoulArrivalUrl(key, stop.id), { timeoutS }))
    } else {
      guard.take('ggBus')
      entry.arrivals = B.parseGgArrivals(await http(B.ggArrivalUrl(key, stop.id), { timeoutS }))
    }
    entry.ok = true
    entry.fetchedAt = Date.now()
  } catch (e) {
    entry.error = Sec.safeMessage(e).replace(/^Error:\s*/, '')
  }
  return entry
}

/** 등록한 정류장 전부 동시에 */
async function loadAllStops (store, stops, timeoutS = 12) {
  const key = Sec.get('dataGoKr')
  const guard = quotaGuard(store, new Date())
  const results = await Promise.all(stops.map(s => stopArrivals(s, key, guard, timeoutS)))
  guard.save()
  return results
}

/** 현재 위치 (정류장 검색을 가까운 순으로 정렬할 때만 사용, 저장하지 않음) */
async function currentLocation (timeoutS = 6) {
  try {
    Location.setAccuracyToHundredMeters()
    const loc = await withTimeout(Location.current(), timeoutS, '위치 시간 초과')
    if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) return { lat: loc.latitude, lon: loc.longitude }
  } catch (e) { /* 권한 거부·시간 초과 → 정렬 없이 */ }
  return null
}

/** 서울·경기 정류장 동시 검색 → 가까운 순 (near 가 있으면) */
async function searchBusStops (store, name, near) {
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
  const key = needKey()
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

/** 키 연결 테스트 → [{ label, ok, message }] */
async function testKey (store) {
  const key = Sec.get('dataGoKr')
  if (!key) return [{ label: '키', ok: false, message: '저장된 키가 없어요' }]
  const guard = quotaGuard(store, new Date())
  const results = []
  const t = async (label, api, fn) => {
    try {
      guard.take(api)
      results.push({ label, ok: true, message: await fn() })
    } catch (e) {
      results.push({ label, ok: false, message: Sec.safeMessage(e).replace(/^Error:\s*/, '') })
    }
  }
  const year = Number(seoulDateKey(new Date()).slice(0, 4))
  await t('서울 버스', 'seoulBus', async () => `정류장 ${B.parseSeoulStations(await http(B.seoulSearchUrl(key, '서울역'))).length}곳 검색됨`)
  await t('경기 버스', 'ggBus', async () => `정류장 ${B.parseGgStations(await http(B.ggSearchUrl(key, '수원역'))).length}곳 검색됨`)
  await t('공휴일(특일정보)', 'holiday', async () => `${year}년 공휴일 ${Object.keys(H.parseRestDe(await http(H.restDeUrl(key, year)))).length}일`)
  guard.save()
  return results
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

module.exports = { http, withTimeout, quotaGuard, loadAllStops, currentLocation, searchBusStops, busRoutesAt, testKey, loadHolidays }
