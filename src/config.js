// 설정 기본값과 검증 (순수 모듈). 키는 여기 두지 않는다 (secrets.js / Keychain).
// 설정은 이 아이폰의 로컬 파일에만 저장된다 (정류장 정보는 저장소에 올리지 않음).

const SETTINGS_VERSION = 2
const MAX_STOPS = 3

const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  // 집 앞 버스 정류장 (최대 3개, 위에 있을수록 먼저 표시)
  //  { kind:'bus', provider:'seoul'|'gg', id, no, name, region, routes:['5530'], walkMin }
  stops: [],
  // 주말·공휴일에는 자동 알림을 보내지 않음 (앱에서 "지금 보내기"는 항상 보냄)
  skipHolidays: true
}

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n)

/** 정류장 설정 하나를 검증·정리. 이상하면 null */
function cleanStop (s) {
  if (!s || typeof s !== 'object' || s.kind !== 'bus') return null
  if (s.provider !== 'seoul' && s.provider !== 'gg') return null
  if (!str(s.id, 20) || !str(s.name, 40)) return null
  const walk = Number(s.walkMin)
  const walkMin = Number.isFinite(walk) && walk >= 0 && walk <= 60 ? Math.round(walk) : 5
  const routes = Array.isArray(s.routes) ? s.routes.map(r => str(r, 20)).filter(Boolean).slice(0, 10) : []
  return { kind: 'bus', provider: s.provider, id: str(s.id, 20), no: str(s.no, 10), name: str(s.name, 40), region: str(s.region, 20), routes, walkMin }
}

/** 저장된 값(일부 손상·예전 형식 가능)을 기본값과 합친다 */
function mergeSettings (saved) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  if (!saved || typeof saved !== 'object') return out
  // 예전(0.2) 설정: transit.toWork 의 버스 정류장을 그대로 가져온다
  const list = Array.isArray(saved.stops) ? saved.stops : (saved.transit && Array.isArray(saved.transit.toWork) ? saved.transit.toWork : [])
  out.stops = list.map(cleanStop).filter(Boolean).slice(0, MAX_STOPS)
  if (typeof saved.skipHolidays === 'boolean') out.skipHolidays = saved.skipHolidays
  return out
}

module.exports = { SETTINGS_VERSION, MAX_STOPS, DEFAULT_SETTINGS, cleanStop, mergeSettings }
