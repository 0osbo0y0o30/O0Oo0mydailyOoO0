// 홈 화면 위젯 — "내 경로" 하나만 (Scriptable 전역 사용: ListWidget, Color, Font, URLScheme)
// 규칙: 색만으로 상태를 구분하지 않는다(글자 병기), 이모지 없음.

const R = require('../route')
const { formatTime } = require('../time')

const PALETTE = {
  bg: ['#FFFFFF', '#1C1C1E'],
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961']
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

/**
 * @param {object} v
 * @param {'toWork'|'toHome'} v.dir
 * @param {string|null} v.message 경로 대신 보여 줄 안내 (내 경로 없음·오류)
 * @param {{plan, route}|null} v.mine
 * @param {number} v.fetchedAt
 * @param {string} family small|medium|large
 */
function buildWidget (v, family) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  const base = URLScheme.forRunningScript()
  w.url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'dir=' + v.dir
  const small = family === 'small'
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
      const max = family === 'large' ? 6 : 3
      for (const l of p.legs.slice(0, max)) text(w, R.legLine(l), 13, null, l.kind === 'realtime' ? 'ink' : 'sub')
      if (family === 'large') {
        w.addSpacer(6)
        text(w, v.mine.route.summary, 12, null, 'sub', 2)
      }
    }
  }
  w.addSpacer()
  text(w, `${hm(v.fetchedAt)} 조회 · 갱신은 iOS가 정해요`, 10, null, 'sub')
  // 출퇴근 시간대에는 10분 뒤 갱신을 요청 (실제 시각은 iOS가 결정)
  w.refreshAfterDate = new Date(Date.now() + 10 * 60000)
  return w
}

module.exports = { buildWidget }
