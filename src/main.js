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
