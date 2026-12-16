// 날씨: Open-Meteo 요청 주소, 응답 정리, 어제 비교, 우산, 옷차림 (순수 모듈 — Scriptable 전역 없음)
//
// 공식 문서: https://open-meteo.com/en/docs
// - 키 불필요. past_days=1 의 어제 값은 관측이 아니라 예보 모델값 → 화면에 "모델값"으로 구분 표시
// - 판단 규칙표: docs/rules-weather.md

const { msAtSeoul, hm, seoulDateKey, seoulMinutesOfDay, addDays, weekdayOf } = require('./time')

const HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_speed_10m']
const HOURLY_KEYS = ['T', 'F', 'P', 'R', 'C', 'W']
const DAILY = ['temperature_2m_max', 'temperature_2m_min', 'uv_index_max']
const DAILY_KEYS = ['hi', 'lo', 'uvmax']

// 저녁 모드 시작 (이후엔 내일 날씨를 우선)
const EVENING_FROM = 19 * 60 + 30

function forecastUrl (p) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(3) + '&longitude=' + p.lon.toFixed(3) +
    '&hourly=' + HOURLY.join(',') + '&daily=' + DAILY.join(',') +
    '&past_days=1&forecast_days=2&timezone=Asia%2FSeoul&timeformat=unixtime&wind_speed_unit=ms'
}

const round1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)

/** 예보 응답 → 정리된 자료 (저장 가능한 작은 형태) */
function parseForecast (d) {
  if (!d || !d.hourly || !Array.isArray(d.hourly.time) || !d.hourly.time.length) throw new Error('예보 응답에 시간별 자료가 없어요')
  const o = { t0: d.hourly.time[0], daily: { t: (d.daily && d.daily.time) || [] } }
  HOURLY.forEach((name, i) => { o[HOURLY_KEYS[i]] = (d.hourly[name] || []).map(round1) })
  DAILY.forEach((name, i) => { o.daily[DAILY_KEYS[i]] = ((d.daily && d.daily[name]) || []).map(round1) })
  return o
}

/** 시간별 값 (가장 가까운 정시) */
function at (pt, key, ms) {
  if (!pt || !pt[key]) return null
  const v = pt[key][Math.round((ms / 1000 - pt.t0) / 3600)]
  return v == null ? null : v
}

function dailyAt (pt, key, dateKey) {
  if (!pt || !pt.daily || !pt.daily[key]) return null
  const s = msAtSeoul(dateKey, 0) / 1000
  const i = pt.daily.t.findIndex(t => Math.abs(t - s) < 3 * 3600)
  const v = i < 0 ? null : pt.daily[key][i]
  return v == null ? null : v
}

// ── 날씨 코드 (WMO) ──
const isSnowCode = c => (c >= 71 && c <= 77) || c === 85 || c === 86
const isFreezingCode = c => [56, 57, 66, 67].includes(c)

function sky (c, night) {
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
  if (c >= 80 && c <= 82) return { word: '소나기', symbol: 'cloud.rain' }
  if (c >= 95) return { word: '뇌우', symbol: 'cloud.bolt.rain' }
  return { word: '흐림', symbol: 'cloud' }
}

// ── 어제보다 오늘 ──
const toneOf = diff => diff == null ? 'same' : diff >= 1.5 ? 'warm' : diff <= -1.5 ? 'cold' : 'same'

/**
 * 지금 vs 어제 같은 시각. 저녁(evening)이면 "내일 아침 07:30 vs 오늘 아침 07:30".
 * @returns {{ text, tone, diff, feelDiff, windy }}
 */
function compareHeadline (pt, nowMs, evening) {
  const today = seoulDateKey(new Date(nowMs))
  const tomorrow = addDays(today, 1)
  const [aMs, bMs] = evening ? [msAtSeoul(today, 450), msAtSeoul(tomorrow, 450)] : [nowMs - 86400000, nowMs]
  const a = at(pt, 'T', aMs); const b = at(pt, 'T', bMs)
  const fa = at(pt, 'F', aMs); const fb = at(pt, 'F', bMs)
  const wind = at(pt, 'W', bMs); const windY = at(pt, 'W', aMs)
  if (a == null || b == null) return { text: evening ? '내일 아침 비교 불가' : '어제 기온 확인 불가', tone: 'same', diff: null, feelDiff: null, windy: false }
  const diff = b - a
  const feelDiff = fa != null && fb != null ? fb - fa : null
  const windy = wind != null && wind >= 7 && (windY == null || wind - windY >= 2)
  const n = Math.round(Math.abs(diff))
  let text
  if (Math.abs(diff) < 1.5 || n === 0) {
    if (windy) text = '기온은 비슷하지만 바람이 강해요'
    else if (feelDiff != null && Math.abs(feelDiff) >= 3) text = `기온은 비슷하지만 체감은 ${Math.round(Math.abs(feelDiff))}°C ${feelDiff < 0 ? '낮아요' : '높아요'}`
    else text = evening ? '내일 아침은 오늘과 비슷해요' : '어제와 비슷한 기온이에요'
  } else {
    text = (evening ? '내일 아침은 오늘보다 ' : '어제보다 ') + n + '°C ' + (diff < 0 ? '추워요' : '따뜻해요')
  }
  return { text, tone: toneOf(diff), diff, feelDiff, windy }
}

