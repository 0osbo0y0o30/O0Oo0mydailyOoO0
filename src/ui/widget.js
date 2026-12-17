// 홈 화면 위젯 — "내 경로" 하나, 큰 위젯은 날씨 포함
// Scriptable 전역 사용: ListWidget, WidgetStack, Color, Font, SFSymbol, Size, URLScheme
//
// 규칙: 카드는 한 겹(구획 단위), 카드 안에는 노선 배지 같은 작은 표식만. 색만으로 상태를 구분하지 않는다
// (노선 배지에는 번호 글자, 구간마다 "실시간/추정/막차" 글자), 이모지 없음.
// 카드마다 누르면 가는 곳이 다르다: 날씨 카드 → 앱 날씨, 경로 카드 → 앱 경로(설정에 따라 카카오맵 경로).
// 작은 위젯은 iOS 제한으로 위젯 전체가 한 곳으로만 간다.
//
//   ┌ 날씨 카드 ───────────────────────┐   (큰 위젯 이상)
//   │ 5° 이슬비 · 오늘 최고 5° 최저 4°  │
//   │ = 어제와 비슷해요       우산 필요 │
//   └──────────────────────────────────┘
//   ┌ 경로 카드 ───────────────────────┐
//   │ 출근 · 내 경로                    │
//   │ 11:27 출발          출발까지 8:41 │
//   │ 12:35 도착 · 일부 추정            │
//   │ [100·200] 정류장      11:27 실시간 │
//   └──────────────────────────────────┘
//   교통 11:18 · 날씨 11:07 조회          ⟳   (새로고침 아이콘, 오른쪽 아래)

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')

const PALETTE = {
  // 다크 모드: 바탕은 더 어둡게, 카드는 더 밝게 + 테두리로 구획이 보이게
  bg: ['#FFFFFF', '#000000'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2'],
  card: ['#F2F2F7', '#232326'],
  line: ['#E5E5EA', '#48484A'],
  btn: ['#E5E5EA', '#3A3A3C']
}
// 투명(유리) 배경: 배경화면이 비치고 iOS 가 유리 효과를 입힌다. 카드·버튼은 반투명으로(배경을 가리지 않게),
// 배경화면 밝기를 알 수 없으므로 보조 글자는 대비를 높인다. [밝은 색, 어두운 색, 밝은 투명도, 어두운 투명도]
const GLASS_PALETTE = {
  sub: ['#3A3A3C', '#D1D1D6'],
  // 글자가 배경화면에 묻히지 않게 카드는 꽤 불투명하게 (밝게: 흰색 72%, 어둡게: 거의 검정 62%)
  card: ['#FFFFFF', '#1C1C1E', 0.72, 0.62],
  // 카드 가장자리(세로 테두리 포함)가 보이게 테두리를 진하게
  line: ['#FFFFFF', '#FFFFFF', 0.95, 0.32],
  btn: ['#FFFFFF', '#1C1C1E', 0.72, 0.62]
}
let glass = false
const KIND_TONE = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

function color (name) {
  const p = (glass && GLASS_PALETTE[name]) || PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0], p[2] == null ? 1 : p[2]), new Color(p[1], p[3] == null ? 1 : p[3]))
}

/**
 * 투명 배경을 쓸 수 있는지: Scriptable ListWidget.backgroundStyle = "transparent" 는 iOS 27.2 이상
 * https://scriptable.app/docs/reference/listwidget
 */
function glassSupported () {
  try {
    const v = String(Device.systemVersion()).split('.').map(Number)
    return v[0] > 27 || (v[0] === 27 && (v[1] || 0) >= 2)
  } catch (e) { return false }
}

function font (size, weight) {
  return weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
}

function text (parent, s, size, weight, tone, lines = 1) {
  const t = parent.addText(String(s))
  t.font = font(size, weight)
  t.textColor = typeof tone === 'object' && tone ? tone : color(tone || 'ink')
  t.lineLimit = lines
  t.minimumScaleFactor = 0.7
  return t
}

const hm = ms => formatTime(new Date(ms))

function symbol (parent, name, size, tone) {
  const sym = SFSymbol.named(name) || SFSymbol.named('questionmark.circle')
  sym.applyFont(Font.systemFont(size))
  const img = parent.addImage(sym.image)
  img.imageSize = new Size(size + 2, size + 2)
  img.tintColor = color(tone || 'ink')
  return img
}

