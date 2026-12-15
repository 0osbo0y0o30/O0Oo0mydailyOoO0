// 하루 호출 횟수 관리 (순수 모듈). 무료 한도를 넘지 않도록 우리 쪽에서 먼저 멈춘다.
// 저장하는 것은 "오늘 몇 번 불렀는지" 숫자뿐이다 (응답 내용은 저장하지 않음).

// 공식 한도보다 낮게 잡는다 (docs/verification.md)
const LIMITS = {
  kakaoRoute: 800, // 카카오 대중교통 경로: 일 1,000건
  kakaoSearch: 3000, // 카카오 키워드 검색: 일 100,000건
  subway: 800, // 서울 실시간 지하철: 일 1,000건
  seoulBus: 800, // 서울 정류소정보조회(개발계정): 일 1,000건
  ggBus: 800, // 경기 버스도착·정류소(개발계정): 일 1,000건 기준으로 보수적으로
  notice: 300, // 서울교통공사 알림정보
  holiday: 50 // 특일정보
}

const NAMES = {
  kakaoRoute: '카카오 경로',
  kakaoSearch: '카카오 장소 검색',
  subway: '서울 지하철 실시간',
  seoulBus: '서울 버스',
  ggBus: '경기 버스',
  notice: '지하철 공지',
  holiday: '공휴일'
}

function fresh (q, dateKey) {
  return q && q.date === dateKey && q.counts ? q : { date: dateKey, counts: {} }
}

function canCall (q, api, dateKey) {
  return (fresh(q, dateKey).counts[api] || 0) < (LIMITS[api] || 500)
}

/** 새 객체를 돌려준다 */
function count (q, api, dateKey, n = 1) {
  const f = fresh(q, dateKey)
  return { date: dateKey, counts: { ...f.counts, [api]: (f.counts[api] || 0) + n } }
}

function usageText (q, dateKey) {
  const f = fresh(q, dateKey)
  const parts = Object.keys(LIMITS).filter(k => f.counts[k]).map(k => `${NAMES[k]} ${f.counts[k]}/${LIMITS[k]}`)
  return parts.length ? parts.join(' · ') : '오늘 호출 없음'
}

module.exports = { LIMITS, NAMES, canCall, count, usageText }
