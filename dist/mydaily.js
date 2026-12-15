// My Daily 0.0.1 — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 `node tools/build.js` 를 실행하세요.
'use strict'
const __defs = {
  "main": function (module, exports, require) {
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

module.exports = {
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
  "ui/widget": function (module, exports, require) {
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
