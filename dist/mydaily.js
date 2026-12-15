// My Daily 0.2.0 — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 `node tools/build.js` 를 실행하세요.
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
const P = require('./transit/plan')

const AT_WORK_MODES = ['morningWork', 'lunch', 'afternoonWork', 'offPrep', 'overtime']
const TOMORROW_MODES = ['evening', 'offEvening']

function travelLabel (est) {
  return est.source === 'personal' ? `개인 통계 추정 · 최근 ${est.count}회` : `설정값 추정 · ${est.minutes}분`
}

/** 출근길 판단의 근거 문구 */
function tripLabel (trip, fallback) {
  if (!trip) return travelLabel(fallback)
  if (trip.eta.source === 'realtime') return `실시간 대기 반영 · ${trip.travelMin}분`
  if (trip.eta.source === 'kakao') return `카카오 경로 ${trip.route.totalMin}분 · 실시간 미반영`
  return travelLabel(fallback)
}

/** 권장 출발의 근거 문구 */
function leaveLabel (trip, fallback) {
  if (trip && trip.recommendedSource === 'kakao') return `카카오 경로 ${trip.route.totalMin}분 기준`
  return travelLabel(fallback)
}

/** 탈 차 한 줄: "5530 타려면" + 출발까지 남은 시간 */
function boardLine (trip, nowMs) {
  const b = trip && trip.board
  if (!b || b.leaveByMs < nowMs - 60000) return null
  return {
    label: `${b.route} 타려면`,
    timer: b.leaveByMs,
    value: T.formatTime(new Date(b.leaveByMs)) + ' 출발',
    note: `${b.stop} ${T.formatTime(new Date(b.atMs))} 도착 · ${b.kind === 'estimated' ? '실시간 추정' : '실시간'}${b.last ? ' · 막차' : ''}`,
    kind: 'board'
  }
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
        L.push({ label: `권장 출발 ${T.hm(x.late.recommendedLeave)}`, timer: ms(x.late.recommendedLeave), value: T.hm(x.late.recommendedLeave), note: leaveLabel(x.trip, x.go) })
        L.push({ label: '지각 위험', value: x.late.risk.label, tone: x.late.risk.tone, symbol: x.late.risk.symbol, note: '지금 출발 시 ' + T.hm(x.late.estArrive) + ' 도착 · ' + tripLabel(x.trip, x.go) })
      }
      break
    case 'commute':
      if (x.late && x.late.departed) L.push({ label: '도착 예상', value: T.hm(x.late.estArrive), note: tripLabel(x.trip, x.go) })
      else if (x.late) L.push({ label: `권장 출발 ${T.hm(x.late.recommendedLeave)}`, timer: ms(x.late.recommendedLeave), value: T.hm(x.late.recommendedLeave), note: leaveLabel(x.trip, x.go) })
      if (x.late) L.push({ label: '지각 위험', value: x.late.risk.label, tone: x.late.risk.tone, symbol: x.late.risk.symbol, note: (x.late.departed ? '출발 기록 기준 · ' : '지금 출발 기준 · ') + tripLabel(x.trip, x.go) })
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
      if (x.homeEta) L.push({ label: '정시 퇴근 시 귀가', value: T.hm(x.homeEta.onTime), note: x.trip && x.trip.route ? `카카오 경로 ${x.trip.route.totalMin}분 기준` : travelLabel(x.back) })
      else L.push({ label: '오늘 근무', value: `${x.progress.pct}%`, progress: x.progress.pct })
      break
    case 'overtime':
      L.push({ label: '야근 종료 예정', timer: ms(x.sched.end), value: T.hm(x.sched.end) })
      if (x.trip && x.trip.lastInfo.length) L.push({ label: '막차', value: x.trip.lastInfo[0].text.replace(/ 막차 /, ' '), note: x.trip.lastInfo[0].kind === 'timetable' ? '시간표 기준' : '실시간' })
      else if (x.homeEta) L.push({ label: '지금 출발 시 귀가', value: T.hm(x.homeEta.leaveNow), note: tripLabel(x.trip, x.back) })
      else L.push({ label: '추가 근무', value: T.durationText(x.progress.overtimeMin) })
      break
    case 'goHome': {
      const eta = x.homeEta ? (x.homeEta.recorded != null ? x.homeEta.recorded : Math.max(x.homeEta.leaveNow, x.trip ? x.homeEta.leaveNow : x.homeEta.onTime)) : null
      if (eta != null) L.push({ label: x.homeEta.recorded != null ? '귀가 예상' : '지금 출발 시 귀가', value: T.hm(eta), note: tripLabel(x.trip, x.back) })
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
  const bl = boardLine(x.trip, x.nowMs)
  if (bl && ['prep', 'commute', 'offPrep', 'overtime', 'goHome'].includes(x.mode) && !(x.late && x.late.departed) && !(x.homeEta && x.homeEta.recorded != null)) L.push(bl)
  return L
}

/** 교통 계산 결과를 오늘 판단(x)에 반영: 지각 위험·귀가 예상을 실시간/경로 기준으로 */
function applyTrip (x, transit, nowMs, base) {
  const dir = transit.dir
  const fallback = dir === 'toWork' ? x.go : x.back
  const trip = P.planTrip({
    dir,
    nowMs,
    originAtMs: transit.originAtMs,
    route: transit.route,
    routeError: transit.routeError,
    stops: transit.stops,
    fallback,
    baselineMin: fallback.source === 'personal' ? fallback.minutes : null,
    startMs: T.msAtSeoul(x.todayKey, x.sched.start),
    targetMs: dir === 'toWork' ? T.msAtSeoul(x.todayKey, x.sched.start - base.marginMin) : null,
    notices: transit.notices
  })
  trip.fetchedAt = transit.fetchedAt
  trip.keys = transit.keys
  trip.usage = transit.usage
  trip.noticeError = transit.noticeError
  const dayStart = T.msAtSeoul(x.todayKey, 0)
  const minOf = msv => (msv - dayStart) / 60000
  if (dir === 'toWork' && x.late) {
    const estArrive = Math.round(minOf(trip.eta.ms))
    const slack = x.sched.start - estArrive
    x.late = {
      ...x.late,
      recommendedLeave: Math.round(minOf(trip.recommendedLeaveMs)),
      estArrive,
      slack,
      risk: S.RISK.find(r => slack >= r.min)
    }
  }
  if (dir === 'toHome' && x.homeEta) {
    const eta = Math.round(minOf(trip.eta.ms))
    const routeMin = trip.route ? trip.route.totalMin : x.back.minutes
    x.homeEta = { ...x.homeEta, onTime: x.sched.end + routeMin, leaveNow: eta, recorded: x.homeEta.recorded != null ? eta : null }
  }
  return trip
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
function buildBriefing ({ now, settings, state, weather, place, extraHolidays, transit }) {
  const base = scheduleMinutes(settings.schedule)
  const x = S.today({ now, state, base, extraHolidays })
  const nowMs = now.getTime()
  x.nowMs = nowMs
  x.trip = transit && transit.dir ? applyTrip(x, transit, nowMs, base) : null
  const out = {
    dateText: T.formatKoreanDate(now),
    timeText: T.formatTime(now),
    ...x,
    placeName: place ? place.name : '위치 없음',
    placeSource: place ? place.source : 'none',
    weather: null,
    extraHolidays: extraHolidays || null,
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
    out.alerts.push({ text: x.late.risk.label, symbol: x.late.risk.symbol, tone: x.late.risk.tone, source: x.trip ? (x.trip.eta.source === 'realtime' ? '자체 추정 · 실시간' : '자체 추정 · ' + tripLabel(x.trip, x.go).split(' · ')[0]) : travelLabel(x.go), priority: pr })
  }
  // 교통: 공식 공지 > 평소보다 느림 (자체 추정)
  if (x.trip) {
    for (const n of x.trip.notices.slice(0, 1)) {
      out.alerts.push({ text: n.title.slice(0, 24), symbol: 'exclamationmark.bubble', tone: 'danger', source: '공식 공지 · 서울교통공사', priority: 92 })
    }
    if (x.trip.slower) {
      out.alerts.push({ text: `평소보다 ${x.trip.delayMin}분 더 걸려요`, symbol: 'tortoise', tone: 'caution', source: '자체 추정 · 실시간' + (x.trip.alternatives.length ? ' · 대체 경로 있음' : ''), priority: 82 })
    }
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

module.exports = { buildBriefing, routeLink, focusLines, outdoorWindows, travelLabel, tripLabel, applyTrip }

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

/** extra(API로 받은 목록)에 그 해가 들어 있는지 */
function extraHasYear (extra, year) {
  if (!extra) return false
  const p = year + '-'
  for (const k in extra) if (k.startsWith(p)) return true
  return false
}

/**
 * 'YYYY-MM-DD' → 공휴일 이름 또는 null.
 * extra 는 특일정보 API로 받은 목록(같은 형식). 그 해 자료가 있으면 API 자료를 기준으로 한다
 * (기본 목록은 공식 발표 전 자료라 바뀔 수 있음).
 */
function holidayName (dateKey, extra) {
  if (extra && extraHasYear(extra, dateKey.slice(0, 4))) return extra[dateKey] || null
  return HOLIDAYS[dateKey] || null
}

/** 특일정보 API getRestDeInfo 응답 → { 'YYYY-MM-DD': 이름 } (쉬는 날만) */
function parseRestDe (j) {
  const r = (j && (j.response || j)) || {}
  const h = r.header || {}
  if (h.resultCode != null && String(h.resultCode) !== '00') throw new Error(String(h.resultMsg || '공휴일 조회 실패'))
  let items = r.body && r.body.items
  items = items && items.item != null ? items.item : []
  if (!Array.isArray(items)) items = [items]
  const out = {}
  for (const it of items) {
    const d = String(it.locdate || '')
    if (!/^\d{8}$/.test(d) || String(it.isHoliday || 'Y') !== 'Y') continue
    out[d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8)] = String(it.dateName || '공휴일').trim()
  }
  return out
}

function restDeUrl (key, year) {
  const { qs } = require('./transit/common')
  return 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?' + qs({ serviceKey: key, solYear: year, numOfRows: 100, _type: 'json' })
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
    if (k < fromKey || !holidayName(k, extra)) return false
    const [y, m, d] = k.split('-').map(Number)
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    return wd !== 0 && wd !== 6
  })
  return key ? { key, name: holidayName(key, extra) } : null
}

