// My Daily 0.1.1 — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 `node tools/build.js` 를 실행하세요.
'use strict'
const __defs = {
  "briefing": function (module, exports, require) {
// 위젯·앱 화면이 쓰는 "지금 필요한 정보" 묶음 (순수 모듈)
// 입력은 모두 인자로 받고, Scriptable 전역을 쓰지 않는다 → Node 테스트 가능.

const T = require('./time')
const S = require('./schedule')
const W = require('./weather')
const { scheduleMinutes } = require('./config')
const { EVENT_LABELS, nextEvent } = require('./state')
const { isYearCovered } = require('./holidays')

const AT_WORK_MODES = ['morningWork', 'lunch', 'afternoonWork', 'offPrep', 'overtime']
const TOMORROW_MODES = ['evening', 'offEvening']

function travelLabel (est) {
  return est.source === 'personal' ? `개인 통계 추정 · 최근 ${est.count}회` : `설정값 추정 · ${est.minutes}분`
}

/** 우산을 볼 바깥 시간대 */
function outdoorWindows ({ dayKey, isToday, m, day, sched, back, pts }) {
  const home = pts.home || pts.now
  const work = pts.work || pts.now || pts.home
  let wins
  if (!day.workday) {
    wins = [['오전', 540, 720, home], ['오후', 720, 1080, home], ['저녁', 1080, 1320, home]]
  } else if (!sched.commute) {
    wins = [['오전', 540, 720, home], ['오후', 720, 1080, home], ['저녁', 1080, 1320, home]]
  } else {
    const go = sched.start - 120 // 출근길 (대략 2시간 전부터)
    wins = [['출근길', go, sched.start, home], ['점심', sched.lunchStart, sched.lunchEnd, work], ['퇴근길', sched.end, sched.end + back, work]]
  }
  let out = wins.map(([name, from, to, pt]) => ({ name, dateKey: dayKey, from, to, pt }))
  if (isToday) {
    out = out.filter(w => w.to > m)
    if (!out.length) out = [{ name: '남은 시간', dateKey: dayKey, from: m, to: 1440, pt: pts.now || home }]
  }
  return out
}

/** 모드별 핵심 2줄. timer 가 있으면 화면에서 남은 시간 카운트다운으로 표시 */
function focusLines (x, wx) {
  const ms = min => T.msAtSeoul(x.todayKey, min)
  const L = []
  const remote = !x.sched.commute
  switch (x.mode) {
    case 'prep':
      if (remote) {
        L.push({ label: '업무 시작까지', timer: ms(x.sched.start), value: T.hm(x.sched.start) })
        L.push({ label: '오늘', value: x.resolved.status === 'trip' ? '출장' : '재택 근무' })
      } else {
        L.push({ label: `권장 출발 ${T.hm(x.late.recommendedLeave)}`, timer: ms(x.late.recommendedLeave), value: T.hm(x.late.recommendedLeave), note: travelLabel(x.go) })
        L.push({ label: '지각 위험', value: x.late.risk.label, tone: x.late.risk.tone, symbol: x.late.risk.symbol, note: '지금 출발 기준 · 추정' })
      }
      break
    case 'commute':
      if (x.late && x.late.departed) L.push({ label: '도착 예상', value: T.hm(x.late.estArrive), note: travelLabel(x.go) })
      else if (x.late) L.push({ label: `권장 출발 ${T.hm(x.late.recommendedLeave)}`, timer: ms(x.late.recommendedLeave), value: T.hm(x.late.recommendedLeave), note: travelLabel(x.go) })
      if (x.late) L.push({ label: '지각 위험', value: x.late.risk.label, tone: x.late.risk.tone, symbol: x.late.risk.symbol, note: x.late.departed ? '출발 기록 기준 · 추정' : '지금 출발 기준 · 추정' })
      break
    case 'morningWork':
    case 'afternoonWork':
      L.push({ label: '퇴근까지', timer: ms(x.sched.normalEnd), value: T.hm(x.sched.normalEnd) })
      L.push({ label: '오늘 근무', value: `${x.progress.pct}%`, progress: x.progress.pct })
      break
    case 'lunch':
      L.push({ label: '점심 끝까지', timer: ms(x.sched.lunchEnd), value: T.hm(x.sched.lunchEnd) })
      L.push({ label: '산책', value: wx && wx.life ? wx.life[3].level : '판단 불가', note: '자체 산정' })
      break
    case 'offPrep':
      L.push({ label: '퇴근까지', timer: ms(x.sched.normalEnd), value: T.hm(x.sched.normalEnd) })
      if (x.homeEta) L.push({ label: '정시 퇴근 시 귀가', value: T.hm(x.homeEta.onTime), note: travelLabel(x.back) })
      else L.push({ label: '오늘 근무', value: `${x.progress.pct}%`, progress: x.progress.pct })
      break
    case 'overtime':
      L.push({ label: '야근 종료 예정', timer: ms(x.sched.end), value: T.hm(x.sched.end) })
      L.push({ label: '추가 근무', value: T.durationText(x.progress.overtimeMin) })
      break
    case 'goHome': {
      const eta = x.homeEta ? (x.homeEta.recorded != null ? x.homeEta.recorded : Math.max(x.homeEta.leaveNow, x.homeEta.onTime)) : null
      if (eta != null) L.push({ label: x.homeEta.recorded != null ? '귀가 예상' : '지금 출발 시 귀가', value: T.hm(eta), note: travelLabel(x.back) })
      L.push({ label: '내일 아침 7:30', value: wx && wx.tomorrowMorning != null ? Math.round(wx.tomorrowMorning) + '°' : '–' })
      break
    }
    case 'evening':
    case 'offEvening':
      L.push({ label: '내일', value: x.tomorrow.workday ? (x.tomorrowSched.commute ? `출근 · ${T.hm(x.tomorrowLeave)} 출발` : '재택·출장') : (x.tomorrow.holiday || '쉬는 날') })
      if (x.toBed > 0) L.push({ label: '취침 목표까지', timer: ms(x.m + x.toBed), value: T.hm(x.m + x.toBed) })
      else L.push({ label: '지금 자면', value: T.durationText(x.toWake) + ' 수면' })
      break
    case 'night':
      L.push({ label: '기상까지', timer: ms(x.m + x.toWake), value: T.hm(x.m + x.toWake) })
      L.push({ label: '지금 자면', value: T.durationText(x.toWake) + ' 수면' })
      break
    default: { // offMorning, offDay
      const best = wx && wx.life ? wx.life[0] : null
      L.push({ label: '외출하기 좋은 때', value: best && best.bestAt != null ? T.hm(best.bestAt) : (best ? best.level : '–'), note: '자체 산정' })
      L.push({ label: '다음 출근', value: T.formatDateKey(x.nextWorkKey) })
    }
  }
  return L
}

/** 지도 길찾기: 단축어 이름이 있으면 단축어, 아니면 카카오맵 대중교통 링크(키 불필요) */
function routeLink (settings, toWork) {
  const name = toWork ? settings.routeShortcuts.toWork : settings.routeShortcuts.toHome
  if (name) return { url: 'shortcuts://run-shortcut?name=' + encodeURIComponent(name), label: toWork ? '회사 가는 길' : '집 가는 길', kind: 'shortcut' }
  const { home, work } = settings.places
  if (!home || !work) return null
  const a = toWork ? home : work
  const b = toWork ? work : home
  const e = s => encodeURIComponent(s)
  return {
    url: 'https://map.kakao.com/link/by/traffic/' + e(toWork ? '집' : '회사') + ',' + a.lat + ',' + a.lon + '/' + e(toWork ? '회사' : '집') + ',' + b.lat + ',' + b.lon,
    label: toWork ? '회사 가는 길' : '집 가는 길',
    kind: 'kakao'
  }
}

/**
 * @param {object} p
 * @param {Date} p.now
 * @param {object} p.settings mergeSettings 결과
 * @param {object} p.state normalizeState 결과
 * @param {object|null} p.weather { pts:{now,home,work}, air, fetchedAt, stale:boolean, error }
 * @param {object|null} p.place { name, source:'gps'|'home'|'work'|'default' }
 * @param {object} [p.extraHolidays]
 */
function buildBriefing ({ now, settings, state, weather, place, extraHolidays }) {
  const base = scheduleMinutes(settings.schedule)
  const x = S.today({ now, state, base, extraHolidays })
  const nowMs = now.getTime()
  const out = {
    dateText: T.formatKoreanDate(now),
    timeText: T.formatTime(now),
    ...x,
    placeName: place ? place.name : '위치 없음',
    placeSource: place ? place.source : 'none',
    weather: null,
    alerts: [],
    next: null,
    route: null
  }

  // 날씨
  const pts = weather && weather.pts
  if (pts && (pts.now || pts.home)) {
    const atWork = AT_WORK_MODES.includes(x.mode) && x.sched.commute && pts.work
    const pt = atWork ? pts.work : (pts.now || pts.home)
    const tomorrowFocus = TOMORROW_MODES.includes(x.mode)
    const dayKey = tomorrowFocus ? x.tomorrowKey : x.todayKey
    const prevKey = T.addDays(dayKey, -1)
    const day = tomorrowFocus ? x.tomorrow : x.resolved
    const sched = tomorrowFocus ? x.tomorrowSched : x.sched
    const night = x.m < 360 || x.m >= 1110
    const code = W.at(pt, 'C', nowMs)
    const wins = outdoorWindows({ dayKey, isToday: !tomorrowFocus, m: x.m, day, sched, back: x.back.minutes, pts })
    const umb = W.umbrella(wins)
    const feelsOf = k => wins.flatMap(w => [w.from, (w.from + w.to) / 2].map(v => W.at(w.pt, 'F', T.msAtSeoul(k, Math.min(1439, v)))))
    const hi = W.dailyAt(pt, 'hi', dayKey)
    const lo = W.dailyAt(pt, 'lo', dayKey)
    const range = hi != null && lo != null ? hi - lo : null
    const uvMax = W.dailyAt(pt, 'uvmax', dayKey)
    const pm10 = W.airAt(weather.air, 'pm10', nowMs)
    const pm25 = W.airAt(weather.air, 'pm25', nowMs)
    const air = W.airGrade(pm10, pm25)
    const headline = W.compareHeadline(pt, nowMs, { evening: tomorrowFocus, todayKey: x.todayKey, tomorrowKey: x.tomorrowKey })
    const wx = {
      temp: W.at(pt, 'T', nowMs),
      feel: W.at(pt, 'F', nowMs),
      wind: W.at(pt, 'W', nowMs),
      humidity: W.at(pt, 'H', nowMs),
      uv: W.at(pt, 'U', nowMs),
      sky: W.sky(code, night),
      hi: W.dailyAt(pt, 'hi', x.todayKey),
      lo: W.dailyAt(pt, 'lo', x.todayKey),
      focusDayKey: dayKey,
      tomorrowFocus,
      headline,
      table: W.compareTable({ now: pts.now, home: pts.home || pts.now, work: (day.workday && sched.commute && pts.work) || pts.home || pts.now }, dayKey, prevKey),
      umbrella: umb,
      rain: W.rainSpan(pts.home || pt, dayKey, tomorrowFocus ? 0 : x.m),
      outfit: W.outfit({ feels: feelsOf(dayKey), feelsYesterday: feelsOf(prevKey), range, umbrellaState: umb.state, uvMax }),
      air: { ...air, pm10, pm25 },
      life: W.lifeIndex(pts.home || pt, weather.air, dayKey, tomorrowFocus ? 0 : x.m),
      sunrise: W.dailyAt(pts.home || pt, 'rise', dayKey),
      sunset: W.dailyAt(pts.home || pt, 'set', dayKey),
      tomorrowMorning: W.at(pts.home || pt, 'T', T.msAtSeoul(x.tomorrowKey, 450)),
      fetchedAt: weather.fetchedAt,
      stale: !!weather.stale,
      dataLabel: (weather.stale ? '마지막 조회값 ' : '날씨 ') + T.formatTime(new Date(weather.fetchedAt)) + (weather.stale ? '' : ' 조회')
    }
    out.weather = wx
    out.alerts.push(...W.weatherAlerts({
      headline,
      umb,
      feelNow: wx.feel,
      tempNow: wx.temp,
      windNow: wx.wind,
      range,
      uvMax,
      air: wx.air,
      commuteDay: day.workday && sched.commute
    }))
  }

  out.focus = focusLines(x, out.weather)

  // 지각 위험 특이사항 (추정)
  if (x.late && ['prep', 'commute'].includes(x.mode) && ['caution', 'urgent', 'late'].includes(x.late.risk.key)) {
    const pr = { late: 95, urgent: 88, caution: 65 }[x.late.risk.key]
    out.alerts.push({ text: x.late.risk.label, symbol: x.late.risk.symbol, tone: x.late.risk.tone, source: travelLabel(x.go), priority: pr })
  }
  if (!isYearCovered(Number(x.todayKey.slice(0, 4)), extraHolidays)) {
    out.alerts.push({ text: '올해 공휴일 정보 없음', symbol: 'calendar.badge.exclamationmark', tone: 'caution', source: '앱 정보', priority: 40 })
  }
  out.alerts = W.topAlerts(out.alerts, 2)

  const nx = nextEvent(x.events, x.resolved, x.mode)
  out.next = nx ? { type: nx, label: EVENT_LABELS[nx] } : null
  out.route = routeLink(settings, !(AT_WORK_MODES.includes(x.mode) || x.mode === 'goHome'))
  return out
}

module.exports = { buildBriefing, routeLink, focusLines, outdoorWindows, travelLabel }

  },
  "config": function (module, exports, require) {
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
  useCurrentLocation: true
}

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
  validPlace
}

  },
  "data": function (module, exports, require) {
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

  },
  "holidays": function (module, exports, require) {
// 공휴일·대체공휴일 기본 목록 (순수 모듈)
//
// 출처: 한국천문연구원 달력자료 https://astro.kasi.re.kr/life/post/calendarData?year=YYYY
//  - 2027·2028: 자료생성 V1.0a (2026-06-30). 우주항공청 월력요항 공식 발표 전 자료이므로
//    Phase 2에서 공공데이터포털 특일정보 API(키 필요)로 매년 갱신·보완한다.
//  - 2026: 이미 지난 날짜가 대부분이며 12월 25일만 영향이 있다.
// 주말과 겹치는 공휴일도 이름 표시를 위해 넣었다(근무일 판정에는 영향 없음).

const HOLIDAYS = {
  // 2026
  '2026-01-01': '1월 1일',
  '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '3·1절', '2026-03-02': '대체공휴일(3·1절)',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일(부처님오신날)',
  '2026-06-03': '전국동시지방선거',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절', '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일(개천절)',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',
  // 2027
  '2027-01-01': '1월 1일',
  '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '3·1절',
  '2027-05-01': '노동절', '2027-05-03': '대체공휴일(노동절)',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-07-17': '제헌절', '2027-07-19': '대체공휴일(제헌절)',
  '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)',
  '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)',
  '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '성탄절', '2027-12-27': '대체공휴일(성탄절)',
  // 2028
  '2028-01-01': '1월 1일',
  '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
  '2028-03-01': '3·1절',
  '2028-04-12': '국회의원선거일',
  '2028-05-01': '노동절',
  '2028-05-02': '부처님오신날',
  '2028-05-05': '어린이날',
  '2028-06-06': '현충일',
  '2028-07-17': '제헌절',
  '2028-08-15': '광복절',
  '2028-10-02': '추석 연휴', '2028-10-03': '추석·개천절', '2028-10-04': '추석 연휴', '2028-10-05': '대체공휴일',
  '2028-10-09': '한글날',
  '2028-12-25': '성탄절'
}

const COVERED_YEARS = [2026, 2027, 2028]

/** 'YYYY-MM-DD' → 공휴일 이름 또는 null. extra 는 API로 받은 추가 목록(같은 형식) */
function holidayName (dateKey, extra) {
  return (extra && extra[dateKey]) || HOLIDAYS[dateKey] || null
}

/** 기본 목록이 이 해를 포함하는지 (없으면 "공휴일 정보 없음" 안내용) */
function isYearCovered (year, extra) {
  if (COVERED_YEARS.includes(year)) return true
  return !!extra && Object.keys(extra).some(k => k.startsWith(year + '-'))
}

/** fromKey 이후(포함) 가장 가까운 평일 공휴일 { key, name } */
function nextHoliday (fromKey, extra) {
  const all = { ...HOLIDAYS, ...(extra || {}) }
  const key = Object.keys(all).sort().find(k => {
    if (k < fromKey) return false
    const [y, m, d] = k.split('-').map(Number)
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    return wd !== 0 && wd !== 6
  })
  return key ? { key, name: all[key] } : null
}

module.exports = { HOLIDAYS, COVERED_YEARS, holidayName, isYearCovered, nextHoliday }

  },
  "main": function (module, exports, require) {
// My Daily 진입점. 로더가 run(ctx)를 호출한다.
//
// ctx (로더가 만들어 넘김):
//   loader:  { version, repo, branch }
//   code:    { version, hash }            지금 실행 중인 코드
//   update:  { latest, lastCheckAt, lastCheckError }
//   loadMethod: 'importModule' | 'function'
//   usedFallback: boolean
//   storageDir: string                    FileManager.local() 안의 My Daily 전용 폴더
//
// 실행 위치별 분기
//   위젯          → 화면 그리기 (위젯 버튼이면 기록 먼저)
//   URL·단축어    → ?event=arrive 또는 단축어 입력 "arrive" 로 출퇴근 기록 (Phase 3 자동화에서 사용)
//   앱            → 홈/날씨/근무/생활/설정 화면 (?tab=weather 등으로 바로 열기)

const { createStore } = require('./store')
const { loadWeather } = require('./data')
const { buildBriefing } = require('./briefing')
const { buildWidget, buildErrorWidget } = require('./ui/widget')
const { runApp } = require('./ui/app')
const { savePlaceFromText } = require('./ui/settings')
const K = require('./ui/kit')
const St = require('./state')
const { seoulDateKey, formatTime } = require('./time')

function eventFromInput () {
  const q = args.queryParameters || {}
  let v = q.event
  const sp = args.shortcutParameter
  if (!v && typeof sp === 'string') v = sp
  if (!v && sp && typeof sp === 'object' && typeof sp.event === 'string') v = sp.event
  v = v ? String(v).trim() : null
  return v && St.EVENT_ORDER.includes(v) ? v : null
}

function recordNow (store, type) {
  const now = new Date()
  const key = seoulDateKey(now)
  store.saveState(St.prune(St.recordEvent(store.loadState(), key, type, now.getTime()), key))
  return `${St.EVENT_LABELS[type]} ${formatTime(now)} 기록`
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)
  const inWidget = config.runsInWidget

  async function load (force) {
    const now = new Date()
    const settings = store.loadSettings()
    const state = store.loadState()
    const r = await loadWeather({ store, settings, inWidget, force, now })
    const b = buildBriefing({ now, settings, state, weather: r.weather, place: r.place })
    b.weatherError = r.error
    return { b, weatherError: r.error }
  }

  if (inWidget) {
    try {
      const a = args.widgetAction
      if (a && typeof a.id === 'string' && a.id.startsWith('ev:') && St.EVENT_ORDER.includes(a.id.slice(3))) {
        recordNow(store, a.id.slice(3))
      }
      const { b } = await load(false)
      Script.setWidget(buildWidget(b, config.widgetFamily, new Date()))
    } catch (e) {
      Script.setWidget(buildErrorWidget('화면을 그리지 못했어요. 위젯을 눌러 앱에서 열어 주세요.'))
      throw e
    }
    return
  }

  const ev = eventFromInput()
  if (ev) {
    const msg = recordNow(store, ev)
    if (!config.runsInApp) {
      Script.setShortcutOutput(msg)
      return
    }
  }

  // 지도 앱 → 공유 → Scriptable(My Daily) 로 받은 장소 링크 → 집·회사로 저장
  const shared = [...(args.urls || []), ...(args.plainTexts || [])].join(' ').trim()
  if (shared && /https?:\/\/|\d+\.\d+\s*,\s*\d+\.\d+/.test(shared) && !config.runsInApp) {
    const i = await K.choose('My Daily 장소로 저장', ['집으로 저장', '회사로 저장'], shared.slice(0, 120))
    if (i >= 0) {
      const ok = await savePlaceFromText({ settings: () => store.loadSettings(), saveSettings: s => store.saveSettings(s) }, i === 0 ? 'home' : 'work', shared)
      if (ok) await K.notice('저장했어요', '위젯에 곧 반영돼요')
    }
    return
  }

  if (config.runsInApp) {
    const env = {
      ctx,
      store,
      load,
      settings: () => store.loadSettings(),
      saveSettings: s => store.saveSettings(s),
      state: () => store.loadState(),
      saveState: s => store.saveState(St.prune(s, seoulDateKey(new Date()))),
      async preview (family) {
        const { b } = await load(false)
        const w = buildWidget(b, family, new Date())
        if (family === 'medium') await w.presentMedium()
        else if (family === 'small') await w.presentSmall()
        else await w.presentLarge()
      }
    }
    await runApp(env, (args.queryParameters || {}).tab)
    return
  }

  // 그 밖(Siri 등): 짧은 요약을 돌려준다
  const { b } = await load(false)
  Script.setShortcutOutput(`${b.modeName} · ${b.weather ? b.weather.headline.text : '날씨 조회 불가'}`)
}