/** 밝은 노선색(노랑 등) 위에는 검은 글자 */
function inkOn (hex) {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#1C1C1E' : '#FFFFFF'
}

/** 노선 배지: 노선색 둥근 칸 + 번호 */
function badge (parent, l, size) {
  const st = R.lineStyle(l)
  const b = parent.addStack()
  b.backgroundColor = new Color(st.color)
  b.cornerRadius = 5
  b.setPadding(1, 5, 1, 5)
  b.centerAlignContent()
  text(b, st.label, size, 'bold', new Color(inkOn(st.color)))
  return b
}

/** 구간 한 줄: [배지] 정류장 ……… 11:52 추정. withAlt 면 다른 버스의 다음 차를 작은 글자로 한 줄 더 */
function legRow (w, l, withAlt) {
  const row = w.addStack()
  row.centerAlignContent()
  badge(row, l, 11)
  row.addSpacer(6)
  const realtime = l.kind === 'realtime'
  text(row, l.from, 13, null, realtime ? 'ink' : 'sub')
  row.addSpacer()
  text(row, hm(l.boardAt), 14, 'semibold', realtime ? 'ink' : 'sub')
  row.addSpacer(5)
  const kind = R.kindLabel(l)
  const tag = row.addStack()
  tag.size = new Size(30, 0)
  tag.addSpacer()
  text(tag, kind, 10, 'semibold', KIND_TONE[kind])
  if (withAlt && (l.alt || l.missing)) {
    const a = w.addStack()
    a.setPadding(0, 2, 0, 0)
    text(a, l.alt ? R.altText(l.alt) : `${l.missing.join('·')} 도착정보 없음`, 11, null, 'sub')
  }
  return row
}

