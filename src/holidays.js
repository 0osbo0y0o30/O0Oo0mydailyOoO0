// 공휴일·대체공휴일 기본 목록 (순수 모듈)
//
// 출처: 한국천문연구원 달력자료 https://astro.kasi.re.kr/life/post/calendarData?year=YYYY
//  - 2027·2028: 자료생성 V1.0a (2026-06-30). 우주항공청 월력요항 공식 발표 전 자료이므로
//    Phase 2에서 공공데이터포털 특일정보 API(키 필요)로 매년 갱신·보완한다.
//  - 2026: 이미 지난 날짜가 대부분이며 12월 25일만 영향이 있다.
// 주말과 겹치는 공휴일도 이름 표시를 위해 넣었다(근무일 판정에는 영향 없음).

const HOLIDAYS = {
  // 2026
  '2026-01-01': '1월 1일',
  '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '3·1절', '2026-03-02': '대체공휴일(3·1절)',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일(부처님오신날)',
  '2026-06-03': '전국동시지방선거',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절', '2026-08-17': '대체공휴일(광복절)',
  '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
  '2026-10-03': '개천절', '2026-10-05': '대체공휴일(개천절)',
  '2026-10-09': '한글날',
  '2026-12-25': '성탄절',
  // 2027
  '2027-01-01': '1월 1일',
  '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일(설날)',
  '2027-03-01': '3·1절',
  '2027-05-01': '노동절', '2027-05-03': '대체공휴일(노동절)',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-07-17': '제헌절', '2027-07-19': '대체공휴일(제헌절)',
  '2027-08-15': '광복절', '2027-08-16': '대체공휴일(광복절)',
  '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
  '2027-10-03': '개천절', '2027-10-04': '대체공휴일(개천절)',
  '2027-10-09': '한글날', '2027-10-11': '대체공휴일(한글날)',
  '2027-12-25': '성탄절', '2027-12-27': '대체공휴일(성탄절)',
  // 2028
  '2028-01-01': '1월 1일',
  '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
  '2028-03-01': '3·1절',
  '2028-04-12': '국회의원선거일',
  '2028-05-01': '노동절',
  '2028-05-02': '부처님오신날',
  '2028-05-05': '어린이날',
  '2028-06-06': '현충일',
  '2028-07-17': '제헌절',
  '2028-08-15': '광복절',
  '2028-10-02': '추석 연휴', '2028-10-03': '추석·개천절', '2028-10-04': '추석 연휴', '2028-10-05': '대체공휴일',
  '2028-10-09': '한글날',
  '2028-12-25': '성탄절'
}

const COVERED_YEARS = [2026, 2027, 2028]

/** extra(API로 받은 목록)에 그 해가 들어 있는지 */
function extraHasYear (extra, year) {
  if (!extra) return false
  const p = year + '-'
  for (const k in extra) if (k.startsWith(p)) return true
  return false
}

/**
 * 'YYYY-MM-DD' → 공휴일 이름 또는 null.
 * extra 는 특일정보 API로 받은 목록(같은 형식). 그 해 자료가 있으면 API 자료를 기준으로 한다
 * (기본 목록은 공식 발표 전 자료라 바뀔 수 있음).
 */
function holidayName (dateKey, extra) {
  if (extra && extraHasYear(extra, dateKey.slice(0, 4))) return extra[dateKey] || null
  return HOLIDAYS[dateKey] || null
}

/** 특일정보 API getRestDeInfo 응답 → { 'YYYY-MM-DD': 이름 } (쉬는 날만) */
function parseRestDe (j) {
  const r = (j && (j.response || j)) || {}
  const h = r.header || {}
  if (h.resultCode != null && String(h.resultCode) !== '00') throw new Error(String(h.resultMsg || '공휴일 조회 실패'))
  let items = r.body && r.body.items
  items = items && items.item != null ? items.item : []
  if (!Array.isArray(items)) items = [items]
  const out = {}
  for (const it of items) {
    const d = String(it.locdate || '')
    if (!/^\d{8}$/.test(d) || String(it.isHoliday || 'Y') !== 'Y') continue
    out[d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8)] = String(it.dateName || '공휴일').trim()
  }
  return out
}

function restDeUrl (key, year) {
  const { qs } = require('./transit/common')
  return 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?' + qs({ serviceKey: key, solYear: year, numOfRows: 100, _type: 'json' })
}

/** 기본 목록이 이 해를 포함하는지 (없으면 "공휴일 정보 없음" 안내용) */
function isYearCovered (year, extra) {
  if (COVERED_YEARS.includes(year)) return true
  return !!extra && Object.keys(extra).some(k => k.startsWith(year + '-'))
}

/** fromKey 이후(포함) 가장 가까운 평일 공휴일 { key, name } */
function nextHoliday (fromKey, extra) {
  const all = { ...HOLIDAYS, ...(extra || {}) }
  const key = Object.keys(all).sort().find(k => {
    if (k < fromKey || !holidayName(k, extra)) return false
    const [y, m, d] = k.split('-').map(Number)
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    return wd !== 0 && wd !== 6
  })
  return key ? { key, name: holidayName(key, extra) } : null
}

/** 주말·공휴일이면 이유('주말' 또는 공휴일 이름), 아니면 null */
function skipReasonOf (dateKey, extra) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (wd === 0 || wd === 6) return '주말'
  return holidayName(dateKey, extra)
}

module.exports = { skipReasonOf, HOLIDAYS, COVERED_YEARS, holidayName, isYearCovered, nextHoliday, parseRestDe, restDeUrl, extraHasYear }
