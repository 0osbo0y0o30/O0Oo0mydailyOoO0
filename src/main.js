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
//   단축어(자동화)  → 출근·퇴근 경로를 실시간으로 계산해 아이폰 알림 1개 (우산·큰 기온 변화가 있으면 날씨 한 줄)
//                    Parameter 필수: "출근" / "퇴근" / "자동"(위치·근무시간으로 판단), "force" 를 더하면 쉬는 날에도
//                    재택·연차·쉬는 날엔 안 보내고, 반차·야근이면 바뀐 시간대 밖의 알림은 건너뛴다
//                    (Parameter 가 비어 있으면 앱 실행과 구분할 수 없어 앱 화면이 열린다)
//   단축어 출퇴근 기록 → Parameter "집 출발" / "회사 도착" / "회사 출발" / "집 도착" (위치 자동화용). 시각만 기록, 알림 없음
//   위젯           → 그 방향의 "내 경로" 하나 (위젯 Parameter 에 "출근"/"퇴근" 고정 가능), 큰 위젯은 날씨 2줄 추가
//   공유 시트       → 지도 앱 장소 링크를 집·회사로 저장
//   앱             → 날씨(어제 비교·우산·옷차림), 경로 비교(내 경로·추천·최단), 내 경로 지정, 설정

const { createStore } = require('./store')
const { runApp, savePlaceFromText } = require('./ui/app')
const { buildWidget } = require('./ui/widget')
const K = require('./ui/kit')
const F = require('./fetch')
const R = require('./route')
const W = require('./weather')
const { kakaoRouteURL } = require('./placeLink')
const Q = require('./transit/quota')
const { skipReasonOf } = require('./holidays')
const { seoulDateKey, seoulMinutesOfDay } = require('./time')
const D = require('./workday')
const Sec = require('./secrets')
const C = require('./commute')
const A = require('./agenda')

// 단축어 실행은 시간·메모리 제한이 있으므로 요청마다 짧게 (카카오 1번 + 실시간 동시 → 약 15초 안)
const SHORTCUT_TIMEOUT_S = 7

/** 주말·공휴일 판정 (네트워크 없이: 받아 둔 공휴일 목록 또는 기본 목록) */
/** "재택" → "재택이라", "휴가" → "휴가라" (받침 여부) */
function ira (word) {
  const c = String(word).charCodeAt(String(word).length - 1)
  const batchim = c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0
  return word + (batchim ? '이라' : '라')
}

async function offDayFn (store) {
  const extra = await F.loadHolidays({ store, now: new Date(), allowFetch: false }).catch(() => null)
  return key => !!skipReasonOf(key, extra)
}

/** 알림용 날씨 한 줄. 실패하면 조용히 빼고 경로 알림은 그대로 보낸다 */
async function weatherLine (store, settings, dir, timeoutS) {
  try {
    const w = await F.loadWeather({ store, settings, timeoutS })
    if (!w.ok) return null
    return W.notifyLine(w.pt, Date.now(), dir, await offDayFn(store))
  } catch (e) { return null }
}

/** 경로 조회 → 알림. 방향마다 같은 identifier 라 새 알림이 이전 알림을 바꿔 쓴다 */
/**
 * 미리 알림(시각 있는 미완료)·캘린더 일정(종일 제외)을 30분 전 ~ 7일 뒤까지 읽는다.
 * 처음 읽을 때 iOS 가 접근 허용을 묻는다. 한쪽이 안 되면 그쪽 오류만 남기고 나머지는 쓴다.
 * @returns {Promise<{ items, errors:{rem?, cal?} }>}
 */
async function readAgenda (timeoutS = 8) {
  const now = Date.now()
  const from = new Date(now - 30 * 60000)
  const to = new Date(now + 7 * 86400000)
  const out = { items: [], errors: {} }
  const one = async (name, fn, map) => {
    try {
      const list = await F.withTimeout(fn(), timeoutS, '시간 초과')
      out.items.push(...(list || []).map(map).filter(Boolean))
    } catch (e) { out.errors[name] = Sec.safeMessage(e) }
  }
  await Promise.all([
    one('rem', () => Reminder.incompleteDueBetween(from, to), A.fromReminder),
    one('cal', () => CalendarEvent.between(from, to), A.fromEvent)
  ])
  out.items = A.candidates(out.items, now)
  return out
}

/** 경로 등록한 일정 불러오기 (정리해서) */
function loadPlans (store) {
  return A.cleanPlans(store.loadPlans ? store.loadPlans() : null, Date.now())
}

