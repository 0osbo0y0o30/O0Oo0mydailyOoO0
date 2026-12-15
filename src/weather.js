// 날씨: Open-Meteo 요청 주소, 응답 정리, 어제 비교, 우산, 옷차림, 생활 지수, 미세먼지, 특이사항 (순수 모듈)
//
// 공식 문서: https://open-meteo.com/en/docs , https://open-meteo.com/en/docs/air-quality-api
// - past_days=1 의 어제 값은 관측이 아니라 모델값이다 → 화면에 "모델 기준"으로 구분 표시
// - 미세먼지는 CAMS 전지구 모델(약 45km 해상도) → "모델 추정"으로 표시

const { msAtSeoul, hm } = require('./time')

const HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_speed_10m', 'relative_humidity_2m', 'uv_index']
const HOURLY_KEYS = ['T', 'F', 'P', 'R', 'C', 'W', 'H', 'U']
const DAILY = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max', 'uv_index_max', 'sunrise', 'sunset']
const DAILY_KEYS = ['hi', 'lo', 'pmax', 'uvmax', 'rise', 'set']

/** 여러 지점을 한 번에 요청하는 예보 주소 */
function forecastUrl (points) {
  const lat = points.map(p => p.lat.toFixed(4)).join(',')
  const lon = points.map(p => p.lon.toFixed(4)).join(',')
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
    '&hourly=' + HOURLY.join(',') + '&daily=' + DAILY.join(',') +
    '&past_days=1&forecast_days=3&timezone=Asia%2FSeoul&timeformat=unixtime&wind_speed_unit=ms'
}

function airUrl (point) {
  return 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + point.lat.toFixed(4) + '&longitude=' + point.lon.toFixed(4) +
    '&hourly=pm10,pm2_5&forecast_days=2&timezone=Asia%2FSeoul&timeformat=unixtime'
}

const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)

/** 예보 응답(지점 하나 또는 배열) → 지점별 정리된 데이터 배열 */
function parseForecast (json) {
  const list = Array.isArray(json) ? json : [json]
  return list.map(d => {
    if (!d || !d.hourly || !Array.isArray(d.hourly.time) || !d.hourly.time.length) throw new Error('예보 응답에 시간별 자료가 없어요')
    const o = { t0: d.hourly.time[0], n: d.hourly.time.length, daily: { t: (d.daily && d.daily.time) || [] } }
    HOURLY.forEach((name, i) => { o[HOURLY_KEYS[i]] = (d.hourly[name] || []).map(round1) })
    DAILY.forEach((name, i) => { o.daily[DAILY_KEYS[i]] = ((d.daily && d.daily[name]) || []).map(v => (name === 'sunrise' || name === 'sunset' ? v : round1(v))) })
    return o
  })
}

function parseAir (json) {
  if (!json || !json.hourly || !Array.isArray(json.hourly.time) || !json.hourly.time.length) return null
  return { t0: json.hourly.time[0], pm10: (json.hourly.pm10 || []).map(round1), pm25: (json.hourly.pm2_5 || []).map(round1) }
}

/** 시간별 값 (가장 가까운 정시) */
function at (pt, key, ms) {
  if (!pt || !pt[key]) return null
  const i = Math.round((ms / 1000 - pt.t0) / 3600)
  const v = pt[key][i]
  return v == null ? null : v
}

function airAt (air, key, ms) {
  if (!air || !air[key]) return null
  const v = air[key][Math.round((ms / 1000 - air.t0) / 3600)]
  return v == null ? null : v
}

/** 그날의 일별 값 */
function dailyAt (pt, key, dateKey) {
  if (!pt || !pt.daily || !pt.daily[key]) return null
  const s = msAtSeoul(dateKey, 0) / 1000
  const i = pt.daily.t.findIndex(t => Math.abs(t - s) < 3 * 3600)
  if (i < 0) return null
  const v = pt.daily[key][i]
  return v == null ? null : v
}

// ── 날씨 코드 (WMO) ──
function isSnowCode (c) { return (c >= 71 && c <= 77) || c === 85 || c === 86 }
function isFreezingCode (c) { return [56, 57, 66, 67].includes(c) }

