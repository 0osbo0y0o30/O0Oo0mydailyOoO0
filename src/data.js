// 위치와 날씨 가져오기 (Scriptable 전역 사용: Location, Request)
//
// 정책
// - 위치: 설정에서 "현재 위치 사용"이 켜져 있으면 짧게 시도, 실패하면 집(또는 회사) 좌표.
//   위치는 날씨 조회에만 쓰고 이동 경로를 저장하지 않는다. (캐시에는 마지막 조회 지점 1개만)
// - 날씨: Open-Meteo(키 불필요) 응답을 캐시. 위젯은 25분, 앱은 10분 지나면 새로 조회.
//   조회 실패 시 캐시를 "마지막 조회값"으로 표시하고, 캐시도 없으면 "조회 불가".

const W = require('./weather')

const WIDGET_MAX_AGE_MS = 25 * 60 * 1000
const APP_MAX_AGE_MS = 10 * 60 * 1000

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

async function currentLocation (timeoutS) {
  try {
    Location.setAccuracyToHundredMeters()
    const loc = await withTimeout(Location.current(), timeoutS, '위치 시간 초과')
    if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) return { lat: loc.latitude, lon: loc.longitude }
  } catch (e) { /* 권한 거부·시간 초과 → 대체 위치 사용 */ }
  return null
}

async function placeNameOf (pt, timeoutS) {
  try {
    const r = await withTimeout(Location.reverseGeocode(pt.lat, pt.lon, 'ko_KR'), timeoutS, '주소 시간 초과')
    const g = r && r[0]
    if (g) return g.subLocality || g.locality || g.thoroughfare || g.administrativeArea || null
  } catch (e) { /* 이름 없이 진행 */ }
  return null
}

async function fetchJson (url, timeoutS) {
  const req = new Request(url)
  req.timeoutInterval = timeoutS
  const j = await req.loadJSON()
  const code = req.response && req.response.statusCode
  if (code !== 200) throw new Error('HTTP ' + code + (j && j.reason ? ' ' + j.reason : ''))
  return j
}

const near = (a, b) => !!a && !!b && Math.abs(a.lat - b.lat) < 0.02 && Math.abs(a.lon - b.lon) < 0.02

/**
 * @returns {Promise<{ weather: object|null, place: object|null, error: string|null }>}
 */
async function loadWeather ({ store, settings, inWidget, force, now }) {
  const timeoutS = inWidget ? 6 : 15
  const { home, work } = settings.places
  let gps = null
  if (settings.useCurrentLocation) gps = await currentLocation(inWidget ? 4 : 8)
  const nowPt = gps || home || work
  const cache = store.loadWeather()

  if (!nowPt) {
    return { weather: null, place: null, error: '위치를 알 수 없어요. 설정에서 집 위치를 지정하거나 위치 권한을 허용해 주세요.' }
  }

  // 장소 이름
  let place
  if (gps) {
    const cachedName = cache && cache.placeName && near(cache.placePoint, gps) ? cache.placeName : null
    const name = cachedName || await placeNameOf(gps, inWidget ? 3 : 6)
    place = { name: name || '현재 위치', source: 'gps', point: gps }
  } else {
    place = { name: (home && home.name) || (work && work.name) || '집', source: home ? 'home' : 'work', point: nowPt }
  }

  const maxAge = inWidget ? WIDGET_MAX_AGE_MS : APP_MAX_AGE_MS
  const fresh = cache && cache.fetchedAt && now.getTime() - cache.fetchedAt < maxAge &&
    near(cache.points && cache.points.now, nowPt) && near(cache.points.home, home || nowPt)
  if (fresh && !force) {
    return { weather: { ...cache, stale: false }, place, error: null }
  }

  // 지점 목록 (중복 제거)
  const roles = { now: nowPt, home: home || nowPt, work: work || home || nowPt }
  const uniq = []
  const idx = {}
  for (const [role, p] of Object.entries(roles)) {
    let i = uniq.findIndex(q => near(q, p))
    if (i < 0) { uniq.push(p); i = uniq.length - 1 }
    idx[role] = i
  }
  try {
    const parsed = W.parseForecast(await fetchJson(W.forecastUrl(uniq), timeoutS))
    let air = null
    try { air = W.parseAir(await fetchJson(W.airUrl(roles.home), timeoutS)) } catch (e) { air = cache && cache.air ? cache.air : null }
    const weather = {
      pts: { now: parsed[idx.now], home: parsed[idx.home], work: parsed[idx.work] },
      air,
      points: { now: nowPt, home: roles.home },
      fetchedAt: now.getTime(),
      placeName: place.source === 'gps' ? place.name : (cache && cache.placeName) || null,
      placePoint: place.source === 'gps' ? gps : (cache && cache.placePoint) || null
    }
    store.saveWeather(weather)
    return { weather: { ...weather, stale: false }, place, error: null }
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 120)
    if (cache && cache.pts) return { weather: { ...cache, stale: true }, place, error: msg }
    return { weather: null, place, error: msg }
  }
}

module.exports = { loadWeather, currentLocation, placeNameOf, withTimeout }

// ── 지도 앱 링크 → 좌표 (설정·공유 시트에서 사용) ──
const { parseCoordinates, firstUrl } = require('./placeLink')

/**
 * 링크나 글자에서 좌표를 찾는다. 단축 링크는 한 번 열어 최종 주소·페이지에서 다시 찾는다.
 * @returns {Promise<{lat, lon, name, source}|null>}
 */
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

/** 좌표 → '○○구 ○○동' 같은 확인용 주소 */
async function describePoint (lat, lon) {
  try {
    const g = (await withTimeout(Location.reverseGeocode(lat, lon, 'ko_KR'), 6, '주소 시간 초과'))[0]
    if (!g) return null
    return [g.administrativeArea, g.locality, g.subLocality, g.thoroughfare].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ')
  } catch (e) {
    return null
  }
}

module.exports.resolvePlaceText = resolvePlaceText
module.exports.describePoint = describePoint
