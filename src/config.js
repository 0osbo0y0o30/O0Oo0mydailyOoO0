// 설정 기본값과 검증 (순수 모듈). 저장·불러오기는 store.js 가 한다.
// API 키는 여기에 두지 않는다 (secrets.js / Keychain).

const { parseHHMM, hm } = require('./time')

const SETTINGS_VERSION = 1

const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  schedule: {
    wake: '06:00',
    leave: '07:30', // 평소 집 출발 시각 (모드 전환 기준)
    start: '09:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:00',
    commuteMin: 90, // 편도 통근 예상 (개인 통계가 쌓이기 전 기본값)
    marginMin: 10, // 업무 시작 전 목표 여유
    bed: '23:00',
    overtimeEnd: '21:00' // 야근 상태일 때 예상 종료
  },
  // 집·회사: { name, lat, lon } — 기기 로컬 파일에만 저장
  places: { home: null, work: null },
  // 지도 길찾기 연결: 단축어 이름이 있으면 그 단축어를, 없으면 카카오맵 링크를 연다
  routeShortcuts: { toWork: '', toHome: '' },
  useCurrentLocation: true,
  // 출근용·퇴근용 정류장·역 (각 최대 3개). 기기 로컬 파일에만 저장
  //  버스:   { kind:'bus', provider:'seoul'|'gg', id, no, name, region, routes:['5530'], walkMin }
  //  지하철: { kind:'subway', name, subwayId, lineName, updn, dirLabel, walkMin }
  transit: { toWork: [], toHome: [] }
}

const MAX_STOPS = 3

const SCHEDULE_TIME_KEYS = ['wake', 'leave', 'start', 'end', 'lunchStart', 'lunchEnd', 'bed', 'overtimeEnd']
const SCHEDULE_LABELS = {
  wake: '기상',
  leave: '집 출발',
  start: '업무 시작',
  end: '업무 종료',
  lunchStart: '점심 시작',
  lunchEnd: '점심 끝',
  bed: '취침',
  overtimeEnd: '야근 종료(예상)',
  commuteMin: '편도 통근(분)',
  marginMin: '목표 여유(분)'
}

function clone (o) {
  return JSON.parse(JSON.stringify(o))
}

function validPlace (p) {
  return !!p && typeof p === 'object' && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
}

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n)

/** 정류장·역 설정 하나를 검증·정리. 이상하면 null */
function cleanStop (s) {
  if (!s || typeof s !== 'object') return null
  const walk = Number(s.walkMin)
  const walkMin = Number.isFinite(walk) && walk >= 0 && walk <= 60 ? Math.round(walk) : 5
  if (s.kind === 'bus' && (s.provider === 'seoul' || s.provider === 'gg') && str(s.id, 20) && str(s.name, 40)) {
    const routes = Array.isArray(s.routes) ? s.routes.map(r => str(r, 20)).filter(Boolean).slice(0, 10) : []
    return { kind: 'bus', provider: s.provider, id: str(s.id, 20), no: str(s.no, 10), name: str(s.name, 40), region: str(s.region, 20), routes, walkMin }
  }
  if (s.kind === 'subway' && str(s.name, 30) && str(s.subwayId, 6)) {
    return { kind: 'subway', name: str(s.name, 30), subwayId: str(s.subwayId, 6), lineName: str(s.lineName, 20), updn: str(s.updn, 4), dirLabel: str(s.dirLabel, 40), walkMin }
  }
  return null
}

/** 저장된 값(일부 손상 가능)을 기본값과 합친다. 이상한 값은 기본값으로. */
function mergeSettings (saved) {
  const out = clone(DEFAULT_SETTINGS)
  if (!saved || typeof saved !== 'object') return out
  const s = saved.schedule || {}
  for (const k of SCHEDULE_TIME_KEYS) {
    if (parseHHMM(s[k]) != null) out.schedule[k] = hm(parseHHMM(s[k]))
  }
  for (const k of ['commuteMin', 'marginMin']) {
    const v = Number(s[k])
    if (Number.isFinite(v) && v >= 0 && v <= 300) out.schedule[k] = Math.round(v)
  }
  const p = saved.places || {}
  for (const k of ['home', 'work']) {
    if (validPlace(p[k])) out.places[k] = { name: String(p[k].name || (k === 'home' ? '집' : '회사')).slice(0, 30), lat: p[k].lat, lon: p[k].lon }
  }
  const r = saved.routeShortcuts || {}
  for (const k of ['toWork', 'toHome']) {
    if (typeof r[k] === 'string') out.routeShortcuts[k] = r[k].trim().slice(0, 60)
  }
  if (typeof saved.useCurrentLocation === 'boolean') out.useCurrentLocation = saved.useCurrentLocation
  const t = saved.transit || {}
  for (const k of ['toWork', 'toHome']) {
    if (Array.isArray(t[k])) out.transit[k] = t[k].map(cleanStop).filter(Boolean).slice(0, MAX_STOPS)
  }
  return out
}

/** 근무시간 설정의 논리 오류를 한국어 문장 목록으로 */
function validateSchedule (sch) {
  const m = {}
  for (const k of SCHEDULE_TIME_KEYS) m[k] = parseHHMM(sch[k])
  const errors = []
  for (const k of SCHEDULE_TIME_KEYS) {
    if (m[k] == null) errors.push(`${SCHEDULE_LABELS[k]} 시각 형식이 올바르지 않아요 (예: 09:00)`)
  }
  if (errors.length) return errors
  if (m.start >= m.end) errors.push('업무 시작이 업무 종료보다 빨라야 해요')
  if (m.lunchStart >= m.lunchEnd) errors.push('점심 시작이 점심 끝보다 빨라야 해요')
  if (m.lunchStart < m.start || m.lunchEnd > m.end) errors.push('점심시간은 업무시간 안에 있어야 해요')
  if (m.leave >= m.start) errors.push('집 출발이 업무 시작보다 빨라야 해요')
  if (m.wake > m.leave) errors.push('기상이 집 출발보다 늦어요')
  if (m.overtimeEnd <= m.end) errors.push('야근 종료는 업무 종료보다 늦어야 해요')
  return errors
}

/** 분 단위 근무 설정 (계산용) */
function scheduleMinutes (sch) {
  const o = {}
  for (const k of SCHEDULE_TIME_KEYS) o[k] = parseHHMM(sch[k])
  o.commuteMin = sch.commuteMin
  o.marginMin = sch.marginMin
  return o
}

module.exports = {
  SETTINGS_VERSION,
  DEFAULT_SETTINGS,
  SCHEDULE_TIME_KEYS,
  SCHEDULE_LABELS,
  mergeSettings,
  validateSchedule,
  scheduleMinutes,
  validPlace,
  cleanStop,
  MAX_STOPS
}
