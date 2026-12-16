// 서울 열린데이터광장 실시간 지하철 도착정보 (순수 모듈)
// 문서: https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do
// - 서울시 밖 역 구간은 제공되지 않는다 (예: 광명, 서동탄, 춘천 등)
// - recptnDt(정보 생성 시각)와 지금의 차이만큼 열차가 더 왔다고 보정해야 한다

const { asArray, normRoute } = require('./common')

const LINES = {
  1001: '1호선', 1002: '2호선', 1003: '3호선', 1004: '4호선', 1005: '5호선', 1006: '6호선', 1007: '7호선', 1008: '8호선', 1009: '9호선',
  1061: '중앙선', 1063: '경의중앙선', 1065: '공항철도', 1067: '경춘선', 1075: '수인분당선', 1077: '신분당선',
  1081: '경강선', 1092: '우이신설선', 1093: '서해선', 1094: '신림선', 1032: 'GTX-A'
}

function lineName (subwayId) {
  return LINES[Number(subwayId)] || (subwayId ? subwayId + '호선' : '지하철')
}

/** 역 이름 정리: 끝의 '역' 제거 (서울역은 '서울'), 괄호 제거 */
function stationQueryName (name) {
  let s = String(name || '').replace(/\(.*?\)/g, '').trim()
  s = s.replace(/\s+/g, '')
  if (s.length > 1 && s.endsWith('역')) s = s.slice(0, -1)
  return s
}

function arrivalUrl (key, station) {
  return 'http://swopenAPI.seoul.go.kr/api/subway/' + encodeURIComponent(String(key || '').trim()) +
    '/json/realtimeStationArrival/0/30/' + encodeURIComponent(stationQueryName(station))
}

/** '2026-12-15 08:01:02' 또는 '2026-12-15 08:01:02.0' (한국 시각) → ms */
function parseKstDateTime (s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s || ''))
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6])
}

/**
 * 한 열차의 남은 시간(초)과 정보 종류.
 * barvlDt(초)가 있으면 실시간, 없으면 도착 메시지·상태 코드로 추정.
 */
function etaOf (it, nowMs) {
  const recMs = parseKstDateTime(it.recptnDt)
  const lag = recMs ? Math.max(0, Math.round((nowMs - recMs) / 1000)) : 0
  const code = String(it.arvlCd || '')
  const msg = String(it.arvlMsg2 || '')
  const b = Number(it.barvlDt)
  if (code === '2') return { sec: null, kind: 'gone', lag } // 당역 출발 → 이미 떠남
  if (code === '0' || code === '1') return { sec: 0, kind: 'realtime', lag }
  if (Number.isFinite(b) && b > 0) return { sec: Math.max(0, b - lag), kind: 'realtime', lag }
  const mm = /(\d+)\s*분\s*(?:(\d+)\s*초)?\s*후/.exec(msg)
  if (mm) return { sec: Math.max(0, Number(mm[1]) * 60 + Number(mm[2] || 0) - lag), kind: 'realtime', lag }
  const ss = /(\d+)\s*초\s*후/.exec(msg)
  if (ss) return { sec: Math.max(0, Number(ss[1]) - lag), kind: 'realtime', lag }
  // 전역 상태: 3 전역출발, 4 전역진입, 5 전역도착 → 대략 1.5~2.5분
  const near = { 3: 90, 4: 150, 5: 120 }[code]
  if (near != null) return { sec: Math.max(0, near - lag), kind: 'estimated', lag }
  const st = /\[(\d+)\]\s*번째\s*전역/.exec(msg)
  if (st) return { sec: Math.max(0, Number(st[1]) * 120 + 60 - lag), kind: 'estimated', lag }
  return { sec: null, kind: 'unknown', lag }
}

/**
 * @returns {{ ok:boolean, error?:string, notCovered?:boolean, trains:Array }}
 *  train: { subwayId, line, updn, heading, dest, sec, kind, msg, last, express, recMs }
 */
function parseArrivals (j, nowMs) {
  const err = (j && (j.errorMessage || j)) || {}
  const list = asArray(j && j.realtimeArrivalList)
  if (!list.length) {
    const code = String(err.code || '')
    if (code === 'INFO-200') return { ok: false, notCovered: true, error: '이 역은 실시간 정보가 없어요 (서울시 밖 역이거나 이름이 달라요)', trains: [] }
    if (code === 'INFO-100') return { ok: false, error: '인증키가 올바르지 않아요', trains: [] }
    if (/ERROR-33[67]|트래픽/.test(code + (err.message || ''))) return { ok: false, error: '오늘 호출 한도를 넘었어요', trains: [] }
    return { ok: false, error: err.message ? String(err.message).slice(0, 60) : '도착 정보를 받지 못했어요', trains: [] }
  }
  const trains = list.map(it => {
    const e = etaOf(it, nowMs)
    return {
      subwayId: String(it.subwayId || ''),
      line: lineName(it.subwayId),
      updn: String(it.updnLine || ''),
      heading: String(it.trainLineNm || ''),
      dest: String(it.bstatnNm || ''),
      sec: e.sec,
      kind: e.kind,
      msg: String(it.arvlMsg2 || ''),
      last: String(it.lstcarAt || '') === '1',
      express: /급행|특급/.test(String(it.btrainSttus || '')),
      recMs: parseKstDateTime(it.recptnDt)
    }
  }).filter(t => t.kind !== 'gone')
  trains.sort((a, b) => (a.sec == null ? 1e9 : a.sec) - (b.sec == null ? 1e9 : b.sec))
  return { ok: true, trains }
}

/** 이 역에서 고를 수 있는 노선·방향 목록 (설정 화면용) */
function directionsOf (trains) {
  const map = new Map()
  for (const t of trains) {
    const k = t.subwayId + '|' + t.updn
    if (!map.has(k)) {
      const toward = (/-\s*(.+?)방면/.exec(t.heading) || [])[1]
      map.set(k, { subwayId: t.subwayId, line: t.line, updn: t.updn, label: `${t.line} ${t.updn}${toward ? ' · ' + toward + ' 방면' : t.dest ? ' · ' + t.dest + '행' : ''}` })
    }
  }
  return [...map.values()]
}

/** 설정한 노선·방향의 열차만, 가까운 순 */
function trainsFor (trains, stop) {
  return trains.filter(t => (!stop.subwayId || normRoute(t.subwayId) === normRoute(stop.subwayId)) && (!stop.updn || t.updn === stop.updn))
}

module.exports = { LINES, lineName, stationQueryName, arrivalUrl, parseKstDateTime, etaOf, parseArrivals, directionsOf, trainsFor }
