// 홈 화면 위젯 — "내 경로" 하나, 큰 위젯은 날씨 포함
// Scriptable 전역 사용: ListWidget, WidgetStack, Color, Font, SFSymbol, Size, URLScheme
//
// 규칙: 색만으로 상태를 구분하지 않는다 (노선 배지에는 번호 글자, 구간마다 "실시간/추정/막차" 글자), 이모지 없음.
// 구성 (위 → 아래)
//   [큰 위젯] 날씨 2줄
//   출근 · 내 경로
//   11:27 출발                출발까지 09:12   ← 카운트다운은 위젯이 다시 그려지지 않아도 줄어든다
//   12:35 도착 · 일부 추정
//   [2] 정류장·역      11:52  추정           ← 노선색 배지 + 탑승 정류장 + 탑승 시각 + 상태
//   [큰 위젯] 오늘 날씨(우산 시간대·옷차림), [세로로 긴 위젯] 어제 비교표
//   교통 11:18 조회                [새로고침]

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')

const PALETTE = {
  bg: ['#FFFFFF', '#1C1C1E'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2']
}
const KIND_TONE = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

function color (name) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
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

/** 구간 한 줄: [배지] 정류장 ……… 11:52 추정 */
function legRow (w, l) {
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

/** 날씨 2줄: '3° 맑음 · 오늘 8° / -2°' / '어제보다 4°C 추워요 …… 우산 필요 없음' */
function weatherRows (w, wx) {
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
}

/** 큰 위젯 아래쪽: 우산 시간대·옷차림. 세로로 긴 위젯은 시간대 비교표까지 */
function weatherDetail (w, wx, tall) {
  if (!wx || !wx.ok) return
  const b = wx.brief
  text(w, `${b.dayLabel} 날씨`, 12, 'semibold', 'accent')
  w.addSpacer(3)
  text(w, W.umbrellaLine(b), 13, b.umbrella.level >= 1 ? 'semibold' : null, b.umbrella.level >= 2 ? 'cold' : 'ink', 2)
  if (b.outfit) {
    text(w, b.outfit.lines[0], 13, null, 'ink')
    text(w, b.outfit.lines[1], 13, null, 'sub')
  }
  if (!tall) return
  w.addSpacer(10)
  text(w, b.evening ? '내일과 오늘 같은 시각' : '오늘과 어제 같은 시각', 12, 'semibold', 'accent')
  w.addSpacer(3)
  for (const r of b.table) {
    const row = w.addStack()
    row.centerAlignContent()
    text(row, r.name, 13, null, 'sub')
    row.addSpacer()
    text(row, W.deg(r.cur), 14, 'semibold', 'ink')
    const d = row.addStack()
    d.size = new Size(96, 0)
    d.addSpacer()
    const diff = r.diff == null ? '' : ` (${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}°)`
    text(d, `${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}${diff}`, 12, null, r.tone === 'same' ? 'sub' : r.tone)
  }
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
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  const base = URLScheme.forRunningScript()
  w.url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + v.dir
  const small = family === 'small'
  // 세로로 긴 위젯(extraLargePortrait 등)은 큰 위젯 + 날씨 비교표
  const tall = /^extraLarge/.test(family || '')
  const large = family === 'large' || tall

  if (large) {
    weatherRows(w, v.weather)
    w.addSpacer(10)
  }
  text(w, `${R.DIR_LABEL[v.dir]} · 내 경로`, small ? 12 : 13, 'semibold', 'accent')
  w.addSpacer(small ? 2 : 3)

  if (v.message || !v.mine) {
    text(w, v.message || '앱에서 내 경로를 지정해 주세요', small ? 13 : 15, 'semibold', 'ink', 4)
  } else {
    const line2 = hero(w, v, small ? 22 : large ? 30 : 24)
    text(w, line2[0], small ? 12 : 14, 'semibold', line2[1])
    if (small) {
      // 작은 위젯: 첫 구간 배지 + 탑승 정류장
      const l = v.mine.plan.legs[0]
      if (l) {
        w.addSpacer(4)
        const row = w.addStack()
        row.centerAlignContent()
        badge(row, l, 10)
        row.addSpacer(4)
        text(row, l.from, 11, null, 'sub')
      }
    } else {
      w.addSpacer(large ? 8 : 5)
      const legs = v.mine.plan.legs.slice(0, tall ? 8 : large ? 5 : 3)
      legs.forEach((l, i) => { legRow(w, l); if (i < legs.length - 1) w.addSpacer(large ? 5 : 2) })
    }
  }
  if (large) {
    w.addSpacer(tall ? 16 : 12)
    weatherDetail(w, v.weather, tall)
  }
  w.addSpacer()
  const wx = large && v.weather && v.weather.ok ? ` · 날씨 ${hm(v.weather.fetchedAt)}${v.weather.stale ? ' (지난 자료)' : ''}` : ''
  // 아래 줄: 조회 시각 + 새로고침 버튼. 버튼은 앱을 열지 않고 위젯만 다시 그린다
  // (Scriptable addRefreshButton, iOS 17 이상. 버튼이 없는 옛 Scriptable 에서는 시각만)
  const foot = w.addStack()
  foot.centerAlignContent()
  const canRefresh = typeof foot.addRefreshButton === 'function'
  text(foot, `교통 ${hm(v.fetchedAt)}${wx} 조회${canRefresh || small ? '' : ' · 갱신은 iOS가 정해요'}`, 10, null, 'sub')
  if (canRefresh) {
    foot.addSpacer()
    foot.addRefreshButton(small ? '갱신' : '새로고침')
  }
  // 출퇴근 시간대에는 10분 뒤 갱신을 요청 (실제 시각은 iOS가 결정)
  w.refreshAfterDate = new Date(Date.now() + 10 * 60000)
  return w
}

module.exports = { buildWidget, inkOn }