module.exports = { run }

  },
  "placeLink": function (module, exports, require) {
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

module.exports = { parseCoordinates, firstUrl, mercatorToWgs84 }

  },
  "schedule": function (module, exports, require) {
// 시간대 모드, 근무 진행률, 지각 위험도, 통근 소요 추정 (순수 모듈)

const { resolveDay, effectiveSchedule, dayOf } = require('./state')
const { addDays, weekdayOf, seoulMinutesOfDay, seoulDateKey } = require('./time')

const MODE_NAMES = {
  night: '심야',
  prep: '출근 준비',
  commute: '출근 이동',
  morningWork: '오전 근무',
  lunch: '점심',
  afternoonWork: '오후 근무',
  offPrep: '퇴근 준비',
  overtime: '야근',
  goHome: '퇴근 이동',
  evening: '저녁',
  offMorning: '휴일 오전',
  offDay: '휴일',
  offEvening: '휴일 저녁'
}

/** 이벤트 시각(ms) → 그날 자정 이후 분 */
function evMin (ms) {
  return ms ? seoulMinutesOfDay(new Date(ms)) : null
}

/**
 * 지금 모드.
 * @param {object} p
 * @param {number} p.m 자정 이후 분
 * @param {object} p.resolved resolveDay 결과
 * @param {object} p.sched effectiveSchedule 결과
 * @param {object} p.base config.scheduleMinutes 결과
 * @param {object} p.events 오늘 기록
 * @param {number} p.travelMin 예상 편도 소요
 */
function computeMode ({ m, resolved, sched, base, events, travelMin }) {
  const ev = events || {}
  // 실제 기록이 시간보다 우선
  if (ev.out && !ev.home) return 'goHome'
  if (m < 300) return 'night'
  if (!resolved.workday) return m < 720 ? 'offMorning' : m < 1080 ? 'offDay' : 'offEvening'
  if (ev.home) return 'evening'

  const arrived = !!ev.arrive || m >= sched.start
  if (arrived) {
    if (m >= sched.end) {
      if (!sched.commute) return 'evening'
      return m < sched.end + travelMin + 30 ? 'goHome' : 'evening'
    }
    if (m >= sched.normalEnd) return 'overtime'
    if (m >= sched.normalEnd - 60) return 'offPrep'
    if (sched.lunch && m >= sched.lunchStart && m < sched.lunchEnd) return 'lunch'
    return m < (sched.lunch ? sched.lunchStart : 720) ? 'morningWork' : 'afternoonWork'
  }
  if (!sched.commute) return 'prep'
  const recLeave = sched.start - base.marginMin - travelMin
  const commuteFrom = Math.min(base.leave, recLeave)
  return ev.leave || m >= commuteFrom ? 'commute' : 'prep'
}

function overlap (a1, b1, a2, b2) {
  return Math.max(0, Math.min(b1, b2) - Math.max(a1, a2))
}

/** 오늘 근무 진행률 (점심 제외 실근무). 야근은 overtimeMin 으로 따로. */
function workProgress (sched, m) {
  const lunchIn = (a, b) => (sched.lunch ? overlap(a, b, sched.lunchStart, sched.lunchEnd) : 0)
  const total = (sched.normalEnd - sched.start) - lunchIn(sched.start, sched.normalEnd)
  const upto = Math.max(sched.start, Math.min(m, sched.normalEnd))
  const worked = (upto - sched.start) - lunchIn(sched.start, upto)
  const overtimeMin = sched.end > sched.normalEnd ? Math.max(0, Math.min(m, sched.end) - sched.normalEnd) : 0
  return {
    totalMin: total,
    workedMin: worked,
    pct: total > 0 ? Math.round((worked / total) * 1000) / 10 : 0,
    overtimeMin,
    remainingMin: Math.max(0, total - worked)
  }
}

/** 이번 주(월~일) 근무 진행. 공휴일·연차·반차는 resolveDay 로 반영. 지난 날은 계획대로 근무했다고 본다. */
function weekProgress ({ state, todayKey, m, base, extraHolidays }) {
  const wd = weekdayOf(todayKey)
  const monday = addDays(todayKey, -((wd + 6) % 7))
  let planned = 0
  let worked = 0
  let workdaysLeft = 0
  const days = []
  for (let i = 0; i < 7; i++) {
    const key = addDays(monday, i)
    const r = resolveDay(state, key, extraHolidays)
    const sched = effectiveSchedule(base, r.status)
    const p = r.workday ? workProgress(sched, key === todayKey ? m : key < todayKey ? 1440 : 0) : null
    const plan = p ? p.totalMin : 0
    const done = !p ? 0 : key < todayKey ? plan : key === todayKey ? p.workedMin : 0
    planned += plan
    worked += done
    if (r.workday && (key > todayKey || (key === todayKey && done < plan))) workdaysLeft++
    days.push({ key, workday: r.workday, status: r.status, plannedMin: plan, workedMin: done })
  }
  return { plannedMin: planned, workedMin: worked, pct: planned ? Math.round((worked / planned) * 1000) / 10 : 0, workdaysLeft, days }
}

/** 값 목록에서 중앙값 */
function median (vs) {
  const a = [...vs].sort((x, y) => x - y)
  const n = a.length
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2
}

/**
 * 예상 편도 소요 (실시간 경로가 없을 때): 개인 통계 → 설정값 순.
 * 최근 30일, 중앙값의 절반 미만 또는 1.5배 초과는 이상치로 뺀다.
 */
function commuteEstimate ({ log, dir, todayKey, settingsMin }) {
  const from = addDays(todayKey, -30)
  const vals = (log || []).filter(r => r.date >= from && r.date < todayKey && Number.isFinite(r[dir])).map(r => r[dir])
  if (vals.length >= 3) {
    const med = median(vals)
    const kept = vals.filter(v => v >= med * 0.5 && v <= med * 1.5)
    if (kept.length >= 3) {
      return { minutes: Math.round(kept.reduce((a, b) => a + b, 0) / kept.length), source: 'personal', count: kept.length, outliers: vals.length - kept.length }
    }
  }
  return { minutes: settingsMin, source: 'settings', count: vals.length, outliers: 0 }
}

const RISK = [
  { min: 15, key: 'relaxed', label: '여유', tone: 'ok', symbol: 'checkmark.circle' },
  { min: 10, key: 'normal', label: '정상', tone: 'ok', symbol: 'checkmark.circle' },
  { min: 5, key: 'caution', label: '주의', tone: 'caution', symbol: 'exclamationmark.circle' },
  { min: 0, key: 'urgent', label: '즉시 출발', tone: 'warm', symbol: 'figure.walk.motion' },
  { min: -Infinity, key: 'late', label: '지각 예상', tone: 'danger', symbol: 'exclamationmark.triangle' }
]

/**
 * 출근 지각 위험. 여유 = 업무 시작 − 예상 도착.
 * 아직 출발 전이면 "지금 출발하면" 기준, 출발 기록이 있으면 출발 시각 기준.
 */
function lateness ({ m, sched, base, travelMin, events }) {
  const targetArrive = sched.start - base.marginMin
  const recommendedLeave = targetArrive - travelMin
  const leftAt = evMin(events && events.leave)
  const estArrive = (leftAt != null ? leftAt : m) + travelMin
  const slack = sched.start - estArrive
  const risk = RISK.find(r => slack >= r.min)
  return { targetArrive, recommendedLeave, estArrive, slack, risk, departed: leftAt != null }
}

/** 오늘 기록 기반 예상 귀가 */
function homeEstimate ({ m, sched, travelMin, events }) {
  const outAt = evMin(events && events.out)
  const fromNow = m + travelMin
  return {
    onTime: sched.end + travelMin, // 정시 퇴근 시
    leaveNow: fromNow, // 지금 출발 시
    recorded: outAt != null ? outAt + travelMin : null
  }
}

/** 화면에 필요한 "오늘" 묶음 계산 */
function today ({ now, state, base, extraHolidays }) {
  const todayKey = seoulDateKey(now)
  const m = seoulMinutesOfDay(now)
  const resolved = resolveDay(state, todayKey, extraHolidays)
  const sched = effectiveSchedule(base, resolved.status)
  const events = dayOf(state, todayKey).events
  const go = commuteEstimate({ log: state.log, dir: 'go', todayKey, settingsMin: base.commuteMin })
  const back = commuteEstimate({ log: state.log, dir: 'back', todayKey, settingsMin: base.commuteMin })
  const mode = computeMode({ m, resolved, sched, base, events, travelMin: go.minutes })
  const tomorrowKey = addDays(todayKey, 1)
  const tomorrow = resolveDay(state, tomorrowKey, extraHolidays)
  let nextWorkKey = tomorrowKey
  for (let i = 0; i < 30 && !resolveDay(state, nextWorkKey, extraHolidays).workday; i++) nextWorkKey = addDays(nextWorkKey, 1)
  return {
    todayKey,
    m,
    resolved,
    sched,
    events,
    go,
    back,
    mode,
    modeName: (resolved.status === 'remote' && resolved.workday ? '재택 · ' : '') + MODE_NAMES[mode],
    progress: resolved.workday ? workProgress(sched, m) : null,
    week: weekProgress({ state, todayKey, m, base, extraHolidays }),
    late: resolved.workday && sched.commute ? lateness({ m, sched, base, travelMin: go.minutes, events }) : null,
    homeEta: resolved.workday && sched.commute ? homeEstimate({ m, sched, travelMin: back.minutes, events }) : null,
    tomorrowKey,
    tomorrow,
    tomorrowSched: effectiveSchedule(base, tomorrow.status),
    tomorrowLeave: effectiveSchedule(base, tomorrow.status).start - base.marginMin - go.minutes,
    nextWorkKey,
    toWake: ((base.wake - m) + 1440) % 1440,
    toBed: base.bed - m
  }
}

module.exports = {
  MODE_NAMES,
  RISK,
  computeMode,
  workProgress,
  weekProgress,
  commuteEstimate,
  lateness,
  homeEstimate,
  today,
  median
}

  },
  "state": function (module, exports, require) {
// 근무 상태·출퇴근 기록 (순수 모듈)
//
// state = {
//   days:    { 'YYYY-MM-DD': { status: 'auto'|..., events: { leave, arrive, out, home } (epoch ms) } },
//   periods: [ { type: 'off'|'remote'|'trip', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } ],
//   log:     [ { date, go?, back? } ]   // 사용자가 직접 기록한 통근 소요시간(분). 카카오 응답이 아님.
// }
// 날짜별로 저장하므로 "당일 예외"는 다음 날 자동으로 'auto' 가 된다(초기화).

const { holidayName } = require('./holidays')
const { weekdayOf, addDays } = require('./time')

const STATUS_LABELS = {
  auto: '자동',
  remote: '재택',
  amHalf: '오전 반차',
  pmHalf: '오후 반차',
  off: '연차·휴가',
  late: '야근',
  trip: '출장',
  holidayWork: '휴일 근무'
}
const PERIOD_TYPES = ['off', 'remote', 'trip']
const EVENT_ORDER = ['leave', 'arrive', 'out', 'home']
const EVENT_LABELS = { leave: '집 출발', arrive: '회사 도착', out: '퇴근 출발', home: '귀가' }
const LOG_LIMIT = 180
const DAY_KEEP = 60

function emptyState () {
  return { days: {}, periods: [], log: [] }
}

function normalizeState (s) {
  const out = emptyState()
  if (!s || typeof s !== 'object') return out
  if (s.days && typeof s.days === 'object') {
    for (const [k, v] of Object.entries(s.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v) continue
      const events = {}
      for (const e of EVENT_ORDER) if (Number.isFinite(v.events && v.events[e])) events[e] = v.events[e]
      out.days[k] = { status: STATUS_LABELS[v.status] ? v.status : 'auto', events }
    }
  }
  if (Array.isArray(s.periods)) {
    out.periods = s.periods.filter(p => p && PERIOD_TYPES.includes(p.type) &&
      /^\d{4}-\d{2}-\d{2}$/.test(p.from) && /^\d{4}-\d{2}-\d{2}$/.test(p.to) && p.from <= p.to)
  }
  if (Array.isArray(s.log)) out.log = s.log.filter(r => r && typeof r.date === 'string').slice(-LOG_LIMIT)
  return out
}

function dayOf (state, dateKey) {
  return state.days[dateKey] || { status: 'auto', events: {} }
}

/**
 * 날짜의 근무 형태를 우선순위대로 결정한다.
 * 1) 사용자가 그날 직접 고른 상태  2) 기간 설정(휴가·재택·출장)  3) 실제 출발·도착 기록
 * 4) 공휴일·주말  5) 기본 근무일
 */
function resolveDay (state, dateKey, extraHolidays) {
  const day = dayOf(state, dateKey)
  const holiday = holidayName(dateKey, extraHolidays)
  const wd = weekdayOf(dateKey)
  const calendarOff = wd === 0 || wd === 6 || !!holiday
  const calendarReason = holiday || (wd === 0 ? '일요일' : wd === 6 ? '토요일' : null)

  if (day.status && day.status !== 'auto') {
    return { status: day.status, workday: day.status !== 'off', source: 'user', reason: '직접 선택: ' + STATUS_LABELS[day.status], holiday }
  }
  const period = state.periods.find(p => p.from <= dateKey && dateKey <= p.to)
  if (period) {
    return { status: period.type, workday: period.type !== 'off', source: 'period', reason: `기간 설정: ${STATUS_LABELS[period.type]} (~${period.to.slice(5).replace('-', '/')})`, holiday }
  }
  if (calendarOff && (day.events.leave || day.events.arrive)) {
    return { status: 'holidayWork', workday: true, source: 'events', reason: '출근 기록이 있어 근무일로 판단', holiday }
  }
  if (calendarOff) return { status: 'off', workday: false, source: 'calendar', reason: calendarReason, holiday }
  return { status: 'normal', workday: true, source: 'default', reason: '기본 근무일', holiday }
}

/**
 * 상태에 맞춘 그날의 근무시간(분). sch 는 config.scheduleMinutes() 결과.
 * 반차는 4시간 근무: 오전 반차 = 종료 4시간 전 시작, 오후 반차 = 시작부터 4시간(점심 끼면 점심만큼 연장).
 */
function effectiveSchedule (sch, status) {
  let start = sch.start
  let end = sch.end
  if (status === 'amHalf') start = sch.end - 240
  if (status === 'pmHalf') {
    end = sch.start + 240
    if (sch.lunchStart < end && sch.lunchEnd > sch.start) end += sch.lunchEnd - sch.lunchStart
  }
  if (status === 'late') end = sch.overtimeEnd
  const lunch = sch.lunchStart >= start && sch.lunchEnd <= end
  return {
    start,
    end,
    normalEnd: status === 'late' ? sch.end : end,
    lunch,
    lunchStart: sch.lunchStart,
    lunchEnd: sch.lunchEnd,
    commute: !['remote', 'trip', 'off'].includes(status)
  }
}

function clone (s) {
  return JSON.parse(JSON.stringify(s))
}

function setDayStatus (state, dateKey, status) {
  if (!STATUS_LABELS[status]) throw new Error('알 수 없는 상태: ' + status)
  const s = clone(state)
  s.days[dateKey] = { ...dayOf(s, dateKey), status }
  return s
}

function upsertLog (s, dateKey) {
  const d = dayOf(s, dateKey).events
  const span = (a, b) => (d[a] && d[b] ? Math.round((d[b] - d[a]) / 60000) : null)
  const valid = v => (v != null && v >= 5 && v <= 300 ? v : undefined)
  const entry = { date: dateKey, go: valid(span('leave', 'arrive')), back: valid(span('out', 'home')) }
  s.log = s.log.filter(r => r.date !== dateKey)
  if (entry.go != null || entry.back != null) s.log.push(entry)
  s.log.sort((a, b) => (a.date < b.date ? -1 : 1))
  s.log = s.log.slice(-LOG_LIMIT)
}

/** 출퇴근 이벤트 기록 (같은 종류를 다시 누르면 시각을 덮어씀) */
function recordEvent (state, dateKey, type, ms) {
  if (!EVENT_ORDER.includes(type)) throw new Error('알 수 없는 기록: ' + type)
  const s = clone(state)
  const d = dayOf(s, dateKey)
  s.days[dateKey] = { ...d, events: { ...d.events, [type]: ms } }
  upsertLog(s, dateKey)
  return s
}

/** 기록 하나 지우기 (type 생략 시 가장 마지막 기록) */
function removeEvent (state, dateKey, type) {
  const s = clone(state)
  const d = dayOf(s, dateKey)
  const target = type || [...EVENT_ORDER].reverse().find(e => d.events[e])
  if (!target || !d.events[target]) return { state: s, removed: null }
  const events = { ...d.events }
  delete events[target]
  s.days[dateKey] = { ...d, events }
  upsertLog(s, dateKey)
  return { state: s, removed: target }
}

function addPeriod (state, type, from, to) {
  if (!PERIOD_TYPES.includes(type)) throw new Error('알 수 없는 기간 종류: ' + type)
  if (!(from <= to)) throw new Error('시작일이 종료일보다 늦어요')
  const s = clone(state)
  s.periods.push({ type, from, to })
  s.periods.sort((a, b) => (a.from < b.from ? -1 : 1))
  return s
}

function removePeriod (state, index) {
  const s = clone(state)
  s.periods.splice(index, 1)
  return s
}

/** 오래된 날짜 기록과 끝난 기간을 정리 (통근 소요 log 는 유지) */
function prune (state, todayKey) {
  const s = clone(state)
  const cutoff = addDays(todayKey, -DAY_KEEP)
  for (const k of Object.keys(s.days)) if (k < cutoff) delete s.days[k]
  s.periods = s.periods.filter(p => p.to >= addDays(todayKey, -7))
  return s
}

/** 다음에 누를 만한 기록 버튼 (모드와 이미 한 기록 기준) */
function nextEvent (events, resolved, mode) {
  if (!resolved.workday || !effectiveCommute(resolved.status)) return null
  if (!events.leave && !events.arrive && ['prep', 'commute'].includes(mode)) return 'leave'
  if (!events.arrive && ['prep', 'commute', 'morningWork'].includes(mode)) return 'arrive'
  if (!events.out && ['morningWork', 'lunch', 'afternoonWork', 'offPrep', 'goHome', 'overtime'].includes(mode)) return 'out'
  if (events.out && !events.home) return 'home'
  return null
}

function effectiveCommute (status) {
  return !['remote', 'trip', 'off'].includes(status)
}

module.exports = {
  STATUS_LABELS,
  PERIOD_TYPES,
  EVENT_ORDER,
  EVENT_LABELS,
  emptyState,
  normalizeState,
  dayOf,
  resolveDay,
  effectiveSchedule,
  setDayStatus,
  recordEvent,
  removeEvent,
  addPeriod,
  removePeriod,
  prune,
  nextEvent
}

  },
  "status": function (module, exports, require) {
// 로더 상태 → 화면 문구 (순수 함수)

/**
 * @param {{latest?:{hash:string,version:string}, lastCheckError?:string|null, lastCheckAt?:number}|undefined} update
 * @param {{hash:string, version:string}} code 지금 실행 중인 코드
 * @returns {{text:string, level:'ok'|'info'|'warn'}}
 */
function updateStatusText (update, code) {
  const u = update || {}
  if (u.latest && u.latest.hash && u.latest.hash !== code.hash) {
    return { text: `새 버전 ${u.latest.version} 있음 · 앱에서 열면 설치`, level: 'warn' }
  }
  if (u.lastCheckError) {
    return { text: '확인 실패 · 받아 둔 버전으로 실행', level: 'warn' }
  }
  if (u.latest) return { text: '최신 버전', level: 'ok' }
  return { text: '아직 확인 안 함', level: 'info' }
}

module.exports = { updateStatusText }

  },
  "store": function (module, exports, require) {
// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')
const { normalizeState } = require('./state')

const FILES = { settings: 'settings.json', state: 'state.json', weather: 'weather-cache.json' }

function createStore (fm, dir) {
  const path = name => fm.joinPath(dir, name)
  function read (name) {
    try {
      if (fm.fileExists(path(name))) return JSON.parse(fm.readString(path(name)))
    } catch (e) { /* 손상된 파일은 없는 것으로 */ }
    return null
  }
  function write (name, obj) {
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true)
    fm.writeString(path(name), JSON.stringify(obj))
  }
  function remove (name) {
    if (fm.fileExists(path(name))) fm.remove(path(name))
  }
  return {
    loadSettings: () => mergeSettings(read(FILES.settings)),
    saveSettings: s => write(FILES.settings, s),
    loadState: () => normalizeState(read(FILES.state)),
    saveState: s => write(FILES.state, s),
    loadWeather: () => read(FILES.weather),
    saveWeather: w => write(FILES.weather, w),
    resetSettings: () => remove(FILES.settings),
    resetState: () => remove(FILES.state),
    resetWeather: () => remove(FILES.weather)
  }
}

