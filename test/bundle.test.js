'use strict'
// 실제 dist/mydaily.js 를 가짜 Scriptable 환경에서 실행해 본다.
// 화면 모양은 확인할 수 없지만, 오타·없는 함수 호출·예외·빠진 문구는 여기서 잡힌다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')
const { forecastJson } = require('./helpers/fixtures')
const { seoulDateKey, addDays } = require('../src/time')

const BUNDLE = fs.readFileSync(path.join(__dirname, '..', 'dist', 'mydaily.js'), 'utf8')

// 어떤 메서드든 받아서 기록하고, 새 스텁을 돌려주는 위젯 요소
function stub (log) {
  const target = function () {}
  return new Proxy(target, {
    get (t, prop) {
      if (prop === 'then') return undefined
      if (typeof prop === 'symbol') return t[prop]
      if (!(prop in t)) {
        t[prop] = (...a) => {
          if (prop === 'addText' || prop === 'addButton' || prop === 'addRefreshButton') log.push(String(a[0]))
          return stub(log)
        }
      }
      return t[prop]
    },
    set (t, prop, v) { t[prop] = v; return true }
  })
}

function makeEnv ({ mode, libDir, widgetAction, query, shortcutParameter, urls, sheet = [], location = true, network = true }) {
  const log = []
  const out = { widget: null, shortcutOutput: null, snapshots: {}, log, alerts: [] }
  const firstDay = addDays(seoulDateKey(new Date()), -1)
  const fc = forecastJson(firstDay, 4, (ms, h, d) => ({ T: [6, 2, -2, -2][d], F: [4, -1, -5, -5][d], P: h >= 18 ? 70 : 0, R: h >= 18 ? 1.2 : 0 }))

  class Request {
    constructor (url) { this.url = url; this.response = null }
    async loadJSON () {
      if (!network) throw new Error('네트워크 없음')
      this.response = { statusCode: 200 }
      if (this.url.includes('air-quality')) return { hourly: { time: fc.hourly.time, pm10: fc.hourly.time.map(() => 40), pm2_5: fc.hourly.time.map(() => 20) } }
      const n = new URL(this.url).searchParams.get('latitude').split(',').length
      return n > 1 ? Array.from({ length: n }, () => fc) : fc
    }
  }
  class UITableRow {
    constructor () { this.cells = [] }
    addText (title, subtitle) { const c = { title, subtitle, rightAligned () {}, leftAligned () {}, centerAligned () {} }; this.cells.push(c); return c }
    addCell (c) { this.cells.push(c) }
  }
  class UITable {
    constructor () { this.rows = [] }
    addRow (r) { this.rows.push(r) }
    removeAllRows () { this.rows = [] }
    reload () {}
    async present () {
      const snap = name => { out.snapshots[name] = this.rows.flatMap(r => r.cells.flatMap(c => [c.title, c.subtitle])).filter(Boolean).join('\n') }
      snap('home')
      for (const [key, label] of [['weather', '날씨'], ['work', '근무'], ['life', '생활'], ['settings', '설정'], ['home', '홈']]) {
        const btn = this.rows[0].cells.find(c => c.title === label)
        btn.onTap()
        snap(key)
      }
    }
  }
  class Alert {
    constructor () { this.actions = [] }
    addAction (a) { this.actions.push(a) }
    addCancelAction () {}
    addDestructiveAction (a) { this.actions.push(a) }
    addTextField () {}
    textFieldValue () { return '' }
    async presentAlert () { out.alerts.push(this.message); return 0 }
    async presentSheet () { return sheet.length ? sheet.shift() : -1 }
  }
  const fm = {
    joinPath: (a, b) => path.join(a, b),
    fileExists: p => fs.existsSync(p),
    createDirectory: p => fs.mkdirSync(p, { recursive: true }),
    readString: p => fs.readFileSync(p, 'utf8'),
    writeString: (p, s) => fs.writeFileSync(p, s),
    remove: p => fs.rmSync(p, { force: true })
  }
  const sandbox = {
    console,
    URL,
    setTimeout,
    clearTimeout,
    ListWidget: function () { return stub(log) },
    UITable,
    UITableRow,
    UITableCell: { button: title => ({ title }), text: (title, subtitle) => ({ title, subtitle }) },
    Alert,
    DatePicker: function () { return stub(log) },
    Color: Object.assign(function Color (hex) { this.hex = hex }, { dynamic: (a, b) => ({ a, b }) }),
    Font: stub(log),
    Size: function Size (w, h) { this.w = w; this.h = h },
    SFSymbol: { named: n => ({ applyFont () {}, image: { n } }) },
    URLScheme: { forRunningScript: () => 'scriptable:///run/My%20Daily' },
    Script: { setWidget: w => { out.widget = w }, setShortcutOutput: v => { out.shortcutOutput = v } },
    Safari: { open () {} },
    FileManager: { local: () => fm },
    Request,
    Location: {
      setAccuracyToHundredMeters () {},
      setAccuracyToBest () {},
      current: async () => { if (!location) throw new Error('권한 없음'); return { latitude: 37.0, longitude: 127.0 } },
      reverseGeocode: async () => [{ subLocality: '테스트동' }]
    },
    config: {
      runsInWidget: mode === 'widget',
      runsInApp: mode === 'app',
      widgetFamily: mode === 'widget' ? (query && query.family) || 'large' : null
    },
    args: { widgetAction: widgetAction || null, queryParameters: query || {}, shortcutParameter: shortcutParameter || null, urls: urls || [], plainTexts: [] },
    Pasteboard: { pasteString: () => '' }
  }
  const context = vm.createContext(sandbox)
  const m = { exports: {} }
  vm.runInContext('(function (module, exports) {\n' + BUNDLE + '\n})', context)(m, m.exports)
  const ctx = {
    loader: { version: 1, repo: 'r', branch: 'main' },
    code: { version: '0.1.0', hash: 'abcdef1234567890' },
    update: { latest: { hash: 'abcdef1234567890', version: '0.1.0' }, lastCheckAt: Date.now(), lastCheckError: null },
    loadMethod: 'importModule',
    usedFallback: false,
    storageDir: libDir
  }
  return { run: () => m.exports.run(ctx), out }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'md-'))

