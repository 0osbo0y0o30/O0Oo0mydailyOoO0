// 서울교통공사 지하철 알림정보 (지연·사고·무정차 등 공식 공지) (순수 모듈)
// 문서: https://www.data.go.kr/data/15144070/openapi.do  (공공데이터포털 인증키, 별도 활용신청 필요)
// 서울교통공사 운영 구간(1~8호선 중심) 공지만 있다. 공지가 없다고 "정상 운행"으로 단정하지 않는다.

const { asArray, qs } = require('./common')

function noticeUrl (key, fromYmd, toYmd) {
  return 'https://apis.data.go.kr/B553766/ntce/getNtceList?' + qs({
    serviceKey: key, dataType: 'JSON', pageNo: 1, numOfRows: 50,
    srchStartNoftOcrnYmd: fromYmd, srchEndNoftOcrnYmd: toYmd
  })
}

/** 'YYYY-MM-DDThh:mm:ss' 또는 'YYYY-MM-DD hh:mm:ss' (한국 시각) → ms */
function kstMs (s) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})[ T]?(\d{2})?:?(\d{2})?:?(\d{2})?/.exec(String(s || ''))
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) - 9, +(m[5] || 0), +(m[6] || 0))
}

function parseNotices (j) {
  const r = (j && (j.response || j)) || {}
  const h = r.header || {}
  const code = String(h.resultCode == null ? '' : h.resultCode)
  const items = asArray(r.body && r.body.items && (r.body.items.item || r.body.items))
  if (code && code !== '00' && code !== '0' && !items.length) {
    if (code === '03') return []
    throw new Error(String(h.resultMsg || '공지 조회 실패'))
  }
  return items.map(it => ({
    title: String(it.noftTtl || '').trim(),
    body: String(it.noftCn || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    lines: String(it.lineNmLst || '').split(',').map(s => s.trim()).filter(Boolean),
    at: kstMs(it.noftOcrnDt),
    from: kstMs(it.xcseSitnBgngDt),
    to: kstMs(it.xcseSitnEndDt),
    nonstop: String(it.nonstopYn || '') === 'Y',
    kind: String(it.noftSeCd || '')
  })).filter(n => n.title)
}

/**
 * 지금 유효하고 내 노선에 해당하는 공지 (최신 순, 최대 3개)
 * @param {string[]} lineNames 예: ['4호선', '2호선']
 */
function relevantNotices (list, lineNames, nowMs) {
  const want = (lineNames || []).map(s => s.replace(/\s/g, ''))
  return (list || [])
    .filter(n => !n.to || n.to >= nowMs)
    .filter(n => !n.from || n.from <= nowMs + 3 * 3600000)
    .filter(n => !want.length || n.lines.some(l => want.some(w => l.replace(/\s/g, '').includes(w) || w.includes(l.replace(/\s/g, '')))))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 3)
}

module.exports = { noticeUrl, parseNotices, relevantNotices, kstMs }