module.exports = { createStore, FILES }

  },
  "time": function (module, exports, require) {
// 시간 관련 순수 함수 (Scriptable 전역에 의존하지 않음 → Node에서 테스트 가능)
//
// 한국은 서머타임이 없으므로 Asia/Seoul = 항상 UTC+9 로 계산한다.
// Intl 시간대 지원 여부에 기대지 않기 위해 오프셋을 직접 더한 뒤 UTC 필드를 읽는다.

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000
const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토']

function pad2 (n) {
  return String(n).padStart(2, '0')
}

/** Date → 서울 기준 { year, month(1-12), day, hour, minute, second, weekday(0=일) } */
function seoulParts (date) {
  const d = new Date(date.getTime() + SEOUL_OFFSET_MS)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay()
  }
}

/** 서울 날짜 키 'YYYY-MM-DD' (기록·당일 예외 초기화의 기준) */
function seoulDateKey (date) {
  const p = seoulParts(date)
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
}

/** '12월 15일 (화)' */
function formatKoreanDate (date) {
  const p = seoulParts(date)
  return `${p.month}월 ${p.day}일 (${WEEKDAYS_KO[p.weekday]})`
}

/** '07:05' (24시간제) */
function formatTime (date) {
  const p = seoulParts(date)
  return `${pad2(p.hour)}:${pad2(p.minute)}`
}

