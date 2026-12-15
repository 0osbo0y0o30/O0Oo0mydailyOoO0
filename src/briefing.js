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