/**
 * 위젯 안에서도 미리 알림·캘린더를 읽을 수 있는지 확인 (등록한 일정이 있을 때만, 결과는 apis.json 에 ok/오류만).
 * 다음 단계(위젯 일정 표시)를 위해 아이폰에서 확인하려는 것. 실패해도 위젯에는 영향 없음
 */
async function probeAgendaInWidget (store) {
  try {
    if (!Object.keys(loadPlans(store).items).length) return
    const r = await readAgenda(3)
    const apis = store.loadApis() || {}
    const errs = Object.values(r.errors)
    apis.agendaWidget = { ok: errs.length < 2, error: errs.join(' / ') || null, at: Date.now() }
    store.saveApis(apis)
  } catch (e) { /* 확인 실패는 조용히 */ }
}

/** 출퇴근 기록 불러오기 (정리해서) */
function loadLog (store, now = new Date()) {
  return C.cleanLog(store.loadCommute ? store.loadCommute() : null, seoulDateKey(now))
}

/**
 * 위치를 본 김에 출발·도착 추정 기록 (설정에서 끌 수 있음). 좌표는 넘기지 않고 집·회사·밖만.
 * 실패해도 화면·알림에는 영향 없음
 */
function observeWhere (store, settings, sit, now = new Date()) {
  try {
    if (!sit || !sit.where || !settings.logByLocation || !store.saveCommute) return
    const log = loadLog(store, now)
    C.observe(log, { dateKey: seoulDateKey(now), nowMin: sit.nowMin, where: sit.where, plan: sit.plan })
    store.saveCommute(log)
  } catch (e) { /* 기록 실패는 조용히 */ }
}

/** 경로 조회가 안 될 때 덧붙일 개인 통계 한 줄 (기록이 모자라면 null) */
function personalLine (store, dir, plan, now = new Date()) {
  try {
    return C.personalLine(loadLog(store, now), seoulDateKey(now), dir, plan, seoulMinutesOfDay(now))
  } catch (e) { return null }
}

/**
 * 단축어(위치 자동화)로 받은 출퇴근 사건 기록 → 단축어 결과 글
 * 쉬는 날·재택·시간대 밖이면 기록하지 않는다 ("force" 를 붙이면 시간대와 상관없이)
 */
async function recordShortcutEvent (store, kind, force) {
  const now = new Date()
  const sit = await F.situation({ store, settings: store.loadSettings(), now, allowLocation: false })
  const label = C.EVENT_LABEL[kind]
  if (!force) {
    const why = C.eventSkip(kind, sit.nowMin, sit.plan)
    if (why) return `${label}: 오늘은 ${ira(why)} 기록하지 않았어요`
  }
  const key = seoulDateKey(now)
  const log = loadLog(store, now)
  const r = C.record(log, { dateKey: key, kind, min: sit.nowMin, src: 'sc' })
  if (!r.changed) return `${label}: ${r.why}`
  store.saveCommute(log)
  const trip = C.tripOf(log.days[key], C.EVENT_DIR[kind])
  const avg = C.personalMinutes(log, key, C.EVENT_DIR[kind])
  return `${label} ${D.hhmm(sit.nowMin)} 기록` + (trip && /^arr/.test(kind) ? ` · ${trip.dur}분 걸림` + (avg != null ? ` (평균 ${avg}분)` : '') : '')
}

async function sendRouteAlert (store, dir, timeoutS = 12, origin = null, plan = null) {
  const settings = store.loadSettings()
  // 경로와 날씨를 동시에 (날씨는 캐시가 있으면 네트워크 없이)
  const [res, weather] = await Promise.all([
    F.evaluate({ store, settings, dir, detail: 'main', timeoutS, origin }),
    weatherLine(store, settings, dir, Math.min(5, timeoutS))
  ])
  const msg = R.buildMessage({
    weather,
    dir,
    nowMs: res.fetchedAt,
    error: res.ok ? null : res.error,
    main: res.list[0] || null,
    others: res.list.slice(1),
    mineMissing: res.mineMissing,
    fromHere: res.fromHere,
    hereNote: res.hereNote,
    personal: res.ok ? null : personalLine(store, dir, plan)
  })
  await notify(dir, msg.title, msg.body)
  return msg
}

async function notify (dir, title, body) {
  const id = 'mydaily.route.' + dir
  const n = new Notification()
  n.identifier = id
  n.threadIdentifier = id
  n.title = title
  n.body = body
  const base = URLScheme.forRunningScript()
  n.openURL = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + dir
  await n.schedule()
}

