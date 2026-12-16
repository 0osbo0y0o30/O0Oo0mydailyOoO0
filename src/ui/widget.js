// 홈 화면 위젯 — "내 경로" 하나, 큰 위젯은 위에 날씨 2줄 (Scriptable 전역 사용: ListWidget, Color, Font, SFSymbol, URLScheme)
// 규칙: 색만으로 상태를 구분하지 않는다(글자 병기), 이모지 없음.

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')

const PALETTE = {
  bg: ['#FFFFFF', '#1C1C1E'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961'],
  warm: ['#B24A00', '#FF9F0A'],
  cold: ['#0A5BC4', '#64B5FF'],
  same: ['#6C6C70', '#AEAEB2']
}

function color (name) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

function text (parent, s, size, weight, tone, lines = 1) {
  const t = parent.addText(String(s))
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size)
  t.textColor = color(tone || 'ink')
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

/** 큰 위젯 날씨 2줄: '3° 맑음 · 오늘 최고 8° 최저 -2°' / '어제보다 4°C 추워요 · 우산 필요 없음' */
function weatherRows (w, wx) {
  if (!wx || !wx.ok) {
    text(w, '날씨 조회 불가' + (wx && wx.error ? ` (${wx.error})` : ''), 12, null, 'sub')
    return
  }
  const b = wx.brief
  const r1 = w.addStack()
  r1.centerAlignContent()
  symbol(r1, b.now.sky.symbol, 16, 'ink')
  r1.addSpacer(6)
  text(r1, W.deg(b.now.temp), 20, 'bold', 'ink')
  r1.addSpacer(6)
  text(r1, `${b.now.sky.word} · ${b.dayLabel} 최고 ${W.deg(b.hi)} 최저 ${W.deg(b.lo)}`, 13, null, 'sub')
  const r2 = w.addStack()
  r2.centerAlignContent()
  const h = b.headline
  symbol(r2, h.tone === 'warm' ? 'arrow.up' : h.tone === 'cold' ? 'arrow.down' : 'equal', 11, h.tone)
  r2.addSpacer(4)
  text(r2, h.text, 13, 'semibold', h.tone)
  r2.addSpacer(6)
  symbol(r2, b.umbrella.symbol, 11, b.umbrella.level >= 2 ? 'cold' : 'sub')
  r2.addSpacer(3)
  text(r2, b.umbrella.label, 13, b.umbrella.level >= 1 ? 'semibold' : null, b.umbrella.level >= 1 ? 'ink' : 'sub')
}

/**
 * @param {object} v
 * @param {'toWork'|'toHome'} v.dir
 * @param {string|null} v.message 경로 대신 보여 줄 안내 (내 경로 없음·오류)
 * @param {{plan, route}|null} v.mine
 * @param {number} v.fetchedAt
 * @param {object|null} v.weather 큰 위젯용 { ok, brief, fetchedAt, stale, error }
 * @param {string} family small|medium|large
 */
/** 큰 위젯 아래쪽 빈 곳: 우산 시간대·옷차림. 세로로 긴 위젯은 시간대 비교표까지 */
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
  w.addSpacer(8)
  text(w, b.evening ? '내일과 오늘 같은 시각' : '오늘과 어제 같은 시각', 12, 'semibold', 'accent')
  w.addSpacer(3)
  for (const r of b.table) {
    const diff = r.diff == null ? '' : `  ${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}°`
    text(w, `${r.name}  ${W.deg(r.cur)} (${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)})${diff}`, 13, null, r.tone === 'same' ? 'ink' : r.tone)
  }
}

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
    w.addSpacer(8)
  }
  text(w, `${R.DIR_LABEL[v.dir]} · 내 경로`, small ? 12 : 13, 'semibold', 'accent')
  w.addSpacer(small ? 4 : 6)

  if (v.message || !v.mine) {
    text(w, v.message || '앱에서 내 경로를 지정해 주세요', small ? 13 : 15, 'semibold', 'ink', 4)
  } else {
    const p = v.mine.plan
    if (p.firstRealtime) {
      const leave = p.leaveBy - v.fetchedAt < 60000 ? '지금 출발' : `${hm(p.leaveBy)} 출발`
      text(w, leave, small ? 22 : 26, 'bold', 'ink')
      text(w, `${hm(p.arriveAt)} 도착${p.legs.some(l => l.kind !== 'realtime') ? ' · 일부 추정' : ''}`, small ? 13 : 15, 'semibold', 'sub')
    } else {
      text(w, `${hm(p.arriveAt)} 도착`, small ? 22 : 26, 'bold', 'ink')
      text(w, '지금 출발 기준 · 추정', small ? 12 : 13, null, 'caution')
    }
    if (!small) {
      w.addSpacer(6)
      const max = tall ? 8 : large ? 5 : 3
      for (const l of p.legs.slice(0, max)) text(w, R.legLine(l), 13, null, l.kind === 'realtime' ? 'ink' : 'sub')
      if (large) {
        w.addSpacer(6)
        text(w, v.mine.route.summary, 12, null, 'sub', 2)
      }
    }
  }
  if (large) {
    w.addSpacer(tall ? 14 : 10)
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

module.exports = { buildWidget }