/** 'HH:MM' → 자정 기준 분. 형식이 틀리면 null */
function parseHHMM (text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null
  return h * 60 + min
}

/** 서울 기준 자정 이후 경과 분 */
function seoulMinutesOfDay (date) {
  const p = seoulParts(date)
  return p.hour * 60 + p.minute
}

/** 몇 분 전/후를 사람이 읽기 쉬운 말로: '방금', '5분 전', '2시간 전', '1일 전' */
function formatAgo (from, now) {
  const diffMin = Math.floor((now.getTime() - from.getTime()) / 60000)
  if (diffMin < 1) return '방금'
  if (diffMin < 60) return `${diffMin}분 전`
  const h = Math.floor(diffMin / 60)
  if (h < 24) return `${h}시간 전`
  return `${Math.floor(h / 24)}일 전`
}

/** 'YYYY-MM-DD' + 자정 이후 분 → 그 서울 시각의 epoch ms */
function msAtSeoul (dateKey, minutes) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - SEOUL_OFFSET_MS + minutes * 60000
}

/** 'YYYY-MM-DD' 에 n일 더하기 */
function addDays (dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`
}

/** 'YYYY-MM-DD' 의 요일 (0=일) */
function weekdayOf (dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** 분 → 'HH:MM' (24시간 넘으면 다음 날로 감김) */
function hm (minutes) {
  const v = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`
}

/** 분 → '1시간 20분' / '45분' */
function durationText (minutes) {
  const v = Math.max(0, Math.round(minutes))
  if (v < 60) return `${v}분`
  return `${Math.floor(v / 60)}시간` + (v % 60 ? ` ${v % 60}분` : '')
}

/** '12월 15일 (화)' 형식을 dateKey 로 */
function formatDateKey (dateKey) {
  const [, m, d] = dateKey.split('-').map(Number)
  return `${m}월 ${d}일 (${WEEKDAYS_KO[weekdayOf(dateKey)]})`
}