module.exports = { HOLIDAYS, COVERED_YEARS, holidayName, isYearCovered, nextHoliday, parseRestDe, restDeUrl, extraHasYear }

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
const { loadTransit, loadHolidays } = require('./transit/fetch')
const { transitNeed } = require('./transit/plan')
const { today } = require('./schedule')
const { scheduleMinutes } = require('./config')
const Sec = require('./secrets')

/**
 * 교통 조회 출발·도착점. 출발 기록이 있고 현재 위치를 알면 현재 위치에서, 아니면 집(회사)에서.
 * 경로를 집 기준으로 받았는데 이미 출발했다면 출발 시각부터 계산한다(originAtMs).
 */
function tripEnds (dir, settings, events, place, nowMs) {
  const { home, work } = settings.places
  const toWork = dir === 'toWork'
  const leftAt = toWork ? events.leave : events.out
  const gps = place && place.source === 'gps' ? place.point : null
  const start = toWork ? home : work
  const end = toWork ? work : home
  const named = (p, n) => p ? { lat: p.lat, lon: p.lon, name: n } : null
  if (leftAt && gps) return { from: named(gps, '현재 위치'), to: named(end, toWork ? '회사' : '집'), originAtMs: nowMs }
  return { from: named(start, toWork ? '집' : '회사'), to: named(end, toWork ? '회사' : '집'), originAtMs: leftAt || nowMs }
}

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

  /**
   * @param {boolean} force 날씨 새로 조회
   * @param {'toWork'|'toHome'|null} [dirWanted] 앱 교통 탭에서 고른 방향 (없으면 시간대로 자동)
   */
  async function load (force, dirWanted) {
    const now = new Date()
    const settings = store.loadSettings()
    const state = store.loadState()
    const [r, extraHolidays] = await Promise.all([
      loadWeather({ store, settings, inWidget, force, now }),
      loadHolidays({ store, now, allowFetch: !inWidget }).catch(() => null)
    ])
    let transit = null
    const pre = today({ now, state, base: scheduleMinutes(settings.schedule), extraHolidays })
    const dir = dirWanted || transitNeed(pre)
    const configured = settings.transit.toWork.length + settings.transit.toHome.length > 0
    if (dir && (configured || Sec.has('kakao'))) {
      const ends = tripEnds(dir, settings, pre.events || {}, r.place, now.getTime())
      transit = await loadTransit({ store, settings, dir, from: ends.from, to: ends.to, inWidget, now })
      transit.originAtMs = ends.originAtMs
    }
    const b = buildBriefing({ now, settings, state, weather: r.weather, place: r.place, extraHolidays, transit })
    b.weatherError = r.error
    b.transitDir = dir || null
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

module.exports = { run, tripEnds }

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
  "secrets": function (module, exports, require) {
// API 키 보관 (Scriptable Keychain). 키는 이 아이폰의 암호화된 Keychain에만 저장한다.
// 화면에는 "저장됨/없음"만 보이고 값은 절대 표시하지 않는다. 오류 문구는 redact() 를 거친다.
// https://scriptable.app/docs/reference/keychain/

const { redact } = require('./transit/common')

const KEYS = {
  kakao: {
    id: 'mydaily.key.kakao',
    label: '카카오 REST API 키',
    use: '경로 소요시간 · 장소 이름 검색',
    check: v => /^[0-9a-f]{32}$/i.test(v) ? null : '카카오 REST API 키는 보통 영문·숫자 32자예요. 다른 키(JavaScript 키 등)를 넣지 않았는지 확인해 주세요.'
  },
  seoulSubway: {
    id: 'mydaily.key.seoulSubway',
    label: '서울 실시간 지하철 인증키',
    use: '지하철 실시간 도착 (서울시 안의 역)',
    check: v => /^[0-9A-Za-z]{20,}$/.test(v) ? null : '서울 열린데이터광장 "실시간 지하철" 인증키는 영문·숫자로만 되어 있어요.'
  },
  dataGoKr: {
    id: 'mydaily.key.dataGoKr',
    label: '공공데이터포털 인증키',
    use: '서울·경기 버스 실시간 · 공휴일 · 지하철 공지',
    check: v => v.length >= 20 ? null : '공공데이터포털 "일반 인증키(Decoding)"를 그대로 붙여넣어 주세요.'
  }
}

function kc () {
  return typeof Keychain !== 'undefined' ? Keychain : null
}

function get (name) {
  const k = kc()
  const id = KEYS[name] && KEYS[name].id
  if (!k || !id) return null
  try {
    if (!k.contains(id)) return null
    const v = k.get(id)
    return v ? String(v) : null
  } catch (e) {
    return null
  }
}

function has (name) {
  return !!get(name)
}

/** 저장. 앞뒤 공백·줄바꿈 제거. 형식이 의심스러우면 경고 문구를 돌려준다(저장은 함) */
function set (name, value) {
  const v = String(value || '').replace(/\s+/g, '')
  if (!v) throw new Error('비어 있어요')
  kc().set(KEYS[name].id, v)
  return KEYS[name].check(v)
}

function remove (name) {
  const k = kc()
  if (k && k.contains(KEYS[name].id)) k.remove(KEYS[name].id)
}

function removeAll () {
  for (const n of Object.keys(KEYS)) remove(n)
}

/** 저장된 모든 키 값 (오류 문구에서 지우기용) */
function allValues () {
  return Object.keys(KEYS).map(get).filter(Boolean)
}

/** 오류를 화면에 보여도 되는 문구로 */
function safeMessage (e) {
  return redact(String((e && e.message) || e || '알 수 없는 오류'), allValues()).slice(0, 140)
}

module.exports = { KEYS, get, has, set, remove, removeAll, allValues, safeMessage }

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

// quota: 오늘 API 호출 횟수(숫자만) · holidays: 특일정보 API 공휴일 목록 · notices: 지하철 공지(10분 보관)
// 카카오 경로 응답은 어떤 파일에도 저장하지 않는다.
const FILES = {
  settings: 'settings.json',
  state: 'state.json',
  weather: 'weather-cache.json',
  quota: 'quota.json',
  holidays: 'holidays.json',
  notices: 'notice-cache.json'
}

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
    resetWeather: () => remove(FILES.weather),
    loadQuota: () => read(FILES.quota),
    saveQuota: q => write(FILES.quota, q),
    loadHolidays: () => read(FILES.holidays),
    saveHolidays: h => write(FILES.holidays, h),
    loadNotices: () => read(FILES.notices),
    saveNotices: n => write(FILES.notices, n),
    resetCaches: () => { remove(FILES.weather); remove(FILES.notices); remove(FILES.holidays) }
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
  "transit/bus": function (module, exports, require) {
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

  },
  "transit/common": function (module, exports, require) {
// 교통 모듈 공통 도구 (순수 모듈)

/** 응답에서 한 건이면 객체, 여러 건이면 배열, 없으면 빈 값으로 오는 목록을 항상 배열로 */
function asArray (v) {
  if (v == null || v === '') return []
  return Array.isArray(v) ? v : [v]
}

/** 이름 비교용: 공백·괄호 내용·점·'역' 꼬리 제거, 소문자 */
function normName (s) {
  return String(s || '')
    .replace(/\(.*?\)/g, '')
    .replace(/[\s.·,\-_/]/g, '')
    .replace(/역$/, '')
    .toLowerCase()
}

/** 두 이름이 같은 곳을 가리키는지 (한쪽이 다른 쪽을 포함, 2글자 이상) */
function sameName (a, b) {
  const x = normName(a)
  const y = normName(b)
  if (x.length < 2 || y.length < 2) return x === y && x.length > 0
  return x === y || x.includes(y) || y.includes(x)
}

/** 노선 번호 비교용: 영숫자·한글만 */
function normRoute (s) {
  return String(s == null ? '' : s).replace(/[^0-9A-Za-z가-힣]/g, '').toLowerCase()
}

/** 공공 API 인증키: 이미 URL 인코딩된 키(Encoding 키)는 그대로, 아니면 인코딩 */
function encodeKey (key) {
  const k = String(key || '').trim()
  return /%[0-9A-Fa-f]{2}/.test(k) ? k : encodeURIComponent(k)
}

function qs (params) {
  return Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => k + '=' + (k === 'serviceKey' ? encodeKey(v) : encodeURIComponent(String(v))))
    .join('&')
}

/** 두 좌표 사이 거리(m) */
function distanceM (a, b) {
  if (!a || !b) return null
  const R = 6371000
  const rad = d => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.sqrt(h)))
}

/**
 * 오류 문구에서 비밀 값(키)을 지운다. 화면·로그에 키가 새지 않도록 모든 오류 메시지는 이 함수를 거친다.
 * @param {string} text
 * @param {string[]} secrets 지울 값들(키 원문)
 */