function sky (code, night) {
  const c = code
  if (c == null) return { word: '정보 없음', symbol: 'questionmark.circle' }
  if (c === 0) return { word: '맑음', symbol: night ? 'moon.stars' : 'sun.max' }
  if (c === 1) return { word: '대체로 맑음', symbol: night ? 'moon' : 'sun.max' }
  if (c === 2) return { word: '구름 조금', symbol: night ? 'cloud.moon' : 'cloud.sun' }
  if (c === 3) return { word: '흐림', symbol: 'cloud' }
  if (c === 45 || c === 48) return { word: '안개', symbol: 'cloud.fog' }
  if (isFreezingCode(c)) return { word: '어는 비', symbol: 'cloud.sleet' }
  if (c >= 51 && c <= 55) return { word: '이슬비', symbol: 'cloud.drizzle' }
  if (c === 65) return { word: '강한 비', symbol: 'cloud.heavyrain' }
  if (c >= 61 && c <= 64) return { word: '비', symbol: 'cloud.rain' }
  if (isSnowCode(c)) return { word: '눈', symbol: 'cloud.snow' }
  if (c >= 80 && c <= 82) return { word: '소나기', symbol: night ? 'cloud.moon.rain' : 'cloud.sun.rain' }
  if (c >= 95) return { word: '뇌우', symbol: 'cloud.bolt.rain' }
  return { word: '흐림', symbol: 'cloud' }
}

// ── 어제보다 오늘 ──
function toneOf (diff) {
  if (diff == null) return 'same'
  return diff >= 1.5 ? 'warm' : diff <= -1.5 ? 'cold' : 'same'
}

/**
 * 지금 vs 어제 같은 시각. 저녁(evening=true)이면 "내일 아침 07:30 vs 오늘 아침 07:30".
 * @returns {{ text, tone, diff, feelDiff, windy }}
 */
function compareHeadline (pt, nowMs, { evening, todayKey, tomorrowKey } = {}) {
  let a, b, fa, fb
  if (evening) {
    a = at(pt, 'T', msAtSeoul(todayKey, 450)); b = at(pt, 'T', msAtSeoul(tomorrowKey, 450))
    fa = at(pt, 'F', msAtSeoul(todayKey, 450)); fb = at(pt, 'F', msAtSeoul(tomorrowKey, 450))
  } else {
    a = at(pt, 'T', nowMs - 86400000); b = at(pt, 'T', nowMs)
    fa = at(pt, 'F', nowMs - 86400000); fb = at(pt, 'F', nowMs)
  }
  const wind = at(pt, 'W', evening ? msAtSeoul(tomorrowKey, 450) : nowMs)
  const windY = at(pt, 'W', evening ? msAtSeoul(todayKey, 450) : nowMs - 86400000)
  if (a == null || b == null) return { text: evening ? '내일 아침 비교 불가' : '어제 기온 확인 불가', tone: 'same', diff: null, feelDiff: null, windy: false }
  const diff = b - a
  const feelDiff = fa != null && fb != null ? fb - fa : null
  const windy = wind != null && wind >= 7 && (windY == null || wind - windY >= 2)
  const lead = evening ? '내일 아침은 오늘보다 ' : '어제보다 '
  const n = Math.round(Math.abs(diff))
  let text
  if (Math.abs(diff) < 1.5 || n === 0) {
    if (windy) text = '기온은 비슷하지만 바람이 강해요'
    else if (feelDiff != null && Math.abs(feelDiff) >= 3) text = `기온은 비슷하지만 체감은 ${Math.round(Math.abs(feelDiff))}°C ${feelDiff < 0 ? '낮아요' : '높아요'}`
    else text = evening ? '내일 아침은 오늘과 비슷해요' : '어제와 비슷한 기온이에요'
  } else {
    text = lead + n + '°C ' + (diff < 0 ? '추워요' : '따뜻해요')
  }
  return { text, tone: toneOf(diff), diff, feelDiff, windy }
}