module.exports = {
  msAtSeoul,
  addDays,
  weekdayOf,
  hm,
  durationText,
  formatDateKey,
  SEOUL_OFFSET_MS,
  WEEKDAYS_KO,
  seoulParts,
  seoulDateKey,
  formatKoreanDate,
  formatTime,
  parseHHMM,
  seoulMinutesOfDay,
  formatAgo
}

  },
  "ui/app": function (module, exports, require) {
// 앱 화면: 홈 / 날씨 / 근무 / 생활 / 설정 (Scriptable 전역 사용: UITable 등)

const K = require('./kit')
const T = require('../time')
const St = require('../state')
const { color } = require('./widget')
const { nextHoliday } = require('../holidays')
const { renderSettings } = require('./settings')
const { UMBRELLA } = require('../weather')

const TABS = [['home', '홈'], ['weather', '날씨'], ['work', '근무'], ['life', '생활'], ['settings', '설정']]

function tabBar (table, tab, go) {
  const r = new UITableRow()
  r.height = 48
  for (const [key, label] of TABS) {
    const c = UITableCell.button(label)
    c.widthWeight = 20
    c.titleColor = color(key === tab ? 'accent' : 'sub')
    c.titleFont = key === tab ? Font.boldSystemFont(16) : Font.systemFont(15)
    c.onTap = () => go(key)
    r.addCell(c)
  }
  table.addRow(r)
}

function timerText (line) {
  if (!line.timer) return line.value
  const left = Math.round((line.timer - Date.now()) / 60000)
  return left > 0 ? `${line.value} (${T.durationText(left)} 남음)` : line.value
}

function deg (v) { return v == null ? '–' : Math.round(v) + '°' }
function signed (v) { if (v == null) return '–'; const n = Math.round(v); return (n > 0 ? '+' : '') + n + '°' }

// ── 홈 ──
function renderHome (table, b, env) {
  K.header(table, `${b.dateText} · ${b.modeName}`, `${b.placeName} · ${b.resolved.reason}`)
  const wx = b.weather
  if (wx) {
    K.kv(table, `${wx.sky.word}`, `${deg(wx.temp)} (체감 ${deg(wx.feel)})`)
    K.line(table, wx.headline.text, { bold: true, tone: wx.headline.tone, sub: wx.tomorrowFocus ? '내일 아침 7:30 기준' : '어제 같은 시각 대비 (어제 값은 모델 기준)', height: 56 })
    K.kv(table, (wx.tomorrowFocus ? '내일 ' : '') + '우산', wx.umbrella.label + (wx.rain ? ` · ${wx.rain.text}` : ''), { tone: wx.umbrella.level >= 2 ? 'cold' : 'ink' })
    if (wx.outfit) K.line(table, wx.outfit.lines[0], { sub: wx.outfit.lines[1], height: 56 })
  } else {
    K.line(table, '날씨 조회 불가', { bold: true, sub: env.weatherError || '', height: 56 })
  }
  K.space(table)
  for (const l of b.focus) K.kv(table, l.label, timerText(l), { tone: l.tone, note: l.note })
  for (const a of b.alerts) K.line(table, a.text, { bold: true, tone: a.tone, sub: a.source, height: 52 })
  K.space(table)
  if (b.next) {
    K.action(table, `지금 기록: ${b.next.label}`, async () => {
      await env.record(b.next.type)
    })
  }
  if (b.route) K.action(table, b.route.label + (b.route.kind === 'kakao' ? ' (카카오맵)' : ' (단축어)'), () => Safari.open(b.route.url))
  K.action(table, '위젯 미리보기 (큰 크기)', () => env.preview('large'))
  K.action(table, '위젯 미리보기 (중간 크기)', () => env.preview('medium'))
  K.action(table, '새로고침', () => env.reload(true))
  K.line(table, (wx ? wx.dataLabel : '날씨 조회 불가') + ' · Open-Meteo', { small: true })
}

// ── 날씨 ──
function renderWeather (table, b, env) {
  const wx = b.weather
  if (!wx) {
    K.header(table, '날씨', '조회 불가')
    K.line(table, env.weatherError || '위치를 확인해 주세요', { small: true, height: 56 })
    return
  }
  K.header(table, `${b.placeName} · ${wx.sky.word} ${deg(wx.temp)}`, wx.dataLabel)
  K.line(table, wx.headline.text, { bold: true, tone: wx.headline.tone })
  const [prevName, curName] = wx.tomorrowFocus ? ['오늘', '내일'] : ['어제', '오늘']
  K.kv(table, `시간 (${prevName} → ${curName})`, '차이', { tone: 'sub' })
  for (const r of wx.table) {
    const tone = r.diff == null ? 'sub' : r.tone
    const word = r.diff == null ? '' : r.tone === 'warm' ? ' 상승' : r.tone === 'cold' ? ' 하강' : ' 비슷'
    K.kv(table, `${r.name}  ${deg(r.prev)} → ${deg(r.cur)}`, signed(r.diff) + word, { tone })
  }
  K.space(table)
  K.kv(table, (wx.tomorrowFocus ? '내일 ' : '') + '우산', wx.umbrella.label, { tone: wx.umbrella.level >= 2 ? 'cold' : 'ink' })
  for (const i of wx.umbrella.items) K.kv(table, '  ' + i.name, UMBRELLA[i.state].label, { tone: 'sub' })
  if (wx.rain) K.kv(table, '비·눈 예상 시간', wx.rain.text.replace(' 비·눈 예상', ''))
  if (wx.outfit) {
    K.line(table, '옷차림: ' + wx.outfit.lines[0], { bold: true, sub: wx.outfit.lines[1], height: 56 })
  }
  K.space(table)
  K.kv(table, '최고 · 최저', `${deg(wx.hi)} · ${deg(wx.lo)}`)
  K.kv(table, '바람 · 습도', `${wx.wind == null ? '–' : Math.round(wx.wind) + 'm/s'} · ${wx.humidity == null ? '–' : Math.round(wx.humidity) + '%'}`)
  K.kv(table, '자외선 지수', wx.uv == null ? '–' : String(Math.round(wx.uv)))
  K.kv(table, '미세먼지', wx.air.level < 0 ? '확인 불가' : `${wx.air.label} (${wx.air.pm10 == null ? '–' : Math.round(wx.air.pm10)} · ${wx.air.pm25 == null ? '–' : Math.round(wx.air.pm25)}㎍/㎥)`, { tone: wx.air.level >= 2 ? wx.air.tone : 'ink', note: '모델 추정 (CAMS, 약 45km 격자)' })
  if (wx.sunrise) K.kv(table, '일출 · 일몰', `${T.formatTime(new Date(wx.sunrise * 1000))} · ${T.formatTime(new Date(wx.sunset * 1000))}`)
  K.line(table, '날씨: Open-Meteo. 어제 값은 관측이 아닌 예보 모델값입니다.', { small: true, height: 52 })
}

// ── 근무 ──
function renderWork (table, b, env) {
  const p = b.progress
  K.header(table, '근무', `${St.STATUS_LABELS[b.resolved.status] || (b.resolved.workday ? '근무일' : '쉬는 날')} · ${b.resolved.reason}`)
  if (p) {
    K.kv(table, '오늘 진행률', `${p.pct}%`, { note: `${T.durationText(p.workedMin)} / ${T.durationText(p.totalMin)} (점심 제외)` })
    K.kv(table, '업무 시간', `${T.hm(b.sched.start)} ~ ${T.hm(b.sched.normalEnd)}`)
    if (b.sched.end > b.sched.normalEnd) K.kv(table, '추가 근무', `${T.durationText(p.overtimeMin)} (~${T.hm(b.sched.end)})`)
  } else {
    K.line(table, '오늘은 쉬는 날이에요', { bold: true })
  }
  K.kv(table, '이번 주 진행률', `${b.week.pct}%`, { note: `남은 근무일 ${b.week.workdaysLeft}일 · 공휴일·연차·반차 반영` })
  const nh = nextHoliday(b.todayKey)
  if (nh) {
    const days = Math.round((T.msAtSeoul(nh.key, 0) - T.msAtSeoul(b.todayKey, 0)) / 86400000)
    K.kv(table, '다음 공휴일', `${nh.name} · ${days === 0 ? '오늘' : 'D-' + days}`, { note: T.formatDateKey(nh.key) })
  }
  K.kv(table, '출근 소요(예상)', T.durationText(b.go.minutes), { note: b.go.source === 'personal' ? `개인 통계 · 최근 ${b.go.count}회 평균` : '설정값 (기록 3회 이상이면 개인 통계)' })
  K.kv(table, '퇴근 소요(예상)', T.durationText(b.back.minutes), { note: b.back.source === 'personal' ? `개인 통계 · 최근 ${b.back.count}회 평균` : '설정값' })

  K.space(table)
  K.header(table, '오늘 기록', '눌러서 지금 기록 · 시각 수정 · 삭제')
  for (const type of St.EVENT_ORDER) {
    const t = b.events[type]
    K.kv(table, St.EVENT_LABELS[type], t ? T.formatTime(new Date(t)) : '기록 없음', { tone: t ? 'ink' : 'sub', onSelect: () => env.editEvent(type) })
  }
  K.action(table, '마지막 기록 취소', () => env.undo(), { destructive: true })

  K.space(table)
  K.header(table, '근무 상태')
  K.action(table, '오늘 상태 바꾸기', () => env.changeStatus())
  K.action(table, '기간 설정 (휴가·재택·출장)', () => env.periods())
}

// ── 생활 ──
function renderLife (table, b) {
  const wx = b.weather
  K.header(table, (wx && wx.tomorrowFocus ? '내일' : '오늘') + '의 생활 지수', '자체 산정 · 기준은 저장소 docs/rules-weather.md')
  if (!wx) { K.line(table, '날씨 정보가 없어 판단할 수 없어요', { small: true }); return }
  for (const l of wx.life) {
    const tone = l.level === '매우 좋음' || l.level === '좋음' ? 'ok' : l.level === '나쁨' ? 'caution' : l.level === '판단 불가' ? 'sub' : 'ink'
    K.kv(table, l.name, l.level, { tone, note: l.bestAt != null ? `가장 좋은 때 ${T.hm(l.bestAt)}` : l.kind === 'vent' && l.score == null ? '미세먼지 정보 없음' : null })
  }
  K.space(table)
  K.kv(table, '우산', wx.umbrella.label)
  K.kv(table, '미세먼지', wx.air.label, { note: '모델 추정' })
  if (wx.sunrise) K.kv(table, '일출 · 일몰', `${T.formatTime(new Date(wx.sunrise * 1000))} · ${T.formatTime(new Date(wx.sunset * 1000))}`)
}

/**
 * env: {
 *   load(force) → Promise<{ b, weatherError }>, settings(), saveSettings(s), state(), saveState(s),
 *   ctx, store, preview(family), now()
 * }
 */
async function runApp (env, initialTab) {
  const table = new UITable()
  table.showSeparators = true
  let tab = TABS.some(t => t[0] === initialTab) ? initialTab : 'home'
  let data = await env.load(false)

  const view = {
    weatherError: null,
    async reload (force) {
      data = await env.load(!!force)
      render()
    },
    async record (type) {
      env.saveState(St.recordEvent(env.state(), data.b.todayKey, type, Date.now()))
      await view.reload(false)
    },
    async undo () {
      const r = St.removeEvent(env.state(), data.b.todayKey)
      if (!r.removed) return K.notice('기록 취소', '오늘 기록이 없어요')
      if (!(await K.confirm('기록 취소', `"${St.EVENT_LABELS[r.removed]}" 기록을 지울까요?`, '지우기', true))) return
      env.saveState(r.state)
      await view.reload(false)
    },
    async editEvent (type) {
      const i = await K.choose(St.EVENT_LABELS[type], ['지금 시각으로 기록', '시각 직접 고르기', '이 기록 삭제'])
      if (i === 0) return view.record(type)
      if (i === 1) {
        const cur = data.b.events[type] ? T.formatTime(new Date(data.b.events[type])) : T.formatTime(new Date())
        const v = await K.pickTime(cur)
        if (!v) return
        const min = T.parseHHMM(v)
        env.saveState(St.recordEvent(env.state(), data.b.todayKey, type, T.msAtSeoul(data.b.todayKey, min)))
        return view.reload(false)
      }
      if (i === 2) {
        env.saveState(St.removeEvent(env.state(), data.b.todayKey, type).state)
        return view.reload(false)
      }
    },
    async changeStatus () {
      const opts = [
        ['auto', '자동 (요일·공휴일·기록으로 판단)'],
        ['ev:arrive', '출근 완료 (지금 회사 도착 기록)'],
        ['ev:out', '퇴근 시작 (지금 퇴근 출발 기록)'],
        ['ev:home', '귀가 완료 (지금 귀가 기록)'],
        ['remote', '재택'], ['amHalf', '오전 반차'], ['pmHalf', '오후 반차'], ['off', '연차 (오늘 하루)'],
        ['late', '야근'], ['trip', '출장'], ['holidayWork', '휴일 근무']
      ]
      const i = await K.choose('오늘 상태', opts.map(o => o[1]), '오늘만 적용되고 내일은 자동으로 돌아가요')
      if (i < 0) return
      const key = opts[i][0]
      if (key.startsWith('ev:')) return view.record(key.slice(3))
      env.saveState(St.setDayStatus(env.state(), data.b.todayKey, key))
      await view.reload(false)
    },
    async periods () {
      const st = env.state()
      const list = st.periods.map(p => `${St.STATUS_LABELS[p.type]} ${p.from} ~ ${p.to}`)
      const i = await K.choose('기간 설정', ['새 기간 추가', ...list.map(l => '삭제: ' + l)], list.length ? null : '등록된 기간이 없어요')
      if (i < 0) return
      if (i === 0) {
        const t = await K.choose('종류', ['연차·휴가', '재택', '출장'])
        if (t < 0) return
        const from = await K.pickDate(new Date())
        if (!from) return
        await K.notice('끝나는 날', '이어서 끝나는 날을 고르세요')
        const to = await K.pickDate(new Date())
        if (!to) return
        try {
          env.saveState(St.addPeriod(env.state(), ['off', 'remote', 'trip'][t], from, to))
        } catch (e) {
          return K.notice('저장하지 못했어요', e.message)
        }
      } else {
        if (!(await K.confirm('기간 삭제', list[i - 1], '삭제', true))) return
        env.saveState(St.removePeriod(env.state(), i - 1))
      }
      await view.reload(false)
    },
    preview: family => env.preview(family)
  }

  function render () {
    table.removeAllRows()
    tabBar(table, tab, key => { tab = key; render() })
    view.weatherError = data.weatherError
    try {
      if (tab === 'home') renderHome(table, data.b, view)
      else if (tab === 'weather') renderWeather(table, data.b, view)
      else if (tab === 'work') renderWork(table, data.b, view)
      else if (tab === 'life') renderLife(table, data.b, view)
      else renderSettings(table, env, view)
    } catch (e) {
      K.line(table, '화면을 그리는 중 문제가 생겼어요', { bold: true, tone: 'danger', sub: String(e.message || e).slice(0, 120), height: 56 })
    }
    table.reload()
  }

  render()
  await table.present(true)
}

module.exports = { runApp, TABS }

  },
  "ui/kit": function (module, exports, require) {
// 앱 화면 공통 도구 (Scriptable 전역 사용: UITable, UITableRow, UITableCell, Alert, DatePicker, Color, Font)

const { color } = require('./widget')

function pad2 (n) { return String(n).padStart(2, '0') }

/** 제목 줄 */
function header (table, title, subtitle) {
  const r = new UITableRow()
  r.isHeader = true
  r.height = subtitle ? 60 : 44
  const c = r.addText(title, subtitle || null)
  c.titleFont = Font.boldSystemFont(17)
  if (subtitle) { c.subtitleFont = Font.systemFont(13); c.subtitleColor = color('sub') }
  table.addRow(r)
  return r
}

/** 왼쪽 이름, 오른쪽 값 */
function kv (table, label, value, opts = {}) {
  const r = new UITableRow()
  r.height = opts.note ? 56 : 44
  const l = r.addText(label, opts.note || null)
  l.widthWeight = 50
  l.titleFont = Font.systemFont(15)
  if (opts.note) { l.subtitleFont = Font.systemFont(12); l.subtitleColor = color('sub') }
  const v = r.addText(value == null ? '–' : String(value))
  v.widthWeight = 50
  v.rightAligned()
  v.titleFont = Font.semiboldSystemFont(15)
  v.titleColor = color(opts.tone || 'ink')
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 한 줄 문장 (여러 줄 허용) */
function line (table, s, opts = {}) {
  const r = new UITableRow()
  r.height = opts.height || 44
  const c = r.addText(s, opts.sub || null)
  c.titleFont = opts.bold ? Font.semiboldSystemFont(15) : Font.systemFont(opts.small ? 13 : 15)
  c.titleColor = color(opts.tone || (opts.small ? 'sub' : 'ink'))
  if (opts.sub) { c.subtitleFont = Font.systemFont(12); c.subtitleColor = color('sub') }
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 누르는 줄 (파란 글자) */
function action (table, title, onSelect, opts = {}) {
  return line(table, title, { ...opts, tone: opts.destructive ? 'danger' : 'accent', bold: true, onSelect })
}

function space (table, h = 12) {
  const r = new UITableRow()
  r.height = h
  table.addRow(r)
}

async function confirm (title, message, okLabel = '확인', destructive = false) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  if (destructive) a.addDestructiveAction(okLabel)
  else a.addAction(okLabel)
  a.addCancelAction('취소')
  return (await a.presentAlert()) === 0
}

async function notice (title, message) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  a.addAction('확인')
  await a.presentAlert()
}

/** 선택지 시트. 취소하면 -1 */
async function choose (title, options, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  for (const o of options) a.addAction(o)
  a.addCancelAction('취소')
  return a.presentSheet()
}

/** 글자 입력. 취소하면 null */
async function ask (title, message, current, placeholder) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addTextField(placeholder || '', current || '')
  a.addAction('저장')
  a.addCancelAction('취소')
  if ((await a.presentAlert()) === -1) return null
  return a.textFieldValue(0)
}

/** 시각 고르기 → 'HH:MM' 또는 null(취소). 아이폰 시간대가 한국이라고 가정 */
async function pickTime (current) {
  const dp = new DatePicker()
  const d = new Date()
  const [h, m] = String(current || '09:00').split(':').map(Number)
  d.setHours(h || 0, m || 0, 0, 0)
  dp.initialDate = d
  dp.minuteInterval = 5
  try {
    const r = await dp.pickTime()
    return pad2(r.getHours()) + ':' + pad2(r.getMinutes())
  } catch (e) {
    return null
  }
}

/** 날짜 고르기 → 'YYYY-MM-DD' 또는 null */
async function pickDate (initial) {
  const dp = new DatePicker()
  if (initial) dp.initialDate = initial
  try {
    const r = await dp.pickDate()
    return `${r.getFullYear()}-${pad2(r.getMonth() + 1)}-${pad2(r.getDate())}`
  } catch (e) {
    return null
  }
}