async function widgetView (store, fixedDir, family) {
  const settings = store.loadSettings()
  // 오늘 근무 상태 + (출퇴근 시간대면) 지금 위치 → 방향·지금 위치에서 계산할지
  const sit = await F.situation({ store, settings, dir: fixedDir, timeoutS: 4 }).catch(() => null)
  observeWhere(store, settings, sit)
  const dir = (sit && sit.dir) || fixedDir || R.dirOf(Date.now())
  const origin = sit ? sit.origin : null
  const v = { dir, message: null, mine: null, fetchedAt: Date.now(), weather: null, landingURL: null, kakaoURL: null, tap: settings.widgetTap, widgetBg: settings.widgetBg, fromHere: false, hereNote: null, dayLabel: sit ? sit.plan.label : null, plan: sit ? sit.plan : null }
  // 카카오맵 앱 길찾기 주소 (공식 URL Scheme). 웹 주소(landingURL)는 위젯에서 열리지 않을 때가 있어 앱 주소를 우선
  const ends = F.endsFor(settings, dir)
  v.kakaoURL = kakaoRouteURL(ends.from, ends.to)
  // 날씨는 큰 위젯(세로로 긴 위젯 포함)에만
  const weather = family === 'large' || /^extraLarge/.test(family || '')
    ? F.loadWeather({ store, settings, timeoutS: 5 }).then(async w => w.ok ? { ...w, brief: W.brief(w.pt, Date.now(), await offDayFn(store)) } : w).catch(() => null)
    : Promise.resolve(null)
  if (!settings.routes[dir]) {
    v.message = '앱에서 ' + R.DIR_LABEL[dir] + ' 내 경로를 지정해 주세요'
    v.weather = await weather
    return v
  }
  const [res, w] = await Promise.all([F.evaluate({ store, settings, dir, detail: 'main', timeoutS: 6, origin }), weather])
  v.weather = w
  v.fetchedAt = res.fetchedAt
  v.landingURL = res.landingURL || null
  v.fromHere = !!res.fromHere
  v.hereNote = res.hereNote || null
  // 지금 위치에서 계산했으면 카카오맵도 지금 위치에서 (주소는 이번 실행에서만 만들고 저장 안 함)
  if (res.fromHere && origin) v.kakaoURL = kakaoRouteURL(origin, ends.to)
  if (!res.ok) v.message = '조회 불가 (' + res.error + ')'
  else if (res.mineMissing) v.message = '이번 조회에서 내 경로를 못 찾았어요. 눌러서 앱에서 확인해 주세요'
  else v.mine = res.list[0]
  return v
}

/**
 * 단축어 "Run Script" 로 실행됐는지. 단축어 동작은 Scriptable 앱 안에서 실행되므로 config.runsInApp 이
 * true 가 된다(공식 문서: "Shortcut actions run in the Scriptable app process"). 그래서 Parameter 로 구분한다.
 */
function fromShortcut () {
  return shortcutText() !== ''
}

/**
 * 단축어 입력을 글자로. 새 "Run Script" 동작의 Text 입력은 목록(["출근 force"])으로 올 수 있고,
 * 예전 동작은 글자로 온다. 사전이면 값들을 쓴다.
 */
function shortcutText () {
  const flat = v => v == null ? [] : Array.isArray(v) ? v.flatMap(flat) : typeof v === 'object' ? Object.values(v).flatMap(flat) : [String(v)]
  return flat(args.shortcutParameter).join(' ').trim()
}

