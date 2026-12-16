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
//   단축어(자동화)  → 집 앞 버스 도착을 조회해 아이폰 알림 1개 (주말·공휴일은 건너뜀, 입력 "force" 면 항상)
//   앱             → 설정 화면 (정류장·키·지금 알림 보내기)
//   위젯           → 더 이상 쓰지 않음 안내

const { createStore } = require('./store')
const { runApp } = require('./ui/app')
const F = require('./fetch')
const A = require('./busAlert')
const Q = require('./transit/quota')
const { seoulDateKey } = require('./time')

const NOTI_ID = 'mydaily.bus'

function forced () {
  const q = args.queryParameters || {}
  const sp = args.shortcutParameter
  const v = String(q.force || q.mode || (typeof sp === 'string' ? sp : '') || '').trim().toLowerCase()
  return ['force', 'now', '1', 'true', '지금'].includes(v)
}

/** 조회 → 알림. 같은 identifier 라 새 알림이 이전 알림을 바꿔 쓴다 */
async function sendBusAlert (store) {
  const settings = store.loadSettings()
  const results = await F.loadAllStops(store, settings.stops)
  const msg = A.buildMessage({ nowMs: Date.now(), results })
  const n = new Notification()
  n.identifier = NOTI_ID
  n.threadIdentifier = NOTI_ID
  n.title = msg.title
  n.body = msg.body
  n.openURL = URLScheme.forRunningScript()
  await n.schedule()
  return msg
}

function retiredWidget () {
  const w = new ListWidget()
  const t = w.addText('My Daily')
  t.font = Font.boldSystemFont(15)
  w.addSpacer(6)
  const b = w.addText('이제 위젯 대신 출근 시간 알림으로 버스를 알려 드려요. 길게 눌러 위젯을 제거해 주세요.')
  b.font = Font.systemFont(12)
  b.textColor = Color.gray()
  w.url = URLScheme.forRunningScript()
  return w
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)

  if (config.runsInWidget) {
    Script.setWidget(retiredWidget())
    return
  }

  if (config.runsInApp) {
    await runApp({
      ctx,
      store,
      settings: () => store.loadSettings(),
      saveSettings: s => store.saveSettings(s),
      sendNow: () => sendBusAlert(store),
      usage: () => Q.usageText(store.loadQuota(), seoulDateKey(new Date()))
    })
    return
  }

  // 단축어·자동화·Siri
  const now = new Date()
  const settings = store.loadSettings()
  if (settings.skipHolidays && !forced()) {
    const extra = await F.loadHolidays({ store, now, allowFetch: true }).catch(() => null)
    const why = A.skipReason(seoulDateKey(now), extra)
    if (why) {
      Script.setShortcutOutput(`오늘은 쉬는 날(${why})이라 버스 알림을 보내지 않았어요`)
      return
    }
  }
  const msg = await sendBusAlert(store)
  Script.setShortcutOutput(msg.title + '\n' + msg.body)
}

module.exports = { run, sendBusAlert }