/** 07:30·12:00·18:00·21:00 비교표 (기준일 vs 전날) */
function compareTable (pts, dayKey, prevKey) {
  const rows = [[450, '아침 7:30', 'home'], [720, '점심 12:00', 'work'], [1080, '저녁 18:00', 'work'], [1260, '밤 21:00', 'home']]
  return rows.map(([min, name, where]) => {
    const pt = pts[where] || pts.home || pts.now
    const prev = at(pt, 'T', msAtSeoul(prevKey, min))
    const cur = at(pt, 'T', msAtSeoul(dayKey, min))
    const diff = prev != null && cur != null ? cur - prev : null
    return { name, prev, cur, diff, tone: toneOf(diff) }
  })
}

// ── 우산 ──
const UMBRELLA = {
  unknown: { level: -1, label: '확인 불가', symbol: 'questionmark.circle' },
  none: { level: 0, label: '우산 필요 없음', symbol: 'umbrella' },
  folding: { level: 1, label: '접이식 우산 권장', symbol: 'umbrella' },
  need: { level: 2, label: '우산 필요', symbol: 'umbrella.fill' },
  heavy: { level: 3, label: '강한 비 주의', symbol: 'cloud.heavyrain' },
  snow: { level: 4, label: '눈·결빙 주의', symbol: 'snowflake' }
}

/** 한 시간대(from~to 분)의 우산 판단 */
function umbrellaWindow (pt, dateKey, from, to) {
  let pop = null; let sum = 0; let peak = 0; let snow = false; let cold = 99; let seen = false
  for (let v = Math.floor(from / 60) * 60; v < to; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const p = at(pt, 'P', ms); const r = at(pt, 'R', ms); const c = at(pt, 'C', ms); const t = at(pt, 'T', ms)
    if (p == null && r == null && c == null) continue
    seen = true
    pop = Math.max(pop == null ? 0 : pop, p == null ? 0 : p)
    sum += r || 0
    peak = Math.max(peak, r || 0)
    if (isSnowCode(c) || isFreezingCode(c)) snow = true
    if (t != null) cold = Math.min(cold, t)
  }
  if (!seen) return 'unknown'
  const wet = sum >= 0.1 || pop >= 30
  if (wet && (snow || cold <= 0)) return 'snow'
  if (peak >= 5) return 'heavy'
  if (pop >= 60 || sum >= 1) return 'need'
  if (wet) return 'folding'
  return 'none'
}

/**
 * 시간대 목록에 대해 우산 판단.
 * windows: [{ name, dateKey, from, to, pt }]
 */
function umbrella (windows) {
  const items = windows.map(w => ({ name: w.name, state: umbrellaWindow(w.pt, w.dateKey, w.from, w.to) }))
  const known = items.filter(i => i.state !== 'unknown')
  const worst = known.length ? known.reduce((a, b) => (UMBRELLA[b.state].level > UMBRELLA[a.state].level ? b : a)).state : 'unknown'
  return { state: worst, ...UMBRELLA[worst], items }
}

/** 비가 시작·끝나는 예상 시각 (fromMin 이후, 그날 안) */
function rainSpan (pt, dateKey, fromMin) {
  let start = null; let end = null
  for (let v = Math.floor(fromMin / 60) * 60; v < 1440; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const wet = (at(pt, 'P', ms) || 0) >= 50 || (at(pt, 'R', ms) || 0) >= 0.3
    if (wet && start == null) start = v
    else if (!wet && start != null && end == null) end = v
  }
  if (start == null) return null
  return { start, end, text: hm(start) + (end != null ? '~' + hm(end) : '부터') + ' 비·눈 예상' }
}

// ── 옷차림 (규칙표: docs/rules-weather.md) ──
const WEAR_TABLE = [
  [28, '민소매·반팔, 얇은 옷'],
  [23, '반팔, 얇은 셔츠'],
  [20, '얇은 긴팔, 가디건'],
  [17, '얇은 니트, 맨투맨'],
  [12, '재킷, 가디건'],
  [9, '트렌치코트, 점퍼'],
  [5, '코트, 니트, 내복'],
  [0, '두꺼운 코트, 목도리'],
  [-Infinity, '패딩, 장갑, 목도리']
]