/** 큰 글자 줄: 왼쪽 출발(또는 도착) 시각, 오른쪽 남은 시간 카운트다운. 둘째 줄 내용을 돌려준다 */
function hero (w, v, size) {
  const p = v.mine.plan
  const row = w.addStack()
  row.centerAlignContent()
  if (!p.firstRealtime) {
    text(row, `${hm(p.arriveAt)} 도착`, size, 'bold', 'ink')
    return ['지금 출발 기준 · 추정', 'caution']
  }
  const left = p.leaveBy - Date.now()
  const soon = left < 60000
  text(row, soon ? '지금 출발' : `${hm(p.leaveBy)} 출발`, size, 'bold', soon ? 'danger' : 'ink')
  if (!soon) {
    // 카운트다운: 위젯이 다시 그려지지 않아도 iOS가 줄여 준다 (WidgetDate 타이머 표시)
    row.addSpacer()
    const right = row.addStack()
    right.layoutVertically()
    const lab = right.addStack()
    lab.addSpacer()
    text(lab, '출발까지', 10, null, 'sub')
    const d = right.addDate(new Date(p.leaveBy))
    d.applyTimerStyle()
    d.rightAlignText()
    d.font = Font.semiboldSystemFont(size >= 26 ? 20 : 15)
    d.textColor = color(left < 5 * 60000 ? 'danger' : 'accent')
    d.lineLimit = 1
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  return [`${hm(p.arriveAt)} 도착${est ? ' · 일부 추정' : ''}`, 'sub']
}

/**
 * 일정 경로 큰 글자 줄: "13:08 출발" + 출발까지 타이머 (출발 시각이 지났으면 "지금 출발").
 * 출발 시각은 카카오 소요시간(조회 시점 기준) 추정 → 둘째 줄에 "추정"
 */
function tripHero (w, t, size) {
  const row = w.addStack()
  row.centerAlignContent()
  const left = t.departAt - Date.now()
  const late = left < 60000
  text(row, late ? '지금 출발' : `${hm(t.departAt)} 출발`, size, 'bold', late ? 'danger' : 'ink')
  if (!late) {
    row.addSpacer()
    const right = row.addStack()
    right.layoutVertically()
    const lab = right.addStack()
    lab.addSpacer()
    text(lab, '출발까지', 10, null, 'sub')
    const d = right.addDate(new Date(t.departAt))
    d.applyTimerStyle()
    d.rightAlignText()
    d.font = Font.semiboldSystemFont(size >= 26 ? 20 : 15)
    d.textColor = color(left < 15 * 60000 ? 'danger' : 'accent')
    d.lineLimit = 1
  }
  return [`${hm(t.at)} ${t.dest} · ${t.totalMin}분 · 추정`, late ? 'danger' : 'caution']
}

/** 일정 경로 카드 내용 */
function tripBody (c, t, family) {
  const medium = family === 'medium'
  const tall = /^extraLarge/.test(family || '')
  const head = c.addStack()
  head.centerAlignContent()
  symbol(head, 'calendar', 12, 'accent')
  head.addSpacer(4)
  text(head, `일정 · ${t.title}`, 13, 'semibold', 'accent')
  head.addSpacer()
  c.addSpacer(medium ? 2 : 4)
  if (t.error) {
    text(c, `${hm(t.at)} ${t.title}`, 15, 'semibold', 'ink')
    text(c, `경로 조회 불가 (${t.error})`, 12, null, 'danger', 2)
    return
  }
  const line2 = tripHero(c, t, medium ? 24 : 30)
  text(c, line2[0], medium ? 12 : 14, 'semibold', line2[1])
  c.addSpacer(medium ? 4 : 8)
  const legs = (t.legs || []).slice(0, tall ? 8 : medium ? 2 : 4)
  legs.forEach((l, i) => { legRow(c, l, false); if (i < legs.length - 1) c.addSpacer(medium ? 1 : 5) })
  if (!medium) {
    c.addSpacer(4)
    text(c, `${t.from}에서 · 여유 ${t.margin}분 · 카카오 예상`, 11, null, 'sub')
  }
}

/** 날씨 2줄: '3° 맑음 · 오늘 8° / -2°' / '어제보다 4°C 추워요 …… 우산 필요 없음' */
function weatherRows (w, wx, extra) {
  if (!wx || !wx.ok) {
    text(w, '날씨 조회 불가' + (wx && wx.error ? ` (${wx.error})` : ''), 12, null, 'sub')
    return
  }
  const b = wx.brief
  const r1 = w.addStack()
  r1.centerAlignContent()
  symbol(r1, b.now.sky.symbol, 18, 'ink')
  r1.addSpacer(6)
  text(r1, W.deg(b.now.temp), 22, 'bold', 'ink')
  r1.addSpacer(6)
  text(r1, `${b.now.sky.word} · ${b.dayLabel} 최고 ${W.deg(b.hi)} 최저 ${W.deg(b.lo)}`, 13, null, 'sub')
  w.addSpacer(2)
  const r2 = w.addStack()
  r2.centerAlignContent()
  const h = b.headline
  symbol(r2, h.tone === 'warm' ? 'arrow.up' : h.tone === 'cold' ? 'arrow.down' : 'equal', 11, h.tone)
  r2.addSpacer(4)
  text(r2, h.text, 13, 'semibold', h.tone)
  r2.addSpacer()
  symbol(r2, b.umbrella.symbol, 12, b.umbrella.level >= 2 ? 'cold' : 'sub')
  r2.addSpacer(3)
  text(r2, b.umbrella.label, 13, b.umbrella.level >= 1 ? 'semibold' : null, b.umbrella.level >= 2 ? 'cold' : b.umbrella.level >= 1 ? 'ink' : 'sub')
  if (extra && b.outfit) {
    w.addSpacer(2)
    text(w, [b.outfit.lines[0], b.rain && b.rain.text].filter(Boolean).join(' · '), 12, null, 'sub')
  }
}

/** 팔레트 색을 옅게 (아이콘 칸 바탕) */
function tint (name, alpha) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0], alpha), new Color(p[1], alpha))
}

/** 아이콘 칸(둥근 네모, 옅은 색 바탕) + 제목·설명 두 줄 */
function infoRow (w, sym, tone, title, sub, titleTone) {
  const row = w.addStack()
  row.centerAlignContent()
  const tile = row.addStack()
  tile.size = new Size(30, 30)
  tile.cornerRadius = 8
  tile.backgroundColor = tint(tone === 'sub' ? 'sub' : tone, 0.18)
  tile.centerAlignContent()
  tile.addSpacer()
  symbol(tile, sym, 15, tone)
  tile.addSpacer()
  row.addSpacer(10)
  const col = row.addStack()
  col.layoutVertically()
  text(col, title, 14, 'semibold', titleTone || 'ink')
  if (sub) text(col, sub, 12, null, 'sub')
  row.addSpacer()
  return row
}

