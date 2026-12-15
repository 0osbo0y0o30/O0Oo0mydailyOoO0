// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')
const { normalizeState } = require('./state')

// quota: 오늘 API 호출 횟수(숫자만) · holidays: 특일정보 API 공휴일 목록 · notices: 지하철 공지(10분 보관)
// 카카오 경로 응답은 어떤 파일에도 저장하지 않는다.
const FILES = {
  settings: 'settings.json',
  state: 'state.json',
  weather: 'weather-cache.json',
  quota: 'quota.json',
  holidays: 'holidays.json',
  notices: 'notice-cache.json'
}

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
    loadState: () => normalizeState(read(FILES.state)),
    saveState: s => write(FILES.state, s),
    loadWeather: () => read(FILES.weather),
    saveWeather: w => write(FILES.weather, w),
    resetSettings: () => remove(FILES.settings),
    resetState: () => remove(FILES.state),
    resetWeather: () => remove(FILES.weather),
    loadQuota: () => read(FILES.quota),
    saveQuota: q => write(FILES.quota, q),
    loadHolidays: () => read(FILES.holidays),
    saveHolidays: h => write(FILES.holidays, h),
    loadNotices: () => read(FILES.notices),
    saveNotices: n => write(FILES.notices, n),
    resetCaches: () => { remove(FILES.weather); remove(FILES.notices); remove(FILES.holidays) }
  }
}

module.exports = { createStore, FILES }