/** 07:30·12:00·18:00·21:00 비교표 (그날 vs 전날) */
function compareTable (pt, dayKey) {
  const prevKey = addDays(dayKey, -1)
  return [[450, '아침 7:30'], [720, '점심 12:00'], [1080, '저녁 18:00'], [1260, '밤 21:00']].map(([min, name]) => {
    const prev = at(pt, 'T', msAtSeoul(prevKey, min))
    const cur = at(pt, 'T', msAtSeoul(dayKey, min))
    const diff = prev != null && cur != null ? cur - prev : null
    // 그 시각 하늘 (아이콘용). 18시 이후·6시 전은 밤 아이콘
    const night = min >= 1080 || min < 360
    let s = sky(at(pt, 'C', msAtSeoul(dayKey, min)), night)
    const pop = at(pt, 'P', msAtSeoul(dayKey, min))
    // 하늘 코드는 구름이어도 비 올 확률이 60% 이상이면 비 아이콘 (우산 줄과 어긋나지 않게)
    if (pop != null && pop >= 60 && !/rain|drizzle|snow|sleet|bolt/.test(s.symbol)) s = { word: '비 가능성 높음', symbol: night ? 'cloud.moon.rain' : 'cloud.rain' }
    return { name, min, prev, cur, diff, tone: toneOf(diff), sky: s, pop }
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
  let pop = 0; let sum = 0; let peak = 0; let snow = false; let cold = 99; let seen = false
  for (let v = Math.floor(from / 60) * 60; v < to; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const p = at(pt, 'P', ms); const r = at(pt, 'R', ms); const c = at(pt, 'C', ms); const t = at(pt, 'T', ms)
    if (p == null && r == null && c == null) continue
    seen = true
    pop = Math.max(pop, p || 0)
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

/** 바깥에 있는 시간대. 평일: 출근길·점심·퇴근길, 주말: 오전·오후·저녁 */
function windowsFor (dateKey, offDay) {
  return offDay
    ? [['오전', 540, 720], ['오후', 720, 1080], ['저녁', 1080, 1320]]
    : [['출근길', 420, 540], ['점심', 720, 780], ['퇴근길', 1080, 1200]]
}

/** 시간대들 중 가장 심한 단계 (오늘이면 이미 지난 시간대는 뺀다) */
function umbrella (pt, dateKey, { offDay = false, fromMin = 0, only } = {}) {
  const items = windowsFor(dateKey, offDay)
    .filter(([name, , to]) => to > fromMin && (!only || only.includes(name)))
    .map(([name, from, to]) => ({ name, from, to, state: umbrellaWindow(pt, dateKey, Math.max(from, fromMin), to) }))
  const known = items.filter(i => i.state !== 'unknown')
  const worst = known.length ? known.reduce((a, b) => (UMBRELLA[b.state].level > UMBRELLA[a.state].level ? b : a)).state : (items.length ? 'unknown' : 'none')
  return { state: worst, ...UMBRELLA[worst], items }
}

/** 비·눈이 시작·끝나는 예상 시각 (fromMin 이후, 그날 안) */
function rainSpan (pt, dateKey, fromMin) {
  let start = null; let end = null
  for (let v = Math.floor(fromMin / 60) * 60; v < 1440; v += 60) {
    const ms = msAtSeoul(dateKey, v)
    const wet = (at(pt, 'P', ms) || 0) >= 50 || (at(pt, 'R', ms) || 0) >= 0.3
    if (wet && start == null) start = v
    else if (!wet && start != null && end == null) end = v
  }
  if (start == null) return null
  return { start, end, text: hm(start) + (end != null ? '~' + hm(end) : '부터') + ' 비·눈' }
}

// ── 옷차림 ──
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
const wearFor = feel => WEAR_TABLE.find(([min]) => feel >= min)[1]

/** 옷차림 2줄: 바깥 시간대의 가장 낮은 체감온도 + 상황 한 줄 */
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

const deg = v => v == null ? '–' : Math.round(v) + '°'

/**
 * 화면·알림에 쓸 요약 하나. 저녁(19:30~)에는 내일 기준.
 * @param {object} pt parseForecast 결과
 * @param {number} nowMs
 * @param {(dateKey) => boolean} [isOffDay] 주말·공휴일 판정 (없으면 토·일만)
 */
function brief (pt, nowMs, isOffDay) {
  const nowMin = seoulMinutesOfDay(new Date(nowMs))
  const today = seoulDateKey(new Date(nowMs))
  const evening = nowMin >= EVENING_FROM
  const day = evening ? addDays(today, 1) : today
  const off = isOffDay ? !!isOffDay(day) : [0, 6].includes(weekdayOf(day))
  const fromMin = evening ? 0 : nowMin
  const hour = Math.floor(nowMin / 60)
  const tempNow = at(pt, 'T', nowMs)
  const umb = umbrella(pt, day, { offDay: off, fromMin })
  const hi = dailyAt(pt, 'hi', day); const lo = dailyAt(pt, 'lo', day)
  const range = hi != null && lo != null ? hi - lo : null
  const outside = umb.items.length ? umb.items : windowsFor(day, off).map(([name, from, to]) => ({ name, from, to }))
  const feelAt = (key, w) => [w.from, (w.from + w.to) / 2].map(m => at(pt, 'F', msAtSeoul(key, m)))
  const wear = outfit({
    feels: outside.flatMap(w => feelAt(day, w)),
    feelsYesterday: outside.flatMap(w => feelAt(addDays(day, -1), w)),
    range,
    umbrellaState: umb.state,
    uvMax: dailyAt(pt, 'uvmax', day)
  })
  return {
    evening,
    dayKey: day,
    dayLabel: evening ? '내일' : '오늘',
    offDay: off,
    now: { temp: tempNow, feel: at(pt, 'F', nowMs), sky: sky(at(pt, 'C', nowMs), hour < 6 || hour >= 19), wind: at(pt, 'W', nowMs) },
    headline: compareHeadline(pt, nowMs, evening),
    hi,
    lo,
    table: compareTable(pt, day),
    umbrella: umb,
    rain: rainSpan(pt, day, fromMin),
    outfit: wear
  }
}

/** '3° 맑음 · 최고 8° 최저 -2°' */
function nowLine (b) {
  return `${deg(b.now.temp)} ${b.now.sky.word} · ${b.dayLabel} 최고 ${deg(b.hi)} 최저 ${deg(b.lo)}`
}

/** 우산 한 줄: '우산 필요 · 퇴근길 · 18:00~21:00 비·눈' */
function umbrellaLine (b) {
  const u = b.umbrella
  if (u.level < 1) return u.label
  const names = u.items.filter(i => UMBRELLA[i.state].level >= 1).map(i => i.name)
  return [u.label, names.join('·'), b.rain && b.rain.text].filter(Boolean).join(' · ')
}

/**
 * 알림에 붙일 날씨 한 줄. 우산이 필요하거나 어제와 3°C 이상 다를 때(또는 바람·체감 차이)만, 아니면 null.
 * 퇴근 알림은 퇴근길 우산만 본다.
 */
function notifyLine (pt, nowMs, dir, isOffDay) {
  const b = brief(pt, nowMs, isOffDay)
  const parts = []
  const h = b.headline
  if (!b.evening && h.diff != null && (Math.abs(h.diff) >= 3 || h.windy || (h.feelDiff != null && Math.abs(h.feelDiff) >= 3 && Math.abs(h.diff) < 1.5))) parts.push(h.text)
  const today = seoulDateKey(new Date(nowMs))
  const u = dir === 'toHome'
    ? umbrella(pt, today, { offDay: false, fromMin: seoulMinutesOfDay(new Date(nowMs)), only: ['퇴근길'] })
    : b.evening ? null : b.umbrella
  if (u && u.level >= 1) parts.push(umbrellaLine({ ...b, umbrella: u }))
  if (!parts.length) return null
  return `날씨 ${deg(b.now.temp)} · ` + parts.join(' · ')
}

module.exports = {
  EVENING_FROM,
  forecastUrl,
  parseForecast,
  at,
  dailyAt,
  sky,
  toneOf,
  compareHeadline,
  compareTable,
  UMBRELLA,
  umbrellaWindow,
  windowsFor,
  umbrella,
  rainSpan,
  WEAR_TABLE,
  wearFor,
  outfit,
  brief,
  nowLine,
  umbrellaLine,
  notifyLine,
  deg
}