/** 세로 스택 안에서 가운데 맞춘 한 줄 */
function center (col, fill) {
  const line = col.addStack()
  line.centerAlignContent()
  line.addSpacer()
  fill(line)
  line.addSpacer()
  return line
}

/** 큰 위젯 아래쪽: 우산 시간대·옷차림. 세로로 긴 위젯은 시간대 비교표까지 */
function weatherDetail (w, wx, tall) {
  if (!wx || !wx.ok) return
  const b = wx.brief
  text(w, `${b.dayLabel} 날씨`, 12, 'semibold', 'accent')
  w.addSpacer(6)
  // 아이콘 칸 + 제목·설명 2줄 (우산 / 옷차림). 색만으로 구분하지 않게 제목 글자에 상태를 쓴다
  const u = b.umbrella
  const where = u.items.filter(i => W.UMBRELLA[i.state].level >= 1).map(i => i.name).join('·')
  const umbTone = u.level >= 2 ? 'cold' : u.level >= 1 ? 'accent' : 'sub'
  infoRow(w, u.symbol, umbTone, u.label, u.level >= 1 ? [where, b.rain && b.rain.text].filter(Boolean).join(' · ') : (b.rain ? b.rain.text : '비 소식 없음'), u.level >= 2 ? 'cold' : 'ink')
  if (b.outfit) {
    w.addSpacer(6)
    infoRow(w, 'tshirt', 'accent', b.outfit.lines[0], b.outfit.lines[1] || '', 'ink')
  }
  if (!tall) return
  w.addSpacer(10)
  text(w, b.evening ? '내일과 오늘 같은 시각' : '오늘과 어제 같은 시각', 12, 'semibold', 'accent')
  w.addSpacer(6)
  // 시각 4칸 (아침·점심·저녁·밤): 하늘 아이콘 · 기온 · 전날보다 ↑/↓ 몇 도 (색 + 화살표 + 글자)
  const row = w.addStack()
  row.topAlignContent()
  b.table.forEach((r, i) => {
    if (i) row.addSpacer()
    const col = row.addStack()
    col.layoutVertically()
    col.centerAlignContent()
    const [label, time] = r.name.split(' ')
    center(col, c => text(c, label, 12, 'semibold', 'ink'))
    center(col, c => text(c, time || '', 10, null, 'sub'))
    col.addSpacer(4)
    center(col, c => symbol(c, r.sky ? r.sky.symbol : 'questionmark.circle', 18, 'ink'))
    // 비 올 확률 30% 이상만 (칸 높이를 맞추려고 없으면 빈 줄)
    center(col, c => text(c, r.pop != null && r.pop >= 30 ? `${Math.round(r.pop)}%` : ' ', 10, 'semibold', 'cold'))
    center(col, c => text(c, W.deg(r.cur), 17, 'bold', 'ink'))
    center(col, c => {
      if (r.diff == null) { text(c, '–', 11, null, 'sub'); return }
      const n = Math.round(Math.abs(r.diff))
      if (r.tone !== 'same') { symbol(c, r.tone === 'warm' ? 'arrow.up' : 'arrow.down', 9, r.tone); c.addSpacer(1) }
      text(c, r.tone === 'same' ? '비슷' : `${n}°`, 11, 'semibold', r.tone === 'same' ? 'sub' : r.tone)
    })
    center(col, c => text(c, `${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}`, 10, null, 'sub'))
  })
}

/** 카드 하나: 옅은 회색 둥근 상자 (가로로 꽉 차게). 누르면 url 로 */
function card (w, url, pad) {
  const outer = w.addStack()
  outer.backgroundColor = color('card')
  outer.borderColor = color('line')
  outer.borderWidth = glass ? 1.5 : 1
  // 위젯 모서리(약 22pt)와 같은 중심의 곡선이 되도록: 카드 곡률 ≈ 위젯 곡률 − 바깥 여백(8)
  outer.cornerRadius = 15
  outer.setPadding(pad, pad + 4, pad, pad + 4)
  if (url) outer.url = url
  const inner = outer.addStack()
  inner.layoutVertically()
  outer.addSpacer()
  return inner
}

/**
 * 새로고침 아이콘 (iOS 17·최신 Scriptable). 글자 없이 화살표 아이콘만.
 * setAction: 스택 내용(아이콘)을 버튼 모양으로 쓰고, 누르면 위젯에서 스크립트를 다시 실행한다.
 * setAction 이 없는 버전은 글자 버튼(addRefreshButton)으로, 둘 다 없으면 false.
 */
