// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')

// day: 오늘 근무 상태(야근·반차 등)·휴가 기간 (날짜와 상태만, 위치 없음)
// quota: 오늘 API 호출 횟수(숫자만) · holidays: 특일정보 API 공휴일 목록 · weather: Open-Meteo 예보(30분 재사용)
const FILES = { settings: 'settings.json', quota: 'quota.json', holidays: 'holidays.json', weather: 'weather.json', day: 'day.json' }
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
    loadWeather: () => read(FILES.weather),
    saveWeather: w => write(FILES.weather, w),
    loadDay: () => read(FILES.day),
    saveDay: d => write(FILES.day, d),
    resetSettings: () => remove(FILES.settings),
    hasLegacy: () => LEGACY.some(n => fm.fileExists(path(n))),
    removeLegacy: () => LEGACY.forEach(remove)
  }
}

module.exports = { createStore, FILES, LEGACY }