function wearFor (feel) {
  return WEAR_TABLE.find(([min]) => feel >= min)[1]
}

/**
 * 옷차림 2줄.
 * @param {object} p
 * @param {number[]} p.feels 바깥에 있는 시간대의 체감온도들
 * @param {number[]} p.feelsYesterday 어제 같은 시간대
 * @param {number|null} p.range 일교차(최고-최저)
 * @param {string} p.umbrellaState
 * @param {number|null} p.uvMax
 */
function outfit ({ feels, feelsYesterday, range, umbrellaState, uvMax }) {
  const fs = (feels || []).filter(v => v != null)
  if (!fs.length) return null
  const fMin = Math.min(...fs)
  const ys = (feelsYesterday || []).filter(v => v != null)
  const fd = ys.length ? fMin - Math.min(...ys) : null
  let second
  if (umbrellaState === 'snow') second = '눈·결빙, 미끄럽지 않은 신발'
  else if (umbrellaState === 'heavy' || umbrellaState === 'need') second = '비 예보, 방수되는 신발'
  else if (fd != null && fd <= -4) second = '어제보다 한 겹 더 입으세요'
  else if (fd != null && fd >= 4) second = '어제보다 가볍게 입어도 돼요'
  else if (range != null && range >= 10) second = `일교차 ${Math.round(range)}°C, 겉옷 챙기세요`
  else if (uvMax != null && uvMax >= 6) second = '자외선 강함, 차단제 챙기세요'
  else second = '어제와 비슷하게 입으면 돼요'
  return { lines: [wearFor(fMin) + ' 추천', second], feelMin: fMin, feelDiff: fd }
}

// ── 미세먼지 (환경부 예보 등급 기준) ──
function airGrade (pm10, pm25) {
  const g10 = pm10 == null ? null : pm10 <= 30 ? 0 : pm10 <= 80 ? 1 : pm10 <= 150 ? 2 : 3
  const g25 = pm25 == null ? null : pm25 <= 15 ? 0 : pm25 <= 35 ? 1 : pm25 <= 75 ? 2 : 3
  if (g10 == null && g25 == null) return { level: -1, label: '확인 불가', tone: 'same' }
  const g = Math.max(g10 == null ? -1 : g10, g25 == null ? -1 : g25)
  return { level: g, label: ['좋음', '보통', '나쁨', '매우 나쁨'][g], tone: ['ok', 'same', 'caution', 'danger'][g] }
}

// ── 생활 지수 (자체 산정, 규칙표: docs/rules-weather.md) ──
const LIFE_LEVELS = ['나쁨', '나쁨', '보통', '좋음', '매우 좋음']

function hourScore (kind, pt, air, ms) {
  const f = at(pt, 'F', ms); const p = at(pt, 'P', ms); const r = at(pt, 'R', ms) || 0
  const w = at(pt, 'W', ms); const h = at(pt, 'H', ms); const uv = at(pt, 'U', ms)
  const pm25 = airAt(air, 'pm25', ms)
  if (f == null || p == null) return null
  const dry = p < 30 && r < 0.1
  const calm = w == null || w < 7
  if (kind === 'vent') {
    if (pm25 == null) return null
    return (pm25 <= 15 ? 2 : pm25 <= 35 ? 1 : -2) + (dry ? 1 : 0) + (f > -5 && f < 30 ? 1 : 0)
  }
  if (kind === 'laundry') {
    return (dry ? 2 : -2) + (h == null ? 0.5 : h < 60 ? 1 : h < 75 ? 0.5 : 0) + (w != null && w >= 1 && w < 7 ? 0.5 : 0) + (uv != null && uv >= 3 ? 0.5 : 0)
  }
  const airOk = pm25 == null || pm25 <= 35 ? 0.5 : -1
  if (kind === 'walk') {
    return (f >= 8 && f <= 25 ? 1.5 : f >= 0 && f <= 30 ? 0.5 : 0) + (dry ? 1.5 : 0) + airOk + (calm ? 0.5 : 0) - (uv != null && uv >= 6 ? 1 : 0)
  }
  // outing
  return (f >= 5 && f <= 27 ? 1.5 : f >= -3 && f <= 32 ? 0.5 : 0) + (dry ? 1.5 : 0) + airOk + (calm ? 0.5 : 0)
}

