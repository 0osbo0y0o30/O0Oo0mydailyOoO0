// Phase 0 "Hello My Daily" 위젯 (Scriptable 전역 사용: ListWidget, Color, Font, SFSymbol)
//
// 목적: 설치·업데이트·갱신·버튼 동작을 아이폰에서 눈으로 확인하는 것.
// Phase 1에서 실제 정보 화면으로 교체된다.

const { formatKoreanDate, formatTime, formatAgo } = require('../time')
const { updateStatusText } = require('../status')

const COLORS = {
  bg: () => Color.dynamic(new Color('#ffffff'), new Color('#1c1c1e')),
  text: () => Color.dynamic(new Color('#1c1c1e'), new Color('#ffffff')),
  sub: () => Color.dynamic(new Color('#6e6e73'), new Color('#aeaeb2')),
  accent: () => Color.dynamic(new Color('#0a84ff'), new Color('#409cff')),
  warn: () => Color.dynamic(new Color('#c93400'), new Color('#ff9f0a'))
}

function addSymbol (stack, name, size, color) {
  const sym = SFSymbol.named(name)
  if (!sym) return null
  sym.applyFont(Font.systemFont(size))
  const img = stack.addImage(sym.image)
  img.imageSize = new Size(size, size)
  img.tintColor = color
  return img
}

function addLine (stack, label, value, valueColor) {
  const row = stack.addStack()
  row.centerAlignContent()
  const l = row.addText(label)
  l.font = Font.systemFont(12)
  l.textColor = COLORS.sub()
  row.addSpacer()
  const v = row.addText(value)
  v.font = Font.mediumSystemFont(12)
  v.textColor = valueColor || COLORS.text()
  v.lineLimit = 1
  return row
}

/**
 * @param {object} p
 * @param {Date} p.now
 * @param {object} p.ctx 로더가 넘겨준 정보
 * @param {number} p.tapCount 위젯 버튼 테스트 횟수
 * @param {string|null} p.family config.widgetFamily
 */
function buildHelloWidget ({ now, ctx, tapCount, family }) {
  const w = new ListWidget()
  w.backgroundColor = COLORS.bg()
  w.setPadding(14, 16, 14, 16)
  // 위젯 전체 탭 → 앱 화면 열기 (로더 스크립트 실행)
  w.url = URLScheme.forRunningScript()
  // 갱신 시각은 iOS가 결정한다. 이 값은 "이보다 이르게는 갱신하지 말라"는 하한일 뿐이다.
  w.refreshAfterDate = new Date(now.getTime() + 15 * 60 * 1000)

  const header = w.addStack()
  header.centerAlignContent()
  addSymbol(header, 'sun.max', 16, COLORS.accent())
  header.addSpacer(6)
  const title = header.addText('My Daily')
  title.font = Font.semiboldSystemFont(15)
  title.textColor = COLORS.text()
  header.addSpacer()
  const time = header.addText(formatTime(now))
  time.font = Font.mediumSystemFont(13)
  time.textColor = COLORS.sub()

  w.addSpacer(10)
  const date = w.addText(formatKoreanDate(now))
  date.font = Font.boldSystemFont(family === 'small' ? 20 : 26)
  date.textColor = COLORS.text()
  date.minimumScaleFactor = 0.7

  const hello = w.addText('설치가 완료되었어요')
  hello.font = Font.systemFont(13)
  hello.textColor = COLORS.sub()

  if (family === 'small') {
    w.addSpacer()
    const v = w.addText(`v${ctx.code.version}`)
    v.font = Font.systemFont(11)
    v.textColor = COLORS.sub()
    return w
  }

  w.addSpacer(12)
  const info = w.addStack()
  info.layoutVertically()
  info.spacing = 4

  const st = updateStatusText(ctx.update, ctx.code)
  addLine(info, '코드 버전', `${ctx.code.version} (${String(ctx.code.hash).slice(0, 7)})`)
  addLine(info, '업데이트', st.text, st.level === 'warn' ? COLORS.warn() : undefined)
  addLine(info, '불러오기 방식', ctx.loadMethod === 'importModule' ? 'importModule' : '직접 실행(대체)')
  if (ctx.usedFallback) addLine(info, '주의', '이전 버전으로 실행 중', COLORS.warn())
  addLine(info, '위젯 그린 시각', `${formatTime(now)}`)
  if (ctx.update && ctx.update.lastCheckAt) {
    addLine(info, '업데이트 확인', formatAgo(new Date(ctx.update.lastCheckAt), now))
  }

  w.addSpacer()

  // iOS 17+ 위젯 버튼 동작 확인용. 지원하지 않는 Scriptable 버전이면 안내만 표시.
  const bottom = w.addStack()
  bottom.centerAlignContent()
  if (typeof w.addButton === 'function' && family !== 'small') {
    const count = bottom.addText(`버튼 테스트 ${tapCount}회`)
    count.font = Font.systemFont(12)
    count.textColor = COLORS.sub()
    bottom.addSpacer()
    // addButton 은 위젯(ListWidget)에만 있으므로 위젯 맨 아래에 붙인다
    w.addButton('눌러서 테스트', { id: 'hello-tap' })
  } else {
    const t = bottom.addText('이 Scriptable 버전은 위젯 버튼 미지원')
    t.font = Font.systemFont(11)
    t.textColor = COLORS.sub()
  }

  return w
}

function buildErrorWidget (message) {
  const w = new ListWidget()
  w.backgroundColor = COLORS.bg()
  const t = w.addText('My Daily')
  t.font = Font.semiboldSystemFont(15)
  t.textColor = COLORS.text()
  w.addSpacer(6)
  const m = w.addText(message)
  m.font = Font.systemFont(13)
  m.textColor = COLORS.warn()
  return w
}

module.exports = { buildHelloWidget, buildErrorWidget }