module.exports = { header, kv, line, action, space, confirm, notice, choose, ask, pickTime, pickDate }

  },
  "ui/settings": function (module, exports, require) {
// 설정 화면 (Scriptable 전역 사용: Location 등)
// 개인 설정은 이 아이폰의 로컬 파일에만 저장된다. 저장소·로그·위젯에 좌표를 표시하지 않는다.

const K = require('./kit')
const { SCHEDULE_TIME_KEYS, SCHEDULE_LABELS, validateSchedule } = require('../config')
const { updateStatusText } = require('../status')
const { formatKoreanDate, formatTime } = require('../time')

const TIME_ORDER = ['wake', 'leave', 'start', 'lunchStart', 'lunchEnd', 'end', 'overtimeEnd', 'bed']

async function editSchedule (env, view, key) {
  const s = env.settings()
  let v
  if (SCHEDULE_TIME_KEYS.includes(key)) {
    v = await K.pickTime(s.schedule[key])
  } else {
    const t = await K.ask(SCHEDULE_LABELS[key], '숫자만 입력 (분)', String(s.schedule[key]), '예: 90')
    if (t == null) return
    const n = Number(t.trim())
    if (!Number.isFinite(n) || n < 0 || n > 300) return K.notice('저장하지 않았어요', '0~300 사이 숫자를 입력해 주세요')
    v = Math.round(n)
  }
  if (v == null) return
  const next = { ...s, schedule: { ...s.schedule, [key]: v } }
  const errors = validateSchedule(next.schedule)
  if (errors.length) return K.notice('저장하지 않았어요', errors.join('\n'))
  env.saveSettings(next)
  await view.reload(false)
}

/**
 * 지도 앱 링크(또는 좌표 글자)로 집·회사 저장. 설정 화면과 공유 시트에서 함께 쓴다.
 * @returns {Promise<boolean>} 저장했는지
 */
async function savePlaceFromText (env, which, text) {
  const { resolvePlaceText, describePoint } = require('../data')
  const label = which === 'home' ? '집' : '회사'
  const p = await resolvePlaceText(text)
  if (!p) {
    await K.notice('좌표를 찾지 못했어요',
      '이 링크에는 위치 좌표가 없어요.\n\nApple 지도에서 장소 → 공유 → "복사"로 받은 링크가 가장 잘 돼요. ' +
      '카카오맵·네이버 지도 장소 링크는 좌표가 빠져 있는 경우가 많아요(카카오 키를 넣는 Phase 2부터는 장소 이름 검색으로 지정할 수 있어요).')
    return false
  }
  const lat = Math.round(p.lat * 1e5) / 1e5
  const lon = Math.round(p.lon * 1e5) / 1e5
  const where = await describePoint(lat, lon)
  for (;;) {
    const i = await K.choose(label + ' 위치 확인', ['이 위치로 저장', '지도에서 확인하기'],
      (p.name ? p.name + '\n' : '') + (where || '주소 확인 불가') + '\n(좌표는 이 아이폰에만 저장돼요)')
    if (i < 0) return false
    if (i === 1) {
      Safari.open('https://map.kakao.com/link/map/' + encodeURIComponent(p.name || label) + ',' + lat + ',' + lon)
      continue
    }
    break
  }
  const name = await K.ask(label + ' 이름', '위젯에 보일 짧은 이름', p.name || label)
  if (name == null) return false
  const s = env.settings()
  env.saveSettings({ ...s, places: { ...s.places, [which]: { name: name.trim().slice(0, 30) || label, lat, lon } } })
  return true
}

async function editPlace (env, view, which) {
  const label = which === 'home' ? '집' : '회사'
  const s = env.settings()
  const cur = s.places[which]
  const opts = ['지도 앱 링크 붙여넣기', '지금 있는 곳으로 지정']
  if (cur) opts.push('이름 바꾸기', '지우기')
  const i = await K.choose(label + ' 위치', opts,
    '지도 앱에 저장해 둔 ' + label + ' → 공유 → 복사 한 뒤 "링크 붙여넣기"를 고르세요. 지금 그곳에 있다면 "지금 있는 곳"도 돼요.')
  if (i < 0) return
  if (i === 0) {
    let clip = ''
    try { clip = Pasteboard.pasteString() || '' } catch (e) { /* 클립보드 없음 */ }
    const text = await K.ask(label + ' 링크', '복사한 지도 링크를 붙여넣으세요 (좌표 "37.5, 127.0" 도 돼요)', /https?:|\d+\.\d+/.test(clip) ? clip : '', '링크 또는 좌표')
    if (!text) return
    if (await savePlaceFromText(env, which, text)) await view.reload(true)
    return
  }
  if (i === 1) {
    let loc
    try {
      Location.setAccuracyToBest()
      loc = await Location.current()
    } catch (e) {
      return K.notice('위치를 가져오지 못했어요', '설정 앱 → 개인정보 보호 및 보안 → 위치 서비스 → Scriptable 에서 위치 접근을 허용해 주세요.')
    }
    let suggestion = label
    try {
      const g = (await Location.reverseGeocode(loc.latitude, loc.longitude, 'ko_KR'))[0]
      if (g) suggestion = g.subLocality || g.locality || label
    } catch (e) { /* 이름 제안 없이 */ }
    const name = await K.ask(label + ' 이름', '위젯에 보일 짧은 이름 (동네 이름 권장)', suggestion)
    if (name == null) return
    const lat = Math.round(loc.latitude * 1e5) / 1e5
    const lon = Math.round(loc.longitude * 1e5) / 1e5
    env.saveSettings({ ...s, places: { ...s.places, [which]: { name: name.trim().slice(0, 30) || label, lat, lon } } })
  } else if (opts[i] === '이름 바꾸기') {
    const name = await K.ask(label + ' 이름', null, cur.name)
    if (name == null) return
    env.saveSettings({ ...s, places: { ...s.places, [which]: { ...cur, name: name.trim().slice(0, 30) || label } } })
  } else {
    if (!(await K.confirm(label + ' 위치 지우기', '저장된 위치를 지울까요?', '지우기', true))) return
    env.saveSettings({ ...s, places: { ...s.places, [which]: null } })
  }
  await view.reload(true)
}

async function editShortcut (env, view, key) {
  const s = env.settings()
  const label = key === 'toWork' ? '회사 가는 길' : '집 가는 길'
  const v = await K.ask(label + ' 단축어',
    '단축어 앱에 있는 단축어 이름을 그대로 적어 주세요 (예: 네이버 지도 "대중교통으로 회사 길찾기").\n비워 두면 카카오맵 대중교통 길찾기를 열어요.',
    s.routeShortcuts[key], '단축어 이름')
  if (v == null) return
  env.saveSettings({ ...s, routeShortcuts: { ...s.routeShortcuts, [key]: v.trim().slice(0, 60) } })
  await view.reload(false)
}

async function resetData (env, view, what) {
  const names = { settings: '설정(근무시간·장소·단축어)', state: '출퇴근 기록과 근무 상태', weather: '날씨 임시 저장' }
  if (!(await K.confirm('초기화', names[what] + '을(를) 지울까요? 되돌릴 수 없어요.', '지우기', true))) return
  if (what === 'settings') env.store.resetSettings()
  if (what === 'state') env.store.resetState()
  if (what === 'weather') env.store.resetWeather()
  await view.reload(true)
}

function renderSettings (table, env, view) {
  const s = env.settings()
  K.header(table, '근무시간', '눌러서 변경 · 모드 전환과 진행률 계산에 쓰여요')
  for (const k of TIME_ORDER) K.kv(table, SCHEDULE_LABELS[k], s.schedule[k], { onSelect: () => editSchedule(env, view, k) })
  K.kv(table, SCHEDULE_LABELS.commuteMin, s.schedule.commuteMin + '분', { note: '출퇴근 기록이 3회 이상 쌓이면 개인 통계를 우선 사용', onSelect: () => editSchedule(env, view, 'commuteMin') })
  K.kv(table, SCHEDULE_LABELS.marginMin, s.schedule.marginMin + '분', { onSelect: () => editSchedule(env, view, 'marginMin') })

  K.space(table)
  K.header(table, '장소', '지도 앱 링크 붙여넣기 또는 지금 있는 곳 · 좌표는 이 아이폰에만 저장')
  K.kv(table, '집', s.places.home ? s.places.home.name : '미지정', { tone: s.places.home ? 'ink' : 'sub', onSelect: () => editPlace(env, view, 'home') })
  K.kv(table, '회사', s.places.work ? s.places.work.name : '미지정', { tone: s.places.work ? 'ink' : 'sub', onSelect: () => editPlace(env, view, 'work') })
  K.kv(table, '현재 위치로 날씨 보기', s.useCurrentLocation ? '켜짐' : '꺼짐', {
    note: '끄면 집·회사 좌표만 사용',
    onSelect: async () => { env.saveSettings({ ...s, useCurrentLocation: !s.useCurrentLocation }); await view.reload(true) }
  })

  K.space(table)
  K.header(table, '길찾기 연결', '위젯의 길찾기를 누르면 열 단축어')
  K.kv(table, '회사 가는 길', s.routeShortcuts.toWork || '카카오맵', { tone: s.routeShortcuts.toWork ? 'ink' : 'sub', onSelect: () => editShortcut(env, view, 'toWork') })
  K.kv(table, '집 가는 길', s.routeShortcuts.toHome || '카카오맵', { tone: s.routeShortcuts.toHome ? 'ink' : 'sub', onSelect: () => editShortcut(env, view, 'toHome') })

  K.space(table)
  K.header(table, 'API 키', '교통 실시간 정보용 · Phase 2에서 추가돼요')
  K.line(table, '지금은 키 없이 날씨·근무·생활 정보가 동작해요', { small: true })

  K.space(table)
  K.header(table, '데이터 초기화')
  K.action(table, '설정 초기화', () => resetData(env, view, 'settings'), { destructive: true })
  K.action(table, '출퇴근 기록 초기화', () => resetData(env, view, 'state'), { destructive: true })
  K.action(table, '날씨 임시 저장 지우기', () => resetData(env, view, 'weather'), { destructive: true })

  K.space(table)
  const c = env.ctx
  const st = updateStatusText(c.update, c.code)
  K.header(table, '정보')
  K.kv(table, '코드 버전', `${c.code.version} (${String(c.code.hash).slice(0, 7)})`)
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : 'ink' })
  if (c.update && c.update.lastCheckAt) K.kv(table, '마지막 확인', `${formatKoreanDate(new Date(c.update.lastCheckAt))} ${formatTime(new Date(c.update.lastCheckAt))}`)
  if (c.update && c.update.lastCheckError) K.line(table, '확인 오류: ' + c.update.lastCheckError, { small: true, height: 52 })
  K.kv(table, '로더 · 불러오기', `v${c.loader.version} · ${c.loadMethod}`)
  K.line(table, '날씨·미세먼지: Open-Meteo (CC BY 4.0)', { small: true })
  K.line(table, '공휴일: 한국천문연구원 달력자료 (2026~2028)', { small: true })
}

