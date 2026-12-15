// 기기 로컬 파일 저장 (FileManager.local() 의 My Daily 폴더). iCloud에는 저장하지 않는다.
// fm 을 인자로 받으므로 Node 테스트에서 가짜 fm 으로 시험할 수 있다.

const { mergeSettings } = require('./config')
const { normalizeState } = require('./state')

const FILES = { settings: 'settings.json', state: 'state.json', weather: 'weather-cache.json' }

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
    resetWeather: () => remove(FILES.weather)
  }
}

module.exports = { createStore, FILES }
