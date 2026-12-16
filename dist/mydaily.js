// My Daily 0.3.0 — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 `node tools/build.js` 를 실행하세요.
'use strict'
const __defs = {
  "busAlert": function (module, exports, require) {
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

  },
  "config": function (module, exports, require) {
// 설정 기본값과 검증 (순수 모듈). 키는 여기 두지 않는다 (secrets.js / Keychain).
// 설정은 이 아이폰의 로컬 파일에만 저장된다 (정류장 정보는 저장소에 올리지 않음).

const SETTINGS_VERSION = 2
const MAX_STOPS = 3

const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  // 집 앞 버스 정류장 (최대 3개, 위에 있을수록 먼저 표시)
  //  { kind:'bus', provider:'seoul'|'gg', id, no, name, region, routes:['5530'], walkMin }
  stops: [],
  // 주말·공휴일에는 자동 알림을 보내지 않음 (앱에서 "지금 보내기"는 항상 보냄)
  skipHolidays: true
}

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n)

/** 정류장 설정 하나를 검증·정리. 이상하면 null */
function cleanStop (s) {
  if (!s || typeof s !== 'object' || s.kind !== 'bus') return null
  if (s.provider !== 'seoul' && s.provider !== 'gg') return null
  if (!str(s.id, 20) || !str(s.name, 40)) return null
  const walk = Number(s.walkMin)
  const walkMin = Number.isFinite(walk) && walk >= 0 && walk <= 60 ? Math.round(walk) : 5
  const routes = Array.isArray(s.routes) ? s.routes.map(r => str(r, 20)).filter(Boolean).slice(0, 10) : []
  return { kind: 'bus', provider: s.provider, id: str(s.id, 20), no: str(s.no, 10), name: str(s.name, 40), region: str(s.region, 20), routes, walkMin }
}

/** 저장된 값(일부 손상·예전 형식 가능)을 기본값과 합친다 */
function mergeSettings (saved) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  if (!saved || typeof saved !== 'object') return out
  // 예전(0.2) 설정: transit.toWork 의 버스 정류장을 그대로 가져온다
  const list = Array.isArray(saved.stops) ? saved.stops : (saved.transit && Array.isArray(saved.transit.toWork) ? saved.transit.toWork : [])
  out.stops = list.map(cleanStop).filter(Boolean).slice(0, MAX_STOPS)
  if (typeof saved.skipHolidays === 'boolean') out.skipHolidays = saved.skipHolidays
  return out
}

module.exports = { SETTINGS_VERSION, MAX_STOPS, DEFAULT_SETTINGS, cleanStop, mergeSettings }

  },
  "fetch": function (module, exports, require) {
// 버스·공휴일 데이터 가져오기 (Scriptable 전역 사용: Request, Timer, Location)
//
// - 키는 secrets.js(Keychain)에서만 읽는다. 오류 문구는 safeMessage()로 키를 지운다.
// - 하루 호출 수를 세어 무료 한도 전에 멈춘다 (transit/quota.js). 응답 내용은 저장하지 않는다.

const Sec = require('./secrets')
const B = require('./transit/bus')
const Q = require('./transit/quota')
const H = require('./holidays')
const { publicApiError, distanceM } = require('./transit/common')
const { seoulDateKey } = require('./time')

// Scriptable 에는 setTimeout 이 없으므로 Timer.schedule(ms, repeats, fn) 을 쓴다
// https://scriptable.app/docs/reference/timer/
function later (ms, fn) {
  if (typeof Timer !== 'undefined') return Timer.schedule(ms, false, fn)
  return setTimeout(fn, ms)
}
function cancel (t) {
  if (t && typeof t.invalidate === 'function') t.invalidate()
  else if (t) clearTimeout(t)
}
function withTimeout (promise, seconds, message) {
  let timer
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { timer = later(seconds * 1000, () => reject(new Error(message))) })
  ]).finally(() => cancel(timer))
}

/** 요청 하나 → JSON. 오류는 키가 지워진 한국어 문구 */
async function http (url, { timeoutS = 10 } = {}) {
  const req = new Request(url)
  req.timeoutInterval = timeoutS
  let text
  try {
    text = await withTimeout(req.loadString(), timeoutS + 1, '응답 시간 초과')
  } catch (e) {
    throw new Error(Sec.safeMessage(e).replace(/^Error:\s*/, '') || '네트워크 오류')
  }
  const status = req.response && req.response.statusCode
  let json = null
  try { json = JSON.parse(text) } catch (e) { /* XML 오류 응답 등 */ }
  if (status === 401 || status === 403) throw new Error('인증 실패 (키·활용신청을 확인해 주세요)')
  if (status === 429) throw new Error('호출 한도를 넘었어요')
  if (!json) throw new Error(publicApiError(text) || ('응답 형식 오류' + (status ? ' (HTTP ' + status + ')' : '')))
  if (status && status >= 400) throw new Error('HTTP ' + status)
  return json
}

/** 호출 수 세기 + 한도 확인 */
function quotaGuard (store, now) {
  const day = seoulDateKey(now)
  let q = store.loadQuota()
  let dirty = false
  return {
    take (api) {
      if (!Q.canCall(q, api, day)) throw new Error(`${Q.NAMES[api]} 오늘 호출 한도에 가까워 멈췄어요`)
      q = Q.count(q, api, day)
      dirty = true
    },
    save () { if (dirty) store.saveQuota(q) },
    usage: () => Q.usageText(q, day)
  }
}

function needKey () {
  const key = Sec.get('dataGoKr')
  if (!key) throw new Error('공공데이터포털 키를 먼저 넣어 주세요')
  return key
}

