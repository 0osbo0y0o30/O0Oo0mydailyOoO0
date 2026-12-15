// 교통 모듈 공통 도구 (순수 모듈)

/** 응답에서 한 건이면 객체, 여러 건이면 배열, 없으면 빈 값으로 오는 목록을 항상 배열로 */
function asArray (v) {
  if (v == null || v === '') return []
  return Array.isArray(v) ? v : [v]
}

/** 이름 비교용: 공백·괄호 내용·점·'역' 꼬리 제거, 소문자 */
function normName (s) {
  return String(s || '')
    .replace(/\(.*?\)/g, '')
    .replace(/[\s.·,\-_/]/g, '')
    .replace(/역$/, '')
    .toLowerCase()
}

/** 두 이름이 같은 곳을 가리키는지 (한쪽이 다른 쪽을 포함, 2글자 이상) */
function sameName (a, b) {
  const x = normName(a)
  const y = normName(b)
  if (x.length < 2 || y.length < 2) return x === y && x.length > 0
  return x === y || x.includes(y) || y.includes(x)
}

/** 노선 번호 비교용: 영숫자·한글만 */
function normRoute (s) {
  return String(s == null ? '' : s).replace(/[^0-9A-Za-z가-힣]/g, '').toLowerCase()
}

/** 공공 API 인증키: 이미 URL 인코딩된 키(Encoding 키)는 그대로, 아니면 인코딩 */
function encodeKey (key) {
  const k = String(key || '').trim()
  return /%[0-9A-Fa-f]{2}/.test(k) ? k : encodeURIComponent(k)
}

function qs (params) {
  return Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => k + '=' + (k === 'serviceKey' ? encodeKey(v) : encodeURIComponent(String(v))))
    .join('&')
}

/** 두 좌표 사이 거리(m) */
function distanceM (a, b) {
  if (!a || !b) return null
  const R = 6371000
  const rad = d => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.sqrt(h)))
}

/**
 * 오류 문구에서 비밀 값(키)을 지운다. 화면·로그에 키가 새지 않도록 모든 오류 메시지는 이 함수를 거친다.
 * @param {string} text
 * @param {string[]} secrets 지울 값들(키 원문)
 */
function redact (text, secrets) {
  let s = String(text == null ? '' : text)
  for (const v of secrets || []) {
    if (!v || String(v).length < 6) continue
    const raw = String(v)
    for (const form of [raw, encodeURIComponent(raw), encodeKey(raw)]) s = s.split(form).join('••••')
  }
  s = s.replace(/(serviceKey=)[^&\s"'<]+/gi, '$1••••')
  s = s.replace(/(KakaoAK\s+)\S+/gi, '$1••••')
  s = s.replace(/(\/api\/subway\/)[^/]+/gi, '$1••••')
  return s
}

/** 공공데이터포털 게이트웨이 오류(XML/JSON)를 한국어 한 줄로 */
function publicApiError (text) {
  const s = String(text || '')
  const pick = re => { const m = re.exec(s); return m ? m[1].trim() : null }
  const reason = pick(/<returnReasonCode>\s*(\d+)\s*<\/returnReasonCode>/) || pick(/"returnReasonCode"\s*:\s*"?(\d+)/)
  const auth = pick(/<returnAuthMsg>([^<]+)<\/returnAuthMsg>/) || pick(/<errMsg>([^<]+)<\/errMsg>/)
  const map = {
    12: '서비스가 없거나 주소가 바뀌었어요',
    20: '이 API의 활용신청이 필요해요 (공공데이터포털에서 "활용신청")',
    22: '오늘 호출 한도를 넘었어요',
    30: '등록되지 않은 인증키예요 (승인 직후라면 1시간쯤 기다려 주세요)',
    31: '인증키 사용 기간이 끝났어요',
    32: '등록되지 않은 IP예요'
  }
  if (reason && map[Number(reason)]) return map[Number(reason)]
  if (/SERVICE_KEY_IS_NOT_REGISTERED/i.test(s)) return map[30]
  if (/SERVICE_ACCESS_DENIED/i.test(s)) return map[20]
  if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS/i.test(s)) return map[22]
  if (auth) return auth
  return null
}

module.exports = { asArray, normName, sameName, normRoute, encodeKey, qs, distanceM, redact, publicApiError }