module.exports = { renderSettings, savePlaceFromText }

  },
  "ui/widget": function (module, exports, require) {
// 홈 화면 위젯 (Scriptable 전역 사용: ListWidget, Color, Font, SFSymbol, Size, URLScheme)
// 화면 데이터는 briefing.js 가 만들고, 여기서는 그리기만 한다.
//
// 규칙: 색만으로 상태를 구분하지 않는다(항상 글자·아이콘 병기), 이모지 없음, 카드 중첩 없음.

const PALETTE = {
  bg: ['#FFFFFF', '#1C1C1E'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  line: ['#E5E5EA', '#38383A'],
  accent: ['#4B49C9', '#8E8CFF'],
  warm: ['#B84F00', '#FF9F0A'],
  cold: ['#0062CC', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961']
}
const TONE_SYMBOL = { warm: 'arrow.up', cold: 'arrow.down', same: 'equal' }

function color (name) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

function tabUrl (tab) {
  const base = URLScheme.forRunningScript()
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'tab=' + tab
}

function text (stack, s, size, weight, colorName, opts = {}) {
  const t = stack.addText(String(s))
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : weight === 'medium' ? Font.mediumSystemFont(size) : Font.systemFont(size)
  t.textColor = color(colorName || 'ink')
  t.lineLimit = opts.lines || 1
  if (opts.scale) t.minimumScaleFactor = opts.scale
  return t
}

function symbol (stack, name, size, colorName) {
  const sym = SFSymbol.named(name) || SFSymbol.named('circle')
  sym.applyFont(Font.systemFont(size))
  const img = stack.addImage(sym.image)
  img.imageSize = new Size(size, size)
  img.tintColor = color(colorName || 'ink')
  return img
}

function hstack (parent, spacing) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  if (spacing != null) s.spacing = spacing
  return s
}

function vstack (parent, spacing) {
  const s = parent.addStack()
  s.layoutVertically()
  if (spacing != null) s.spacing = spacing
  return s
}

function divider (w) {
  const s = w.addStack()
  s.size = new Size(0, 1)
  s.backgroundColor = color('line')
}

/** 남은 시간(카운트다운) 또는 값 */
function value (stack, line, size) {
  const c = line.tone || 'ink'
  if (line.symbol) symbol(stack, line.symbol, size - 2, c)
  if (line.timer && line.timer > Date.now()) {
    const d = stack.addDate(new Date(line.timer))
    d.applyTimerStyle()
    d.font = Font.semiboldMonospacedSystemFont ? Font.semiboldMonospacedSystemFont(size) : Font.semiboldSystemFont(size)
    d.textColor = color(c)
    d.rightAlignText()
    d.lineLimit = 1
    return
  }
  text(stack, line.value, size, 'semibold', c, { scale: 0.7 })
}

function focusRow (parent, line, size) {
  const row = hstack(parent, 6)
  const left = vstack(row, 0)
  text(left, line.label, size - 2, 'regular', 'sub', { scale: 0.8 })
  if (line.note) text(left, line.note, 11, 'regular', 'sub', { scale: 0.8 })
  row.addSpacer()
  value(row, line, size)
  return row
}

function progressBar (parent, pct) {
  if (typeof parent.addProgress !== 'function') return
  parent.addProgress(Math.max(0, Math.min(100, pct)), { style: 'linear', progressColor: color('accent'), trackColor: color('line'), thickness: 6 })
}

function header (w, b, compact) {
  const h = hstack(w, 4)
  text(h, b.dateText, compact ? 14 : 15, 'semibold', 'ink')
  if (!compact && b.placeName) text(h, '· ' + b.placeName, 13, 'regular', 'sub', { scale: 0.7 })
  h.addSpacer()
  text(h, b.modeName, 13, 'semibold', 'accent', { scale: 0.7 })
}

function hero (w, b, size) {
  const wx = b.weather
  const row = hstack(w, 10)
  row.url = tabUrl('weather')
  if (!wx) {
    symbol(row, 'cloud', 22, 'sub')
    const col = vstack(row, 2)
    text(col, '날씨 조회 불가', 15, 'semibold', 'ink')
    text(col, b.weatherError || '앱에서 위치를 설정해 주세요', 12, 'regular', 'sub', { lines: 2, scale: 0.8 })
    return
  }
  symbol(row, wx.sky.symbol, size === 'large' ? 26 : 22, 'ink')
  text(row, wx.temp != null ? Math.round(wx.temp) + '°' : '–', size === 'large' ? 34 : 28, 'bold', 'ink')
  const col = vstack(row, 3)
  const hl = hstack(col, 3)
  symbol(hl, TONE_SYMBOL[wx.headline.tone] || 'equal', 12, wx.headline.tone)
  text(hl, wx.headline.text, size === 'large' ? 14 : 13, 'semibold', wx.headline.tone, { lines: 2, scale: 0.75 })
  const detail = []
  if (wx.hi != null) detail.push('최고 ' + Math.round(wx.hi) + '°')
  if (wx.lo != null) detail.push('최저 ' + Math.round(wx.lo) + '°')
  if (wx.feel != null) detail.push('체감 ' + Math.round(wx.feel) + '°')
  text(col, detail.join(' · '), 12, 'regular', 'sub', { scale: 0.8 })
  row.addSpacer()
}

function weatherLines (w, b) {
  const wx = b.weather
  if (!wx) return
  const box = vstack(w, 4)
  box.url = tabUrl('weather')
  const u = hstack(box, 5)
  const umbTone = wx.umbrella.level >= 2 ? 'cold' : 'same'
  symbol(u, wx.umbrella.symbol, 13, umbTone)
  const umbText = wx.umbrella.level >= 1 && wx.rain ? `${wx.umbrella.label} · ${wx.rain.text}` : wx.umbrella.label
  text(u, (wx.tomorrowFocus ? '내일 ' : '') + umbText, 13, 'semibold', umbTone, { scale: 0.7 })
  u.addSpacer()
  if (wx.air && wx.air.level >= 0) text(u, '미세 ' + wx.air.label, 12, 'regular', wx.air.level >= 2 ? wx.air.tone : 'sub')
  if (wx.outfit) {
    const o = hstack(box, 5)
    symbol(o, 'tshirt', 13, 'sub')
    text(o, wx.outfit.lines[0], 13, 'regular', 'ink', { scale: 0.7 })
  }
}

function alertLines (w, b, max) {
  // 우산 줄에 이미 보이는 우산 알림은 위젯에서 생략 (앱에서는 모두 표시)
  const list = b.alerts.filter(a => !(b.weather && a.symbol === 'umbrella.fill')).slice(0, max)
  if (!list.length) return
  const box = vstack(w, 3)
  for (const a of list) {
    const r = hstack(box, 5)
    symbol(r, a.symbol, 13, a.tone)
    text(r, a.text, 13, 'semibold', a.tone, { scale: 0.7 })
    r.addSpacer(4)
    text(r, a.source, 11, 'regular', 'sub', { scale: 0.7 })
  }
}

function bottomBar (w, b, family) {
  const row = hstack(w, 8)
  const canButton = typeof row.addButton === 'function'
  if (b.next && canButton) row.addButton(b.next.label + ' 기록', { id: 'ev:' + b.next.type })
  if (b.route) {
    const r = hstack(row, 4)
    r.url = b.route.url
    symbol(r, b.route.kind === 'shortcut' ? 'arrow.triangle.turn.up.right.circle' : 'map', 14, 'accent')
    text(r, b.route.label, 13, 'semibold', 'accent')
  }
  row.addSpacer()
  if (family === 'large' && typeof row.addRefreshButton === 'function') row.addRefreshButton('새로고침')
}

function footer (w, b) {
  const parts = []
  if (b.weather) parts.push(b.weather.dataLabel)
  else parts.push('날씨 조회 불가')
  if (b.late || b.homeEta) parts.push('통근 ' + (b.go.source === 'personal' ? '개인 통계' : '설정값') + ' 추정')
  parts.push('그림 ' + b.timeText)
  text(w, parts.join(' · '), 10, 'regular', 'sub', { scale: 0.7 })
}

function baseWidget (now) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = tabUrl('home')
  // 갱신 시각은 iOS가 정한다. 이 값은 "이보다 이르게는 갱신하지 말라"는 하한일 뿐이다.
  w.refreshAfterDate = new Date(now.getTime() + 15 * 60 * 1000)
  return w
}

function buildLarge (b, now) {
  const w = baseWidget(now)
  w.setPadding(14, 16, 12, 16)
  header(w, b, false)
  w.addSpacer(6)
  hero(w, b, 'large')
  w.addSpacer(8)
  divider(w)
  w.addSpacer(6)
  const focus = vstack(w, 5)
  focus.url = tabUrl('work')
  for (const line of b.focus) {
    focusRow(focus, line, 16)
    if (line.progress != null) progressBar(focus, line.progress)
  }
  w.addSpacer(6)
  divider(w)
  w.addSpacer(6)
  weatherLines(w, b)
  w.addSpacer(6)
  alertLines(w, b, 2)
  w.addSpacer()
  bottomBar(w, b, 'large')
  w.addSpacer(4)
  footer(w, b)
  return w
}

function buildMedium (b, now) {
  const w = baseWidget(now)
  w.setPadding(12, 14, 10, 14)
  header(w, b, true)
  w.addSpacer(6)
  hero(w, b, 'medium')
  w.addSpacer(6)
  const focus = vstack(w, 2)
  focus.url = tabUrl('work')
  if (b.focus[0]) focusRow(focus, b.focus[0], 14)
  w.addSpacer()
  if (b.alerts.length) alertLines(w, b, 1)
  else if (b.weather) weatherLines(w, { ...b, weather: { ...b.weather, outfit: null } })
  if (b.next) {
    w.addSpacer(4)
    bottomBar(w, b, 'medium')
  }
  return w
}

function buildSmall (b, now) {
  const w = baseWidget(now)
  w.setPadding(12, 12, 12, 12)
  text(w, b.modeName, 12, 'semibold', 'accent')
  w.addSpacer(2)
  if (b.weather) {
    const r = hstack(w, 6)
    symbol(r, b.weather.sky.symbol, 18, 'ink')
    text(r, b.weather.temp != null ? Math.round(b.weather.temp) + '°' : '–', 26, 'bold', 'ink')
    text(w, b.weather.headline.text, 12, 'semibold', b.weather.headline.tone, { lines: 3, scale: 0.8 })
  } else {
    text(w, '날씨 조회 불가', 13, 'semibold', 'sub')
  }
  w.addSpacer()
  if (b.focus[0]) {
    text(w, b.focus[0].label, 11, 'regular', 'sub', { scale: 0.7 })
    const r = hstack(w, 4)
    value(r, b.focus[0], 15)
  }
  return w
}

/** family: 'small' | 'medium' | 'large' | 'extraLarge' | null(앱 미리보기) */
function buildWidget (b, family, now) {
  if (family === 'small') return buildSmall(b, now)
  if (family === 'medium') return buildMedium(b, now)
  return buildLarge(b, now)
}

function buildErrorWidget (message) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = tabUrl('home')
  text(w, 'My Daily', 15, 'semibold', 'ink')
  w.addSpacer(6)
  text(w, message, 13, 'regular', 'danger', { lines: 4 })
  return w
}

module.exports = { buildWidget, buildErrorWidget, tabUrl, PALETTE, color }

  },
  "weather": function (module, exports, require) {
// 날씨: Open-Meteo 요청 주소, 응답 정리, 어제 비교, 우산, 옷차림, 생활 지수, 미세먼지, 특이사항 (순수 모듈)
//
// 공식 문서: https://open-meteo.com/en/docs , https://open-meteo.com/en/docs/air-quality-api
// - past_days=1 의 어제 값은 관측이 아니라 모델값이다 → 화면에 "모델 기준"으로 구분 표시
// - 미세먼지는 CAMS 전지구 모델(약 45km 해상도) → "모델 추정"으로 표시

const { msAtSeoul, hm } = require('./time')

const HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_speed_10m', 'relative_humidity_2m', 'uv_index']
const HOURLY_KEYS = ['T', 'F', 'P', 'R', 'C', 'W', 'H', 'U']
const DAILY = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max', 'uv_index_max', 'sunrise', 'sunset']
const DAILY_KEYS = ['hi', 'lo', 'pmax', 'uvmax', 'rise', 'set']

/** 여러 지점을 한 번에 요청하는 예보 주소 */
function forecastUrl (points) {
  const lat = points.map(p => p.lat.toFixed(4)).join(',')
  const lon = points.map(p => p.lon.toFixed(4)).join(',')
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
    '&hourly=' + HOURLY.join(',') + '&daily=' + DAILY.join(',') +
    '&past_days=1&forecast_days=3&timezone=Asia%2FSeoul&timeformat=unixtime&wind_speed_unit=ms'
}

function airUrl (point) {
  return 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + point.lat.toFixed(4) + '&longitude=' + point.lon.toFixed(4) +
    '&hourly=pm10,pm2_5&forecast_days=2&timezone=Asia%2FSeoul&timeformat=unixtime'
}

const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)

/** 예보 응답(지점 하나 또는 배열) → 지점별 정리된 데이터 배열 */
function parseForecast (json) {
  const list = Array.isArray(json) ? json : [json]
  return list.map(d => {
    if (!d || !d.hourly || !Array.isArray(d.hourly.time) || !d.hourly.time.length) throw new Error('예보 응답에 시간별 자료가 없어요')
    const o = { t0: d.hourly.time[0], n: d.hourly.time.length, daily: { t: (d.daily && d.daily.time) || [] } }
    HOURLY.forEach((name, i) => { o[HOURLY_KEYS[i]] = (d.hourly[name] || []).map(round1) })
    DAILY.forEach((name, i) => { o.daily[DAILY_KEYS[i]] = ((d.daily && d.daily[name]) || []).map(v => (name === 'sunrise' || name === 'sunset' ? v : round1(v))) })
    return o
  })
}

function parseAir (json) {
  if (!json || !json.hourly || !Array.isArray(json.hourly.time) || !json.hourly.time.length) return null
  return { t0: json.hourly.time[0], pm10: (json.hourly.pm10 || []).map(round1), pm25: (json.hourly.pm2_5 || []).map(round1) }
}

/** 시간별 값 (가장 가까운 정시) */
function at (pt, key, ms) {
  if (!pt || !pt[key]) return null
  const i = Math.round((ms / 1000 - pt.t0) / 3600)
  const v = pt[key][i]
  return v == null ? null : v
}

function airAt (air, key, ms) {
  if (!air || !air[key]) return null
  const v = air[key][Math.round((ms / 1000 - air.t0) / 3600)]
  return v == null ? null : v
}

/** 그날의 일별 값 */
function dailyAt (pt, key, dateKey) {
  if (!pt || !pt.daily || !pt.daily[key]) return null
  const s = msAtSeoul(dateKey, 0) / 1000
  const i = pt.daily.t.findIndex(t => Math.abs(t - s) < 3 * 3600)
  if (i < 0) return null
  const v = pt.daily[key][i]
  return v == null ? null : v
}

// ── 날씨 코드 (WMO) ──
function isSnowCode (c) { return (c >= 71 && c <= 77) || c === 85 || c === 86 }
function isFreezingCode (c) { return [56, 57, 66, 67].includes(c) }

function sky (code, night) {
  const c = code
  if (c == null) return { word: '정보 없음', symbol: 'questionmark.circle' }
  if (c === 0) return { word: '맑음', symbol: night ? 'moon.stars' : 'sun.max' }
  if (c === 1) return { word: '대체로 맑음', symbol: night ? 'moon' : 'sun.max' }
  if (c === 2) return { word: '구름 조금', symbol: night ? 'cloud.moon' : 'cloud.sun' }
  if (c === 3) return { word: '흐림', symbol: 'cloud' }
  if (c === 45 || c === 48) return { word: '안개', symbol: 'cloud.fog' }
  if (isFreezingCode(c)) return { word: '어는 비', symbol: 'cloud.sleet' }
  if (c >= 51 && c <= 55) return { word: '이슬비', symbol: 'cloud.drizzle' }
  if (c === 65) return { word: '강한 비', symbol: 'cloud.heavyrain' }
  if (c >= 61 && c <= 64) return { word: '비', symbol: 'cloud.rain' }
  if (isSnowCode(c)) return { word: '눈', symbol: 'cloud.snow' }
  if (c >= 80 && c <= 82) return { word: '소나기', symbol: night ? 'cloud.moon.rain' : 'cloud.sun.rain' }
  if (c >= 95) return { word: '뇌우', symbol: 'cloud.bolt.rain' }
  return { word: '흐림', symbol: 'cloud' }
}

// ── 어제보다 오늘 ──
function toneOf (diff) {
  if (diff == null) return 'same'
  return diff >= 1.5 ? 'warm' : diff <= -1.5 ? 'cold' : 'same'
}

/**
 * 지금 vs 어제 같은 시각. 저녁(evening=true)이면 "내일 아침 07:30 vs 오늘 아침 07:30".
 * @returns {{ text, tone, diff, feelDiff, windy }}
 */
function compareHeadline (pt, nowMs, { evening, todayKey, tomorrowKey } = {}) {
  let a, b, fa, fb
  if (evening) {
    a = at(pt, 'T', msAtSeoul(todayKey, 450)); b = at(pt, 'T', msAtSeoul(tomorrowKey, 450))
    fa = at(pt, 'F', msAtSeoul(todayKey, 450)); fb = at(pt, 'F', msAtSeoul(tomorrowKey, 450))
  } else {
    a = at(pt, 'T', nowMs - 86400000); b = at(pt, 'T', nowMs)
    fa = at(pt, 'F', nowMs - 86400000); fb = at(pt, 'F', nowMs)
  }
  const wind = at(pt, 'W', evening ? msAtSeoul(tomorrowKey, 450) : nowMs)
  const windY = at(pt, 'W', evening ? msAtSeoul(todayKey, 450) : nowMs - 86400000)
  if (a == null || b == null) return { text: evening ? '내일 아침 비교 불가' : '어제 기온 확인 불가', tone: 'same', diff: null, feelDiff: null, windy: false }
  const diff = b - a
  const feelDiff = fa != null && fb != null ? fb - fa : null
  const windy = wind != null && wind >= 7 && (windY == null || wind - windY >= 2)
  const lead = evening ? '내일 아침은 오늘보다 ' : '어제보다 '
  const n = Math.round(Math.abs(diff))
  let text
  if (Math.abs(diff) < 1.5 || n === 0) {
    if (windy) text = '기온은 비슷하지만 바람이 강해요'
    else if (feelDiff != null && Math.abs(feelDiff) >= 3) text = `기온은 비슷하지만 체감은 ${Math.round(Math.abs(feelDiff))}°C ${feelDiff < 0 ? '낮아요' : '높아요'}`
    else text = evening ? '내일 아침은 오늘과 비슷해요' : '어제와 비슷한 기온이에요'
  } else {
    text = lead + n + '°C ' + (diff < 0 ? '추워요' : '따뜻해요')
  }
  return { text, tone: toneOf(diff), diff, feelDiff, windy }
}