function redact (text, secrets) {
  let s = String(text == null ? '' : text)
  for (const v of secrets || []) {
    if (!v || String(v).length < 6) continue
    const raw = String(v)
    for (const form of [raw, encodeURIComponent(raw), encodeKey(raw)]) s = s.split(form).join('••••')
  }
  s = s.replace(/(serviceKey=)[^&\s"'<]+/gi, '$1••••')
  s = s.replace(/(KakaoAK\s+)\S+/gi, '$1••••')
  s = s.replace(/(\/api\/subway\/)[^/]+/gi, '$1••••')
  return s
}

/** 공공데이터포털 게이트웨이 오류(XML/JSON)를 한국어 한 줄로 */
function publicApiError (text) {
  const s = String(text || '')
  const pick = re => { const m = re.exec(s); return m ? m[1].trim() : null }
  const reason = pick(/<returnReasonCode>\s*(\d+)\s*<\/returnReasonCode>/) || pick(/"returnReasonCode"\s*:\s*"?(\d+)/)
  const auth = pick(/<returnAuthMsg>([^<]+)<\/returnAuthMsg>/) || pick(/<errMsg>([^<]+)<\/errMsg>/)
  const map = {
    12: '서비스가 없거나 주소가 바뀌었어요',
    20: '이 API의 활용신청이 필요해요 (공공데이터포털에서 "활용신청")',
    22: '오늘 호출 한도를 넘었어요',
    30: '등록되지 않은 인증키예요 (승인 직후라면 1시간쯤 기다려 주세요)',
    31: '인증키 사용 기간이 끝났어요',
    32: '등록되지 않은 IP예요'
  }
  if (reason && map[Number(reason)]) return map[Number(reason)]
  if (/SERVICE_KEY_IS_NOT_REGISTERED/i.test(s)) return map[30]
  if (/SERVICE_ACCESS_DENIED/i.test(s)) return map[20]
  if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(s)) return map[22]
  if (auth) return auth
  return null
}

module.exports = { asArray, normName, sameName, normRoute, encodeKey, qs, distanceM, redact, publicApiError }

  },
  "transit/fetch": function (module, exports, require) {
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

  },
  "transit/kakao": function (module, exports, require) {
// 카카오 로컬(장소 검색)·대중교통 경로 (순수 모듈)
// 문서: https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api
//
// 정책: 대중교통 경로 응답(소요시간 포함)은 화면에 보일 때만 메모리에서 쓰고 파일에 저장하지 않는다.
//       (카카오 답변: API가 준 소요시간 자체를 저장하는 것은 허용되지 않음 → docs/verification.md)

const { asArray, sameName, normRoute, qs } = require('./common')

const BASE = 'https://dapi.kakao.com'

function authHeader (key) {
  return { Authorization: 'KakaoAK ' + String(key || '').trim() }
}

/** 키워드 장소 검색. near 가 있으면 그 근처(20km)를 우선 */
function searchUrl (query, near) {
  const p = { query, size: 15 }
  if (near) Object.assign(p, { x: near.lon, y: near.lat, radius: 20000, sort: 'accuracy' })
  return BASE + '/v2/local/search/keyword.json?' + qs(p)
}

function parseSearch (j) {
  return asArray(j && j.documents).map(d => ({
    id: String(d.id || ''),
    name: String(d.place_name || ''),
    address: String(d.road_address_name || d.address_name || ''),
    category: String(d.category_group_name || ''),
    lat: Number(d.y),
    lon: Number(d.x),
    distance: d.distance ? Number(d.distance) : null
  })).filter(p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon))
}

/** 대중교통 경로. 출발시각 지정 파라미터는 없다 (지금 기준) */
function routeUrl (from, to) {
  return BASE + '/v2/routing/publictraffic?' + qs({
    start_x: from.lon, start_y: from.lat, end_x: to.lon, end_y: to.lat,
    s_name: from.name || '출발', e_name: to.name || '도착'
  })
}

const STATUS_TEXT = {
  STARTNODES_NULL: '출발지 근처에 정류장·역이 없어요',
  ENDNODES_NULL: '도착지 근처에 정류장·역이 없어요',
  EQUAL_POINTS: '출발지와 도착지가 같아요',
  INVALID_REQUEST: '잘못된 요청이에요',
  NO_RESULTS: '대중교통 경로가 없어요'
}

/**
 * @returns {{ ok:boolean, error?:string, landingURL?:string, routes:Array }}
 *  route: { type, totalMin, transfers, fare, steps:[{type, min, sec, stops, vehicles, guidance}], legs, summary }
 */
function parseRoute (j) {
  if (!j || j.status !== 'OK') return { ok: false, error: STATUS_TEXT[j && j.status] || '경로를 받지 못했어요', routes: [] }
  const routes = asArray(j.routes).map(r => {
    const p = r.properties || {}
    const steps = asArray(r.steps).map(s => {
      const sp = s.properties || {}
      const sec = Number(sp.time) || 0
      return {
        type: String(sp.type || ''),
        sec,
        min: Math.round(sec / 60),
        distance: Number(sp.distance) || 0,
        stops: asArray(sp.stops).map(x => String(x.name || '')).filter(Boolean),
        vehicles: asArray(sp.vehicles).map(v => ({ name: String(v.name || ''), type: String(v.type || '') })).filter(v => v.name),
        guidance: String(sp.guidance || '')
      }
    })
    const legs = steps.filter(s => s.type === 'BUS' || s.type === 'SUBWAY')
    return {
      type: String(p.type || ''),
      totalSec: Number(p.totalTime) || 0,
      totalMin: Math.round((Number(p.totalTime) || 0) / 60),
      transfers: Number(p.transfers) || 0,
      fare: p.fare && Number.isFinite(Number(p.fare.value)) ? Number(p.fare.value) : null,
      steps,
      legs,
      summary: legs.map(legName).join(' → ') || '도보'
    }
  }).filter(r => r.totalSec > 0)
  return { ok: routes.length > 0, error: routes.length ? null : STATUS_TEXT.NO_RESULTS, landingURL: (j.properties && j.properties.landingURL) || null, routes }
}

/** 구간 이름: 버스 "5530", 여러 노선이면 "5530·3", 지하철 "4호선" */
function legName (leg) {
  const names = leg.vehicles.map(v => v.name)
  if (leg.type === 'SUBWAY') return names[0] || '지하철'
  if (!names.length) return '버스'
  return names.slice(0, 2).join('·') + (names.length > 2 ? ' 외' : '')
}

/** 경로의 첫 탑승 구간 위치 */
function firstLegIndex (route) {
  return route.steps.findIndex(s => s.type === 'BUS' || s.type === 'SUBWAY')
}

/**
 * 설정한 정류장·역과 경로의 첫 탑승 구간이 맞는지.
 * 버스: 정류장 이름이 같고, 설정 노선(비어 있으면 전체) 중 하나가 그 구간 차량에 있음.
 * 지하철: 역 이름이 같고, 노선 이름(예: 4호선)이 차량 이름에 포함.
 * @returns {string[]|null} 맞으면 탈 수 있는 노선 이름들 (지하철은 [lineName])
 */
function matchStop (leg, stop) {
  if (!leg || !stop || !leg.stops.length) return null
  if (leg.type === 'BUS' && stop.kind === 'bus') {
    if (!sameName(leg.stops[0], stop.name)) return null
    const legRoutes = leg.vehicles.map(v => normRoute(v.name))
    const wanted = (stop.routes && stop.routes.length ? stop.routes : leg.vehicles.map(v => v.name))
    const hit = wanted.filter(r => legRoutes.includes(normRoute(r)))
    return hit.length ? hit : null
  }
  if (leg.type === 'SUBWAY' && stop.kind === 'subway') {
    if (!sameName(leg.stops[0], stop.name)) return null
    const ln = normRoute(stop.lineName)
    const ok = leg.vehicles.some(v => normRoute(v.name).includes(ln) || ln.includes(normRoute(v.name)))
    return ok ? [stop.lineName] : null
  }
  return null
}

/**
 * 주 경로·대체 경로 고르기.
 * - 설정한 정류장·역에서 타는 경로 중 가장 빠른 것을 주 경로로 (없으면 전체 중 가장 빠른 것)
 * - 대체 경로: 첫 탑승 구간이 주 경로와 다른 것 중 빠른 순 최대 2개
 */
function pickRoutes (routes, stops) {
  const list = [...(routes || [])].sort((a, b) => a.totalSec - b.totalSec)
  if (!list.length) return { primary: null, match: null, alternatives: [] }
  let primary = null
  let match = null
  for (const r of list) {
    const leg = r.steps[firstLegIndex(r)]
    for (const s of stops || []) {
      const hit = matchStop(leg, s)
      if (hit) { primary = r; match = { stop: s, routes: hit }; break }
    }
    if (primary) break
  }
  if (!primary) primary = list[0]
  const firstKey = r => { const l = r.steps[firstLegIndex(r)]; return l ? l.type + ':' + l.stops[0] + ':' + legName(l) : 'walk' }
  const pk = firstKey(primary)
  const seen = new Set([pk])
  const alternatives = []
  for (const r of list) {
    if (r === primary) continue
    const k = firstKey(r)
    if (seen.has(k)) continue
    seen.add(k)
    alternatives.push(r)
    if (alternatives.length >= 2) break
  }
  return { primary, match, alternatives }
}

module.exports = { authHeader, searchUrl, parseSearch, routeUrl, parseRoute, legName, firstLegIndex, matchStop, pickRoutes, STATUS_TEXT }

  },
  "transit/notice": function (module, exports, require) {
// 서울교통공사 지하철 알림정보 (지연·사고·무정차 등 공식 공지) (순수 모듈)
// 문서: https://www.data.go.kr/data/15144070/openapi.do  (공공데이터포털 인증키, 별도 활용신청 필요)
// 서울교통공사 운영 구간(1~8호선 중심) 공지만 있다. 공지가 없다고 "정상 운행"으로 단정하지 않는다.

const { asArray, qs } = require('./common')

function noticeUrl (key, fromYmd, toYmd) {
  return 'https://apis.data.go.kr/B553766/ntce/getNtceList?' + qs({
    serviceKey: key, dataType: 'JSON', pageNo: 1, numOfRows: 50,
    srchStartNoftOcrnYmd: fromYmd, srchEndNoftOcrnYmd: toYmd
  })
}

/** 'YYYY-MM-DDThh:mm:ss' 또는 'YYYY-MM-DD hh:mm:ss' (한국 시각) → ms */
function kstMs (s) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})[ T]?(\d{2})?:?(\d{2})?:?(\d{2})?/.exec(String(s || ''))
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) - 9, +(m[5] || 0), +(m[6] || 0))
}