/** 정류장 한 곳의 실시간 도착 → { stop, ok, error, arrivals, fetchedAt } */
async function stopArrivals (stop, key, guard, timeoutS) {
  const entry = { stop, ok: false, error: null, arrivals: [], fetchedAt: null }
  try {
    if (!key) throw new Error('공공데이터포털 키 없음')
    if (stop.provider === 'seoul') {
      guard.take('seoulBus')
      entry.arrivals = B.parseSeoulArrivals(await http(B.seoulArrivalUrl(key, stop.id), { timeoutS }))
    } else {
      guard.take('ggBus')
      entry.arrivals = B.parseGgArrivals(await http(B.ggArrivalUrl(key, stop.id), { timeoutS }))
    }
    entry.ok = true
    entry.fetchedAt = Date.now()
  } catch (e) {
    entry.error = Sec.safeMessage(e).replace(/^Error:\s*/, '')
  }
  return entry
}

/** 등록한 정류장 전부 동시에 */
async function loadAllStops (store, stops, timeoutS = 12) {
  const key = Sec.get('dataGoKr')
  const guard = quotaGuard(store, new Date())
  const results = await Promise.all(stops.map(s => stopArrivals(s, key, guard, timeoutS)))
  guard.save()
  return results
}

/** 현재 위치 (정류장 검색을 가까운 순으로 정렬할 때만 사용, 저장하지 않음) */
async function currentLocation (timeoutS = 6) {
  try {
    Location.setAccuracyToHundredMeters()
    const loc = await withTimeout(Location.current(), timeoutS, '위치 시간 초과')
    if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) return { lat: loc.latitude, lon: loc.longitude }
  } catch (e) { /* 권한 거부·시간 초과 → 정렬 없이 */ }
  return null
}

/** 서울·경기 정류장 동시 검색 → 가까운 순 (near 가 있으면) */
async function searchBusStops (store, name, near) {
  const key = needKey()
  const guard = quotaGuard(store, new Date())
  const errors = []
  const run = async (api, url, parse) => {
    try {
      guard.take(api)
      return parse(await http(url, { timeoutS: 12 }))
    } catch (e) {
      errors.push((api === 'seoulBus' ? '서울: ' : '경기: ') + Sec.safeMessage(e).replace(/^Error:\s*/, ''))
      return []
    }
  }
  const [a, b] = await Promise.all([
    run('seoulBus', B.seoulSearchUrl(key, name), B.parseSeoulStations),
    run('ggBus', B.ggSearchUrl(key, name), B.parseGgStations)
  ])
  guard.save()
  const all = [...a, ...b].map(s => ({ ...s, distance: near ? distanceM(near, s) : null }))
  if (near) all.sort((x, y) => (x.distance == null ? 1e12 : x.distance) - (y.distance == null ? 1e12 : y.distance))
  return { stops: all.slice(0, 20), errors }
}

/** 정류장을 지나는 노선 목록 (노선 고르기) */
async function busRoutesAt (store, stop) {
  const key = needKey()
  const guard = quotaGuard(store, new Date())
  try {
    if (stop.provider === 'seoul') {
      guard.take('seoulBus')
      return B.parseSeoulArrivals(await http(B.seoulArrivalUrl(key, stop.id), { timeoutS: 12 })).map(a => ({ route: a.route, dest: a.dest }))
    }
    guard.take('ggBus')
    return B.parseGgRoutes(await http(B.ggRoutesUrl(key, stop.id), { timeoutS: 12 }))
  } finally {
    guard.save()
  }
}

/** 키 연결 테스트 → [{ label, ok, message }] */
async function testKey (store) {
  const key = Sec.get('dataGoKr')
  if (!key) return [{ label: '키', ok: false, message: '저장된 키가 없어요' }]
  const guard = quotaGuard(store, new Date())
  const results = []
  const t = async (label, api, fn) => {
    try {
      guard.take(api)
      results.push({ label, ok: true, message: await fn() })
    } catch (e) {
      results.push({ label, ok: false, message: Sec.safeMessage(e).replace(/^Error:\s*/, '') })
    }
  }
  const year = Number(seoulDateKey(new Date()).slice(0, 4))
  await t('서울 버스', 'seoulBus', async () => `정류장 ${B.parseSeoulStations(await http(B.seoulSearchUrl(key, '서울역'))).length}곳 검색됨`)
  await t('경기 버스', 'ggBus', async () => `정류장 ${B.parseGgStations(await http(B.ggSearchUrl(key, '수원역'))).length}곳 검색됨`)
  await t('공휴일(특일정보)', 'holiday', async () => `${year}년 공휴일 ${Object.keys(H.parseRestDe(await http(H.restDeUrl(key, year)))).length}일`)
  guard.save()
  return results
}

/**
 * 특일정보 API 공휴일 (올해·내년). 30일마다 갱신. 키가 없거나 실패하면 저장된 목록·기본 목록.
 * @returns {object|null} { 'YYYY-MM-DD': 이름 }
 */
async function loadHolidays ({ store, now, allowFetch }) {
  const c = store.loadHolidays() || { years: {} }
  if (!c.years) c.years = {}
  const year = Number(seoulDateKey(now).slice(0, 4))
  const key = allowFetch ? Sec.get('dataGoKr') : null
  if (key) {
    const guard = quotaGuard(store, now)
    let changed = false
    for (const y of [year, year + 1]) {
      const got = c.years[y]
      if (got && now.getTime() - got.fetchedAt < 30 * 86400000) continue
      try {
        guard.take('holiday')
        const items = H.parseRestDe(await http(H.restDeUrl(key, y), { timeoutS: 8 }))
        // 0건이면 아직 발표 전 → 기본 목록 유지 (저장하지 않음)
        if (Object.keys(items).length) { c.years[y] = { fetchedAt: now.getTime(), items }; changed = true }
      } catch (e) { /* 다음에 다시 시도 */ }
    }
    guard.save()
    if (changed) store.saveHolidays(c)
  }
  const merged = {}
  for (const y of Object.keys(c.years)) Object.assign(merged, c.years[y].items || {})
  return Object.keys(merged).length ? merged : null
}