/** 07:30·12:00·18:00·21:00 비교표 (기준일 vs 전날) */
function compareTable (pts, dayKey, prevKey) {
  const rows = [[450, '아침 7:30', 'home'], [720, '점심 12:00', 'work'], [1080, '저녁 18:00', 'work'], [1260, '밤 21:00', 'home']]
  return rows.map(([min, name, where]) => {
    const pt = pts[where] || pts.home || pts.now
    const prev = at(pt, 'T', msAtSeoul(prevKey, min))
    const cur = at(pt, 'T', msAtSeoul(dayKey, min))
    const diff = prev != null && cur != null ? cur - prev : null
    return { name, prev, cur, diff, tone: toneOf(diff) }
  })
}

// ── 우산 ──
const UMBRELLA = {
  unknown: { level: -1, label: '확인 불가', symbol: 'questionmark.circle' },
  none: { level: 0, label: '우산 필요 없음', symbol: 'umbrella' },
  folding: { level: 1, label: '접이식 우산 권장', symbol: 'umbrella' },
  need: { level: 2, label: '우산 필요', symbol: 'umbrella.fill' },
  heavy: { level: 3, label: '강한 비 주의', symbol: 'cloud.heavyrain' },
  snow: { level: 4, label: '눈·결빙 주의', symbol: 'snowflake' }
}

/** 한 시간대(from~to 분)의 우산 판단 */
function umbrellaWindow (pt, dateKey, from, to) {
  let pop = null; let sum = 0; let peak = 0; let snow = false; let cold = 99; let seen = false
  for (let v = Math.floor(from / 60) * 60; v < to; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const p = at(pt, 'P', ms); const r = at(pt, 'R', ms); const c = at(pt, 'C', ms); const t = at(pt, 'T', ms)
    if (p == null && r == null && c == null) continue
    seen = true
    pop = Math.max(pop == null ? 0 : pop, p == null ? 0 : p)
    sum += r || 0
    peak = Math.max(peak, r || 0)
    if (isSnowCode(c) || isFreezingCode(c)) snow = true
    if (t != null) cold = Math.min(cold, t)
  }
  if (!seen) return 'unknown'
  const wet = sum >= 0.1 || pop >= 30
  if (wet && (snow || cold <= 0)) return 'snow'
  if (peak >= 5) return 'heavy'
  if (pop >= 60 || sum >= 1) return 'need'
  if (wet) return 'folding'
  return 'none'
}

/**
 * 시간대 목록에 대해 우산 판단.
 * windows: [{ name, dateKey, from, to, pt }]
 */
function umbrella (windows) {
  const items = windows.map(w => ({ name: w.name, state: umbrellaWindow(w.pt, w.dateKey, w.from, w.to) }))
  const known = items.filter(i => i.state !== 'unknown')
  const worst = known.length ? known.reduce((a, b) => (UMBRELLA[b.state].level > UMBRELLA[a.state].level ? b : a)).state : 'unknown'
  return { state: worst, ...UMBRELLA[worst], items }
}

/** 비가 시작·끝나는 예상 시각 (fromMin 이후, 그날 안) */
function rainSpan (pt, dateKey, fromMin) {
  let start = null; let end = null
  for (let v = Math.floor(fromMin / 60) * 60; v < 1440; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const wet = (at(pt, 'P', ms) || 0) >= 50 || (at(pt, 'R', ms) || 0) >= 0.3
    if (wet && start == null) start = v
    else if (!wet && start != null && end == null) end = v
  }
  if (start == null) return null
  return { start, end, text: hm(start) + (end != null ? '~' + hm(end) : '부터') + ' 비·눈 예상' }
}

// ── 옷차림 (규칙표: docs/rules-weather.md) ──
const WEAR_TABLE = [
  [28, '민소매·반팔, 얇은 옷'],
  [23, '반팔, 얇은 셔츠'],
  [20, '얇은 긴팔, 가디건'],
  [17, '얇은 니트, 맨투맨'],
  [12, '재킷, 가디건'],
  [9, '트렌치코트, 점퍼'],
  [5, '코트, 니트, 내복'],
  [0, '두꺼운 코트, 목도리'],
  [-Infinity, '패딩, 장갑, 목도리']
]

function wearFor (feel) {
  return WEAR_TABLE.find(([min]) => feel >= min)[1]
}

/**
 * 옷차림 2줄.
 * @param {object} p
 * @param {number[]} p.feels 바깥에 있는 시간대의 체감온도들
 * @param {number[]} p.feelsYesterday 어제 같은 시간대
 * @param {number|null} p.range 일교차(최고-최저)
 * @param {string} p.umbrellaState
 * @param {number|null} p.uvMax
 */
function outfit ({ feels, feelsYesterday, range, umbrellaState, uvMax }) {
  const fs = (feels || []).filter(v => v != null)
  if (!fs.length) return null
  const fMin = Math.min(...fs)
  const ys = (feelsYesterday || []).filter(v => v != null)
  const fd = ys.length ? fMin - Math.min(...ys) : null
  let second
  if (umbrellaState === 'snow') second = '눈·결빙, 미끄럽지 않은 신발'
  else if (umbrellaState === 'heavy' || umbrellaState === 'need') second = '비 예보, 방수되는 신발'
  else if (fd != null && fd <= -4) second = '어제보다 한 겹 더 입으세요'
  else if (fd != null && fd >= 4) second = '어제보다 가볍게 입어도 돼요'
  else if (range != null && range >= 10) second = `일교차 ${Math.round(range)}°C, 겉옷 챙기세요`
  else if (uvMax != null && uvMax >= 6) second = '자외선 강함, 차단제 챙기세요'
  else second = '어제와 비슷하게 입으면 돼요'
  return { lines: [wearFor(fMin) + ' 추천', second], feelMin: fMin, feelDiff: fd }
}

// ── 미세먼지 (환경부 예보 등급 기준) ──
function airGrade (pm10, pm25) {
  const g10 = pm10 == null ? null : pm10 <= 30 ? 0 : pm10 <= 80 ? 1 : pm10 <= 150 ? 2 : 3
  const g25 = pm25 == null ? null : pm25 <= 15 ? 0 : pm25 <= 35 ? 1 : pm25 <= 75 ? 2 : 3
  if (g10 == null && g25 == null) return { level: -1, label: '확인 불가', tone: 'same' }
  const g = Math.max(g10 == null ? -1 : g10, g25 == null ? -1 : g25)
  return { level: g, label: ['좋음', '보통', '나쁨', '매우 나쁨'][g], tone: ['ok', 'same', 'caution', 'danger'][g] }
}

// ── 생활 지수 (자체 산정, 규칙표: docs/rules-weather.md) ──
const LIFE_LEVELS = ['나쁨', '나쁨', '보통', '좋음', '매우 좋음']

function hourScore (kind, pt, air, ms) {
  const f = at(pt, 'F', ms); const p = at(pt, 'P', ms); const r = at(pt, 'R', ms) || 0
  const w = at(pt, 'W', ms); const h = at(pt, 'H', ms); const uv = at(pt, 'U', ms)
  const pm25 = airAt(air, 'pm25', ms)
  if (f == null || p == null) return null
  const dry = p < 30 && r < 0.1
  const calm = w == null || w < 7
  if (kind === 'vent') {
    if (pm25 == null) return null
    return (pm25 <= 15 ? 2 : pm25 <= 35 ? 1 : -2) + (dry ? 1 : 0) + (f > -5 && f < 30 ? 1 : 0)
  }
  if (kind === 'laundry') {
    return (dry ? 2 : -2) + (h == null ? 0.5 : h < 60 ? 1 : h < 75 ? 0.5 : 0) + (w != null && w >= 1 && w < 7 ? 0.5 : 0) + (uv != null && uv >= 3 ? 0.5 : 0)
  }
  const airOk = pm25 == null || pm25 <= 35 ? 0.5 : -1
  if (kind === 'walk') {
    return (f >= 8 && f <= 25 ? 1.5 : f >= 0 && f <= 30 ? 0.5 : 0) + (dry ? 1.5 : 0) + airOk + (calm ? 0.5 : 0) - (uv != null && uv >= 6 ? 1 : 0)
  }
  // outing
  return (f >= 5 && f <= 27 ? 1.5 : f >= -3 && f <= 32 ? 0.5 : 0) + (dry ? 1.5 : 0) + airOk + (calm ? 0.5 : 0)
}

/** 외출·빨래·환기·산책: 9~18시(오늘이면 지금 이후) 중 가장 좋은 시간 */
function lifeIndex (pt, air, dateKey, fromMin) {
  const kinds = [['outing', '외출'], ['laundry', '빨래'], ['vent', '환기'], ['walk', '산책']]
  const from = Math.max(540, Math.ceil(fromMin / 60) * 60)
  return kinds.map(([kind, name]) => {
    let best = null; let bestAt = null
    for (let v = from; v <= 1080; v += 60) {
      const s = hourScore(kind, pt, air, msAtSeoul(dateKey, v))
      if (s != null && (best == null || s > best)) { best = s; bestAt = v }
    }
    if (best == null) return { kind, name, level: '판단 불가', score: null, bestAt: null }
    const level = LIFE_LEVELS[Math.max(0, Math.min(4, Math.floor(best)))]
    return { kind, name, level, score: best, bestAt: best >= 2 ? bestAt : null }
  })
}

/**
 * 특이사항 후보 (중요도 순). 공식 특보가 아닌 예보 기반 자체 판단이다.
 * @returns {Array<{ text, symbol, tone, source, priority }>}
 */
function weatherAlerts ({ headline, umb, feelNow, tempNow, windNow, range, uvMax, air, commuteDay }) {
  const A = []
  const src = '예보 기반'
  if (umb && umb.state === 'snow') A.push({ text: '눈·결빙 주의', symbol: 'snowflake', tone: 'cold', source: src, priority: 90 })
  else if (umb && umb.level >= 2) {
    const names = umb.items.filter(i => UMBRELLA[i.state].level >= 2).map(i => i.name)
    A.push({ text: (commuteDay && names.length ? names.join('·') + ' ' : '') + umb.label, symbol: 'umbrella.fill', tone: 'cold', source: src, priority: umb.level >= 3 ? 85 : 70 })
  }
  if (feelNow != null && feelNow <= -12) A.push({ text: `한파 · 체감 ${Math.round(feelNow)}°C`, symbol: 'thermometer.snowflake', tone: 'cold', source: src, priority: 80 })
  if (tempNow != null && tempNow >= 33) A.push({ text: `폭염 · ${Math.round(tempNow)}°C`, symbol: 'thermometer.sun', tone: 'warm', source: src, priority: 80 })
  if (headline && headline.diff != null && headline.diff <= -7) A.push({ text: `기온 급하강 ${Math.round(-headline.diff)}°C`, symbol: 'arrow.down', tone: 'cold', source: src, priority: 60 })
  if (air && air.level >= 2) A.push({ text: '미세먼지 ' + air.label, symbol: 'aqi.medium', tone: air.tone, source: '모델 추정', priority: 55 })
  if (windNow != null && windNow >= 9) A.push({ text: `강풍 ${Math.round(windNow)}m/s`, symbol: 'wind', tone: 'caution', source: src, priority: 50 })
  if (range != null && range >= 10) A.push({ text: `일교차 ${Math.round(range)}°C`, symbol: 'thermometer.medium', tone: 'same', source: src, priority: 30 })
  if (uvMax != null && uvMax >= 8) A.push({ text: '자외선 매우 높음', symbol: 'sun.max.trianglebadge.exclamationmark', tone: 'warm', source: src, priority: 30 })
  return A
}

/** 후보를 합쳐 중요도 순 최대 n개 */
function topAlerts (alerts, n = 2) {
  return [...alerts].sort((a, b) => b.priority - a.priority).slice(0, n)
}

module.exports = {
  forecastUrl,
  airUrl,
  parseForecast,
  parseAir,
  at,
  airAt,
  dailyAt,
  sky,
  isSnowCode,
  toneOf,
  compareHeadline,
  compareTable,
  UMBRELLA,
  umbrellaWindow,
  umbrella,
  rainSpan,
  WEAR_TABLE,
  wearFor,
  outfit,
  airGrade,
  lifeIndex,
  weatherAlerts,
  topAlerts
}

  }
}
const __cache = {}
function __resolve (fromId, request) {
  if (!request.startsWith('.')) return request.replace(/\.js$/, '')
  const parts = fromId.split('/').slice(0, -1)
  for (const seg of request.replace(/\.js$/, '').split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  const id = parts.join('/')
  return (__defs[id] || !__defs[id + '/index']) ? id : id + '/index'
}
function __makeRequire (fromId) {
  return function (request) {
    const id = __resolve(fromId, request)
    if (!__defs[id]) throw new Error('My Daily 모듈을 찾을 수 없습니다: ' + request)
    if (!__cache[id]) {
      const m = { exports: {} }
      __cache[id] = m
      __defs[id](m, m.exports, __makeRequire(id))
    }
    return __cache[id].exports
  }
}
module.exports = __makeRequire('')('./main')
/* MYDAILY-BUNDLE-END */
