// 홈 화면 위젯 (Scriptable 전역 사용: ListWidget, Color, Font, SFSymbol, Size, URLScheme)
// 화면 데이터는 briefing.js 가 만들고, 여기서는 그리기만 한다.
//
// 규칙: 색만으로 상태를 구분하지 않는다(항상 글자·아이콘 병기), 이모지 없음, 카드 중첩 없음.

const PALETTE = {
  bg: ['#FFFFFF', '#1C1C1E'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  line: ['#E5E5EA', '#38383A'],
  accent: ['#4B49C9', '#8E8CFF'],
  warm: ['#B84F00', '#FF9F0A'],
  cold: ['#0062CC', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961']
}
const TONE_SYMBOL = { warm: 'arrow.up', cold: 'arrow.down', same: 'equal' }
const { timesText } = require('../transit/plan')

function color (name) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

function tabUrl (tab) {
  const base = URLScheme.forRunningScript()
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'tab=' + tab
}

function text (stack, s, size, weight, colorName, opts = {}) {
  const t = stack.addText(String(s))
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : weight === 'medium' ? Font.mediumSystemFont(size) : Font.systemFont(size)
  t.textColor = color(colorName || 'ink')
  t.lineLimit = opts.lines || 1
  if (opts.scale) t.minimumScaleFactor = opts.scale
  return t
}

function symbol (stack, name, size, colorName) {
  const sym = SFSymbol.named(name) || SFSymbol.named('circle')
  sym.applyFont(Font.systemFont(size))
  const img = stack.addImage(sym.image)
  img.imageSize = new Size(size, size)
  img.tintColor = color(colorName || 'ink')
  return img
}

function hstack (parent, spacing) {
  const s = parent.addStack()
  s.layoutHorizontally()
  s.centerAlignContent()
  if (spacing != null) s.spacing = spacing
  return s
}

function vstack (parent, spacing) {
  const s = parent.addStack()
  s.layoutVertically()
  if (spacing != null) s.spacing = spacing
  return s
}

function divider (w) {
  const s = w.addStack()
  s.size = new Size(0, 1)
  s.backgroundColor = color('line')
}

/** 남은 시간(카운트다운) 또는 값 */
function value (stack, line, size) {
  const c = line.tone || 'ink'
  if (line.symbol) symbol(stack, line.symbol, size - 2, c)
  if (line.timer && line.timer > Date.now()) {
    const d = stack.addDate(new Date(line.timer))
    d.applyTimerStyle()
    d.font = Font.semiboldMonospacedSystemFont ? Font.semiboldMonospacedSystemFont(size) : Font.semiboldSystemFont(size)
    d.textColor = color(c)
    d.rightAlignText()
    d.lineLimit = 1
    return
  }
  text(stack, line.value, size, 'semibold', c, { scale: 0.7 })
}

function focusRow (parent, line, size) {
  const row = hstack(parent, 6)
  const left = vstack(row, 0)
  text(left, line.label, size - 2, 'regular', 'sub', { scale: 0.8 })
  if (line.note) text(left, line.note, 11, 'regular', 'sub', { scale: 0.8 })
  row.addSpacer()
  value(row, line, size)
  return row
}

function progressBar (parent, pct) {
  if (typeof parent.addProgress !== 'function') return
  parent.addProgress(Math.max(0, Math.min(100, pct)), { style: 'linear', progressColor: color('accent'), trackColor: color('line'), thickness: 6 })
}

function header (w, b, compact) {
  const h = hstack(w, 4)
  text(h, b.dateText, compact ? 14 : 15, 'semibold', 'ink')
  if (!compact && b.placeName) text(h, '· ' + b.placeName, 13, 'regular', 'sub', { scale: 0.7 })
  h.addSpacer()
  text(h, b.modeName, 13, 'semibold', 'accent', { scale: 0.7 })
}

function hero (w, b, size) {
  const wx = b.weather
  const row = hstack(w, 10)
  row.url = tabUrl('weather')
  if (!wx) {
    symbol(row, 'cloud', 22, 'sub')
    const col = vstack(row, 2)
    text(col, '날씨 조회 불가', 15, 'semibold', 'ink')
    text(col, b.weatherError || '앱에서 위치를 설정해 주세요', 12, 'regular', 'sub', { lines: 2, scale: 0.8 })
    return
  }
  symbol(row, wx.sky.symbol, size === 'large' ? 26 : 22, 'ink')
  text(row, wx.temp != null ? Math.round(wx.temp) + '°' : '–', size === 'large' ? 34 : 28, 'bold', 'ink')
  const col = vstack(row, 3)
  const hl = hstack(col, 3)
  symbol(hl, TONE_SYMBOL[wx.headline.tone] || 'equal', 12, wx.headline.tone)
  text(hl, wx.headline.text, size === 'large' ? 14 : 13, 'semibold', wx.headline.tone, { lines: 2, scale: 0.75 })
  const detail = []
  if (wx.hi != null) detail.push('최고 ' + Math.round(wx.hi) + '°')
  if (wx.lo != null) detail.push('최저 ' + Math.round(wx.lo) + '°')
  if (wx.feel != null) detail.push('체감 ' + Math.round(wx.feel) + '°')
  text(col, detail.join(' · '), 12, 'regular', 'sub', { scale: 0.8 })
  row.addSpacer()
}

function weatherLines (w, b) {
  const wx = b.weather
  if (!wx) return
  const box = vstack(w, 4)
  box.url = tabUrl('weather')
  const u = hstack(box, 5)
  const umbTone = wx.umbrella.level >= 2 ? 'cold' : 'same'
  symbol(u, wx.umbrella.symbol, 13, umbTone)
  const umbText = wx.umbrella.level >= 1 && wx.rain ? `${wx.umbrella.label} · ${wx.rain.text}` : wx.umbrella.label
  text(u, (wx.tomorrowFocus ? '내일 ' : '') + umbText, 13, 'semibold', umbTone, { scale: 0.7 })
  u.addSpacer()
  if (wx.air && wx.air.level >= 0) text(u, '미세 ' + wx.air.label, 12, 'regular', wx.air.level >= 2 ? wx.air.tone : 'sub')
  if (wx.outfit) {
    const o = hstack(box, 5)
    symbol(o, 'tshirt', 13, 'sub')
    text(o, wx.outfit.lines[0], 13, 'regular', 'ink', { scale: 0.7 })
  }
}

function alertLines (w, b, max) {
  // 우산 줄에 이미 보이는 우산 알림은 위젯에서 생략 (앱에서는 모두 표시)
  const list = b.alerts.filter(a => !(b.weather && a.symbol === 'umbrella.fill')).slice(0, max)
  if (!list.length) return
  const box = vstack(w, 3)
  for (const a of list) {
    const r = hstack(box, 5)
    symbol(r, a.symbol, 13, a.tone)
    text(r, a.text, 13, 'semibold', a.tone, { scale: 0.7 })
    r.addSpacer(4)
    text(r, a.source, 11, 'regular', 'sub', { scale: 0.7 })
  }
}

/** 교통 줄: 경로 요약(카카오) + 정류장·역 실시간 도착. 그린 줄 수를 돌려준다 */
function transitRows (w, b, maxRows, withRoute) {
  const trip = b.trip
  if (!trip) return 0
  const rows = []
  for (const s of trip.stops) {
    if (s.error && !s.rows.length) rows.push({ s, err: s.error })
    for (const r of s.rows) rows.push({ s, r })
  }
  if (!rows.length && !(withRoute && trip.route)) return 0
  const box = vstack(w, 3)
  box.url = tabUrl('transit')
  let n = 0
  if (withRoute && trip.route) {
    const h = hstack(box, 5)
    symbol(h, 'point.topleft.down.curvedto.point.bottomright.up', 13, 'sub')
    text(h, trip.route.summary, 13, 'semibold', 'ink', { scale: 0.7 })
    h.addSpacer()
    text(h, '경로 ' + trip.route.totalMin + '분', 12, 'regular', 'sub', { scale: 0.8 })
    n++
  }
  for (const it of rows.slice(0, maxRows)) {
    const h = hstack(box, 5)
    symbol(h, it.s.kind === 'subway' ? 'tram.fill' : 'bus', 13, 'sub')
    if (it.err) {
      text(h, it.s.name, 13, 'semibold', 'ink', { scale: 0.7 })
      h.addSpacer()
      text(h, '조회 불가', 12, 'regular', 'sub')
    } else {
      text(h, it.r.route, 13, 'semibold', 'ink', { scale: 0.7 })
      if (it.r.dest) text(h, it.r.dest, 11, 'regular', 'sub', { scale: 0.7 })
      h.addSpacer()
      const t = timesText(it.r)
      text(h, t, 13, 'semibold', it.r.times.length ? 'ok' : 'sub', { scale: 0.7 })
    }
    n++
  }
  return n
}

function bottomBar (w, b, family) {
  const row = hstack(w, 8)
  const canButton = typeof row.addButton === 'function'
  if (b.next && canButton) row.addButton(b.next.label + ' 기록', { id: 'ev:' + b.next.type })
  if (b.route) {
    const r = hstack(row, 4)
    r.url = b.route.url
    symbol(r, b.route.kind === 'shortcut' ? 'arrow.triangle.turn.up.right.circle' : 'map', 14, 'accent')
    text(r, b.route.label, 13, 'semibold', 'accent')
  }
  row.addSpacer()
  if (family === 'large' && typeof row.addRefreshButton === 'function') row.addRefreshButton('새로고침')
}

function footer (w, b) {
  const parts = []
  if (b.weather) parts.push(b.weather.dataLabel)
  else parts.push('날씨 조회 불가')
  if (b.trip) parts.push('교통 ' + formatClock(b.trip.fetchedAt) + ' 조회')
  else if (b.late || b.homeEta) parts.push('통근 ' + (b.go.source === 'personal' ? '개인 통계' : '설정값') + ' 추정')
  parts.push('그림 ' + b.timeText)
  text(w, parts.join(' · '), 10, 'regular', 'sub', { scale: 0.7 })
}

function formatClock (msv) {
  const d = new Date(msv + 9 * 3600000)
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0')
}

function baseWidget (now) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = tabUrl('home')
  // 갱신 시각은 iOS가 정한다. 이 값은 "이보다 이르게는 갱신하지 말라"는 하한일 뿐이다.
  w.refreshAfterDate = new Date(now.getTime() + 15 * 60 * 1000)
  return w
}

function buildLarge (b, now) {
  const w = baseWidget(now)
  w.setPadding(14, 16, 12, 16)
  header(w, b, false)
  w.addSpacer(6)
  hero(w, b, 'large')
  w.addSpacer(8)
  divider(w)
  w.addSpacer(6)
  const focus = vstack(w, 5)
  focus.url = tabUrl('work')
  for (const line of b.focus) {
    focusRow(focus, line, line.kind === 'board' ? 14 : 16)
    if (line.progress != null) progressBar(focus, line.progress)
  }
  if (b.trip) {
    w.addSpacer(6)
    transitRows(w, b, b.alerts.length >= 2 ? 1 : 2, true)
  }
  w.addSpacer(6)
  divider(w)
  w.addSpacer(6)
  weatherLines(w, b)
  w.addSpacer(6)
  alertLines(w, b, 2)
  w.addSpacer()
  bottomBar(w, b, 'large')
  w.addSpacer(4)
  footer(w, b)
  return w
}

function buildMedium (b, now) {
  const w = baseWidget(now)
  w.setPadding(12, 14, 10, 14)
  header(w, b, true)
  w.addSpacer(6)
  hero(w, b, 'medium')
  w.addSpacer(6)
  const focus = vstack(w, 2)
  focus.url = tabUrl('work')
  if (b.focus[0]) focusRow(focus, b.focus[0], 14)
  w.addSpacer()
  if (b.alerts.length) alertLines(w, b, 1)
  else if (b.trip && transitRows(w, b, 1, false)) { /* 교통 한 줄 */ } else if (b.weather) weatherLines(w, { ...b, weather: { ...b.weather, outfit: null } })
  if (b.next) {
    w.addSpacer(4)
    bottomBar(w, b, 'medium')
  }
  return w
}

function buildSmall (b, now) {
  const w = baseWidget(now)
  w.setPadding(12, 12, 12, 12)
  text(w, b.modeName, 12, 'semibold', 'accent')
  w.addSpacer(2)
  if (b.weather) {
    const r = hstack(w, 6)
    symbol(r, b.weather.sky.symbol, 18, 'ink')
    text(r, b.weather.temp != null ? Math.round(b.weather.temp) + '°' : '–', 26, 'bold', 'ink')
    text(w, b.weather.headline.text, 12, 'semibold', b.weather.headline.tone, { lines: 3, scale: 0.8 })
  } else {
    text(w, '날씨 조회 불가', 13, 'semibold', 'sub')
  }
  w.addSpacer()
  if (b.focus[0]) {
    text(w, b.focus[0].label, 11, 'regular', 'sub', { scale: 0.7 })
    const r = hstack(w, 4)
    value(r, b.focus[0], 15)
  }
  return w
}

/** family: 'small' | 'medium' | 'large' | 'extraLarge' | null(앱 미리보기) */
function buildWidget (b, family, now) {
  if (family === 'small') return buildSmall(b, now)
  if (family === 'medium') return buildMedium(b, now)
  return buildLarge(b, now)
}

function buildErrorWidget (message) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = tabUrl('home')
  text(w, 'My Daily', 15, 'semibold', 'ink')
  w.addSpacer(6)
  text(w, message, 13, 'regular', 'danger', { lines: 4 })
  return w
}

module.exports = { buildWidget, buildErrorWidget, tabUrl, PALETTE, color }
