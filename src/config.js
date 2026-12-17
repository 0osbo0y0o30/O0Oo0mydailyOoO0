// 설정 기본값과 검증 (순수 모듈). 키는 여기 두지 않는다 (secrets.js / Keychain).
// 설정은 이 아이폰의 로컬 파일에만 저장된다 (집·회사 위치·경로는 저장소에 올리지 않음).

const { cleanPinned } = require('./route')
const { cleanWork, DEFAULT_WORK } = require('./workday')

const SETTINGS_VERSION = 3

const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  // 집·회사 { name, lat, lon } — 카카오 경로의 출발·도착
  places: { home: null, work: null },
  // 방향별 "내 경로" (카카오 결과에서 고른 것. 정류장·역 이름과 노선 이름만)
  routes: { toWork: null, toHome: null },
  // 주말·공휴일에는 자동 알림을 보내지 않음 (앱에서 "지금 보내기"는 항상 보냄)
  skipHolidays: true,
  // 위젯의 경로 카드를 누르면: 'app'(My Daily 경로 화면) | 'kakao'(카카오맵 경로)
  widgetTap: 'app',
  // 위젯 배경: 'default'(단색) | 'glass'(투명 — 배경화면이 비치고 iOS 가 유리 효과, iOS 27.2 이상)
  widgetBg: 'default',
  // 앱 화면: 'html'(카드 화면, WebView) | 'list'(예전 목록 화면)
  appView: 'html',
  // 근무시간 (출퇴근 시간대·반차·야근 계산 기준). 출근 시간대 = 시작 2시간 전~시작, 퇴근 = 끝~2시간 뒤
  work: { ...DEFAULT_WORK },
  // 출퇴근 시간대에 집·회사가 아닌 곳에 있으면 지금 위치에서 내 경로의 남은 구간으로 계산 (위치는 저장 안 함)
  liveRoute: true,
  // 위젯·앱이 출퇴근 시간대에 본 위치(집·회사·밖)로 출발·도착 시각을 추정해 기록 (좌표는 저장 안 함)
  logByLocation: true
}

function cleanPlace (p) {
  if (!p || typeof p !== 'object') return null
  const lat = Number(p.lat)
  const lon = Number(p.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { name: String(p.name || '').trim().slice(0, 30) || '장소', lat, lon }
}

/** 저장된 값(일부 손상·예전 형식 가능)을 기본값과 합친다 */
function mergeSettings (saved) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  if (!saved || typeof saved !== 'object') return out
  // 예전(0.1~0.2) 설정의 집·회사 위치는 그대로 가져온다
  if (saved.places && typeof saved.places === 'object') {
    out.places.home = cleanPlace(saved.places.home)
    out.places.work = cleanPlace(saved.places.work)
  }
  if (saved.routes && typeof saved.routes === 'object') {
    out.routes.toWork = cleanPinned(saved.routes.toWork)
    out.routes.toHome = cleanPinned(saved.routes.toHome)
  }
  if (typeof saved.skipHolidays === 'boolean') out.skipHolidays = saved.skipHolidays
  if (saved.widgetTap === 'kakao' || saved.widgetTap === 'app') out.widgetTap = saved.widgetTap
  if (saved.appView === 'html' || saved.appView === 'list') out.appView = saved.appView
  if (saved.widgetBg === 'glass' || saved.widgetBg === 'default') out.widgetBg = saved.widgetBg
  out.work = cleanWork(saved.work)
  if (typeof saved.liveRoute === 'boolean') out.liveRoute = saved.liveRoute
  if (typeof saved.logByLocation === 'boolean') out.logByLocation = saved.logByLocation
  return out
}

module.exports = { SETTINGS_VERSION, DEFAULT_SETTINGS, cleanPlace, mergeSettings }