function parseNotices (j) {
  const r = (j && (j.response || j)) || {}
  const h = r.header || {}
  const code = String(h.resultCode == null ? '' : h.resultCode)
  const items = asArray(r.body && r.body.items && (r.body.items.item || r.body.items))
  if (code && code !== '00' && code !== '0' && !items.length) {
    if (code === '03') return []
    throw new Error(String(h.resultMsg || '공지 조회 실패'))
  }
  return items.map(it => ({
    title: String(it.noftTtl || '').trim(),
    body: String(it.noftCn || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    lines: String(it.lineNmLst || '').split(',').map(s => s.trim()).filter(Boolean),
    at: kstMs(it.noftOcrnDt),
    from: kstMs(it.xcseSitnBgngDt),
    to: kstMs(it.xcseSitnEndDt),
    nonstop: String(it.nonstopYn || '') === 'Y',
    kind: String(it.noftSeCd || '')
  })).filter(n => n.title)
}

/**
 * 지금 유효하고 내 노선에 해당하는 공지 (최신 순, 최대 3개)
 * @param {string[]} lineNames 예: ['4호선', '2호선']
 */
function relevantNotices (list, lineNames, nowMs) {
  const want = (lineNames || []).map(s => s.replace(/\s/g, ''))
  return (list || [])
    .filter(n => !n.to || n.to >= nowMs)
    .filter(n => !n.from || n.from <= nowMs + 3 * 3600000)
    .filter(n => !want.length || n.lines.some(l => want.some(w => l.replace(/\s/g, '').includes(w) || w.includes(l.replace(/\s/g, '')))))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 3)
}

