'use strict'
// 테스트용 가짜 Open-Meteo 응답 만들기
const { msAtSeoul, addDays } = require('../../src/time')

/**
 * @param {string} firstDayKey  응답 첫날 (past_days=1 이면 어제)
 * @param {number} days
 * @param {(ms:number, hourOfDay:number, dayIndex:number) => object} fn 시간별 값 {T,F,P,R,C,W,H,U}
 * @param {(dayKey:string) => object} [dailyFn]
 */
function forecastJson (firstDayKey, days, fn, dailyFn) {
  const time = []; const H = { temperature_2m: [], apparent_temperature: [], precipitation_probability: [], precipitation: [], weather_code: [], wind_speed_10m: [], relative_humidity_2m: [], uv_index: [] }
  const map = { T: 'temperature_2m', F: 'apparent_temperature', P: 'precipitation_probability', R: 'precipitation', C: 'weather_code', W: 'wind_speed_10m', H: 'relative_humidity_2m', U: 'uv_index' }
  const daily = { time: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_probability_max: [], uv_index_max: [], sunrise: [], sunset: [] }
  for (let d = 0; d < days; d++) {
    const key = addDays(firstDayKey, d)
    for (let h = 0; h < 24; h++) {
      const ms = msAtSeoul(key, h * 60)
      time.push(ms / 1000)
      const v = { T: 5, F: 3, P: 0, R: 0, C: 0, W: 2, H: 50, U: 1, ...fn(ms, h, d) }
      for (const [k, name] of Object.entries(map)) H[name].push(v[k])
    }
    const dv = { hi: 10, lo: 0, pmax: 0, uvmax: 3, ...(dailyFn ? dailyFn(key) : {}) }
    daily.time.push(msAtSeoul(key, 0) / 1000)
    daily.temperature_2m_max.push(dv.hi)
    daily.temperature_2m_min.push(dv.lo)
    daily.precipitation_probability_max.push(dv.pmax)
    daily.uv_index_max.push(dv.uvmax)
    daily.sunrise.push(msAtSeoul(key, 7 * 60 + 40) / 1000)
    daily.sunset.push(msAtSeoul(key, 17 * 60 + 15) / 1000)
  }
  return { hourly: { time, ...H }, daily }
}

/** 서울 시각으로 Date 만들기 */
function seoul (dateKey, hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(msAtSeoul(dateKey, h * 60 + m))
}

module.exports = { forecastJson, seoul }
