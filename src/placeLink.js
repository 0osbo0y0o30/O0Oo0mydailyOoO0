// 지도 앱 공유 링크·글자에서 좌표 읽기 (순수 모듈)
//
// 지원 형식
// - Apple 지도: maps.apple.com/place?coordinate=위도,경도&name=…  (공식: Unified Map URLs)
//               옛 형식 ll=위도,경도 / q=이름, frame 의 center=위도,경도
// - 카카오맵:   map.kakao.com/link/map/이름,위도,경도  (공식: 지도 URL)
// - 네이버 지도: …?lat=위도&lng=경도  또는  c=경도,위도,…  (c 가 웹 메르카토르 미터 단위면 변환)
// - 구글 지도:  …/@위도,경도,…
// - 그냥 글자: "37.5665, 126.9780"
// 단축 링크(maps.apple/p/…, naver.me/…, kko.to/…)는 앱에서 한 번 열어 최종 주소를 받아 다시 읽는다.

function valid (lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
}

/** 한국 범위로 보아 순서가 뒤집혔으면 바로잡는다 */
function order (a, b) {
  if (valid(a, b) && !(a > 120 && a < 135 && b > 30 && b < 45)) return { lat: a, lon: b }
  return { lat: b, lon: a }
}

function mercatorToWgs84 (x, y) {
  const lon = (x / 6378137) * (180 / Math.PI)
  const lat = (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * (180 / Math.PI)
  return { lat, lon }
}

function decode (s) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch (e) { return s }
}

function param (text, name) {
  const m = new RegExp('[?&]' + name + '=([^&#\\s]+)').exec(text)
  return m ? decode(m[1]) : null
}

const NUM = '(-?\\d{1,3}\\.\\d+)'

/**
 * @param {string} text 공유 링크나 글자
 * @returns {{lat:number, lon:number, name:string|null, source:string}|null}
 */
function parseCoordinates (text) {
  if (!text) return null
  const t = String(text)
  const nameParam = param(t, 'name') || param(t, 'q')
  const name = nameParam && !/^-?\d/.test(nameParam) ? nameParam.slice(0, 30) : null
  let m

  // Apple: coordinate= / ll= / center= / sll=
  for (const key of ['coordinate', 'll', 'center', 'sll']) {
    const v = param(t, key)
    if (v && (m = new RegExp('^' + NUM + ',\\s*' + NUM).exec(v))) {
      const p = order(Number(m[1]), Number(m[2]))
      if (valid(p.lat, p.lon)) return { ...p, name, source: 'apple' }
    }
  }
  // 카카오맵 지도 URL: /link/map/이름,위도,경도  또는 /link/to/이름,위도,경도
  if ((m = new RegExp('map\\.kakao\\.com/link/(?:map|to|from)/([^/,?#]+),' + NUM + ',' + NUM).exec(t))) {
    return { lat: Number(m[2]), lon: Number(m[3]), name: decode(m[1]).slice(0, 30), source: 'kakao' }
  }
  if ((m = new RegExp('map\\.kakao\\.com/link/(?:map|to)/' + NUM + ',' + NUM).exec(t))) {
    return { lat: Number(m[1]), lon: Number(m[2]), name: null, source: 'kakao' }
  }
  // 네이버: lat= & lng=
  const lat = param(t, 'lat'); const lng = param(t, 'lng') || param(t, 'lon')
  if (lat && lng && valid(Number(lat), Number(lng))) return { lat: Number(lat), lon: Number(lng), name, source: 'naver' }
  // 네이버: c=x,y,... (경위도 또는 웹 메르카토르)
  const c = param(t, 'c')
  if (c && (m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(c))) {
    const x = Number(m[1]); const y = Number(m[2])
    const p = Math.abs(x) > 1000 ? mercatorToWgs84(x, y) : order(y, x)
    if (valid(p.lat, p.lon)) return { lat: p.lat, lon: p.lon, name, source: 'naver' }
  }
  // 구글: /@위도,경도
  if ((m = new RegExp('/@' + NUM + ',' + NUM).exec(t))) return { lat: Number(m[1]), lon: Number(m[2]), name, source: 'google' }
  // 페이지 안의 "latitude": 37.1, "longitude": 127.1
  if ((m = new RegExp('"lat(?:itude)?"\\s*:\\s*"?' + NUM + '"?\\s*,\\s*"(?:lng|lon|longitude)"\\s*:\\s*"?' + NUM).exec(t))) {
    return { lat: Number(m[1]), lon: Number(m[2]), name, source: 'page' }
  }
  // 그냥 숫자 두 개
  if ((m = new RegExp('(?:^|[^\\d.])' + NUM + '\\s*,\\s*' + NUM + '(?:[^\\d.]|$)').exec(t))) {
    const p = order(Number(m[1]), Number(m[2]))
    if (valid(p.lat, p.lon)) return { ...p, name: null, source: 'text' }
  }
  return null
}

/** 글자에서 첫 번째 링크 */
function firstUrl (text) {
  const m = /https?:\/\/[^\s<>"']+/.exec(String(text || ''))
  return m ? m[0] : null
}

/**
 * 카카오맵 앱 대중교통 길찾기 (공식 URL Scheme, 카카오맵 6.0.0+):
 * kakaomap://route?sp=위도,경도&ep=위도,경도&by=publictransit
 * 출처: https://apis.map.kakao.com/ios_v2/docs/getting-started/urlscheme/
 * 좌표는 기기 안 설정에서만 읽고, 이 주소는 저장하지 않는다.
 */
function kakaoRouteURL (from, to) {
  const ok = p => p && valid(Number(p.lat), Number(p.lon))
  if (!ok(from) || !ok(to)) return null
  const c = p => Number(p.lat).toFixed(6) + ',' + Number(p.lon).toFixed(6)
  return 'kakaomap://route?sp=' + c(from) + '&ep=' + c(to) + '&by=publictransit'
}

module.exports = { parseCoordinates, firstUrl, mercatorToWgs84, kakaoRouteURL }