test('큰·중간·작은 위젯을 오류 없이 그린다', async () => {
  for (const family of ['large', 'medium', 'small']) {
    const e = makeEnv({ mode: 'widget', libDir: tmp(), query: { family } })
    await e.run()
    assert.ok(e.out.widget, family)
    const all = e.out.log.join('\n')
    assert.doesNotMatch(all, /화면을 그리지 못했어요/)
    assert.match(all, /(어제보다|오늘보다) 4°C 추워요/, family)
  }
})

test('위치 권한이 없고 집 위치도 없으면 날씨 조회 불가로 안내', async () => {
  const e = makeEnv({ mode: 'widget', libDir: tmp(), location: false })
  await e.run()
  assert.match(e.out.log.join('\n'), /날씨 조회 불가/)
})

test('네트워크가 끊기면 마지막 조회값을 쓴다', async () => {
  const dir = tmp()
  await makeEnv({ mode: 'widget', libDir: dir }).run()
  // 캐시를 오래된 것으로 만든다
  const p = path.join(dir, 'weather-cache.json')
  const c = JSON.parse(fs.readFileSync(p, 'utf8'))
  c.fetchedAt -= 60 * 60 * 1000
  fs.writeFileSync(p, JSON.stringify(c))
  const e = makeEnv({ mode: 'widget', libDir: dir, network: false })
  await e.run()
  assert.match(e.out.log.join('\n'), /마지막 조회값/)
})

test('위젯 버튼으로 출퇴근을 기록한다', async () => {
  const dir = tmp()
  await makeEnv({ mode: 'widget', libDir: dir, widgetAction: { id: 'ev:leave' } }).run()
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
  const today = seoulDateKey(new Date())
  assert.ok(s.days[today].events.leave > 0)
})

test('URL 파라미터·단축어 입력으로 기록한다 (자동화용)', async () => {
  const dir = tmp()
  const e = makeEnv({ mode: 'shortcut', libDir: dir, shortcutParameter: 'arrive' })
  await e.run()
  assert.match(e.out.shortcutOutput, /회사 도착 \d\d:\d\d 기록/)
  const e2 = makeEnv({ mode: 'shortcut', libDir: dir, query: { event: 'home' } })
  await e2.run()
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
  const ev = s.days[seoulDateKey(new Date())].events
  assert.ok(ev.arrive && ev.home)
})

test('앱 화면: 다섯 탭 모두 오류 없이 그린다', async () => {
  const e = makeEnv({ mode: 'app', libDir: tmp() })
  await e.run()
  const s = e.out.snapshots
  for (const k of ['home', 'weather', 'work', 'life', 'settings']) {
    assert.ok(s[k], k)
    assert.doesNotMatch(s[k], /화면을 그리는 중 문제가 생겼어요/, k)
  }
  assert.match(s.home, /(어제보다|오늘보다) 4°C 추워요/)
  assert.match(s.weather, /아침 7:30/)
  assert.match(s.weather, /미세먼지/)
  assert.match(s.work, /이번 주 진행률/)
  assert.match(s.work, /오늘 기록/)
  assert.match(s.life, /빨래/)
  assert.match(s.settings, /근무시간/)
  assert.match(s.settings, /길찾기 연결/)
})

test('지도 앱 공유 시트로 받은 링크를 회사 위치로 저장한다', async () => {
  const dir = tmp()
  const link = 'https://maps.apple.com/place?coordinate=35.5,128.5&name=Office'
  const e = makeEnv({ mode: 'share', libDir: dir, urls: [link], sheet: [1, 0] })
  await e.run()
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  assert.deepEqual([s.places.work.lat, s.places.work.lon], [35.5, 128.5])
  assert.equal(s.places.home, null)
})