module.exports = { noticeUrl, parseNotices, relevantNotices, kstMs }

  },
  "transit/plan": function (module, exports, require) {
// 출퇴근 교통 판단: 카카오 경로 + 실시간 도착을 합쳐 예상 도착·탈 차·지연을 계산 (순수 모듈)
//
// 데이터 종류를 항상 구분한다
//   realtime  : 실시간 도착정보로 탈 차를 정하고, 카카오 경로의 탑승 이후 시간을 더함
//   kakao     : 카카오 경로 소요시간만 (실시간 대기 미반영)
//   personal  : 내가 기록한 출퇴근 시간의 통계 (키·네트워크가 없을 때)
//   settings  : 설정한 편도 통근 시간 (키·네트워크·기록이 없을 때)

const K = require('./kakao')
const { routesFor } = require('./bus')
const { trainsFor } = require('./subway')
const { normRoute } = require('./common')

const SOURCE_LABEL = {
  realtime: '실시간 대기 반영',
  kakao: '카카오 경로 · 실시간 미반영',
  personal: '개인 통계 추정',
  settings: '설정값 추정'
}

const TO_WORK_MODES = ['prep', 'commute']
const TO_HOME_MODES = ['offPrep', 'overtime', 'goHome']

/**
 * 지금 교통 정보를 볼 방향. 필요 없으면 null.
 * @param {object} x schedule.today() 결과
 */
function transitNeed (x) {
  if (!x || !x.resolved || !x.resolved.workday || !x.sched || !x.sched.commute) return null
  if (TO_WORK_MODES.includes(x.mode)) {
    if (x.events && x.events.arrive) return null
    // 너무 이른 새벽에는 조회하지 않는다 (권장 출발 90분 전부터)
    if (x.mode === 'prep' && x.late && x.m < x.late.recommendedLeave - 90) return null
    return 'toWork'
  }
  if (TO_HOME_MODES.includes(x.mode)) return x.events && x.events.home ? null : 'toHome'
  return null
}

/** 한 정류장·역의 도착 정보를 화면용 줄로 */
function stopView (entry) {
  const { stop } = entry
  const v = { name: stop.name, kind: stop.kind, walkMin: stop.walkMin, error: entry.error || null, rows: [], fetchedAt: entry.fetchedAt || null }
  if (!entry.ok) return v
  if (stop.kind === 'bus') {
    for (const a of routesFor(entry.items, stop)) {
      v.rows.push({
        route: a.route,
        dest: a.dest,
        status: a.status,
        times: a.buses.map(b => ({ sec: b.sec, stopsAway: b.stopsAway, kind: 'realtime', last: !!b.last, seats: b.seats == null ? null : b.seats })),
        lastTm: a.lastTm || null
      })
    }
  } else {
    const trains = trainsFor(entry.items, stop)
    const row = { route: stop.lineName || (trains[0] && trains[0].line) || '지하철', dest: stop.dirLabel || '', status: trains.length ? 'run' : 'none', times: [] }
    for (const t of trains.slice(0, 3)) {
      if (t.sec == null) continue
      row.times.push({ sec: t.sec, kind: t.kind, last: t.last, dest: t.dest, express: t.express })
    }
    v.rows.push(row)
  }
  return v
}

/** 탈 수 있는 차 후보 (가까운 순): [{ atMs, route, kind, last }] */
function boardingCandidates (entry, routeNames) {
  if (!entry || !entry.ok) return []
  const at = entry.fetchedAt || 0
  const out = []
  if (entry.stop.kind === 'bus') {
    const wanted = new Set((routeNames || []).map(normRoute))
    for (const a of routesFor(entry.items, entry.stop)) {
      if (wanted.size && !wanted.has(normRoute(a.route))) continue
      for (const b of a.buses) out.push({ atMs: at + b.sec * 1000, route: a.route, kind: 'realtime', last: !!b.last })
    }
  } else {
    for (const t of trainsFor(entry.items, entry.stop)) {
      if (t.sec != null) out.push({ atMs: at + t.sec * 1000, route: t.line, kind: t.kind, last: t.last, dest: t.dest })
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs)
}

const sumSec = steps => steps.reduce((s, x) => s + (x.sec || 0), 0)

/**
 * @param {object} p
 * @param {'toWork'|'toHome'} p.dir
 * @param {number} p.nowMs
 * @param {number} [p.originAtMs] 출발(했거나 할) 시각. 출발 기록이 있고 경로를 집·회사 기준으로 받았으면 그 시각
 * @param {object|null} p.route kakao.parseRoute 결과 (없으면 null)
 * @param {string|null} [p.routeError]
 * @param {Array} p.stops [{ stop, ok, error, items, fetchedAt }]
 * @param {{minutes:number, source:'personal'|'settings', count?:number}} p.fallback
 * @param {number|null} [p.baselineMin] 평소 소요(개인 통계가 있을 때만)
 * @param {number|null} [p.startMs] 업무 시작 (출근길만)
 * @param {number|null} [p.targetMs] 목표 도착 = 업무 시작 − 여유 (출근길만)
 * @param {Array} [p.notices] notice.relevantNotices 결과
 */
function planTrip (p) {
  const now = p.nowMs
  const origin = p.originAtMs != null ? p.originAtMs : now
  const configured = (p.stops || []).map(e => e.stop)
  const out = {
    dir: p.dir,
    title: p.dir === 'toWork' ? '출근길' : '퇴근길',
    route: null,
    alternatives: [],
    landingURL: null,
    routeError: p.routeError || (p.route && !p.route.ok ? p.route.error : null),
    eta: null,
    board: null,
    recommendedLeaveMs: null,
    delayMin: null,
    slower: false,
    stops: (p.stops || []).map(stopView),
    notices: p.notices || [],
    lastInfo: []
  }

  let primary = null
  let match = null
  if (p.route && p.route.ok) {
    const picked = K.pickRoutes(p.route.routes, configured)
    primary = picked.primary
    match = picked.match
    out.landingURL = p.route.landingURL
    out.route = {
      summary: primary.summary,
      totalMin: primary.totalMin,
      transfers: primary.transfers,
      fare: primary.fare,
      steps: primary.steps.filter(s => s.type !== 'WALKING' || s.min >= 1).map(s => ({ type: s.type, min: s.min, text: s.type === 'WALKING' ? `걷기 ${s.min}분` : `${K.legName(s)} ${s.stops[0] || ''} → ${s.stops[s.stops.length - 1] || ''} · ${s.min}분` })),
      usesMyStop: !!match
    }
    out.alternatives = picked.alternatives.map(r => ({ summary: r.summary, totalMin: r.totalMin, transfers: r.transfers }))
  }

  // 예상 도착
  const startedEarlier = origin < now - 60000
  if (primary) {
    const idx = K.firstLegIndex(primary)
    let done = false
    if (match && idx >= 0 && !startedEarlier) {
      const entry = (p.stops || []).find(e => e.stop === match.stop)
      const walkSec = sumSec(primary.steps.slice(0, idx))
      const rideSec = sumSec(primary.steps.slice(idx))
      const reach = now + walkSec * 1000
      const cand = boardingCandidates(entry, match.routes)
      const c = cand.find(x => x.atMs >= reach - 30000)
      if (c) {
        out.eta = { ms: c.atMs + rideSec * 1000, source: 'realtime' }
        out.board = { stop: match.stop.name, route: c.route, atMs: c.atMs, leaveByMs: c.atMs - walkSec * 1000, walkMin: Math.round(walkSec / 60), kind: c.kind, last: c.last }
        done = true
      }
    }
    if (!done) out.eta = { ms: origin + primary.totalSec * 1000, source: 'kakao' }
  } else {
    out.eta = { ms: origin + p.fallback.minutes * 60000, source: p.fallback.source }
    // 경로가 없어도 첫 정류장의 다음 차는 알려 준다 (걸어가는 시간은 설정값)
    const first = (p.stops || []).find(e => e.ok)
    if (first && !startedEarlier) {
      const walk = (Number(first.stop.walkMin) || 0) * 60000
      const c = boardingCandidates(first, first.stop.routes).find(x => x.atMs >= now + walk - 30000)
      if (c) out.board = { stop: first.stop.name, route: c.route, atMs: c.atMs, leaveByMs: c.atMs - walk, walkMin: Number(first.stop.walkMin) || 0, kind: c.kind, last: c.last }
    }
  }
  out.eta.label = SOURCE_LABEL[out.eta.source]
  out.travelMin = Math.round((out.eta.ms - origin) / 60000)

  // 권장 출발 (출근길, 출발 전): 목표 도착 − 카카오 경로 소요 (없으면 통계·설정값)
  if (p.dir === 'toWork' && p.targetMs != null) {
    const mins = primary ? primary.totalMin : p.fallback.minutes
    out.recommendedLeaveMs = p.targetMs - mins * 60000
    out.recommendedSource = primary ? 'kakao' : p.fallback.source
  }

  // 평소보다 느려졌는지: 개인 통계(있으면) 또는 카카오 경로 소요 대비
  const usual = p.baselineMin != null ? p.baselineMin : primary ? primary.totalMin : null
  if (usual != null && out.eta.source !== 'settings' && out.eta.source !== 'personal') {
    out.delayMin = out.travelMin - usual
    out.slower = out.delayMin >= 10
    out.usualMin = usual
    out.usualSource = p.baselineMin != null ? 'personal' : 'kakao'
  }

  // 막차 정보: 실시간 '막차' 표시 + 서울 버스 시간표 막차 시각
  for (const s of out.stops) {
    for (const r of s.rows) {
      if (r.times.some(t => t.last)) out.lastInfo.push({ text: `${r.route} 다음 차가 막차`, kind: 'realtime' })
      else if (r.lastTm) out.lastInfo.push({ text: `${r.route} 막차 ${r.lastTm}`, kind: 'timetable' })
    }
  }
  return out
}

/** 위젯 한 줄용 도착 문구: '4분 · 12분', '곧 도착', '운행 종료' */
function timesText (row, max = 2) {
  if (row.status === 'end') return '운행 종료'
  if (row.status === 'wait') return '출발 대기'
  if (!row.times.length) return '정보 없음'
  return row.times.slice(0, max).map(t => {
    const m = Math.floor(t.sec / 60)
    const s = m <= 0 ? '곧 도착' : m + '분'
    return (t.kind === 'estimated' ? '약 ' : '') + s + (t.last ? '(막차)' : '')
  }).join(' · ')
}

module.exports = { transitNeed, planTrip, stopView, boardingCandidates, timesText, SOURCE_LABEL, TO_WORK_MODES, TO_HOME_MODES }

  },
  "transit/quota": function (module, exports, require) {
// 하루 호출 횟수 관리 (순수 모듈). 무료 한도를 넘지 않도록 우리 쪽에서 먼저 멈춘다.
// 저장하는 것은 "오늘 몇 번 불렀는지" 숫자뿐이다 (응답 내용은 저장하지 않음).

// 공식 한도보다 낮게 잡는다 (docs/verification.md)
const LIMITS = {
  kakaoRoute: 800, // 카카오 대중교통 경로: 일 1,000건
  kakaoSearch: 3000, // 카카오 키워드 검색: 일 100,000건
  subway: 800, // 서울 실시간 지하철: 일 1,000건
  seoulBus: 800, // 서울 정류소정보조회(개발계정): 일 1,000건
  ggBus: 800, // 경기 버스도착·정류소(개발계정): 일 1,000건 기준으로 보수적으로
  notice: 300, // 서울교통공사 알림정보
  holiday: 50 // 특일정보
}

const NAMES = {
  kakaoRoute: '카카오 경로',
  kakaoSearch: '카카오 장소 검색',
  subway: '서울 지하철 실시간',
  seoulBus: '서울 버스',
  ggBus: '경기 버스',
  notice: '지하철 공지',
  holiday: '공휴일'
}

function fresh (q, dateKey) {
  return q && q.date === dateKey && q.counts ? q : { date: dateKey, counts: {} }
}

function canCall (q, api, dateKey) {
  return (fresh(q, dateKey).counts[api] || 0) < (LIMITS[api] || 500)
}

/** 새 객체를 돌려준다 */
function count (q, api, dateKey, n = 1) {
  const f = fresh(q, dateKey)
  return { date: dateKey, counts: { ...f.counts, [api]: (f.counts[api] || 0) + n } }
}

function usageText (q, dateKey) {
  const f = fresh(q, dateKey)
  const parts = Object.keys(LIMITS).filter(k => f.counts[k]).map(k => `${NAMES[k]} ${f.counts[k]}/${LIMITS[k]}`)
  return parts.length ? parts.join(' · ') : '오늘 호출 없음'
}

module.exports = { LIMITS, NAMES, canCall, count, usageText }

  },
  "transit/subway": function (module, exports, require) {
// 서울 열린데이터광장 실시간 지하철 도착정보 (순수 모듈)
// 문서: https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do
// - 서울시 밖 역 구간은 제공되지 않는다 (예: 광명, 서동탄, 춘천 등)
// - recptnDt(정보 생성 시각)와 지금의 차이만큼 열차가 더 왔다고 보정해야 한다

const { asArray, normRoute } = require('./common')

const LINES = {
  1001: '1호선', 1002: '2호선', 1003: '3호선', 1004: '4호선', 1005: '5호선', 1006: '6호선', 1007: '7호선', 1008: '8호선', 1009: '9호선',
  1061: '중앙선', 1063: '경의중앙선', 1065: '공항철도', 1067: '경춘선', 1075: '수인분당선', 1077: '신분당선',
  1081: '경강선', 1092: '우이신설선', 1093: '서해선', 1094: '신림선', 1032: 'GTX-A'
}

function lineName (subwayId) {
  return LINES[Number(subwayId)] || (subwayId ? subwayId + '호선' : '지하철')
}

/** 역 이름 정리: 끝의 '역' 제거 (서울역은 '서울'), 괄호 제거 */
function stationQueryName (name) {
  let s = String(name || '').replace(/\(.*?\)/g, '').trim()
  s = s.replace(/\s+/g, '')
  if (s.length > 1 && s.endsWith('역')) s = s.slice(0, -1)
  return s
}

function arrivalUrl (key, station) {
  return 'http://swopenAPI.seoul.go.kr/api/subway/' + encodeURIComponent(String(key || '').trim()) +
    '/json/realtimeStationArrival/0/30/' + encodeURIComponent(stationQueryName(station))
}

/** '2026-12-15 08:01:02' 또는 '2026-12-15 08:01:02.0' (한국 시각) → ms */
function parseKstDateTime (s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s || ''))
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6])
}

/**
 * 한 열차의 남은 시간(초)과 정보 종류.
 * barvlDt(초)가 있으면 실시간, 없으면 도착 메시지·상태 코드로 추정.
 */
function etaOf (it, nowMs) {
  const recMs = parseKstDateTime(it.recptnDt)
  const lag = recMs ? Math.max(0, Math.round((nowMs - recMs) / 1000)) : 0
  const code = String(it.arvlCd || '')
  const msg = String(it.arvlMsg2 || '')
  const b = Number(it.barvlDt)
  if (code === '2') return { sec: null, kind: 'gone', lag } // 당역 출발 → 이미 떠남
  if (code === '0' || code === '1') return { sec: 0, kind: 'realtime', lag }
  if (Number.isFinite(b) && b > 0) return { sec: Math.max(0, b - lag), kind: 'realtime', lag }
  const mm = /(\d+)\s*분\s*(?:(\d+)\s*초)?\s*후/.exec(msg)
  if (mm) return { sec: Math.max(0, Number(mm[1]) * 60 + Number(mm[2] || 0) - lag), kind: 'realtime', lag }
  const ss = /(\d+)\s*초\s*후/.exec(msg)
  if (ss) return { sec: Math.max(0, Number(ss[1]) - lag), kind: 'realtime', lag }
  // 전역 상태: 3 전역출발, 4 전역진입, 5 전역도착 → 대략 1.5~2.5분
  const near = { 3: 90, 4: 150, 5: 120 }[code]
  if (near != null) return { sec: Math.max(0, near - lag), kind: 'estimated', lag }
  const st = /\[(\d+)\]\s*번째\s*전역/.exec(msg)
  if (st) return { sec: Math.max(0, Number(st[1]) * 120 + 60 - lag), kind: 'estimated', lag }
  return { sec: null, kind: 'unknown', lag }
}

/**
 * @returns {{ ok:boolean, error?:string, notCovered?:boolean, trains:Array }}
 *  train: { subwayId, line, updn, heading, dest, sec, kind, msg, last, express, recMs }
 */
