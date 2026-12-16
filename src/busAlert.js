// 집 앞 버스 알림 문구 만들기 (순수 모듈 → Node 테스트 가능)
//
// 데이터 종류: 모두 "실시간"(서울시·경기도 버스 도착 정보). 못 받으면 "조회 불가"로 쓰고 지어내지 않는다.

const T = require('./time')
const { holidayName } = require('./holidays')
const { routesFor } = require('./transit/bus')

/** 한 차의 남은 시간 → '곧 도착' | '4분' */
function minText (sec) {
  const m = Math.floor(sec / 60)
  return m <= 0 ? '곧 도착' : m + '분'
}

/**
 * 노선 한 줄. 예: "5530 (사당) 4분 · 12분 → 07:21 출발"
 * "출발" 시각 = 걸어서 갈 수 있는 첫 차 도착 − 걷는 시간
 */
function routeLine (a, walkMin, fetchedAt, nowMs) {
  const head = a.route + (a.dest ? ` (${a.dest})` : '')
  if (a.status === 'end') return `${head} 운행 종료`
  if (a.status === 'wait') return `${head} 출발 대기`
  if (!a.buses.length) return `${head} 도착 정보 없음`
  const times = a.buses.slice(0, 2).map(b => minText(b.sec) + (b.last ? '(막차)' : '') + (b.seats != null ? `(빈자리 ${b.seats})` : '')).join(' · ')
  const walk = (walkMin || 0) * 60
  const catchable = a.buses.find(b => b.sec >= walk)
  let tail = ''
  if (catchable) {
    const leaveBy = fetchedAt + (catchable.sec - walk) * 1000
    tail = leaveBy - nowMs < 60000 ? ' → 지금 출발' : ` → ${T.formatTime(new Date(leaveBy))} 출발`
  } else {
    tail = ' → 다음 차 정보 없음'
  }
  return `${head} ${times}${tail}`
}

/** 정렬: 탈 수 있는 첫 차가 빠른 노선부터 */
function sortRoutes (list, walkMin) {
  const key = a => { const b = a.buses.find(x => x.sec >= (walkMin || 0) * 60); return b ? b.sec : 1e9 }
  return [...list].sort((x, y) => key(x) - key(y))
}

/**
 * @param {object} p
 * @param {number} p.nowMs
 * @param {Array} p.results [{ stop, ok, error, arrivals, fetchedAt }]
 * @returns {{ title:string, body:string, ok:boolean }}
 */
function buildMessage ({ nowMs, results }) {
  const title = `집 앞 버스 · ${T.formatTime(new Date(nowMs))}`
  if (!results || !results.length) {
    return { title, body: 'My Daily 앱에서 정류장을 먼저 등록해 주세요.', ok: false }
  }
  const multi = results.length > 1
  const lines = []
  let anyOk = false
  for (const r of results) {
    const s = r.stop
    if (!r.ok) {
      lines.push(`${s.name}: 조회 불가${r.error ? ' (' + r.error + ')' : ''}`)
      continue
    }
    anyOk = true
    const list = sortRoutes(routesFor(r.arrivals, s), s.walkMin)
    if (multi) lines.push(`[${s.name} · 걸어서 ${s.walkMin}분]`)
    if (!list.length) lines.push((multi ? '' : s.name + ': ') + '설정한 노선의 도착 정보가 없어요')
    for (const a of list.slice(0, 4)) lines.push(routeLine(a, s.walkMin, r.fetchedAt || nowMs, nowMs))
  }
  if (!multi && anyOk) lines.push(`${results[0].stop.name} · 걸어서 ${results[0].stop.walkMin}분 · 실시간`)
  else if (anyOk) lines.push('실시간')
  return { title, body: lines.join('\n'), ok: anyOk }
}

/**
 * 자동 알림을 건너뛸 날인지. 주말·공휴일이면 이유, 아니면 null.
 * @param {string} dateKey 'YYYY-MM-DD' (한국 날짜)
 */
function skipReason (dateKey, extraHolidays) {
  const wd = T.weekdayOf(dateKey)
  if (wd === 0 || wd === 6) return '주말'
  return holidayName(dateKey, extraHolidays)
}

module.exports = { buildMessage, routeLine, skipReason, minText }