function refreshIcon (parent, size = 26) {
  const b = parent.addStack()
  if (typeof b.setAction === 'function') {
    // 카카오맵 위젯처럼 회색 동그라미 버튼: 누르는 동안 iOS 가 버튼을 흐리게 해 눌린 게 보인다
    b.size = new Size(size, size)
    b.cornerRadius = size / 2
    b.backgroundColor = color('btn')
    b.centerAlignContent()
    b.addSpacer()
    symbol(b, 'arrow.clockwise', Math.round(size * 0.46), 'ink')
    b.addSpacer()
    b.setAction('새로고침', { id: 'refresh' })
    return true
  }
  if (typeof parent.addRefreshButton !== 'function') return false
  parent.addRefreshButton('↻')
  return true
}

/** 맨 아래 줄: 왼쪽 조회 시각, 오른쪽 아래 새로고침 아이콘 */
function footer (w, label, inset = 0, manual = false, size = 26) {
  const f = w.addStack()
  f.centerAlignContent()
  if (inset) f.setPadding(0, inset, 0, inset - 2)
  const t = f.addStack()
  t.centerAlignContent()
  f.addSpacer()
  const ok = refreshIcon(f, size)
  if (manual) {
    // 새로고침 아이콘으로 방금 다시 조회함: 체크 표시 + 초까지 + 강조색 (다음 자동 갱신 때 원래대로)
    symbol(t, 'checkmark.circle.fill', 10, 'accent')
    t.addSpacer(3)
    text(t, `새로 고침함 ${formatTime(new Date(), true)}` + (label ? ' · ' + label : ''), 10, 'semibold', 'accent')
    return
  }
  text(t, label + (ok ? '' : ' · 갱신은 iOS가 정해요'), 10, null, 'sub')
}

/** 경로 카드 내용. 중간 위젯은 줄 수를 아낀다 */
function routeBody (c, v, family) {
  const medium = family === 'medium'
  const tall = /^extraLarge/.test(family || '')
  const head = c.addStack()
  head.centerAlignContent()
  text(head, R.headLabel(v.dir, v.fromHere), 13, 'semibold', 'accent')
  const p = v.mine && v.mine.plan
  if (medium && p) {
    // 중간 위젯: 도착 시각을 머리 줄에
    const est = p.legs.some(l => l.kind !== 'realtime')
    text(head, ` · ${hm(p.arriveAt)} 도착${est ? ' · 일부 추정' : ''}`, 11, null, 'sub')
  }
  head.addSpacer()
  // 지금 위치에서 내 경로를 못 찾아 출발지 기준으로 계산한 경우 (큰 위젯만, 한 줄)
  if (v.hereNote && !medium) text(c, `지금 위치에선 내 경로 없음 · ${v.dir === 'toWork' ? '집' : '회사'} 기준`, 11, null, 'caution')
  else if (v.tripNote && !medium) text(c, v.tripNote, 11, null, 'caution')
  c.addSpacer(medium ? 2 : 4)
  if (v.message || !p) {
    text(c, v.message || '앱에서 내 경로를 지정해 주세요', 15, 'semibold', 'ink', 3)
    return
  }
  const line2 = hero(c, v, medium ? 24 : 30)
  if (!medium || !p.firstRealtime) text(c, line2[0], medium ? 12 : 14, 'semibold', line2[1])
  c.addSpacer(medium ? 4 : 8)
  const legs = p.legs.slice(0, tall ? 8 : medium ? 3 : 4)
  legs.forEach((l, i) => { legRow(c, l, !medium); if (i < legs.length - 1) c.addSpacer(medium ? 1 : 5) })
}

/**
 * @param {object} v
 * @param {'toWork'|'toHome'} v.dir
 * @param {string|null} v.message 경로 대신 보여 줄 안내 (내 경로 없음·오류)
 * @param {{plan, route}|null} v.mine
 * @param {number} v.fetchedAt
 * @param {object|null} v.weather 큰 위젯용 { ok, brief, fetchedAt, stale, error }
 * @param {string} family small|medium|large|extraLarge|extraLargePortrait
 */