function parseArrivals (j, nowMs) {
  const err = (j && (j.errorMessage || j)) || {}
  const list = asArray(j && j.realtimeArrivalList)
  if (!list.length) {
    const code = String(err.code || '')
    if (code === 'INFO-200') return { ok: false, notCovered: true, error: '이 역은 실시간 정보가 없어요 (서울시 밖 역이거나 이름이 달라요)', trains: [] }
    if (code === 'INFO-100') return { ok: false, error: '인증키가 올바르지 않아요', trains: [] }
    if (/ERROR-33[67]|트래픽/.test(code + (err.message || ''))) return { ok: false, error: '오늘 호출 한도를 넘었어요', trains: [] }
    return { ok: false, error: err.message ? String(err.message).slice(0, 60) : '도착 정보를 받지 못했어요', trains: [] }
  }
  const trains = list.map(it => {
    const e = etaOf(it, nowMs)
    return {
      subwayId: String(it.subwayId || ''),
      line: lineName(it.subwayId),
      updn: String(it.updnLine || ''),
      heading: String(it.trainLineNm || ''),
      dest: String(it.bstatnNm || ''),
      sec: e.sec,
      kind: e.kind,
      msg: String(it.arvlMsg2 || ''),
      last: String(it.lstcarAt || '') === '1',
      express: /급행|특급/.test(String(it.btrainSttus || '')),
      recMs: parseKstDateTime(it.recptnDt)
    }
  }).filter(t => t.kind !== 'gone')
  trains.sort((a, b) => (a.sec == null ? 1e9 : a.sec) - (b.sec == null ? 1e9 : b.sec))
  return { ok: true, trains }
}

/** 이 역에서 고를 수 있는 노선·방향 목록 (설정 화면용) */
function directionsOf (trains) {
  const map = new Map()
  for (const t of trains) {
    const k = t.subwayId + '|' + t.updn
    if (!map.has(k)) {
      const toward = (/-\s*(.+?)방면/.exec(t.heading) || [])[1]
      map.set(k, { subwayId: t.subwayId, line: t.line, updn: t.updn, label: `${t.line} ${t.updn}${toward ? ' · ' + toward + ' 방면' : t.dest ? ' · ' + t.dest + '행' : ''}` })
    }
  }
  return [...map.values()]
}

/** 설정한 노선·방향의 열차만, 가까운 순 */
function trainsFor (trains, stop) {
  return trains.filter(t => (!stop.subwayId || normRoute(t.subwayId) === normRoute(stop.subwayId)) && (!stop.updn || t.updn === stop.updn))
}

module.exports = { LINES, lineName, stationQueryName, arrivalUrl, parseKstDateTime, etaOf, parseArrivals, directionsOf, trainsFor }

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
const { renderTransit } = require('./transit')

const TABS = [['home', '홈'], ['weather', '날씨'], ['transit', '교통'], ['work', '근무'], ['life', '생활'], ['settings', '설정']]

