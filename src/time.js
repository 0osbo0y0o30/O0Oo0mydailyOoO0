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
function formatTime (date, withSeconds = false) {
  const p = seoulParts(date)
  return `${pad2(p.hour)}:${pad2(p.minute)}` + (withSeconds ? ':' + pad2(p.second) : '')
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

/** 'YYYY-MM-DD' + 자정 이후 분 → 그 서울 시각의 epoch ms */
function msAtSeoul (dateKey, minutes) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - SEOUL_OFFSET_MS + minutes * 60000
}

/** 'YYYY-MM-DD' 에 n일 더하기 */
function addDays (dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`
}

/** 'YYYY-MM-DD' 의 요일 (0=일) */
function weekdayOf (dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** 분 → 'HH:MM' (24시간 넘으면 다음 날로 감김) */
function hm (minutes) {
  const v = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`
}

/** 분 → '1시간 20분' / '45분' */
function durationText (minutes) {
  const v = Math.max(0, Math.round(minutes))
  if (v < 60) return `${v}분`
  return `${Math.floor(v / 60)}시간` + (v % 60 ? ` ${v % 60}분` : '')
}

/** '12월 15일 (화)' 형식을 dateKey 로 */
function formatDateKey (dateKey) {
  const [, m, d] = dateKey.split('-').map(Number)
  return `${m}월 ${d}일 (${WEEKDAYS_KO[weekdayOf(dateKey)]})`
}

module.exports = {
  msAtSeoul,
  addDays,
  weekdayOf,
  hm,
  durationText,
  formatDateKey,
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
