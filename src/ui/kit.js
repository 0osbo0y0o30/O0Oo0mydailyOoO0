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