function tabBar (table, tab, go) {
  const r = new UITableRow()
  r.height = 48
  for (const [key, label] of TABS) {
    const c = UITableCell.button(label)
    c.widthWeight = 16
    c.titleColor = color(key === tab ? 'accent' : 'sub')
    c.titleFont = key === tab ? Font.boldSystemFont(15) : Font.systemFont(14)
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
  const nh = nextHoliday(b.todayKey, b.extraHolidays)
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
  let transitDir = null
  let data = await env.load(false)

  const view = {
    weatherError: null,
    async reload (force) {
      data = await env.load(!!force, transitDir)
      render()
    },
    /** 교통 탭에서 출근길·퇴근길 고르기 → 그 방향으로 다시 조회 */
    async showTransit (dir) {
      transitDir = dir
      tab = 'transit'
      data = await env.load(false, dir)
      render()
    },
    go (key) { tab = key; render() },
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
      else if (tab === 'transit') renderTransit(table, data.b, view)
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
const Sec = require('../secrets')
const { renderTransitSettings, searchPlace } = require('./transit')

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
  const { resolvePlaceText } = require('../data')
  const label = which === 'home' ? '집' : '회사'
  const p = await resolvePlaceText(text)
  if (!p) {
    await K.notice('좌표를 찾지 못했어요',
      '이 링크에는 위치 좌표가 없어요.\n\nApple 지도에서 장소 → 공유 → "복사"로 받은 링크가 가장 잘 돼요. ' +
      '카카오맵·네이버 지도 장소 링크는 좌표가 빠져 있는 경우가 있어요. 카카오 키를 넣었다면 "이름으로 검색"을 써 보세요.')
    return false
  }
  return savePlacePoint(env, which, p)
}

/** 좌표 하나를 확인 → 이름 → 저장 (링크·검색 공통) */
async function savePlacePoint (env, which, p) {
  const { describePoint } = require('../data')
  const label = which === 'home' ? '집' : '회사'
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
  if (Sec.has('kakao')) opts.push('이름으로 검색 (카카오)')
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
  if (opts[i] === '이름으로 검색 (카카오)') {
    if (await searchPlace(env, which, savePlacePoint)) await view.reload(true)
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
  const names = { settings: '설정(근무시간·장소·단축어·정류장)', state: '출퇴근 기록과 근무 상태', weather: '날씨·공휴일·공지 임시 저장', keys: '저장된 API 키 전부' }
  if (!(await K.confirm('초기화', names[what] + '을(를) 지울까요? 되돌릴 수 없어요.', '지우기', true))) return
  if (what === 'settings') env.store.resetSettings()
  if (what === 'state') env.store.resetState()
  if (what === 'weather') env.store.resetCaches()
  if (what === 'keys') Sec.removeAll()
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
  renderTransitSettings(table, env, view)

  K.space(table)
  K.header(table, '데이터 초기화')
  K.action(table, '설정 초기화', () => resetData(env, view, 'settings'), { destructive: true })
  K.action(table, '출퇴근 기록 초기화', () => resetData(env, view, 'state'), { destructive: true })
  K.action(table, '임시 저장 지우기 (날씨·공휴일·공지)', () => resetData(env, view, 'weather'), { destructive: true })
  K.action(table, 'API 키 모두 삭제', () => resetData(env, view, 'keys'), { destructive: true })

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
  K.line(table, '공휴일: 한국천문연구원 (기본 2026~2028 + 특일정보 API)', { small: true })
  K.line(table, '교통: 카카오맵 · 서울시 · 경기도 · 서울교통공사', { small: true })
}

module.exports = { renderSettings, savePlaceFromText, savePlacePoint }

  },
  "ui/transit": function (module, exports, require) {
// 앱 화면: 교통 탭 + 설정(API 키·정류장·역) (Scriptable 전역 사용: UITable, Alert, Safari)

const K = require('./kit')
const T = require('../time')
const Sec = require('../secrets')
const F = require('../transit/fetch')
const { timesText, SOURCE_LABEL } = require('../transit/plan')
const { cleanStop, MAX_STOPS } = require('../config')
const { color } = require('./widget')

const clock = msv => T.formatTime(new Date(msv))
const DIR_LABEL = { toWork: '출근길', toHome: '퇴근길' }

function docsUrl (env, file) {
  const repo = (env.ctx && env.ctx.loader && env.ctx.loader.repo) || ''
  return 'https://github.com/' + repo + '/blob/main/docs/' + file
}

function segment (table, view, current) {
  const r = new UITableRow()
  r.height = 44
  for (const dir of ['toWork', 'toHome']) {
    const c = UITableCell.button(DIR_LABEL[dir] + (dir === current ? ' (보는 중)' : ''))
    c.widthWeight = 50
    c.titleColor = color(dir === current ? 'accent' : 'sub')
    c.titleFont = dir === current ? Font.boldSystemFont(15) : Font.systemFont(15)
    c.onTap = () => view.showTransit(dir)
    r.addCell(c)
  }
  table.addRow(r)
}

// ── 교통 탭 ──
function renderTransit (table, b, view) {
  const trip = b.trip
  const dir = (trip && trip.dir) || b.transitDir
  K.header(table, trip ? trip.title : '교통', trip ? `${clock(trip.fetchedAt)} 조회 · 경로는 카카오맵, 도착은 실시간` : '출근길·퇴근길을 골라 조회하세요')
  segment(table, view, dir)
  if (!trip) {
    const anyKey = Sec.has('kakao') || Sec.has('seoulSubway') || Sec.has('dataGoKr')
    K.line(table, anyKey ? '지금 시간대에는 자동 조회하지 않아요. 위에서 출근길·퇴근길을 눌러 조회하세요.' : 'API 키가 없어서 교통 정보를 받을 수 없어요.', { small: true, height: 56 })
    if (!anyKey) K.action(table, '설정 → API 키 넣기', () => view.go('settings'))
    return
  }

  // 요약
  if (trip.dir === 'toWork' && b.late) {
    K.kv(table, '지각 위험', b.late.risk.label, { tone: b.late.risk.tone, note: `지금 출발 시 ${T.hm(b.late.estArrive)} 도착 예상 · ${trip.eta.label}` })
    K.kv(table, '권장 출발', T.hm(b.late.recommendedLeave), { note: trip.recommendedSource === 'kakao' ? `업무 시작 − 여유 − 카카오 경로 ${trip.route.totalMin}분` : SOURCE_LABEL[trip.recommendedSource] })
  } else {
    K.kv(table, trip.dir === 'toWork' ? '도착 예상' : '지금 출발 시 도착', clock(trip.eta.ms), { note: `${trip.travelMin}분 · ${trip.eta.label}` })
    if (trip.dir === 'toHome' && b.homeEta) K.kv(table, '정시 퇴근 시 귀가', T.hm(b.homeEta.onTime))
  }
  if (trip.board) {
    const left = Math.round((trip.board.leaveByMs - Date.now()) / 60000)
    K.kv(table, `${trip.board.route} 타려면`, `${clock(trip.board.leaveByMs)} 출발` + (left > 0 ? ` (${left}분 남음)` : ' (지금)'), { note: `${trip.board.stop} ${clock(trip.board.atMs)} 도착 · 걸어서 ${trip.board.walkMin}분 · 실시간` })
  }
  if (trip.slower) K.line(table, `평소보다 ${trip.delayMin}분 더 걸려요`, { bold: true, tone: 'caution', sub: `평소 ${trip.usualMin}분 (${trip.usualSource === 'personal' ? '내 기록 통계' : '카카오 경로'}) · 자체 추정`, height: 52 })
  for (const n of trip.notices) K.line(table, n.title, { bold: true, tone: 'danger', sub: '공식 공지 · 서울교통공사 · ' + (n.at ? clock(n.at) : ''), height: 52, onSelect: () => K.notice(n.title, n.body || '') })
  if (trip.noticeError) K.line(table, '지하철 공지 조회 불가: ' + trip.noticeError, { small: true, height: 52 })

  // 경로
  K.space(table)
  if (trip.route) {
    const r = trip.route
    K.header(table, '추천 경로 · ' + r.summary, `총 ${r.totalMin}분 · 환승 ${r.transfers}회${r.fare ? ' · ' + r.fare.toLocaleString() + '원' : ''} · 카카오맵 (실시간 아님)`)
    if (!r.usesMyStop && trip.stops.length) K.line(table, '설정한 정류장·역을 지나는 경로가 없어 가장 빠른 경로를 보여줘요', { small: true, height: 52 })
    for (const st of r.steps) K.line(table, st.text, { small: true })
    for (const a of trip.alternatives) K.kv(table, '대체: ' + a.summary, a.totalMin + '분', { note: `환승 ${a.transfers}회 · 카카오맵`, tone: trip.slower ? 'ok' : 'ink' })
  } else {
    K.header(table, '경로', trip.routeError || '경로 정보 없음')
    K.line(table, trip.routeError === '카카오 키 없음' ? '카카오 키를 넣으면 경로 소요시간을 계산해요' : `지금은 ${trip.eta.label}로 계산해요`, { small: true })
  }
  if (trip.landingURL) K.action(table, '카카오맵에서 경로 열기', () => Safari.open(trip.landingURL))
  if (b.route && b.route.kind === 'shortcut') K.action(table, b.route.label + ' (단축어)', () => Safari.open(b.route.url))

  // 실시간 도착
  K.space(table)
  K.header(table, '실시간 도착', '정류장·역은 설정 탭에서 바꿔요')
  if (!trip.stops.length) K.line(table, '설정한 정류장·역이 없어요 (설정 → ' + DIR_LABEL[trip.dir] + ' 정류장·역)', { small: true, height: 52 })
  for (const s of trip.stops) {
    K.line(table, s.name, { bold: true, sub: (s.kind === 'subway' ? '지하철역' : '버스 정류장') + ` · 걸어서 ${s.walkMin}분` + (s.fetchedAt ? ` · ${clock(s.fetchedAt)} 실시간` : ''), height: 52 })
    if (s.error) K.line(table, '조회 불가: ' + s.error, { small: true, tone: 'caution', height: 52 })
    for (const row of s.rows) {
      const away = row.times[0] && row.times[0].stopsAway ? `${row.times[0].stopsAway}번째 전` : null
      const seats = row.times[0] && row.times[0].seats != null ? `빈자리 ${row.times[0].seats}` : null
      K.kv(table, `${row.route}${row.dest ? ' · ' + row.dest : ''}`, timesText(row, 3), { tone: row.times.length ? 'ok' : 'sub', note: [away, seats, row.times.some(t => t.kind === 'estimated') ? '일부 추정' : null].filter(Boolean).join(' · ') || null })
    }
  }
  for (const l of trip.lastInfo.slice(0, 4)) K.line(table, l.text, { small: true, sub: l.kind === 'timetable' ? '시간표 기준' : '실시간', height: 48 })

  K.space(table)
  K.action(table, '다시 조회', () => view.showTransit(trip.dir))
  K.line(table, '오늘 호출: ' + (trip.usage || '–'), { small: true, height: 52 })
  K.line(table, '경로: 카카오맵 · 버스: 서울시·경기도 · 지하철: 서울시 · 공지: 서울교통공사', { small: true, height: 52 })
}

// ── 설정: API 키 ──
async function keyMenu (env, view, name) {
  const info = Sec.KEYS[name]
  const has = Sec.has(name)
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('발급 방법 보기')
  const i = await K.choose(info.label, opts, `쓰는 곳: ${info.use}\n키는 이 아이폰 Keychain에만 저장되고 화면에 표시하지 않아요.`)
  if (i < 0) return
  const pick = opts[i]
  if (pick === '키 넣기' || pick === '키 바꾸기') {
    const a = new Alert()
    a.title = info.label
    a.message = '복사한 키를 붙여넣으세요'
    a.addSecureTextField('키', '')
    a.addAction('저장')
    a.addCancelAction('취소')
    if ((await a.presentAlert()) === -1) return
    const v = a.textFieldValue(0)
    if (!v || !v.trim()) return
    let warn
    try { warn = Sec.set(name, v) } catch (e) { return K.notice('저장하지 못했어요', Sec.safeMessage(e)) }
    if (warn) await K.notice('저장했어요 (확인 필요)', warn)
    if (await K.confirm('연결 테스트', '지금 키가 동작하는지 확인할까요?', '테스트')) await runTest(env, name)
  } else if (pick === '연결 테스트') {
    await runTest(env, name)
  } else if (pick === '키 삭제') {
    if (!(await K.confirm('키 삭제', info.label + '를 지울까요?', '삭제', true))) return
    Sec.remove(name)
  } else {
    Safari.open(docsUrl(env, 'setup-02-api-keys.md'))
  }
  await view.reload(false)
}

async function runTest (env, name) {
  const results = await F.testKey(env.store, name)
  const ok = results.every(r => r.ok)
  await K.notice(ok ? '연결 성공' : '일부 실패', results.map(r => `${r.label}: ${r.ok ? '성공' : '실패'} · ${r.message}`).join('\n\n') +
    (ok ? '' : '\n\n공공데이터포털은 API마다 따로 "활용신청"을 해야 하고, 승인 후 1시간쯤 지나야 동작할 수 있어요.'))
}

// ── 설정: 정류장·역 ──
function stopDetail (s) {
  if (s.kind === 'subway') return s.dirLabel || s.lineName
  return s.routes.length ? s.routes.join(', ') : '모든 노선'
}

function startPlace (settings, dir) {
  return dir === 'toWork' ? settings.places.home : settings.places.work
}

async function askWalk (title, current) {
  const t = await K.ask(title, '출발지(집·회사)에서 이 정류장·역까지 걸어서 몇 분? (숫자)', String(current == null ? 5 : current), '예: 5')
  if (t == null) return null
  const n = Number(String(t).trim())
  return Number.isFinite(n) && n >= 0 && n <= 60 ? Math.round(n) : 5
}

async function pickRoutes (routes, current) {
  const sel = new Set(current || [])
  const uniq = []
  for (const r of routes) if (!uniq.some(u => u.route === r.route)) uniq.push(r)
  for (;;) {
    const opts = [`완료 (${sel.size ? sel.size + '개 선택' : '모든 노선'})`, ...uniq.map(r => (sel.has(r.route) ? '[선택] ' : '') + r.route + (r.dest ? ' → ' + r.dest : ''))]
    const i = await K.choose('탈 노선 고르기', opts, '여러 개 고를 수 있어요. 고르지 않으면 모든 노선을 보여줘요.')
    if (i < 0) return null
    if (i === 0) return [...sel]
    const r = uniq[i - 1].route
    if (sel.has(r)) sel.delete(r)
    else sel.add(r)
  }
}

async function addBusStop (env) {
  if (!Sec.has('dataGoKr')) { await K.notice('공공데이터포털 키가 필요해요', '설정 → API 키 → 공공데이터포털 인증키를 먼저 넣어 주세요.'); return null }
  const q = await K.ask('버스 정류장 검색', '정류장 이름 일부를 적으세요 (예: 시청역)', '', '정류장 이름')
  if (!q || !q.trim()) return null
  let res
  try { res = await F.searchBusStops(env.store, q.trim(), env.near) } catch (e) { await K.notice('검색 실패', Sec.safeMessage(e)); return null }
  if (!res.stops.length) { await K.notice('검색 결과 없음', res.errors.join('\n') || '다른 이름으로 검색해 보세요.'); return null }
  const labels = res.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.provider === 'seoul' ? '서울' : '경기 ' + s.region}${s.distance != null ? ' · ' + (s.distance >= 1000 ? (s.distance / 1000).toFixed(1) + 'km' : s.distance + 'm') : ''}`)
  const i = await K.choose('정류장 고르기', labels, '같은 이름이 여러 개면 정류장 번호·거리로 방향을 구분하세요.' + (res.errors.length ? '\n(' + res.errors.join(' / ') + ')' : ''))
  if (i < 0) return null
  const st = res.stops[i]
  let routes = []
  try { routes = await F.busRoutesAt(env.store, st) } catch (e) { /* 노선 목록 없이 직접 입력 */ }
  let chosen
  if (routes.length) chosen = await pickRoutes(routes, [])
  else {
    const t = await K.ask('노선 번호', '노선 목록을 받지 못했어요. 탈 노선 번호를 쉼표로 적어 주세요 (비우면 모든 노선)', '', '예: 5530, 3')
    if (t == null) return null
    chosen = t.split(/[,\s]+/).map(x => x.trim()).filter(Boolean)
  }
  if (chosen == null) return null
  const walkMin = await askWalk('걸어서 걸리는 시간', 5)
  if (walkMin == null) return null
  return cleanStop({ kind: 'bus', provider: st.provider, id: st.id, no: st.no, name: st.name, region: st.region, routes: chosen, walkMin })
}

async function addSubwayStop (env) {
  if (!Sec.has('seoulSubway')) { await K.notice('서울 지하철 키가 필요해요', '설정 → API 키 → 서울 실시간 지하철 인증키를 먼저 넣어 주세요.'); return null }
  const q = await K.ask('지하철역', '역 이름을 적으세요 (예: 사당)', '', '역 이름')
  if (!q || !q.trim()) return null
  let r
  try { r = await F.subwayDirections(env.store, q.trim()) } catch (e) { await K.notice('조회 실패', Sec.safeMessage(e)); return null }
  if (!r.ok) {
    await K.notice('이 역은 쓸 수 없어요', r.error + (r.notCovered ? '\n\n서울시 실시간 지하철 정보는 서울시 안의 역만 제공돼요. 이 역은 실시간 없이 카카오 경로 추정으로 계산돼요.' : ''))
    return null
  }
  if (!r.dirs.length) { await K.notice('운행 정보 없음', '지금 다니는 열차가 없어 방향을 알 수 없어요. 운행 시간에 다시 시도해 주세요.'); return null }
  const i = await K.choose(r.name + '역 · 탈 방향', r.dirs.map(d => d.label), '타는 쪽 방향을 고르세요')
  if (i < 0) return null
  const d = r.dirs[i]
  const walkMin = await askWalk('걸어서 걸리는 시간', 5)
  if (walkMin == null) return null
  return cleanStop({ kind: 'subway', name: r.name, subwayId: d.subwayId, lineName: d.line, updn: d.updn, dirLabel: d.label.replace(d.line + ' ', ''), walkMin })
}

async function addStop (env, view, dir) {
  const i = await K.choose(DIR_LABEL[dir] + ' 정류장·역 추가', ['버스 정류장', '지하철역'])
  if (i < 0) return
  const s0 = env.settings()
  const stop = await (i === 0 ? addBusStop : addSubwayStop)({ ...env, near: startPlace(s0, dir) })
  if (!stop) return
  const s = env.settings()
  const list = [...s.transit[dir], stop].slice(0, MAX_STOPS)
  env.saveSettings({ ...s, transit: { ...s.transit, [dir]: list } })
  await K.notice('추가했어요', `${stop.name} · ${stopDetail(stop)}`)
  await view.reload(false)
}

async function stopMenu (env, view, dir, idx) {
  const s = env.settings()
  const stop = s.transit[dir][idx]
  const opts = ['걸어서 걸리는 시간 바꾸기']
  if (stop.kind === 'bus') opts.push('노선 다시 고르기')
  if (idx > 0) opts.push('맨 위로 (우선 사용)')
  opts.push('삭제')
  const i = await K.choose(stop.name, opts, stopDetail(stop) + ` · 걸어서 ${stop.walkMin}분`)
  if (i < 0) return
  const list = [...s.transit[dir]]
  const pick = opts[i]
  if (pick === '걸어서 걸리는 시간 바꾸기') {
    const w = await askWalk(stop.name, stop.walkMin)
    if (w == null) return
    list[idx] = { ...stop, walkMin: w }
  } else if (pick === '노선 다시 고르기') {
    let routes = []
    try { routes = await F.busRoutesAt(env.store, stop) } catch (e) { return K.notice('노선을 받지 못했어요', Sec.safeMessage(e)) }
    const chosen = await pickRoutes(routes, stop.routes)
    if (chosen == null) return
    list[idx] = { ...stop, routes: chosen }
  } else if (pick === '맨 위로 (우선 사용)') {
    list.splice(idx, 1)
    list.unshift(stop)
  } else {
    if (!(await K.confirm('삭제', stop.name + '을(를) 지울까요?', '삭제', true))) return
    list.splice(idx, 1)
  }
  env.saveSettings({ ...s, transit: { ...s.transit, [dir]: list } })
  await view.reload(false)
}

/** 카카오 장소 검색으로 집·회사 지정 → 고른 장소의 좌표를 savePoint 로 넘긴다 */
async function searchPlace (env, which, savePoint) {
  const label = which === 'home' ? '집' : '회사'
  const q = await K.ask(label + ' 검색', '장소·건물·주소 이름 (예: 회사 건물 이름)', '', '검색어')
  if (!q || !q.trim()) return false
  const s = env.settings()
  const near = which === 'work' ? s.places.home : s.places.work
  let list
  try { list = await F.searchPlaces(env.store, q.trim(), near) } catch (e) { await K.notice('검색 실패', Sec.safeMessage(e)); return false }
  if (!list.length) { await K.notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return false }
  const i = await K.choose(label + ' 고르기', list.map(p => `${p.name} · ${p.address}`))
  if (i < 0) return false
  return savePoint(env, which, { lat: list[i].lat, lon: list[i].lon, name: list[i].name })
}

function renderTransitSettings (table, env, view) {
  const s = env.settings()
  K.header(table, 'API 키', '이 아이폰 Keychain에만 저장 · 값은 표시하지 않아요')
  for (const name of Object.keys(Sec.KEYS)) {
    const has = Sec.has(name)
    K.kv(table, Sec.KEYS[name].label, has ? '저장됨' : '없음', { tone: has ? 'ok' : 'sub', note: Sec.KEYS[name].use, onSelect: () => keyMenu(env, view, name) })
  }
  K.action(table, '키 발급 방법 (안내 문서)', () => Safari.open(docsUrl(env, 'setup-02-api-keys.md')))

  for (const dir of ['toWork', 'toHome']) {
    K.space(table)
    K.header(table, DIR_LABEL[dir] + ' 정류장·역', `최대 ${MAX_STOPS}개 · 위에 있을수록 우선 · 이 아이폰에만 저장`)
    s.transit[dir].forEach((st, i) => {
      K.kv(table, st.name, stopDetail(st), { note: `${st.kind === 'subway' ? '지하철' : st.provider === 'seoul' ? '서울 버스' : '경기 버스'} · 걸어서 ${st.walkMin}분`, onSelect: () => stopMenu(env, view, dir, i) })
    })
    if (s.transit[dir].length < MAX_STOPS) K.action(table, '+ 정류장·역 추가', () => addStop(env, view, dir))
  }
}

module.exports = { renderTransit, renderTransitSettings, searchPlace, keyMenu }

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
const { timesText } = require('../transit/plan')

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

/** 교통 줄: 경로 요약(카카오) + 정류장·역 실시간 도착. 그린 줄 수를 돌려준다 */
function transitRows (w, b, maxRows, withRoute) {
  const trip = b.trip
  if (!trip) return 0
  const rows = []
  for (const s of trip.stops) {
    if (s.error && !s.rows.length) rows.push({ s, err: s.error })
    for (const r of s.rows) rows.push({ s, r })
  }
  if (!rows.length && !(withRoute && trip.route)) return 0
  const box = vstack(w, 3)
  box.url = tabUrl('transit')
  let n = 0
  if (withRoute && trip.route) {
    const h = hstack(box, 5)
    symbol(h, 'point.topleft.down.curvedto.point.bottomright.up', 13, 'sub')
    text(h, trip.route.summary, 13, 'semibold', 'ink', { scale: 0.7 })
    h.addSpacer()
    text(h, '경로 ' + trip.route.totalMin + '분', 12, 'regular', 'sub', { scale: 0.8 })
    n++
  }
  for (const it of rows.slice(0, maxRows)) {
    const h = hstack(box, 5)
    symbol(h, it.s.kind === 'subway' ? 'tram.fill' : 'bus', 13, 'sub')
    if (it.err) {
      text(h, it.s.name, 13, 'semibold', 'ink', { scale: 0.7 })
      h.addSpacer()
      text(h, '조회 불가', 12, 'regular', 'sub')
    } else {
      text(h, it.r.route, 13, 'semibold', 'ink', { scale: 0.7 })
      if (it.r.dest) text(h, it.r.dest, 11, 'regular', 'sub', { scale: 0.7 })
      h.addSpacer()
      const t = timesText(it.r)
      text(h, t, 13, 'semibold', it.r.times.length ? 'ok' : 'sub', { scale: 0.7 })
    }
    n++
  }
  return n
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
  if (b.trip) parts.push('교통 ' + formatClock(b.trip.fetchedAt) + ' 조회')
  else if (b.late || b.homeEta) parts.push('통근 ' + (b.go.source === 'personal' ? '개인 통계' : '설정값') + ' 추정')
  parts.push('그림 ' + b.timeText)
  text(w, parts.join(' · '), 10, 'regular', 'sub', { scale: 0.7 })
}

function formatClock (msv) {
  const d = new Date(msv + 9 * 3600000)
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0')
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
    focusRow(focus, line, line.kind === 'board' ? 14 : 16)
    if (line.progress != null) progressBar(focus, line.progress)
  }
  if (b.trip) {
    w.addSpacer(6)
    transitRows(w, b, b.alerts.length >= 2 ? 1 : 2, true)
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
  else if (b.trip && transitRows(w, b, 1, false)) { /* 교통 한 줄 */ } else if (b.weather) weatherLines(w, { ...b, weather: { ...b.weather, outfit: null } })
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
