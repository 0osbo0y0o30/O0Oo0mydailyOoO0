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

// 교통 API 가짜 응답
const NOW_KST = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
function transitResponse (url) {
  if (url.includes('dapi.kakao.com/v2/routing/publictraffic')) {
    const step = (type, min, stops, vehicles) => ({ properties: { type, time: min * 60, distance: 100, stops: (stops || []).map(name => ({ name })), vehicles: (vehicles || []).map(name => ({ name, type: '간선' })), guidance: '' } })
    return { status: 'OK', properties: { landingURL: 'https://map.kakao.com/link/by/traffic/test' }, routes: [
      { properties: { type: 'BUS_AND_SUBWAY', totalTime: 3480, transfers: 1, fare: { value: 1650 } }, steps: [step('WALKING', 3), step('BUS', 30, ['앞정류장', '환승역'], ['5530']), step('SUBWAY', 20, ['환승역', '도착역'], ['2호선']), step('WALKING', 5)] },
      { properties: { type: 'SUBWAY', totalTime: 3900, transfers: 0, fare: { value: 1550 } }, steps: [step('WALKING', 8), step('SUBWAY', 55, ['어느역', '도착역'], ['4호선']), step('WALKING', 2)] }
    ] }
  }
  if (url.includes('dapi.kakao.com/v2/local/search')) return { documents: [{ id: '1', place_name: '테스트 회사', road_address_name: '어딘가로 1', x: '128.6', y: '35.9' }] }
  if (url.includes('ws.bus.go.kr')) return { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ rtNm: '5530', adirection: '사당', arrmsg1: '6분후[3번째 전]', arrmsg2: '15분후[8번째 전]', lastTm: '2310' }, { rtNm: '9000', arrmsg1: '2분후[1번째 전]' }] } }
  if (url.includes('swopenAPI.seoul.go.kr')) return { realtimeArrivalList: [{ subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 다음방면', bstatnNm: '성수', barvlDt: '240', recptnDt: NOW_KST(), arvlMsg2: '4분 후', arvlCd: '99', lstcarAt: '0' }] }
  if (url.includes('B553766/ntce')) return { response: { header: { resultCode: '00' }, body: { items: { item: [{ noftTtl: '2호선 열차 지연 안내', lineNmLst: '2호선', noftOcrnDt: NOW_KST() }] } } } }
  if (url.includes('B090041')) return { response: { header: { resultCode: '00' }, body: { items: '' } } }
  if (url.includes('6410000')) return { response: { msgHeader: { resultCode: 4 } } }
  return null
}

function makeEnv ({ mode, libDir, widgetAction, query, shortcutParameter, urls, sheet = [], location = true, network = true, keys = {}, segmentTap }) {
  const log = []
  const out = { widget: null, shortcutOutput: null, snapshots: {}, log, alerts: [], requests: [] }
  const firstDay = addDays(seoulDateKey(new Date()), -1)
  const fc = forecastJson(firstDay, 4, (ms, h, d) => ({ T: [6, 2, -2, -2][d], F: [4, -1, -5, -5][d], P: h >= 18 ? 70 : 0, R: h >= 18 ? 1.2 : 0 }))

  class Request {
    constructor (url) { this.url = url; this.response = null; this.headers = {} }
    async loadString () {
      out.requests.push({ url: this.url, headers: this.headers })
      if (!network) throw new Error('네트워크 없음 ' + this.url)
      const t = transitResponse(this.url)
      if (t) { this.response = { statusCode: 200 }; return JSON.stringify(t) }
      return JSON.stringify(await this.loadJSON())
    }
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
      for (const [key, label] of [['weather', '날씨'], ['transit', '교통'], ['work', '근무'], ['life', '생활'], ['settings', '설정'], ['home', '홈']]) {
        const btn = this.rows[0].cells.find(c => c.title === label)
        btn.onTap()
        snap(key)
      }
      if (segmentTap) {
        this.rows[0].cells.find(c => c.title === '교통').onTap()
        const seg = this.rows.flatMap(r => r.cells).find(c => typeof c.onTap === 'function' && typeof c.title === 'string' && c.title.startsWith(segmentTap))
        await seg.onTap()
        snap('transitTapped')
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
    Pasteboard: { pasteString: () => '' },
    Keychain: {
      contains: k => Object.prototype.hasOwnProperty.call(keys, k),
      get: k => { if (!(k in keys)) throw new Error('없음'); return keys[k] },
      set: (k, v) => { keys[k] = v },
      remove: k => { delete keys[k] }
    }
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

test('앱 화면: 여섯 탭 모두 오류 없이 그린다', async () => {
  const e = makeEnv({ mode: 'app', libDir: tmp() })
  await e.run()
  const s = e.out.snapshots
  for (const k of ['home', 'weather', 'transit', 'work', 'life', 'settings']) {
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

// ── Phase 2: 교통 ──
const FAKE_KEYS = () => ({ 'mydaily.key.kakao': 'FAKEKAKAOKEYVALUE', 'mydaily.key.seoulSubway': 'FAKESUBWAYKEYVALUE', 'mydaily.key.dataGoKr': 'FAKEDATAGOKR+KEY/VALUE==' })
const FAKE_VALUES = ['FAKEKAKAOKEYVALUE', 'FAKESUBWAYKEYVALUE', 'FAKEDATAGOKR']

function writeTransitSettings (dir, schedule) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    schedule,
    places: { home: { name: '집', lat: 35.1, lon: 129.0 }, work: { name: '회사', lat: 35.2, lon: 129.1 } },
    transit: {
      toWork: [{ kind: 'bus', provider: 'seoul', id: '22001', name: '앞정류장', routes: ['5530'], walkMin: 3 }],
      toHome: [{ kind: 'subway', name: '도착', subwayId: '1002', lineName: '2호선', updn: '내선', dirLabel: '내선 · 다음 방면', walkMin: 4 }]
    }
  }))
}

test('앱 교통 탭: 출근길 경로·실시간 도착, 키는 어디에도 보이지 않는다', async () => {
  const dir = tmp()
  writeTransitSettings(dir)
  const e = makeEnv({ mode: 'app', libDir: dir, keys: FAKE_KEYS(), segmentTap: '출근길' })
  await e.run()
  const t = e.out.snapshots.transitTapped
  assert.match(t, /추천 경로 · 5530 → 2호선/)
  assert.match(t, /카카오맵 \(실시간 아님\)/)
  assert.match(t, /5530 · 사당/)
  assert.match(t, /6분 · 15분/)
  assert.match(t, /5530 타려면/) // 걸어서 3분 → 6분 뒤 버스
  assert.match(t, /실시간 대기 반영/)
  assert.match(t, /대체: 4호선/)
  assert.match(e.out.snapshots.settings, /카카오 REST API 키\n[^\n]*\n저장됨/)
  assert.match(e.out.snapshots.settings, /앞정류장/)
  // 카카오 경로 요청에 키 헤더가 붙는다
  const k = e.out.requests.find(r => r.url.includes('routing/publictraffic'))
  assert.equal(k.headers.Authorization, 'KakaoAK FAKEKAKAOKEYVALUE')
  // 화면 어디에도 키 값이 없다
  const all = Object.values(e.out.snapshots).join('\n') + e.out.log.join('\n') + e.out.alerts.join('\n')
  for (const v of FAKE_VALUES) assert.ok(!all.includes(v), v)
  // 카카오 경로 응답은 파일로 남지 않는다
  for (const f of fs.readdirSync(dir)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /BUS_AND_SUBWAY|totalTime|환승역/, f)
  // 호출 수는 저장된다
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'quota.json'), 'utf8')).counts.kakaoRoute >= 1)
})