function buildWidget (v, family) {
  glass = v.widgetBg === 'glass' && glassSupported()
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  // 투명(유리): 배경화면이 비치고 홈 화면 모양에 따라 iOS 가 유리 효과·테두리를 입힌다
  if (glass) w.backgroundStyle = 'transparent'
  const base = URLScheme.forRunningScript()
  const appURL = section => base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + v.dir + (section ? '&section=' + section : '')
  // 카카오맵: 앱 길찾기 주소(kakaomap://) 우선, 없으면 응답의 웹 주소
  const kakaoURL = v.kakaoURL || v.landingURL
  const routeURL = v.tap === 'kakao' && kakaoURL ? kakaoURL : appURL('route')
  const small = family === 'small'
  const medium = family === 'medium'
  // 세로로 긴 위젯(extraLargePortrait 등)은 큰 위젯 + 날씨 비교표
  const tall = /^extraLarge/.test(family || '')
  const large = family === 'large' || tall

  if (small) {
    // 작은 위젯: 카드 없이, 위젯 전체가 경로 화면(또는 카카오맵)으로
    w.url = v.trip ? (v.tap === 'kakao' && v.trip.kakaoURL ? v.trip.kakaoURL : appURL('trip')) : routeURL
    text(w, v.trip ? `일정 · ${v.trip.title}` : R.headLabel(v.dir, v.fromHere), 12, 'semibold', 'accent')
    w.addSpacer(2)
    if (v.trip) {
      if (v.trip.error) text(w, `경로 조회 불가 (${v.trip.error})`, 13, 'semibold', 'danger', 3)
      else {
        const line2 = tripHero(w, v.trip, 22)
        text(w, `${hm(v.trip.at)} · ${v.trip.totalMin}분 · 추정`, 12, 'semibold', line2[1])
        const l = (v.trip.legs || [])[0]
        if (l) {
          w.addSpacer(4)
          const row = w.addStack()
          row.centerAlignContent()
          badge(row, l, 10)
          row.addSpacer(4)
          text(row, l.from, 11, null, 'sub')
        }
      }
    } else if (v.message || !v.mine) {
      text(w, v.message || '앱에서 내 경로를 지정해 주세요', 13, 'semibold', 'ink', 4)
    } else {
      const line2 = hero(w, v, 22)
      text(w, line2[0], 12, 'semibold', line2[1])
      const l = v.mine.plan.legs[0]
      if (l) {
        w.addSpacer(4)
        const row = w.addStack()
        row.centerAlignContent()
        badge(row, l, 10)
        row.addSpacer(4)
        text(row, l.from, 11, null, 'sub')
      }
    }
    w.addSpacer()
    // 오늘 근무 상태(야근·반차 등)는 앞 낱말만 ("야근 · 20:10 조회")
    const tag = v.dayLabel ? v.dayLabel.split(' · ')[0] + ' · ' : ''
    footer(w, v.manual ? '' : `${tag}${hm(v.fetchedAt)} 조회`, 0, v.manual)
  } else {
    w.url = appURL()
    w.setPadding(8, 8, medium ? 6 : 8, 8)
    if (large) {
      weatherRows(card(w, appURL('weather'), 10), v.weather, !tall)
      w.addSpacer(8)
    }
    if (v.trip) tripBody(card(w, v.tap === 'kakao' && v.trip.kakaoURL ? v.trip.kakaoURL : appURL('trip'), medium ? 7 : 10), v.trip, family)
    else routeBody(card(w, routeURL, medium ? 7 : 10), v, family)
    if (tall && v.weather && v.weather.ok) {
      w.addSpacer(8)
      weatherDetail(card(w, appURL('weather'), 10), v.weather, true)
    }
    w.addSpacer()
    const wx = large && v.weather && v.weather.ok ? ` · 날씨 ${hm(v.weather.fetchedAt)}${v.weather.stale ? ' (지난 자료)' : ''}` : ''
    // 오늘 근무 상태가 있으면 앞에 ("야근 · 21:00 퇴근 · 교통 20:10 조회")
    footer(w, `${v.dayLabel ? v.dayLabel + ' · ' : ''}${v.trip ? '일정 경로' : '교통'} ${hm(v.fetchedAt)}${wx} 조회`, 6, v.manual, medium ? 22 : 26)
  }
  // 출퇴근 시간대에는 10분, 그 밖에는 드물게 갱신을 요청 (실제 시각은 iOS가 결정)
  w.refreshAfterDate = new Date(Date.now() + (v.refreshMin || 10) * 60000)
  return w
}

module.exports = { buildWidget, inkOn, glassSupported }
