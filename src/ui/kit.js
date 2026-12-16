// 앱 화면 공통 도구 (Scriptable 전역 사용: UITable, UITableRow, UITableCell, Alert, Color, Font)

const PALETTE = {
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  // 다크 모드: 기본 줄(검정)과 경로 덩어리·구획 제목 띠가 확실히 다르게. 띠는 보라 기운으로 색 자체를 바꾼다
  card: ['#F2F2F7', '#26262B'],
  band: ['#E4E3F7', '#2F2D66'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF']
}

function color (name) {
  if (typeof name === 'string' && name[0] === '#') return new Color(name)
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

/** 제목 줄 */
function header (table, title, subtitle) {
  const r = new UITableRow()
  r.isHeader = true
  r.height = subtitle ? 62 : 46
  r.backgroundColor = color('band')
  const c = r.addText(title, subtitle || null)
  c.titleFont = Font.boldSystemFont(20)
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

function fontOf (size, weight) {
  return weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
}

/**
 * 여러 칸 한 줄. cells: [{ text, sub, size, weight, tone, w(비율), right }]
 * tone 은 팔레트 이름 또는 '#RRGGBB'
 */
function cells (table, list, opts = {}) {
  const r = new UITableRow()
  r.height = opts.height || 44
  for (const c of list) {
    const cell = r.addText(String(c.text == null ? '–' : c.text), c.sub || null)
    if (c.w) cell.widthWeight = c.w
    if (c.right) cell.rightAligned()
    cell.titleFont = fontOf(c.size || 15, c.weight)
    cell.titleColor = color(c.tone || 'ink')
    if (c.sub) { cell.subtitleFont = fontOf(c.subSize || 12, c.subWeight); cell.subtitleColor = color(c.subTone || 'sub') }
  }
  if (opts.bg) r.backgroundColor = color(opts.bg)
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

function space (table, h = 20) {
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

/** 비밀 글자 입력 (가려진 칸). 취소하면 null */
async function askSecret (title, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addSecureTextField('키', '')
  a.addAction('저장')
  a.addCancelAction('취소')
  if ((await a.presentAlert()) === -1) return null
  return a.textFieldValue(0)
}

module.exports = { askSecret, cells, header, kv, line, action, space, confirm, notice, choose, ask, color }