test('앱 교통 탭: 퇴근길 지하철 + 공식 공지', async () => {
  const dir = tmp()
  writeTransitSettings(dir)
  const e = makeEnv({ mode: 'app', libDir: dir, keys: FAKE_KEYS(), segmentTap: '퇴근길' })
  await e.run()
  const t = e.out.snapshots.transitTapped
  assert.match(t, /퇴근길/)
  assert.match(t, /2호선 · 내선 · 다음 방면/)
  assert.match(t, /2호선 열차 지연 안내/)
  assert.match(t, /공식 공지 · 서울교통공사/)
})

test('키가 없으면 교통 탭에서 설정으로 안내한다', async () => {
  const e = makeEnv({ mode: 'app', libDir: tmp() })
  await e.run()
  assert.match(e.out.snapshots.transit, /API 키가 없어서/)
  assert.ok(!e.out.requests.some(r => r.url.includes('kakao')))
})

test('위젯: 출퇴근 시간대에는 교통 줄을 그린다 (네트워크 오류 시에도 그린다)', async (t) => {
  const m = Math.floor(((Date.now() + 9 * 3600000) % 86400000) / 60000)
  if (m < 330 || m > 1420) return t.skip('출퇴근 시간대를 만들 수 없는 시각')
  const hhmm = v => String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0')
  const toWork = m <= 1080
  // 지금이 출근 이동(출근길) 또는 퇴근 이동(퇴근길) 시간대가 되도록 근무시간을 맞춘다
  const schedule = toWork
    ? { wake: hhmm(m - 30), leave: hhmm(m + 10), start: hhmm(m + 70), end: hhmm(m + 300), lunchStart: hhmm(m + 120), lunchEnd: hhmm(m + 150), bed: '23:58', overtimeEnd: '23:59', commuteMin: 60, marginMin: 10 }
    : { wake: hhmm(m - 330), leave: hhmm(m - 320), start: hhmm(m - 300), end: hhmm(m - 10), lunchStart: hhmm(m - 200), lunchEnd: hhmm(m - 170), bed: '23:59', overtimeEnd: hhmm(Math.min(m + 15, 1439)), commuteMin: 60, marginMin: 10 }
  const dir = tmp()
  writeTransitSettings(dir, schedule)
  const today = seoulDateKey(new Date())
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ days: { [today]: { status: 'holidayWork', events: toWork ? {} : { arrive: Date.now() - 6 * 3600000 } } }, periods: [], log: [] }))
  const e = makeEnv({ mode: 'widget', libDir: dir, keys: FAKE_KEYS() })
  await e.run()
  const all = e.out.log.join('\n')
  assert.match(all, /5530 → 2호선/)
  assert.match(all, toWork ? /6분 · 15분/ : /2호선[\s\S]*[34]분/)
  assert.match(all, /교통 \d\d:\d\d 조회/)
  assert.match(all, toWork ? /지각 위험|여유|정상|주의|즉시 출발|지각 예상/ : /지금 출발 시 귀가|귀가 예상/)
  for (const v of FAKE_VALUES) assert.ok(!all.includes(v), v)

  // 네트워크가 끊겨도 위젯은 그려지고 추정으로 표시
  const e2 = makeEnv({ mode: 'widget', libDir: dir, keys: FAKE_KEYS(), network: false })
  await e2.run()
  const all2 = e2.out.log.join('\n')
  assert.doesNotMatch(all2, /화면을 그리지 못했어요/)
  assert.match(all2, /조회 불가/)
  for (const v of FAKE_VALUES) assert.ok(!all2.includes(v), v)
})
