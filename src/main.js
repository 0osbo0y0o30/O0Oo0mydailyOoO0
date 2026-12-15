// My Daily 진입점. 로더가 run(ctx)를 호출한다.
//
// ctx (로더가 만들어 넘김):
//   loader:  { version, repo, branch }
//   code:    { version, hash }            지금 실행 중인 코드
//   update:  { latest, lastCheckAt, lastCheckError }
//   loadMethod: 'importModule' | 'function'
//   usedFallback: boolean                 새 버전이 실패해 이전 버전으로 실행 중인지
//   storageDir: string                    FileManager.local() 안의 My Daily 전용 폴더
//
// 실행 위치에 따라 분기한다: 위젯 / 위젯 버튼 동작 / 앱 화면

const { buildHelloWidget, buildErrorWidget } = require('./ui/widget')
const { updateStatusText } = require('./status')
const { formatKoreanDate, formatTime } = require('./time')

const PHASE0_FILE = 'phase0.json'

function loadPhase0 (fm, dir) {
  const p = fm.joinPath(dir, PHASE0_FILE)
  try {
    if (fm.fileExists(p)) return JSON.parse(fm.readString(p))
  } catch (e) { /* 손상되면 새로 시작 */ }
  return { tapCount: 0 }
}

function savePhase0 (fm, dir, data) {
  if (!fm.fileExists(dir)) fm.createDirectory(dir, true)
  fm.writeString(fm.joinPath(dir, PHASE0_FILE), JSON.stringify(data))
}

async function handleWidgetAction (fm, ctx, action) {
  if (action && action.id === 'hello-tap') {
    const data = loadPhase0(fm, ctx.storageDir)
    data.tapCount = (data.tapCount || 0) + 1
    data.lastTapAt = Date.now()
    savePhase0(fm, ctx.storageDir, data)
  }
}

function renderWidget (fm, ctx, family) {
  const data = loadPhase0(fm, ctx.storageDir)
  return buildHelloWidget({ now: new Date(), ctx, tapCount: data.tapCount || 0, family })
}

function infoMessage (ctx) {
  const st = updateStatusText(ctx.update, ctx.code)
  const lines = [
    `코드 버전: ${ctx.code.version} (${String(ctx.code.hash).slice(0, 7)})`,
    `업데이트: ${st.text}`,
    `로더 버전: ${ctx.loader.version}`,
    `불러오기 방식: ${ctx.loadMethod}`,
    `저장소: ${ctx.loader.repo} (${ctx.loader.branch})`
  ]
  if (ctx.update && ctx.update.lastCheckAt) {
    lines.push(`마지막 확인: ${formatKoreanDate(new Date(ctx.update.lastCheckAt))} ${formatTime(new Date(ctx.update.lastCheckAt))}`)
  }
  if (ctx.update && ctx.update.lastCheckError) lines.push(`확인 오류: ${ctx.update.lastCheckError}`)
  if (ctx.usedFallback) lines.push('주의: 새 버전 실행에 실패해 이전 버전으로 실행했습니다.')
  return lines.join('\n')
}

async function runApp (fm, ctx) {
  // 앱 화면. Phase 1부터 홈/날씨/교통/근무/생활 + 설정 메뉴로 확장된다.
  for (;;) {
    const menu = new Alert()
    menu.title = 'My Daily'
    menu.message = `${formatKoreanDate(new Date())} · Phase 0 설치 확인`
    menu.addAction('위젯 미리보기 (큰 크기)')
    menu.addAction('위젯 미리보기 (중간 크기)')
    menu.addAction('설치 정보 보기')
    menu.addCancelAction('닫기')
    const choice = await menu.presentSheet()
    if (choice === -1) return
    if (choice === 0) await renderWidget(fm, ctx, 'large').presentLarge()
    if (choice === 1) await renderWidget(fm, ctx, 'medium').presentMedium()
    if (choice === 2) {
      const a = new Alert()
      a.title = '설치 정보'
      a.message = infoMessage(ctx)
      a.addAction('확인')
      await a.presentAlert()
    }
  }
}

async function run (ctx) {
  const fm = FileManager.local()
  if (config.runsInWidget) {
    try {
      if (args.widgetAction) await handleWidgetAction(fm, ctx, args.widgetAction)
      Script.setWidget(renderWidget(fm, ctx, config.widgetFamily))
    } catch (e) {
      Script.setWidget(buildErrorWidget('화면을 그리지 못했어요. 앱에서 열어 주세요.'))
      throw e
    }
    return
  }
  if (config.runsInApp) {
    await runApp(fm, ctx)
    return
  }
  // 단축어·Siri 등: Phase 3에서 출퇴근 이벤트 기록으로 확장
  Script.setShortcutOutput('My Daily ' + ctx.code.version)
}

module.exports = { run }