function inputText () {
  const q = args.queryParameters || {}
  return [q.dir, q.force, q.mode, shortcutText(), config.runsInWidget ? args.widgetParameter : ''].filter(Boolean).join(' ')
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)
  const input = R.parseInput(inputText())
  let dir = input.dir || R.dirOf(Date.now())

  if (config.runsInWidget) {
    try {
      const v = await widgetView(store, input.dir, config.widgetFamily)
      dir = v.dir
      // 위젯의 새로고침 아이콘(setAction id 'refresh')으로 다시 그려졌는지 → 아래 줄에 "새로 고침함"
      await probeAgendaInWidget(store)
      v.manual = !!(args.widgetAction && args.widgetAction.id === 'refresh')
      v.refreshMin = v.plan ? D.refreshMinutes(seoulMinutesOfDay(new Date()), v.plan) : 60
      Script.setWidget(buildWidget(v, config.widgetFamily))
    } catch (e) {
      Script.setWidget(buildWidget({ dir, message: '화면을 그리지 못했어요. 눌러서 앱에서 열어 주세요', mine: null, fetchedAt: Date.now() }, config.widgetFamily))
      throw e
    }
    return
  }

  const env = { ctx, store, settings: () => store.loadSettings(), saveSettings: s => store.saveSettings(s) }

  // 지도 앱 → 공유 → Run Script(My Daily) 로 받은 장소 링크 → 집·회사로 저장
  const shared = [...(args.urls || []), ...(args.plainTexts || [])].join(' ').trim()
  if (shared && /https?:\/\/|\d+\.\d+\s*,\s*\d+\.\d+/.test(shared) && !config.runsInApp && !fromShortcut()) {
    const i = await K.choose('My Daily 장소로 저장', ['집으로 저장', '회사로 저장'], shared.slice(0, 120))
    if (i >= 0 && await savePlaceFromText(env, i === 0 ? 'home' : 'work', shared)) await K.notice('저장했어요')
    return
  }

  if (config.runsInApp && !fromShortcut()) {
    // 공휴일 목록은 앱에서만 갱신 (단축어 실행은 가볍게)
    F.loadHolidays({ store, now: new Date(), allowFetch: true }).catch(() => null)
    const locMemo = {}
    await runApp({
      ...env,
      // 오늘 근무 상태 + (출퇴근 시간대면) 지금 위치 (위치는 1분 동안만 메모리에서 다시 씀)
      situation: async (d, allowLocation = true) => {
        const settings = store.loadSettings()
        const sit = await F.situation({ store, settings, dir: d, allowLocation, memo: locMemo })
        observeWhere(store, settings, sit)
        return sit
      },
      log: () => loadLog(store),
      agenda: () => readAgenda(),
      plans: () => loadPlans(store),
      savePlans: p => store.savePlans(p),
      agendaWidget: () => (store.loadApis() || {}).agendaWidget || null,
      saveLog: l => store.saveCommute(l),
      clearLog: () => store.removeCommute(),
      weather: async () => {
        const settings = store.loadSettings()
        let point = null
        if (!F.weatherPoint(settings)) {
          const loc = await F.currentLocation().catch(() => null)
          if (loc) point = { lat: loc.lat, lon: loc.lon, name: '지금 위치' }
        }
        const w = await F.loadWeather({ store, settings, point })
        return w.ok ? { ...w, brief: W.brief(w.pt, Date.now(), await offDayFn(store)) } : w
      },
      sendNow: d => sendRouteAlert(store, d),
      usage: () => Q.usageText(store.loadQuota(), seoulDateKey(new Date()))
    }, input.dir, (args.queryParameters || {}).section)
    return
  }

  // 단축어·자동화·Siri — 화면(알림창 등)을 절대 띄우지 않고, 짧게 끝내고, 오류도 알림으로
  try {
    // 위치 자동화의 출퇴근 사건 ("집 출발" 등) → 기록만 하고 끝 (알림 없음)
    const ev = C.parseEvent(shortcutText())
    if (ev) {
      Script.setShortcutOutput(await recordShortcutEvent(store, ev, input.force))
      return
    }
    // 오늘 근무 상태(쉬는 날·재택·연차·반차·야근) + 출퇴근 시간대면 지금 위치 (공휴일은 받아 둔 목록, 네트워크 없이)
    const settings = store.loadSettings()
    const sit = await F.situation({ store, settings, dir: input.dir, timeoutS: 4 })
    observeWhere(store, settings, sit)
    dir = sit.dir
    if (!input.force) {
      const why = D.shortcutSkip(sit.nowMin, sit.plan, input.dir)
      if (why) {
        const out = sit.plan.commute
          ? (sit.plan.label ? `오늘은 ${ira(why)} 이 시간 ${R.DIR_LABEL[dir]} 알림은 건너뛰었어요` : `${ira(why)} 알림을 건너뛰었어요 (근무시간은 앱 설정에서)`)
          : sit.offReason && why === sit.offReason ? `오늘은 쉬는 날(${why})이라 알림을 보내지 않았어요` : `오늘은 ${ira(why)} 알림을 보내지 않았어요`
        Script.setShortcutOutput(out)
        return
      }
    }
    const msg = await sendRouteAlert(store, dir, SHORTCUT_TIMEOUT_S, sit.origin, sit.plan)
    Script.setShortcutOutput(msg.title + '\n' + msg.body)
  } catch (e) {
    const m = 'My Daily 실행 오류 (' + Sec.safeMessage(e).replace(/^Error:\s*/, '') + ')'
    try { await notify(dir, R.DIR_LABEL[dir] + ' 경로', m) } catch (e2) { /* 알림도 실패 */ }
    Script.setShortcutOutput(m)
  }
}

module.exports = { run, sendRouteAlert, widgetView }