/** 외출·빨래·환기·산책: 9~18시(오늘이면 지금 이후) 중 가장 좋은 시간 */
function lifeIndex (pt, air, dateKey, fromMin) {
  const kinds = [['outing', '외출'], ['laundry', '빨래'], ['vent', '환기'], ['walk', '산책']]
  const from = Math.max(540, Math.ceil(fromMin / 60) * 60)
  return kinds.map(([kind, name]) => {
    let best = null; let bestAt = null
    for (let v = from; v <= 1080; v += 60) {
      const s = hourScore(kind, pt, air, msAtSeoul(dateKey, v))
      if (s != null && (best == null || s > best)) { best = s; bestAt = v }
    }
    if (best == null) return { kind, name, level: '판단 불가', score: null, bestAt: null }
    const level = LIFE_LEVELS[Math.max(0, Math.min(4, Math.floor(best)))]
    return { kind, name, level, score: best, bestAt: best >= 2 ? bestAt : null }
  })
}

/**
 * 특이사항 후보 (중요도 순). 공식 특보가 아닌 예보 기반 자체 판단이다.
 * @returns {Array<{ text, symbol, tone, source, priority }>}
 */
function weatherAlerts ({ headline, umb, feelNow, tempNow, windNow, range, uvMax, air, commuteDay }) {
  const A = []
  const src = '예보 기반'
  if (umb && umb.state === 'snow') A.push({ text: '눈·결빙 주의', symbol: 'snowflake', tone: 'cold', source: src, priority: 90 })
  else if (umb && umb.level >= 2) {
    const names = umb.items.filter(i => UMBRELLA[i.state].level >= 2).map(i => i.name)
    A.push({ text: (commuteDay && names.length ? names.join('·') + ' ' : '') + umb.label, symbol: 'umbrella.fill', tone: 'cold', source: src, priority: umb.level >= 3 ? 85 : 70 })
  }
  if (feelNow != null && feelNow <= -12) A.push({ text: `한파 · 체감 ${Math.round(feelNow)}°C`, symbol: 'thermometer.snowflake', tone: 'cold', source: src, priority: 80 })
  if (tempNow != null && tempNow >= 33) A.push({ text: `폭염 · ${Math.round(tempNow)}°C`, symbol: 'thermometer.sun', tone: 'warm', source: src, priority: 80 })
  if (headline && headline.diff != null && headline.diff <= -7) A.push({ text: `기온 급하강 ${Math.round(-headline.diff)}°C`, symbol: 'arrow.down', tone: 'cold', source: src, priority: 60 })
  if (air && air.level >= 2) A.push({ text: '미세먼지 ' + air.label, symbol: 'aqi.medium', tone: air.tone, source: '모델 추정', priority: 55 })
  if (windNow != null && windNow >= 9) A.push({ text: `강풍 ${Math.round(windNow)}m/s`, symbol: 'wind', tone: 'caution', source: src, priority: 50 })
  if (range != null && range >= 10) A.push({ text: `일교차 ${Math.round(range)}°C`, symbol: 'thermometer.medium', tone: 'same', source: src, priority: 30 })
  if (uvMax != null && uvMax >= 8) A.push({ text: '자외선 매우 높음', symbol: 'sun.max.trianglebadge.exclamationmark', tone: 'warm', source: src, priority: 30 })
  return A
}

/** 후보를 합쳐 중요도 순 최대 n개 */
function topAlerts (alerts, n = 2) {
  return [...alerts].sort((a, b) => b.priority - a.priority).slice(0, n)
}

module.exports = {
  forecastUrl,
  airUrl,
  parseForecast,
  parseAir,
  at,
  airAt,
  dailyAt,
  sky,
  isSnowCode,
  toneOf,
  compareHeadline,
  compareTable,
  UMBRELLA,
  umbrellaWindow,
  umbrella,
  rainSpan,
  WEAR_TABLE,
  wearFor,
  outfit,
  airGrade,
  lifeIndex,
  weatherAlerts,
  topAlerts
}
