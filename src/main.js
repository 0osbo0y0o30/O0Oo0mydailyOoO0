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
//   단축어(자동화)  → 출근·퇴근 경로를 실시간으로 계산해 아이폰 알림 1개
//                    입력: "출근" / "퇴근" (없으면 14시 전 출근, 후 퇴근), "force" 면 주말·공휴일에도
//   위젯           → 그 방향의 "내 경로" 하나 (위젯 Parameter 에 "출근"/"퇴근" 고정 가능)
//   공유 시트       → 지도 앱 장소 링크를 집·회사로 저장
//   앱             → 경로 비교(내 경로·추천·최단), 내 경로 지정, 설정

const { createStore } = require('./store')
const { runApp, savePlaceFromText } = require('./ui/app')
const { buildWidget } = require('./ui/widget')
const K = require('./ui/kit')
const F = require('./fetch')
const R = require('./route')
const Q = require('./transit/quota')
const { skipReasonOf } = require('./holidays')
const { seoulDateKey } = require('./time')

/** 경로 조회 → 알림. 방향마다 같은 identifier 라 새 알림이 이전 알림을 바꿔 쓴다 */
async function sendRouteAlert (store, dir) {
  const settings = store.loadSettings()
  const res = await F.evaluate({ store, settings, dir, detail: 'main' })
  const msg = R.buildMessage({
    dir,
    nowMs: res.fetchedAt,
    error: res.ok ? null : res.error,
    main: res.list[0] || null,
    others: res.list.slice(1),
    mineMissing: res.mineMissing
  })
  const id = 'mydaily.route.' + dir
  const n = new Notification()
  n.identifier = id
  n.threadIdentifier = id
  n.title = msg.title
  n.body = msg.body
  const base = URLScheme.forRunningScript()
  n.openURL = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + dir
  await n.schedule()
  return msg
}

async function widgetView (store, dir) {
  const settings = store.loadSettings()
  const v = { dir, message: null, mine: null, fetchedAt: Date.now() }
  if (!settings.routes[dir]) { v.message = '앱에서 ' + R.DIR_LABEL[dir] + ' 내 경로를 지정해 주세요'; return v }
  const res = await F.evaluate({ store, settings, dir, detail: 'main', timeoutS: 6 })
  v.fetchedAt = res.fetchedAt
  if (!res.ok) v.message = '조회 불가 (' + res.error + ')'
  else if (res.mineMissing) v.message = '이번 조회에서 내 경로를 못 찾았어요. 눌러서 앱에서 확인해 주세요'
  else v.mine = res.list[0]
  return v
}

function inputText () {
  const q = args.queryParameters || {}
  const sp = args.shortcutParameter
  return [q.dir, q.force, q.mode, typeof sp === 'string' ? sp : '', config.runsInWidget ? args.widgetParameter : ''].filter(Boolean).join(' ')
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)
  const input = R.parseInput(inputText())
  const dir = input.dir || R.dirOf(Date.now())

  if (config.runsInWidget) {
    try {
      Script.setWidget(buildWidget(await widgetView(store, dir), config.widgetFamily))
    } catch (e) {
      Script.setWidget(buildWidget({ dir, message: '화면을 그리지 못했어요. 눌러서 앱에서 열어 주세요', mine: null, fetchedAt: Date.now() }, config.widgetFamily))
      throw e
    }
    return
  }

  const env = { ctx, store, settings: () => store.loadSettings(), saveSettings: s => store.saveSettings(s) }

  // 지도 앱 → 공유 → Run Script(My Daily) 로 받은 장소 링크 → 집·회사로 저장
  const shared = [...(args.urls || []), ...(args.plainTexts || [])].join(' ').trim()
  if (shared && /https?:\/\/|\d+\.\d+\s*,\s*\d+\.\d+/.test(shared) && !config.runsInApp) {
    const i = await K.choose('My Daily 장소로 저장', ['집으로 저장', '회사로 저장'], shared.slice(0, 120))
    if (i >= 0 && await savePlaceFromText(env, i === 0 ? 'home' : 'work', shared)) await K.notice('저장했어요')
    return
  }

  if (config.runsInApp) {
    await runApp({
      ...env,
      sendNow: d => sendRouteAlert(store, d),
      usage: () => Q.usageText(store.loadQuota(), seoulDateKey(new Date()))
    }, input.dir)
    return
  }

  // 단축어·자동화·Siri
  const now = new Date()
  if (store.loadSettings().skipHolidays && !input.force) {
    const extra = await F.loadHolidays({ store, now, allowFetch: true }).catch(() => null)
    const why = skipReasonOf(seoulDateKey(now), extra)
    if (why) {
      Script.setShortcutOutput(`오늘은 쉬는 날(${why})이라 알림을 보내지 않았어요`)
      return
    }
  }
  const msg = await sendRouteAlert(store, dir)
  Script.setShortcutOutput(msg.title + '\n' + msg.body)
}

module.exports = { run, sendRouteAlert, widgetView }