module.exports = { http, withTimeout, quotaGuard, loadAllStops, currentLocation, searchBusStops, busRoutesAt, testKey, loadHolidays }

  },
  "holidays": function (module, exports, require) {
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

module.exports = { HOLIDAYS, COVERED_YEARS, holidayName, isYearCovered, nextHoliday, parseRestDe, restDeUrl, extraHasYear }

  },
  "main": function (module, exports, require) {
// My Daily 진입점. 로더가 run(ctx)를 호출한다.
//
// ctx (로더가 만들어 넘김):
//   loader:  { version, repo, branch }
//   code:    { version, hash }            지금 실행 중인 코드
//   update:  { latest, lastCheckAt, lastCheckError }
//   loadMethod: 'importModule' | 'function'
//   usedFallback: boolean
//   storageDir: string                    FileManager.local() 안의 My Daily 전용 폴더
//
// 실행 위치별 분기
//   단축어(자동화)  → 집 앞 버스 도착을 조회해 아이폰 알림 1개 (주말·공휴일은 건너뜀, 입력 "force" 면 항상)
//   앱             → 설정 화면 (정류장·키·지금 알림 보내기)
//   위젯           → 더 이상 쓰지 않음 안내

const { createStore } = require('./store')
const { runApp } = require('./ui/app')
const F = require('./fetch')
const A = require('./busAlert')
const Q = require('./transit/quota')
const { seoulDateKey } = require('./time')

const NOTI_ID = 'mydaily.bus'

function forced () {
  const q = args.queryParameters || {}
  const sp = args.shortcutParameter
  const v = String(q.force || q.mode || (typeof sp === 'string' ? sp : '') || '').trim().toLowerCase()
  return ['force', 'now', '1', 'true', '지금'].includes(v)
}

/** 조회 → 알림. 같은 identifier 라 새 알림이 이전 알림을 바꿔 쓴다 */
async function sendBusAlert (store) {
  const settings = store.loadSettings()
  const results = await F.loadAllStops(store, settings.stops)
  const msg = A.buildMessage({ nowMs: Date.now(), results })
  const n = new Notification()
  n.identifier = NOTI_ID
  n.threadIdentifier = NOTI_ID
  n.title = msg.title
  n.body = msg.body
  n.openURL = URLScheme.forRunningScript()
  await n.schedule()
  return msg
}

function retiredWidget () {
  const w = new ListWidget()
  const t = w.addText('My Daily')
  t.font = Font.boldSystemFont(15)
  w.addSpacer(6)
  const b = w.addText('이제 위젯 대신 출근 시간 알림으로 버스를 알려 드려요. 길게 눌러 위젯을 제거해 주세요.')
  b.font = Font.systemFont(12)
  b.textColor = Color.gray()
  w.url = URLScheme.forRunningScript()
  return w
}

async function run (ctx) {
  const fm = FileManager.local()
  const store = createStore(fm, ctx.storageDir)

  if (config.runsInWidget) {
    Script.setWidget(retiredWidget())
    return
  }

  if (config.runsInApp) {
    await runApp({
      ctx,
      store,
      settings: () => store.loadSettings(),
      saveSettings: s => store.saveSettings(s),
      sendNow: () => sendBusAlert(store),
      usage: () => Q.usageText(store.loadQuota(), seoulDateKey(new Date()))
    })
    return
  }

  // 단축어·자동화·Siri
  const now = new Date()
  const settings = store.loadSettings()
  if (settings.skipHolidays && !forced()) {
    const extra = await F.loadHolidays({ store, now, allowFetch: true }).catch(() => null)
    const why = A.skipReason(seoulDateKey(now), extra)
    if (why) {
      Script.setShortcutOutput(`오늘은 쉬는 날(${why})이라 버스 알림을 보내지 않았어요`)
      return
    }
  }
  const msg = await sendBusAlert(store)
  Script.setShortcutOutput(msg.title + '\n' + msg.body)
}

module.exports = { run, sendBusAlert }

  },
  "secrets": function (module, exports, require) {
// API 키 보관 (Scriptable Keychain). 키는 이 아이폰의 암호화된 Keychain에만 저장한다.
// 화면에는 "저장됨/없음"만 보이고 값은 절대 표시하지 않는다. 오류 문구는 redact() 를 거친다.
// https://scriptable.app/docs/reference/keychain/

const { redact } = require('./transit/common')

const KEYS = {
  dataGoKr: {
    id: 'mydaily.key.dataGoKr',
    label: '공공데이터포털 인증키',
    use: '서울·경기 버스 실시간 도착 · 공휴일',
    check: v => v.length >= 20 ? null : '공공데이터포털 "일반 인증키(Decoding)"를 그대로 붙여넣어 주세요.'
  }
}

// 예전 버전(0.2)에서 쓰던 키. 지금은 쓰지 않으며 앱에서 지울 수 있다.
const LEGACY_KEYS = { kakao: 'mydaily.key.kakao', seoulSubway: 'mydaily.key.seoulSubway' }

function kc () {
  return typeof Keychain !== 'undefined' ? Keychain : null
}

function get (name) {
  const k = kc()
  const id = KEYS[name] && KEYS[name].id
  if (!k || !id) return null
  try {
    if (!k.contains(id)) return null
    const v = k.get(id)
    return v ? String(v) : null
  } catch (e) {
    return null
  }
}

function has (name) {
  return !!get(name)
}

/** 저장. 앞뒤 공백·줄바꿈 제거. 형식이 의심스러우면 경고 문구를 돌려준다(저장은 함) */
function set (name, value) {
  const v = String(value || '').replace(/\s+/g, '')
  if (!v) throw new Error('비어 있어요')
  kc().set(KEYS[name].id, v)
  return KEYS[name].check(v)
}

function remove (name) {
  const k = kc()
  if (k && k.contains(KEYS[name].id)) k.remove(KEYS[name].id)
}

function removeAll () {
  for (const n of Object.keys(KEYS)) remove(n)
}

function legacyIds () {
  const k = kc()
  return k ? Object.values(LEGACY_KEYS).filter(id => { try { return k.contains(id) } catch (e) { return false } }) : []
}

function removeLegacy () {
  const k = kc()
  for (const id of legacyIds()) k.remove(id)
}

/** 저장된 모든 키 값 (오류 문구에서 지우기용) */
function allValues () {
  const k = kc()
  const legacy = legacyIds().map(id => { try { return k.get(id) } catch (e) { return null } })
  return [...Object.keys(KEYS).map(get), ...legacy].filter(Boolean)
}

/** 오류를 화면에 보여도 되는 문구로 */
function safeMessage (e) {
  return redact(String((e && e.message) || e || '알 수 없는 오류'), allValues()).slice(0, 140)
}

module.exports = { KEYS, LEGACY_KEYS, get, has, set, remove, removeAll, legacyIds, removeLegacy, allValues, safeMessage }

  },
  "status": function (module, exports, require) {
// 로더 상태 → 화면 문구 (순수 함수)

/**
 * @param {{latest?:{hash:string,version:string}, lastCheckError?:string|null, lastCheckAt?:number}|undefined} update
 * @param {{hash:string, version:string}} code 지금 실행 중인 코드
 * @returns {{text:string, level:'ok'|'info'|'warn'}}
 */
function updateStatusText (update, code) {
  const u = update || {}
  if (u.latest && u.latest.hash && u.latest.hash !== code.hash) {
    return { text: `새 버전 ${u.latest.version} 있음 · 앱에서 열면 설치`, level: 'warn' }
  }
  if (u.lastCheckError) {
    return { text: '확인 실패 · 받아 둔 버전으로 실행', level: 'warn' }
  }
  if (u.latest) return { text: '최신 버전', level: 'ok' }
  return { text: '아직 확인 안 함', level: 'info' }
}

module.exports = { updateStatusText }

  },
  "store": function (module, exports, require) {
// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')

// quota: 오늘 API 호출 횟수(숫자만) · holidays: 특일정보 API 공휴일 목록
const FILES = { settings: 'settings.json', quota: 'quota.json', holidays: 'holidays.json' }
// 예전 버전(0.1~0.2)이 남긴 파일: 출퇴근 기록·날씨·공지 임시 저장
const LEGACY = ['state.json', 'weather-cache.json', 'notice-cache.json']

function createStore (fm, dir) {
  const path = name => fm.joinPath(dir, name)
  function read (name) {
    try {
      if (fm.fileExists(path(name))) return JSON.parse(fm.readString(path(name)))
    } catch (e) { /* 손상된 파일은 없는 것으로 */ }
    return null
  }
  function write (name, obj) {
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true)
    fm.writeString(path(name), JSON.stringify(obj))
  }
  function remove (name) {
    if (fm.fileExists(path(name))) fm.remove(path(name))
  }
  return {
    loadSettings: () => mergeSettings(read(FILES.settings)),
    saveSettings: s => write(FILES.settings, s),
    loadQuota: () => read(FILES.quota),
    saveQuota: q => write(FILES.quota, q),
    loadHolidays: () => read(FILES.holidays),
    saveHolidays: h => write(FILES.holidays, h),
    resetSettings: () => remove(FILES.settings),
    hasLegacy: () => LEGACY.some(n => fm.fileExists(path(n))),
    removeLegacy: () => LEGACY.forEach(remove)
  }
}

module.exports = { createStore, FILES, LEGACY }

  },
  "time": function (module, exports, require) {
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
function formatTime (date) {
  const p = seoulParts(date)
  return `${pad2(p.hour)}:${pad2(p.minute)}`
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

  },
  "transit/bus": function (module, exports, require) {
// 버스 정류장 검색·실시간 도착 (순수 모듈)
// 서울: 공공데이터포털 "서울특별시_정류소정보조회" (getStationByName, getStationByUid) — resultType=json 지원
//       https://www.data.go.kr/data/15000303/openapi.do
// 경기: 공공데이터포털 "경기도_정류소 조회"·"경기도_버스도착정보 조회" v2 — format=json
//       https://www.data.go.kr/data/15080666/openapi.do , https://www.data.go.kr/data/15080346/openapi.do

const { asArray, qs, normRoute } = require('./common')

const SEOUL = 'http://ws.bus.go.kr/api/rest/stationinfo'
const GG_STATION = 'https://apis.data.go.kr/6410000/busstationservice/v2'
const GG_ARRIVAL = 'https://apis.data.go.kr/6410000/busarrivalservice/v2'

const seoulSearchUrl = (key, name) => SEOUL + '/getStationByName?' + qs({ serviceKey: key, stSrch: name, resultType: 'json' })
const seoulArrivalUrl = (key, arsId) => SEOUL + '/getStationByUid?' + qs({ serviceKey: key, arsId, resultType: 'json' })
const ggSearchUrl = (key, name) => GG_STATION + '/getBusStationListv2?' + qs({ serviceKey: key, keyword: name, format: 'json' })
const ggRoutesUrl = (key, stationId) => GG_STATION + '/getBusStationViaRouteListv2?' + qs({ serviceKey: key, stationId, format: 'json' })
const ggArrivalUrl = (key, stationId) => GG_ARRIVAL + '/getBusArrivalListv2?' + qs({ serviceKey: key, stationId, format: 'json' })

const SEOUL_HEADER = {
  0: null,
  1: '시스템 오류',
  2: '잘못된 요청',
  3: '정류소를 찾을 수 없어요',
  4: '결과가 없어요',
  6: '실시간 정보를 읽을 수 없어요',
  7: '결과가 없어요',
  8: '운행이 끝났어요'
}

function seoulBody (j) {
  const r = (j && (j.ServiceResult || j)) || {}
  const h = r.msgHeader || {}
  const code = Number(h.headerCd)
  const items = asArray(r.msgBody && r.msgBody.itemList)
  return { code, msg: h.headerMsg, items }
}

function ggBody (j, listKey) {
  const r = (j && (j.response || j)) || {}
  const h = r.msgHeader || {}
  const code = Number(h.resultCode)
  const items = asArray(r.msgBody && r.msgBody[listKey])
  return { code, msg: h.resultMessage, items }
}

/** 서울 정류장 검색 결과 → [{ provider:'seoul', id:arsId, name, no, lat, lon, region }] */
function parseSeoulStations (j) {
  const b = seoulBody(j)
  if (b.code && b.code !== 4 && b.code !== 7 && !b.items.length) throw new Error(SEOUL_HEADER[b.code] || String(b.msg || '서울 정류장 검색 실패'))
  return b.items.map(it => ({
    provider: 'seoul',
    id: String(it.arsId || ''),
    no: String(it.arsId || ''),
    name: String(it.stNm || ''),
    lat: Number(it.tmY),
    lon: Number(it.tmX),
    region: '서울'
  })).filter(s => s.id && s.id !== '0' && s.name)
}

/** 경기 정류장 검색 결과 */
function parseGgStations (j) {
  const b = ggBody(j, 'busStationList')
  if (b.code && b.code !== 4 && !b.items.length) throw new Error(String(b.msg || '경기 정류장 검색 실패'))
  return b.items.map(it => ({
    provider: 'gg',
    id: String(it.stationId || ''),
    no: it.mobileNo ? String(it.mobileNo).trim() : '',
    name: String(it.stationName || ''),
    lat: Number(it.y),
    lon: Number(it.x),
    region: String(it.regionName || '경기')
  })).filter(s => s.id && s.name)
}

/** 경기 정류장 경유 노선 (설정 화면 노선 고르기) */
function parseGgRoutes (j) {
  const b = ggBody(j, 'busRouteList')
  return b.items.map(it => ({ route: String(it.routeName == null ? '' : it.routeName), dest: String(it.routeDestName || '') })).filter(r => r.route)
}

/**
 * 서울 도착 메시지 → { sec, stopsAway, status }
 * 예: '2분후[2번째 전]', '3분12초후[1번째 전]', '곧 도착', '운행종료', '출발대기', '회차대기'
 */
function parseArrMsg (msg) {
  const s = String(msg || '').trim()
  if (!s) return { sec: null, stopsAway: null, status: 'none' }
  if (/운행\s*종료/.test(s)) return { sec: null, stopsAway: null, status: 'end' }
  if (/출발\s*대기|회차\s*대기|차고지/.test(s)) return { sec: null, stopsAway: null, status: 'wait' }
  if (/곧\s*도착/.test(s)) return { sec: 30, stopsAway: 0, status: 'run' }
  const m = /(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?\s*후/.exec(s)
  const st = /\[(\d+)\s*번째/.exec(s)
  if (m && (m[1] || m[2])) return { sec: Number(m[1] || 0) * 60 + Number(m[2] || 0), stopsAway: st ? Number(st[1]) : null, status: 'run' }
  return { sec: null, stopsAway: st ? Number(st[1]) : null, status: 'unknown' }
}

/**
 * 서울 정류장 도착 → [{ route, dest, buses:[{sec, stopsAway, last, full}], status, firstTm, lastTm, term }]
 */
function parseSeoulArrivals (j) {
  const b = seoulBody(j)
  if (b.code && !b.items.length) throw new Error(SEOUL_HEADER[b.code] || String(b.msg || '서울 버스 도착 정보 실패'))
  return b.items.map(it => {
    const buses = []
    let status = 'run'
    for (const n of [1, 2]) {
      const a = parseArrMsg(it['arrmsg' + n])
      if (n === 1 && a.status !== 'run' && a.status !== 'unknown') status = a.status
      let sec = a.sec
      if (sec == null && a.status !== 'end' && a.status !== 'wait' && Number(it['traTime' + n]) > 0) sec = Number(it['traTime' + n])
      if (sec != null) buses.push({ sec, stopsAway: a.stopsAway, last: String(it['isLast' + n]) === '1', full: String(it['isFullFlag' + n]) === '1' })
    }
    return {
      route: String(it.rtNm || it.busRouteAbrv || ''),
      dest: String(it.adirection || ''),
      buses,
      status: buses.length ? 'run' : status === 'run' ? 'none' : status,
      firstTm: hhmmOf(it.firstTm),
      lastTm: hhmmOf(it.lastTm),
      term: Number(it.term || it.Term) || null
    }
  }).filter(r => r.route)
}

/** 경기 정류장 도착 */
function parseGgArrivals (j) {
  const b = ggBody(j, 'busArrivalList')
  if (b.code && b.code !== 4 && !b.items.length) throw new Error(String(b.msg || '경기 버스 도착 정보 실패'))
  return b.items.map(it => {
    const buses = []
    for (const n of [1, 2]) {
      const p = it['predictTime' + n]
      if (p === '' || p == null || !Number.isFinite(Number(p))) continue
      const seats = Number(it['remainSeatCnt' + n])
      buses.push({ sec: Number(p) * 60, stopsAway: Number(it['locationNo' + n]) || null, last: false, seats: Number.isFinite(seats) && seats >= 0 ? seats : null })
    }
    const flag = String(it.flag || '')
    return {
      route: String(it.routeName == null ? '' : it.routeName),
      dest: String(it.routeDestName || ''),
      buses,
      status: buses.length ? 'run' : flag === 'STOP' ? 'end' : flag === 'WAIT' ? 'wait' : 'none'
    }
  }).filter(r => r.route)
}

function hhmmOf (v) {
  const s = String(v || '').replace(/\D/g, '')
  if (s.length < 4) return null
  return s.slice(0, 2) + ':' + s.slice(2, 4)
}

/** 설정한 노선만 (비어 있으면 전부) */
function routesFor (arrivals, stop) {
  const want = (stop.routes || []).map(normRoute)
  if (!want.length) return arrivals
  return arrivals.filter(a => want.includes(normRoute(a.route)))
}

module.exports = {
  seoulSearchUrl,
  seoulArrivalUrl,
  ggSearchUrl,
  ggRoutesUrl,
  ggArrivalUrl,
  parseSeoulStations,
  parseGgStations,
  parseGgRoutes,
  parseArrMsg,
  parseSeoulArrivals,
  parseGgArrivals,
  routesFor
}

  },
  "transit/common": function (module, exports, require) {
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

  },
  "transit/quota": function (module, exports, require) {
// 하루 호출 횟수 관리 (순수 모듈). 무료 한도를 넘지 않도록 우리 쪽에서 먼저 멈춘다.
// 저장하는 것은 "오늘 몇 번 불렀는지" 숫자뿐이다 (응답 내용은 저장하지 않음).

// 공식 한도보다 낮게 잡는다 (docs/verification.md)
const LIMITS = {
  seoulBus: 800, // 서울 정류소정보조회(개발계정): 일 1,000건
  ggBus: 800, // 경기 버스도착·정류소(개발계정): 일 1,000건 기준으로 보수적으로
  holiday: 50 // 특일정보
}

const NAMES = {
  seoulBus: '서울 버스',
  ggBus: '경기 버스',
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

  },
  "ui/app": function (module, exports, require) {
// 앱 화면 (Scriptable 앱에서 My Daily 를 눌렀을 때) — 집 앞 버스 알림 설정
// Scriptable 전역 사용: UITable, Alert, Safari

const K = require('./kit')
const Sec = require('../secrets')
const F = require('../fetch')
const { MAX_STOPS, cleanStop } = require('../config')
const { updateStatusText } = require('../status')

const DOCS = 'https://github.com/0osbo0y0o30/O0Oo0mydailyOoO0/blob/main/docs/'

function stopLabel (s) {
  return `${s.name}${s.no ? ' (' + s.no + ')' : ''}`
}
function stopNote (s) {
  return `${s.provider === 'seoul' ? '서울' : '경기'} · 걸어서 ${s.walkMin}분 · ${s.routes.length ? '노선 ' + s.routes.join(', ') : '모든 노선'}`
}

/** 노선 여러 개 고르기. 취소하면 null, 빈 배열이면 "모든 노선" */
async function pickRoutes (env, stop, current) {
  let list
  try {
    list = await F.busRoutesAt(env.store, stop)
  } catch (e) {
    await K.notice('노선을 불러오지 못했어요', Sec.safeMessage(e) + '\n\n모든 노선을 알림에 넣을게요. 나중에 다시 고를 수 있어요.')
    return current || []
  }
  const seen = new Set()
  list = list.filter(r => !seen.has(r.route) && seen.add(r.route))
  if (!list.length) return current || []
  const chosen = new Set(current || [])
  for (;;) {
    const opts = list.map(r => (chosen.has(r.route) ? '[선택] ' : '') + r.route + (r.dest ? ' → ' + r.dest : ''))
    opts.unshift(chosen.size ? `완료 (${chosen.size}개)` : '완료 (모든 노선)')
    const i = await K.choose('탈 노선 고르기', opts, '누를 때마다 선택/해제돼요. 다 고르면 "완료"')
    if (i === -1) return null
    if (i === 0) return [...chosen]
    const r = list[i - 1].route
    if (chosen.has(r)) chosen.delete(r)
    else chosen.add(r)
  }
}

async function askWalk (current) {
  const v = await K.ask('정류장까지 걷는 시간(분)', '이 시간보다 먼저 오는 버스는 "못 탐"으로 보고, 탈 수 있는 첫 차 기준으로 출발 시각을 알려 드려요.', String(current == null ? 5 : current), '5')
  if (v == null) return null
  const n = Math.round(Number(String(v).replace(/[^\d.]/g, '')))
  if (!Number.isFinite(n) || n < 0 || n > 60) { await K.notice('0~60 사이 숫자로 넣어 주세요'); return null }
  return n
}

async function addStop (env) {
  if (!Sec.has('dataGoKr')) { await K.notice('키가 먼저 필요해요', '"공공데이터포털 인증키"를 먼저 넣어 주세요.'); return }
  const settings = env.settings()
  if (settings.stops.length >= MAX_STOPS) { await K.notice(`정류장은 ${MAX_STOPS}곳까지예요`); return }
  const name = await K.ask('정류장 이름 검색', '정류장 이름 일부를 넣어 주세요. 집 근처에서 검색하면 가까운 순으로 보여요.', '', '정류장 이름')
  if (!name || !name.trim()) return
  const near = await F.currentLocation(5)
  let r
  try {
    r = await F.searchBusStops(env.store, name.trim(), near)
  } catch (e) {
    await K.notice('검색하지 못했어요', Sec.safeMessage(e)); return
  }
  if (!r.stops.length) {
    await K.notice('검색 결과가 없어요', (r.errors.join('\n') || '이름을 바꿔 다시 검색해 보세요.'))
    return
  }
  const opts = r.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.region}${s.distance != null ? ' · ' + (s.distance < 1000 ? Math.round(s.distance) + 'm' : (s.distance / 1000).toFixed(1) + 'km') : ''}`)
  const i = await K.choose('정류장 고르기', opts, '같은 이름이 여러 개면 정류장 번호·거리로 구분하세요. (길 건너편은 번호가 달라요)' + (r.errors.length ? '\n' + r.errors.join('\n') : ''))
  if (i < 0) return
  const picked = r.stops[i]
  const stop = { kind: 'bus', provider: picked.provider, id: picked.id, no: picked.no, name: picked.name, region: picked.region, routes: [], walkMin: 5 }
  const routes = await pickRoutes(env, stop, [])
  if (routes == null) return
  stop.routes = routes
  const walk = await askWalk(5)
  if (walk != null) stop.walkMin = walk
  const s = env.settings()
  const clean = cleanStop(stop)
  if (!clean) { await K.notice('저장하지 못했어요'); return }
  s.stops = [...s.stops, clean].slice(0, MAX_STOPS)
  env.saveSettings(s)
}

async function editStop (env, idx) {
  const s = env.settings()
  const stop = s.stops[idx]
  if (!stop) return
  const opts = ['걷는 시간 바꾸기', '노선 다시 고르기']
  if (idx > 0) opts.push('맨 위로')
  opts.push('삭제')
  const i = await K.choose(stopLabel(stop), opts, stopNote(stop))
  if (i < 0) return
  const op = opts[i]
  if (op === '걷는 시간 바꾸기') {
    const w = await askWalk(stop.walkMin)
    if (w == null) return
    stop.walkMin = w
  } else if (op === '노선 다시 고르기') {
    const r = await pickRoutes(env, stop, stop.routes)
    if (r == null) return
    stop.routes = r
  } else if (op === '맨 위로') {
    s.stops.splice(idx, 1)
    s.stops.unshift(stop)
  } else {
    if (!await K.confirm('정류장 삭제', stopLabel(stop), '삭제', true)) return
    s.stops.splice(idx, 1)
  }
  env.saveSettings(s)
}

async function keyMenu (env) {
  const has = Sec.has('dataGoKr')
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('키 받는 방법 (안내 문서)')
  const i = await K.choose('공공데이터포털 인증키', opts, has ? '저장됨 (값은 보여 주지 않아요)' : '아직 없어요')
  if (i < 0) return
  const op = opts[i]
  if (op === '키 넣기' || op === '키 바꾸기') {
    const a = new Alert()
    a.title = '공공데이터포털 인증키'
    a.message = '"일반 인증키(Decoding)"를 복사해 붙여넣어 주세요. 이 아이폰의 Keychain 에만 저장돼요.'
    a.addSecureTextField('인증키', '')
    a.addAction('저장')
    a.addCancelAction('취소')
    if ((await a.presentAlert()) === -1) return
    try {
      const warn = Sec.set('dataGoKr', a.textFieldValue(0))
      await K.notice('저장했어요', (warn ? warn + '\n\n' : '') + '"연결 테스트"로 확인해 보세요.')
    } catch (e) {
      await K.notice('저장하지 못했어요', Sec.safeMessage(e))
    }
  } else if (op === '연결 테스트') {
    const r = await F.testKey(env.store)
    const fail = r.filter(x => !x.ok).length
    await K.notice(fail ? `${fail}개 실패` : '모두 성공', r.map(x => `${x.ok ? '성공' : '실패'} · ${x.label}: ${x.message}`).join('\n') + (fail ? '\n\n방금 활용신청했다면 1~2시간 뒤 다시 해 보세요.' : ''))
  } else if (op === '키 삭제') {
    if (await K.confirm('키 삭제', '알림이 "조회 불가"로 바뀌어요.', '삭제', true)) Sec.remove('dataGoKr')
  } else {
    Safari.open(DOCS + 'setup-02-api-keys.md')
  }
}

function render (env, table, state) {
  table.removeAllRows()
  const s = env.settings()
  const hasKey = Sec.has('dataGoKr')
  const reload = () => render(env, table, state)
  const run = fn => async () => { await fn(); reload() }

  K.header(table, '집 앞 버스 알림', '출근 전 아이폰 알림으로 버스 도착을 알려 드려요')
  K.action(table, '지금 알림 보내기', run(async () => {
    const r = await env.sendNow()
    state.last = r
  }), { sub: '설정이 잘 됐는지 바로 확인해 보세요' })
  if (state.last) K.line(table, state.last.body, { small: true, height: Math.min(220, 30 + state.last.body.split('\n').length * 18) })

  K.space(table)
  K.header(table, `정류장 (${s.stops.length}/${MAX_STOPS})`)
  if (!s.stops.length) K.line(table, '아직 없어요. 아래에서 집 앞 정류장을 추가해 주세요.', { small: true })
  s.stops.forEach((st, i) => K.line(table, stopLabel(st), { sub: stopNote(st), height: 56, onSelect: run(() => editStop(env, i)) }))
  if (s.stops.length < MAX_STOPS) K.action(table, '+ 정류장 추가', run(() => addStop(env)))

  K.space(table)
  K.header(table, '설정')
  K.kv(table, '공공데이터포털 인증키', hasKey ? '저장됨' : '없음', { tone: hasKey ? 'ok' : 'danger', note: '누르면 넣기·테스트·삭제', onSelect: run(() => keyMenu(env)) })
  K.kv(table, '주말·공휴일엔 알림 안 보냄', s.skipHolidays ? '켜짐' : '꺼짐', {
    note: '자동 실행일 때만. "지금 알림 보내기"는 항상 보내요',
    onSelect: run(async () => { const n = env.settings(); n.skipHolidays = !n.skipHolidays; env.saveSettings(n) })
  })
  K.action(table, '출근 시간 자동 알림 만들기 (단축어 안내)', () => Safari.open(DOCS + 'setup-03-shortcuts.md'))

  const legacyKeys = Sec.legacyIds().length
  if (env.store.hasLegacy() || legacyKeys) {
    K.space(table)
    K.action(table, '예전 버전 데이터·키 지우기', run(async () => {
      if (!await K.confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨 임시 저장과 카카오·지하철 키를 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
      Sec.removeLegacy()
    }), { destructive: true, sub: '이제 쓰지 않는 기록·키가 남아 있어요' })
  }

  K.space(table)
  K.header(table, '정보')
  const ctx = env.ctx || {}
  const st = updateStatusText(ctx.update, ctx.code || {})
  K.kv(table, '버전', (ctx.code && ctx.code.version) || '–')
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : st.level === 'ok' ? 'ok' : 'sub' })
  K.kv(table, '로더', (ctx.loader && ctx.loader.version) || '–', { note: ctx.usedFallback ? '받아 둔 버전으로 실행 중' : null })
  K.kv(table, '오늘 호출 수', env.usage())
  K.line(table, '데이터: 서울시·경기도 버스 실시간 도착 정보 (공공데이터포털). 못 받으면 "조회 불가"로 알려 드려요.', { small: true, height: 56 })
  table.reload()
}

async function runApp (env) {
  const table = new UITable()
  table.showSeparators = true
  render(env, table, { last: null })
  await table.present(false)
}

module.exports = { runApp, render, pickRoutes }

  },
  "ui/kit": function (module, exports, require) {
// 앱 화면 공통 도구 (Scriptable 전역 사용: UITable, UITableRow, UITableCell, Alert, Color, Font)

const PALETTE = {
  ink: ['#1C1C1E', '#F2F2F7'],
  sub: ['#6C6C70', '#AEAEB2'],
  accent: ['#4B49C9', '#8E8CFF'],
  ok: ['#1E7B34', '#30D158'],
  caution: ['#7A5600', '#FFD60A'],
  danger: ['#C4231A', '#FF6961']
}

function color (name) {
  const p = PALETTE[name] || PALETTE.ink
  return Color.dynamic(new Color(p[0]), new Color(p[1]))
}

/** 제목 줄 */
function header (table, title, subtitle) {
  const r = new UITableRow()
  r.isHeader = true
  r.height = subtitle ? 60 : 44
  const c = r.addText(title, subtitle || null)
  c.titleFont = Font.boldSystemFont(17)
  if (subtitle) { c.subtitleFont = Font.systemFont(13); c.subtitleColor = color('sub') }
  table.addRow(r)
  return r
}

/** 왼쪽 이름, 오른쪽 값 */
function kv (table, label, value, opts = {}) {
  const r = new UITableRow()
  r.height = opts.note ? 56 : 44
  const l = r.addText(label, opts.note || null)
  l.widthWeight = 50
  l.titleFont = Font.systemFont(15)
  if (opts.note) { l.subtitleFont = Font.systemFont(12); l.subtitleColor = color('sub') }
  const v = r.addText(value == null ? '–' : String(value))
  v.widthWeight = 50
  v.rightAligned()
  v.titleFont = Font.semiboldSystemFont(15)
  v.titleColor = color(opts.tone || 'ink')
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 한 줄 문장 (여러 줄 허용) */
function line (table, s, opts = {}) {
  const r = new UITableRow()
  r.height = opts.height || 44
  const c = r.addText(s, opts.sub || null)
  c.titleFont = opts.bold ? Font.semiboldSystemFont(15) : Font.systemFont(opts.small ? 13 : 15)
  c.titleColor = color(opts.tone || (opts.small ? 'sub' : 'ink'))
  if (opts.sub) { c.subtitleFont = Font.systemFont(12); c.subtitleColor = color('sub') }
  if (opts.onSelect) { r.onSelect = opts.onSelect; r.dismissOnSelect = false }
  table.addRow(r)
  return r
}

/** 누르는 줄 (파란 글자) */
function action (table, title, onSelect, opts = {}) {
  return line(table, title, { ...opts, tone: opts.destructive ? 'danger' : 'accent', bold: true, onSelect })
}

function space (table, h = 12) {
  const r = new UITableRow()
  r.height = h
  table.addRow(r)
}

async function confirm (title, message, okLabel = '확인', destructive = false) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  if (destructive) a.addDestructiveAction(okLabel)
  else a.addAction(okLabel)
  a.addCancelAction('취소')
  return (await a.presentAlert()) === 0
}

async function notice (title, message) {
  const a = new Alert()
  a.title = title
  a.message = message || ''
  a.addAction('확인')
  await a.presentAlert()
}

/** 선택지 시트. 취소하면 -1 */
async function choose (title, options, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  for (const o of options) a.addAction(o)
  a.addCancelAction('취소')
  return a.presentSheet()
}

/** 글자 입력. 취소하면 null */
async function ask (title, message, current, placeholder) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addTextField(placeholder || '', current || '')
  a.addAction('저장')
  a.addCancelAction('취소')
  if ((await a.presentAlert()) === -1) return null
  return a.textFieldValue(0)
}

module.exports = { header, kv, line, action, space, confirm, notice, choose, ask, color }

  }
}
const __cache = {}
function __resolve (fromId, request) {
  if (!request.startsWith('.')) return request.replace(/\.js$/, '')
  const parts = fromId.split('/').slice(0, -1)
  for (const seg of request.replace(/\.js$/, '').split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  const id = parts.join('/')
  return (__defs[id] || !__defs[id + '/index']) ? id : id + '/index'
}
function __makeRequire (fromId) {
  return function (request) {
    const id = __resolve(fromId, request)
    if (!__defs[id]) throw new Error('My Daily 모듈을 찾을 수 없습니다: ' + request)
    if (!__cache[id]) {
      const m = { exports: {} }
      __cache[id] = m
      __defs[id](m, m.exports, __makeRequire(id))
    }
    return __cache[id].exports
  }
}
module.exports = __makeRequire('')('./main')
/* MYDAILY-BUNDLE-END */
