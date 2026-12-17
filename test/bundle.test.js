'use strict'
// 실제 dist/mydaily.js 를 가짜 Scriptable 환경에서 실행해 본다.
// 화면 모양은 확인할 수 없지만, 오타·없는 함수 호출·예외·빠진 문구는 여기서 잡힌다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')

const W = require('../src/weather')
const { forecastJson } = require('./helpers/fixtures')
const { seoulDateKey, addDays } = require('../src/time')

// 어제부터 3일치, 오늘 하루 종일 비 → 시각과 상관없이 우산 판단이 나온다
const TODAY = seoulDateKey(new Date())
const FORECAST = forecastJson(addDays(TODAY, -1), 3, (ms, h, d) => ({ T: d === 0 ? 9 : 2, F: d === 0 ? 7 : -1, P: d >= 1 ? 80 : 0, R: d >= 1 ? 2 : 0, C: d >= 1 ? 63 : 0 }))
const BUNDLE = fs.readFileSync(path.join(__dirname, '..', 'dist', 'mydaily.js'), 'utf8')
const KEYS = {
  'mydaily.key.kakao': 'a1b2c3d4'.repeat(4),
  'mydaily.key.seoulSubway': 'Sub' + 'w'.repeat(25),
  'mydaily.key.dataGoKr': 'TESTKEY' + 'x'.repeat(30) + '=='
}
const NOW_KST = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ')

function step (type, min, stops, vehicles, pt) {
  return { properties: { type, time: min * 60, distance: 100, stops: (stops || []).map(name => ({ name })), vehicles: (vehicles || []).map(name => ({ name, type: '간선' })), guidance: '' }, path: { points: [pt || [127.0, 37.5]] } }
}
const KAKAO = {
  status: 'OK',
  properties: { landingURL: 'https://map.kakao.com/link/by/traffic/test' },
  routes: [
    { properties: { type: 'SUBWAY', totalTime: 3000, transfers: 0 }, steps: [step('WALKING', 8), step('SUBWAY', 40, ['가역', '나역', '도착역'], ['4호선']), step('WALKING', 2)] },
    { properties: { type: 'BUS_AND_SUBWAY', totalTime: 2400, transfers: 1 }, steps: [step('WALKING', 3), step('BUS', 10, ['앞정류장', '환승역'], ['5530']), step('WALKING', 2), step('SUBWAY', 20, ['환승역', '중간역', '도착역'], ['2호선']), step('WALKING', 5)] }
  ]
}

function apiResponse (url) {
  if (url.startsWith('https://api.open-meteo.com/v1/forecast')) return FORECAST
  if (url.includes('dapi.kakao.com/v2/routing/publictraffic')) return KAKAO
  if (url.includes('dapi.kakao.com/v2/local/search')) return { documents: [{ id: '1', place_name: '테스트 회사', road_address_name: '어딘가로 1', x: '127.1', y: '37.6' }] }
  if (url.includes('getStationByUid')) return { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ rtNm: '5530', adirection: '중앙', arrmsg1: '6분후[3번째 전]', arrmsg2: '15분후[8번째 전]' }, { rtNm: '9000', arrmsg1: '2분후[1번째 전]', arrmsg2: '12분후[6번째 전]' }] } }
  if (url.includes('getStationByName')) return { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ arsId: '22001', stNm: '앞정류장', tmX: '127.0', tmY: '37.5' }, { arsId: '22002', stNm: '앞정류장', tmX: '127.01', tmY: '37.51' }] } }
  if (url.includes('swopenAPI.seoul.go.kr') && url.includes(encodeURIComponent('환승'))) {
    return { realtimeArrivalList: [
      { subwayId: '1002', updnLine: '내선', trainLineNm: 'X행 - 중간역방면', bstatnNm: 'X', barvlDt: '1500', recptnDt: NOW_KST(), arvlMsg2: '25분 후', arvlCd: '99', lstcarAt: '0' },
      { subwayId: '1002', updnLine: '외선', trainLineNm: 'Y행 - 반대역방면', bstatnNm: 'Y', barvlDt: '60', recptnDt: NOW_KST(), arvlMsg2: '1분 후', arvlCd: '99', lstcarAt: '0' }
    ] }
  }
  if (url.includes('swopenAPI.seoul.go.kr')) return { status: 500, code: 'INFO-200', message: '해당하는 데이터가 없습니다.' }
  if (url.includes('6410000')) return { response: { msgHeader: { resultCode: 4 } } }
  if (url.includes('B090041')) return { response: { header: { resultCode: '00' }, body: { items: '' } } }
  return null
}

function makeEnv ({ override, iosVersion, nowMs, loc, widgetAction, web, family, oldScriptable, mode, inApp, libDir, shortcutParameter, widgetParameter, query, network = true, keys = { ...KEYS }, sheet = [], agenda = null }) {
  const out = { widget: null, shortcutOutput: null, notifications: [], removed: [], table: null, requests: [], alerts: [] }

  class Request {
    constructor (url) { this.url = url; this.response = null; this.headers = {} }
    async loadString () {
      out.requests.push({ url: this.url, headers: this.headers })
      if (!network) throw new Error('네트워크 없음 ' + this.url)
      // 시험별로 바꿔 줄 응답: { '주소 일부': 응답(문자열이면 그대로) }
      const o = override && Object.keys(override).find(k => this.url.includes(k))
      if (o) { this.response = { statusCode: 200 }; const v = override[o]; return typeof v === 'string' ? v : JSON.stringify(v) }
      const t = apiResponse(this.url)
      if (!t) throw new Error('모르는 주소 ' + this.url)
      this.response = { statusCode: 200 }
      return JSON.stringify(t)
    }
  }
  class Notification {
    setTriggerDate (d) { this.trigger = new Date(d).getTime() }
    async schedule () { out.notifications.push({ id: this.identifier, thread: this.threadIdentifier, title: this.title, body: this.body, url: this.openURL, ...(this.trigger ? { trigger: this.trigger } : {}) }) }
    static async removePending (ids) { out.removed.push(...ids) }
  }
  class UITableRow {
    constructor () { this.cells = [] }
    addText (title, subtitle) { const c = { title, subtitle, rightAligned () {} }; this.cells.push(c); return c }
  }
  class UITable {
    constructor () { this.rows = [] }
    addRow (r) { this.rows.push(r) }
    removeAllRows () { this.rows = [] }
    reload () {}
    async present () { out.table = this }
  }
  class Alert {
    addAction () {}
    addCancelAction () {}
    addDestructiveAction () {}
    addTextField () {}
    addSecureTextField () {}
    textFieldValue () { return '' }
    async presentAlert () { out.alerts.push(this.title + ': ' + (this.message || '')); return 0 }
    async presentSheet () { return sheet.length ? sheet.shift() : -1 }
  }
  // 위젯 요소를 나무 구조로 기록: 세로 스택은 줄마다, 가로 스택은 한 줄로 (widgetText 참고)
  function makeStack (w, node) {
    const add = n => { node.children.push(n); return n }
    return {
      node,
      addText (t) { add({ t: String(t) }); return {} },
      addImage (img) { w.symbols.push(img.name); return {} },
      addDate (d) { add({ t: '[타이머 ' + d.toISOString().slice(11, 16) + ']' }); w.dates.push(d); return { applyTimerStyle () {}, applyRelativeStyle () {}, rightAlignText () {}, leftAlignText () {} } },
      addStack () { const st = makeStack(w, add({ vertical: false, children: [] })); w.stacks.push(st); return st },
      addSpacer () {},
      centerAlignContent () {},
      bottomAlignContent () {},
      topAlignContent () {},
      layoutVertically () { node.vertical = true },
      layoutHorizontally () { node.vertical = false },
      setPadding () {},
      ...(oldScriptable ? {} : {
        addRefreshButton (title) { w.refreshButton = title; add({ t: '[' + title + ']' }) },
        setAction (title, opts) { w.refreshButton = title; w.action = opts; add({ t: '[아이콘 ' + title + ']' }) }
      })
    }
  }
  class ListWidget {
    constructor () {
      this.root = { vertical: true, children: [] }
      Object.assign(this, makeStack(this, this.root))
      this.symbols = []; this.dates = []; this.stacks = []
      out.widget = this
    }
  }
  const fm = {
    joinPath: (a, b) => path.join(a, b),
    fileExists: p => fs.existsSync(p),
    createDirectory: p => fs.mkdirSync(p, { recursive: true }),
    readString: p => fs.readFileSync(p, 'utf8'),
    writeString: (p, s) => fs.writeFileSync(p, s),
    remove: p => fs.rmSync(p, { force: true })
  }
  // 카드 화면(WebView) 흉내: web 에 준 동작을 차례로 "누르고", 다 누르면 화면을 닫는다
  class WebView {
    constructor () { this.pages = out.web ? out.web.pages : []; out.web = this }
    async loadHTML (h) { this.pages.push(h) }
    present () { return new Promise(resolve => { this.close = resolve }) }
    async evaluateJavaScript (js, cb) {
      const m = /^__render\(([\s\S]*), (\d+)\)$/.exec(js)
      if (m) { this.pages.push(JSON.parse(m[1])); this.ver = m[2]; return null }
      this.waitJs = js
      assert.ok(js.includes(`!=='${this.ver}'`), '지금 화면 판을 기다림')
      if (web.length) return web.shift()
      this.close()
      return new Promise(() => {})
    }
  }
  // 시각 고정 (nowMs): 이 실행 안의 Date 만 바꾼다
  const RealDate = Date
  class FakeDate extends RealDate {
    constructor (...a) { if (a.length) super(...a); else super(nowMs) }
    static now () { return nowMs }
  }
  const sandbox = {
    ...(web ? { WebView } : {}),
    ...(nowMs ? { Date: FakeDate } : {}),
    console,
    setTimeout,
    clearTimeout,
    ListWidget,
    UITable,
    UITableRow,
    Alert,
    Notification,
    Color: Object.assign(function Color (hex, alpha) { this.hex = hex; this.alpha = alpha == null ? 1 : alpha }, { dynamic: (a, b) => ({ a, b }) }),
    // 미리 알림·캘린더 흉내: agenda = { reminders, events } (함수면 던짐 = 접근 거부)
    ...(agenda ? {
      Reminder: { incompleteDueBetween: async () => { if (agenda.remError) throw new Error(agenda.remError); return agenda.reminders || [] } },
      CalendarEvent: { between: async () => { if (agenda.calError) throw new Error(agenda.calError); return agenda.events || [] } }
    } : {}),
    ...(iosVersion ? { Device: { systemVersion: () => iosVersion } } : {}),
    Font: { boldSystemFont: () => ({}), systemFont: () => ({}), semiboldSystemFont: () => ({}) },
    SFSymbol: { named: name => ({ image: { name }, applyFont () {} }) },
    Size: function Size (w, h) { this.w = w; this.h = h },
    URLScheme: { forRunningScript: () => 'scriptable:///run/My%20Daily' },
    Script: { setWidget () {}, setShortcutOutput: v => { out.shortcutOutput = v } },
    Safari: { open () {} },
    Pasteboard: { pasteString: () => '' },
    FileManager: { local: () => fm },
    Request,
    Location: {
      setAccuracyToHundredMeters () {},
      setAccuracyToBest () {},
      current: async () => (loc ? { latitude: loc.lat, longitude: loc.lon, horizontalAccuracy: 65 } : { latitude: 37.5, longitude: 127.0 }),
      reverseGeocode: async () => [{ locality: '어느구', subLocality: '어느동' }]
    },
    config: { runsInWidget: mode === 'widget', runsInApp: mode === 'app' || !!inApp, widgetFamily: mode === 'widget' ? (family || 'large') : null },
    args: { widgetAction: widgetAction || null, queryParameters: query || {}, shortcutParameter: shortcutParameter || null, widgetParameter: widgetParameter || null, urls: [], plainTexts: [] },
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
    code: { version: '0.3.0', hash: 'abcdef1234567890' },
    update: { latest: { hash: 'abcdef1234567890', version: '0.3.0' }, lastCheckAt: Date.now(), lastCheckError: null },
    loadMethod: 'importModule',
    usedFallback: false,
    storageDir: libDir
  }
  return { run: () => m.exports.run(ctx), out }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'md-'))
const PLACES = { home: { name: '집', lat: 37.5, lon: 127.0 }, work: { name: '회사', lat: 37.6, lon: 127.1 } }
const MINE = { legs: [{ type: 'BUS', from: '앞정류장', to: '환승역', names: ['5530'], stop: { provider: 'seoul', id: '22001', name: '앞정류장', no: '22001' } }, { type: 'SUBWAY', from: '환승역', to: '도착역', names: ['2호선'] }], summary: '5530 → 2호선' }
function withSettings (s) {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(s))
  return dir
}
function renderNode (n) {
  if (n.t != null) return n.t
  const parts = n.children.map(renderNode).filter(x => x !== '')
  if (n.vertical) return parts.join('\n')
  if (parts.length === 1) return parts[0]
  return parts.map(x => x.replace(/\n/g, ' ')).join(' ')
}
const widgetText = w => renderNode(w.root)
const tableText = t => t.rows.flatMap(r => r.cells.flatMap(c => [c.title, c.subtitle])).filter(Boolean).join('\n')
const noKeys = s => { for (const v of Object.values(KEYS)) assert.ok(!s.includes(v), '키가 보임') }

test('위젯: 내 경로가 없으면 지정 안내, 조회하지 않음', async () => {
  const e = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES }) })
  await e.run()
  assert.match(widgetText(e.out.widget), /앱에서 출근 내 경로를 지정해 주세요/)
  // 경로는 조회하지 않음 (큰 위젯이라 날씨만)
  assert.ok(e.out.requests.every(r => r.url.includes('open-meteo.com')))
})

test('위젯: 내 경로 하나만 실시간으로 (출발 시각·구간)', async () => {
  const e = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /출근 · 내 경로/)
  // 큰 위젯 위쪽 날씨 2줄: 기온·하늘·최고최저 / 어제 비교·우산
  assert.match(t, /^2° 비 · (오늘|내일) 최고 10° 최저 0°$/m)
  assert.match(t, /(어제보다 7°C 추워요|내일 아침은 오늘과 비슷해요) 우산 필요/)
  assert.match(t, /^출근 · 내 경로$/m)
  // 새로고침은 글자 없는 아이콘, 맨 아래 줄 오른쪽
  assert.match(t, /^교통 \d\d:\d\d · 날씨 \d\d:\d\d 조회 \[아이콘 새로고침\]$/m)
  assert.ok(e.out.widget.symbols.includes('arrow.clockwise'))
  assert.equal(e.out.widget.action.id, 'refresh')
  // 카드마다 누르면 가는 곳: 날씨 카드 → 앱 날씨, 경로 카드 → 앱 경로
  const urls = e.out.widget.stacks.map(st => st.url).filter(Boolean)
  assert.deepEqual(urls.map(u => /section=(\w+)/.exec(u)[1]), ['weather', 'route'])
  assert.ok(urls.every(u => u.includes('dir=toWork')))
  assert.equal(e.out.widget.refreshButton, '새로고침')
  assert.ok(e.out.widget.symbols.includes('cloud.rain'))
  // 큰 글자 출발 시각 + 카운트다운, 둘째 줄 도착
  assert.match(t, /^(\d\d:\d\d 출발 출발까지 \[타이머 \d\d:\d\d\]|지금 출발)$/m)
  assert.match(t, /^\d\d:\d\d 도착$/m)
  // 구간: [배지] 정류장 시각 상태 (실시간)
  assert.match(t, /^5530 앞정류장 \d\d:\d\d 실시간$/m)
  assert.match(t, /^2 환승역 \d\d:\d\d 실시간$/m)
  // 배지 색: 5530(간선) 파랑, 2호선 초록
  const bgs = e.out.widget.stacks.map(st => st.backgroundColor && st.backgroundColor.hex).filter(Boolean)
  assert.deepEqual(bgs, ['#3D5BAB', '#00A84D'])
  assert.doesNotMatch(t, /^추천|최단|추천 경로/m)
  // 내 경로는 저장된 정류장을 쓰므로 정류장 검색을 하지 않는다
  assert.ok(!e.out.requests.some(r => r.url.includes('getStationByName')))
  assert.equal(e.out.requests.find(r => r.url.includes('dapi.kakao.com')).headers.Authorization, 'KakaoAK ' + KEYS['mydaily.key.kakao'])
})

test('단축어 "출근 force" → 출근 알림: 내 경로 + 추천·최단 참고, 키는 안 보임', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: '출근 force', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
  const n = e.out.notifications[0]
  assert.equal(n.id, 'mydaily.route.toWork')
  assert.match(n.title, /^출근 · 내 경로·최단 · \d\d:\d\d$/)
  assert.match(n.body, /출발 → \d\d:\d\d 도착/)
  assert.match(n.body, /버스 5530 · 앞정류장/)
  assert.match(n.body, /참고: 추천 \d\d:\d\d 도착 \(카카오 예상\)/)
  assert.match(n.url, /dir=toWork/)
  noKeys(n.body + e.out.shortcutOutput)
})

test('단축어 "퇴근 force", 내 경로 없음 → 추천 경로로, 버스 정류장은 이름·위치로 찾음', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: '퇴근 force', libDir: withSettings({ places: PLACES }) })
  await e.run()
  const n = e.out.notifications[0]
  assert.equal(n.id, 'mydaily.route.toHome')
  assert.match(n.title, /^퇴근 · 추천 · /)
  assert.match(n.body, /4호선 · 가역 \d\d:\d\d 추정/) // 서울 밖 역 → 실시간 없음 → 추정
  assert.match(n.body, /지금 출발하면 .* \(추정/)
})

test('집·회사가 없거나, 네트워크가 끊기면 조회 불가로 알린다', async () => {
  const a = makeEnv({ mode: 'shortcut', shortcutParameter: 'force 출근', libDir: tmp() })
  await a.run()
  assert.match(a.out.notifications[0].body, /경로 조회 불가 \(앱에서 집·회사 위치를 먼저 지정해 주세요\)/)
  const b = makeEnv({ mode: 'shortcut', shortcutParameter: 'force 출근', network: false, libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await b.run()
  assert.match(b.out.notifications[0].body, /^경로 조회 불가 \(/)
  noKeys(b.out.notifications[0].body)
})

test('버스·지하철 키가 없으면 카카오 소요시간으로 추정이라고 쓴다', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: 'force 출근', keys: { 'mydaily.key.kakao': KEYS['mydaily.key.kakao'] }, libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  const body = e.out.notifications[0].body
  assert.match(body, /지금 출발하면 .* \(추정/)
  assert.match(body, /버스 5530 · 앞정류장 \d\d:\d\d 추정/)
})

test('자동 실행: 주말·공휴일·출퇴근 시간대 밖이면 보내지 않는다', async () => {
  const at = (day, min) => require('../src/time').msAtSeoul(day, min)
  const lib = () => withSettings({ places: PLACES, routes: { toWork: MINE, toHome: MINE } })
  // 토요일 07:30
  let e = makeEnv({ nowMs: at('2026-12-19', 450), mode: 'shortcut', shortcutParameter: '출근', libDir: lib() })
  await e.run()
  assert.equal(e.out.shortcutOutput, '오늘은 쉬는 날(주말)이라 알림을 보내지 않았어요')
  assert.equal(e.out.notifications.length, 0)
  // 평일 21:30 퇴근 (야근용 자동화) → 평소엔 건너뜀
  e = makeEnv({ nowMs: at('2026-12-16', 1290), mode: 'shortcut', shortcutParameter: '퇴근', libDir: lib() })
  await e.run()
  assert.equal(e.out.shortcutOutput, '퇴근 시간대(17:00–21:00) 밖이라 알림을 건너뛰었어요 (근무시간은 앱 설정에서)')
  // 평일 07:30
  e = makeEnv({ nowMs: at('2026-12-16', 450), mode: 'shortcut', shortcutParameter: '출근', libDir: lib() })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
  // 단축어 실행은 가볍게: 공휴일 조회 없음, 알림창 없음, 요청 시간 제한 짧게
  assert.ok(!e.out.requests.some(r => r.url.includes('B090041')))
  assert.equal(e.out.alerts.length, 0)
})

test('단축어 실행 중 예외가 나도 알림창 대신 알림으로 알리고 끝난다', async () => {
  const dir = withSettings({ places: PLACES, routes: { toWork: MINE } })
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: 'force 출근', libDir: dir })
  // 설정 파일 읽기를 깨뜨려 예외 유도: 저장 폴더를 파일로 바꿔 둠
  fs.rmSync(dir, { recursive: true, force: true })
  fs.writeFileSync(dir, 'x')
  await e.run()
  assert.equal(e.out.alerts.length, 0)
  assert.ok(e.out.shortcutOutput)
})

test('앱: 내 경로·추천·최단 비교 → 추천을 내 경로로 지정', async () => {
  const dir = withSettings({ places: PLACES, routes: { toWork: MINE } })
  // 추천 줄 → 시트 0번 "이 경로를 내 경로로 지정"
  const e = makeEnv({ mode: 'app', libDir: dir, query: { dir: 'toWork' }, sheet: [0] })
  await e.run()
  const text = tableText(e.out.table)
  assert.match(text, /^출근  집 → 회사$/m)
  assert.match(text, /^내 경로 · 최단 · 5530 → 2호선 · \d+분$/m)
  assert.match(text, /^추천 · 4호선 · \d+분 · 일부 추정$/m)
  assert.match(text, /^▍버스 5530\n앞정류장\n\d\d:\d\d\n실시간$/m)
  assert.match(text, /^\d+분 후\n출발까지$/m)
  assert.match(text, /\d\d:\d\d 출발 → \d\d:\d\d 도착/)
  assert.match(text, /카카오 REST API 키\n[^\n]*\n저장됨/)
  noKeys(text)
  const rec = e.out.table.rows.find(r => r.cells.some(c => /^추천 · /.test(c.subtitle || '')))
  await rec.onSelect()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  assert.equal(saved.routes.toWork.summary, '4호선')
  assert.doesNotMatch(JSON.stringify(saved.routes), /sec|min|lat|start/) // 이름만 저장
  assert.match(e.out.alerts.join('\n'), /출근 내 경로로 저장했어요/)
})

test('앱: 버스 경로를 지정하면 정류장을 위치로 찾아 저장 (이름·번호만)', async () => {
  const dir = withSettings({ places: PLACES })
  const e = makeEnv({ mode: 'app', libDir: dir, query: { dir: 'toWork' }, sheet: [1] })
  await e.run()
  const btn = e.out.table.rows.find(r => r.cells.some(c => c.title === '전체 경로에서 내 경로 고르기'))
  await btn.onSelect()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  assert.deepEqual(saved.routes.toWork.legs[0].stop, { provider: 'seoul', id: '22001', name: '앞정류장', no: '22001' })
  assert.match(tableText(e.out.table), /내 경로 · 최단/)
})

test('앱: 처음 실행 (키·장소 없음)', async () => {
  const e = makeEnv({ mode: 'app', libDir: tmp(), keys: {} })
  await e.run()
  const text = tableText(e.out.table)
  assert.match(text, /경로 조회 불가 \(카카오 키를 먼저 넣어 주세요\)/)
  assert.match(text, /집\n미지정/)
  assert.match(text, /서울 실시간 지하철 인증키\n[^\n]*\n없음/)
  // 집·회사가 없으면 지금 위치로 날씨만 (키가 필요한 요청은 없음)
  assert.ok(e.out.requests.every(r => r.url.includes('open-meteo.com')))
  assert.match(text, /날씨\n지금 위치 기준/)
})

test('단축어 Run Script 는 앱 안에서 실행돼도(runsInApp) 앱 화면 대신 알림만', async () => {
  const e = makeEnv({ mode: 'shortcut', inApp: true, shortcutParameter: '출근 force', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  assert.equal(e.out.table, null) // 앱 화면을 띄우지 않음
  assert.equal(e.out.notifications.length, 1)
  assert.match(e.out.notifications[0].title, /^출근 · /)
  // "자동" 도 단축어 실행으로 본다
  const a = makeEnv({ mode: 'shortcut', inApp: true, shortcutParameter: '자동 force', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await a.run()
  assert.equal(a.out.table, null)
  assert.equal(a.out.notifications.length, 1)
})

test('새 Run Script 동작: Text 입력이 목록으로 와도 읽는다 (["퇴근 force"])', async () => {
  const e = makeEnv({ mode: 'shortcut', inApp: true, shortcutParameter: ['퇴근 force'], libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  assert.equal(e.out.table, null)
  assert.equal(e.out.notifications.length, 1)
  assert.equal(e.out.notifications[0].id, 'mydaily.route.toHome')
  const d = makeEnv({ mode: 'shortcut', inApp: true, shortcutParameter: { text: '출근 force' }, libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await d.run()
  assert.equal(d.out.notifications[0].id, 'mydaily.route.toWork')
})

test('날씨: 알림에 우산 한 줄, 앱에 날씨 영역, 예보는 30분 동안 다시 쓴다', async () => {
  const dir = withSettings({ places: PLACES, routes: { toWork: MINE } })
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: '출근 force', libDir: dir })
  await e.run()
  const body = e.out.notifications[0].body
  const expect = W.notifyLine(W.parseForecast(FORECAST), Date.now(), 'toWork')
  if (expect) assert.ok(body.split('\n').includes(expect), body)
  else assert.doesNotMatch(body, /^날씨 /m)
  assert.equal(e.out.requests.filter(r => r.url.includes('open-meteo')).length, 1)
  assert.match(e.out.requests.find(r => r.url.includes('open-meteo')).url, /latitude=37\.500&longitude=127\.000/) // 집 좌표
  assert.ok(fs.existsSync(path.join(dir, 'weather.json')))

  const a = makeEnv({ mode: 'app', libDir: dir, query: { dir: 'toWork' } })
  await a.run()
  assert.equal(a.out.requests.filter(r => r.url.includes('open-meteo')).length, 0) // 캐시 사용
  const text = tableText(a.out.table)
  assert.match(text, /날씨\n집 기준/)
  assert.match(text, /^2° 비\n지금 · 체감 -1°/m)
  assert.match(text, /^우산 필요\n[^\n]*우산 필요/m)
  assert.match(text, /^(오늘 아침 7:30\n2°\n어제 9°\n-7° 낮음|내일 아침 7:30\n2°\n오늘 2°\n0° 비슷)$/m) // 19:30 이후엔 내일 기준
  assert.match(text, /추천\n/)
  assert.match(text, /어제 값은 관측이 아닌 모델값/)
})

test('날씨를 못 받아도 경로 알림은 그대로 간다', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: '출근 force', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  const orig = FORECAST.hourly
  FORECAST.hourly = null
  try { await e.run() } finally { FORECAST.hourly = orig }
  assert.equal(e.out.notifications.length, 1)
  assert.match(e.out.notifications[0].body, /출발 → \d\d:\d\d 도착/)
  assert.doesNotMatch(e.out.notifications[0].body, /^날씨 /m)
})

test('위젯: 새로고침 버튼이 없는 옛 Scriptable 에서도 그려진다', async () => {
  const e = makeEnv({ oldScriptable: true, mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /조회 · 갱신은 iOS가 정해요$/m)
  assert.equal(e.out.widget.refreshButton, undefined)
})

test('위젯 크기별: 큰 위젯은 우산·옷차림, 세로로 긴 위젯은 비교표까지, 작은 위젯은 날씨 없이 아이콘', async () => {
  const set = () => withSettings({ places: PLACES, routes: { toWork: MINE } })
  const L = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: set() })
  await L.run()
  const lt = widgetText(L.out.widget)
  // 큰 위젯: 날씨 카드 셋째 줄에 옷차림·비 시각, 비교표는 없음
  assert.match(lt, /^패딩, 장갑, 목도리 추천( · .+)?$/m)
  assert.doesNotMatch(lt, /아침 7:30/)
  const T = makeEnv({ family: 'extraLargePortrait', mode: 'widget', widgetParameter: '출근', libDir: set() })
  await T.run()
  const tt = widgetText(T.out.widget)
  assert.match(tt, /^2° 비 · /m)
  assert.match(tt, /^(오늘|내일) 날씨$/m)
  // 아이콘 칸 + 제목·설명 두 줄: 우산(구간·비 시각), 옷차림
  assert.match(tt, /^(오늘|내일) 날씨\n우산 필요\n(출근길|점심|퇴근길|오전|오후|저녁)[^\n]*비[^\n]*\n패딩, 장갑, 목도리 추천\n/m)
  assert.ok(T.out.widget.symbols.includes('tshirt'))
  // 시각 4칸: 이름·시각, 하늘 아이콘, 비 확률, 기온, 전날 대비(화살표 + 도), 전날 기온
  assert.match(tt, /^아침 7:30 (\d+% )?2° (7° 어제 9°|비슷 오늘 2°) 점심 12:00 .* 밤 21:00 /m)
  assert.ok(T.out.widget.symbols.filter(n => /^cloud/.test(n)).length >= 4)
  // 비 확률 80%인 칸은 하늘 코드와 상관없이 비 아이콘
  assert.ok(T.out.widget.symbols.some(n => /rain/.test(n)))
  const S = makeEnv({ family: 'small', mode: 'widget', widgetParameter: '출근', libDir: set() })
  await S.run()
  assert.match(widgetText(S.out.widget), /^\d\d:\d\d 조회 \[아이콘 새로고침\]$/m)
  assert.ok(S.out.requests.every(r => !r.url.includes('open-meteo')))
})

test('중간 위젯: 경로 카드 하나, 도착 시각은 머리 줄, 조회 시각·아이콘은 맨 아래', async () => {
  const e = makeEnv({ family: 'medium', mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /^출근 · 내 경로 +· \d\d:\d\d 도착$/m)
  assert.match(t, /^교통 \d\d:\d\d 조회 \[아이콘 새로고침\]$/m)
  assert.doesNotMatch(t, /다음 /) // 중간 위젯은 다른 버스 줄 없음
  assert.ok(e.out.requests.every(r => !r.url.includes('open-meteo')))
})

test('위젯: 경로 카드를 카카오맵으로 열도록 설정', async () => {
  const e = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE }, widgetTap: 'kakao' }) })
  await e.run()
  const urls = e.out.widget.stacks.map(st => st.url).filter(Boolean)
  // 카카오맵 앱 길찾기 (공식 URL Scheme, 집·회사 좌표)
  const KAKAO = 'kakaomap://route?sp=37.500000,127.000000&ep=37.600000,127.100000&by=publictransit'
  assert.deepEqual(urls, [urls[0], KAKAO])
  assert.match(urls[0], /section=weather/)
  const s = makeEnv({ family: 'small', mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE }, widgetTap: 'kakao' }) })
  await s.run()
  assert.equal(s.out.widget.url, KAKAO)
})

test('버스 여러 개: 먼저 오는 차로 계산하고, 다른 버스의 다음 차도 보여 준다', async () => {
  const two = JSON.parse(JSON.stringify(MINE))
  two.legs[0].names = ['5530', '9000']
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: '출근 force', libDir: withSettings({ places: PLACES, routes: { toWork: two } }) })
  await e.run()
  // 걷는 3분 안에 오는 9000(2분)은 못 타고 5530(6분), 그다음 9000(12분)
  assert.match(e.out.notifications[0].body, /^버스 5530 · 앞정류장 \d\d:\d\d \(다음 9000 \d\d:\d\d → \d\d:\d\d 도착\)$/m)
  const w = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: two } }) })
  await w.run()
  assert.match(widgetText(w.out.widget), /^5530 앞정류장 \d\d:\d\d 실시간\n다음 9000 \d\d:\d\d → \d\d:\d\d 도착$/m)
})

test('앱: 버스 구간에서 탈 버스를 여러 개 고른다 (정류장의 모든 노선 포함)', async () => {
  const dir = withSettings({ places: PLACES })
  // 1: 버스 경로 고르기 → 탈 버스: 2 = "○ 9000" 고르기 → 0 = 완료
  const e = makeEnv({ mode: 'app', libDir: dir, query: { dir: 'toWork' }, sheet: [1, 2, 0] })
  await e.run()
  const btn = e.out.table.rows.find(r => r.cells.some(c => c.title === '전체 경로에서 내 경로 고르기'))
  await btn.onSelect()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  assert.deepEqual(saved.routes.toWork.legs[0].names, ['5530', '9000'])
  assert.match(saved.routes.toWork.summary, /^5530·9000 → 2호선$/)
  assert.match(tableText(e.out.table), /버스 · 앞정류장\n먼저 도착하는 차로 계산 · 누르면 메뉴\n5530 · 9000/)
})

test('앱: 위젯 날씨 카드로 열면(section=weather) 날씨가 맨 위', async () => {
  const e = makeEnv({ mode: 'app', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }), query: { dir: 'toWork', section: 'weather' } })
  await e.run()
  const heads = e.out.table.rows.filter(r => r.isHeader).map(r => r.cells[0].title)
  assert.deepEqual(heads.slice(0, 2), ['날씨', '경로'])
  const d = makeEnv({ mode: 'app', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }), query: { dir: 'toWork' } })
  await d.run()
  assert.deepEqual(d.out.table.rows.filter(r => r.isHeader).map(r => r.cells[0].title).slice(0, 2), ['경로', '날씨'])
  assert.match(tableText(d.out.table), /경로 카드를 누르면\n[^\n]+\nMy Daily 경로 화면/)
})

test('위젯: 묶은 정류장(번호가 나뉜 곳)도 같이 조회해 먼저 오는 차로', async () => {
  const legs = [{ ...MINE.legs[0], extraStops: [{ provider: 'seoul', id: '22003', name: '앞정류장', no: '22003' }] }, MINE.legs[1]]
  const e = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: { ...MINE, legs } } }) })
  await e.run()
  const uids = e.out.requests.filter(r => r.url.includes('getStationByUid')).map(r => /arsId=(\d+)/.exec(r.url)[1]).sort()
  assert.deepEqual(uids, ['22001', '22003'])
  assert.match(widgetText(e.out.widget), /5530 앞정류장 \d\d:\d\d 실시간/)
})

test('앱 카드 화면(HTML): 경로 카드·날씨 카드, 방향 바꾸기, 설정', async () => {
  const dir = withSettings({ places: PLACES, routes: { toWork: MINE } })
  const NEWKEY = 'fedcba9876543210'.repeat(2) // 가짜 키 (점검기가 키로 오해하지 않게 나눠 씀)
  const e = makeEnv({
    web: ['choice:0', 'sheet:-1', 'dir:toHome', 'dir:toWork', 'settings', 'tog:skip', 'key:kakao', 'sheet:0', 'sheetok:' + NEWKEY, 'sheet:0', 'back'],
    mode: 'app',
    libDir: dir,
    query: { dir: 'toWork' }
  })
  await e.run()
  const pages = e.out.web.pages
  const first = pages.find(h => h.includes('class="pill mine"'))
  assert.ok(first, '내 경로 카드')
  assert.match(first, /class="seg"><b data-a="dir:toWork" class="on">출근/)
  assert.match(first, /data-a="choice:0"/)
  assert.match(first, /class="badge" style="background:#[0-9A-F]{6};color:#[0-9A-F]{6}">5530</i)
  assert.match(first, /실시간<\/span>/)
  assert.match(first, /class="temp">2°/)
  assert.ok(first.indexOf('data-a="choice:0"') < first.indexOf('id="weather"'), '경로가 날씨보다 위')
  assert.match(e.out.web.waitJs, /completion\(/)
  assert.ok(pages.some(h => /data-a="dir:toHome" class="on">퇴근/.test(h) && /회사 → 집/.test(h)), '퇴근 경로')
  // 경로 카드 메뉴는 화면 안 시트로 (iOS 알림창 아님)
  const menu = pages.find(h => h.includes('class="dim"'))
  assert.match(menu, /data-a="sheet:0">이 경로를 내 경로로 지정|data-a="sheet:0">카카오맵에서 열기/)
  assert.match(menu, /data-a="sheet:-1">취소/)
  assert.equal(e.out.alerts.length, 0)
  assert.equal(e.out.table, null) // 목록 표는 띄우지 않음
  // 설정도 카드 화면 안에서
  const set = pages.find(h => h.includes('data-a="back"'))
  assert.match(set, /data-a="set:home"/)
  assert.match(set, /data-a="key:kakao"[\s\S]*저장됨/)
  assert.match(set, /앱을 열면[\s\S]*카드 화면/)
  assert.ok(pages.some(h => h.includes('type="password"')), '키는 가려진 칸')
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
  assert.equal(saved.skipHolidays, false)
  // 키는 Keychain 으로만, 화면에는 다시 나오지 않음
  assert.ok(!pages.some(h => h.includes(NEWKEY)))
  noKeys(pages.join(''))
  // 카카오 경로 호출: 처음 출근 1 + 퇴근 1. 90초 안에 출근으로 돌아오기·설정에서 돌아오기는 다시 부르지 않음
  assert.equal(e.out.requests.filter(r => r.url.includes('publictraffic')).length, 2)
  assert.match(pages[pages.length - 1], /data-a="dir:toWork" class="on">출근/)
})

test('앱 카드 화면: 위젯 날씨 카드로 열면 날씨가 먼저, 목록 화면 설정이면 목록', async () => {
  const e = makeEnv({ web: [], mode: 'app', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }), query: { dir: 'toWork', section: 'weather' } })
  await e.run()
  const h = e.out.web.pages[e.out.web.pages.length - 1]
  assert.ok(h.indexOf('id="weather"') < h.indexOf('data-a="choice:0"'))
  const l = makeEnv({ web: [], mode: 'app', libDir: withSettings({ places: PLACES, routes: { toWork: MINE }, appView: 'list' }), query: { dir: 'toWork' } })
  await l.run()
  assert.equal(l.out.web, undefined)
  assert.match(tableText(l.out.table), /앱을 열면\n[^\n]*\n목록 화면/)
})

test('버스 여러 개 중 정류장 도착 목록에 없는 버스는 "도착정보 없음"', async () => {
  const legs = [{ ...MINE.legs[0], names: ['5530', '7777'] }, MINE.legs[1]]
  const e = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: { ...MINE, legs } } }) })
  await e.run()
  assert.match(widgetText(e.out.widget), /^7777 도착정보 없음$/m)
})

test('위젯: 새로고침 아이콘으로 다시 그리면 아래 줄에 "새로 고침함 HH:MM:SS"', async () => {
  const set = () => withSettings({ places: PLACES, routes: { toWork: MINE } })
  const e = makeEnv({ widgetAction: { id: 'refresh' }, mode: 'widget', widgetParameter: '출근', libDir: set() })
  await e.run()
  assert.match(widgetText(e.out.widget), /^새로 고침함 \d\d:\d\d:\d\d · 교통 \d\d:\d\d · 날씨 \d\d:\d\d 조회 \[아이콘 새로고침\]$/m)
  assert.ok(e.out.widget.symbols.includes('checkmark.circle.fill'))
  const a = makeEnv({ mode: 'widget', widgetParameter: '출근', libDir: set() })
  await a.run()
  assert.doesNotMatch(widgetText(a.out.widget), /새로 고침함/)
  assert.ok(a.out.widget.refreshAfterDate instanceof Date || a.out.widget.refreshAfterDate)
})

// ── 근무 상태 · 지금 위치에서 ──
const { msAtSeoul } = require('../src/time')
// 수요일(평일). 날씨 예보는 실제 오늘 기준이라 날씨 없는 중간 위젯으로 본다
const WED = (hhmm) => msAtSeoul('2026-12-16', Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)))
function withDay (settings, day) {
  const dir = withSettings(settings)
  fs.writeFileSync(path.join(dir, 'day.json'), JSON.stringify(day))
  return dir
}
const HOME_MINE = { ...MINE, legs: MINE.legs.map(l => ({ ...l })) }

test('퇴근 시간대에 이동 중이면 지금 위치에서 내 경로의 남은 구간으로 (위치는 저장 안 함)', async () => {
  const lib = withSettings({ places: PLACES, routes: { toHome: HOME_MINE } })
  const e = makeEnv({ nowMs: WED('18:40'), loc: { lat: 37.55123456, lon: 127.0498765 }, mode: 'widget', family: 'medium', libDir: lib })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /퇴근 중 · 지금 위치에서/)
  const k = e.out.requests.filter(r => r.url.includes('publictraffic'))
  assert.equal(k.length, 1)
  // 카카오에는 줄인 좌표(소수 넷째 자리)만
  assert.match(k[0].url, /start_x=127\.0499&start_y=37\.5512/)
  // 저장된 파일 어디에도 지금 위치가 없다
  for (const f of fs.readdirSync(lib)) assert.ok(!/37\.551|127\.049/.test(fs.readFileSync(path.join(lib, f), 'utf8')), f)
})

test('회사 근처면 야근 시간이어도 퇴근 경로(회사 기준), 위젯 아래 줄에 야근 표시', async () => {
  const lib = withDay({ places: PLACES, routes: { toHome: HOME_MINE } }, { date: '2026-12-16', status: 'overtime', endAt: 21 * 60 })
  const e = makeEnv({ nowMs: WED('20:50'), loc: { lat: 37.6001, lon: 127.1001 }, mode: 'widget', family: 'medium', libDir: lib })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /^퇴근 · 내 경로/m)
  assert.match(t, /야근 · 21:00 퇴근 · 교통 \d\d:\d\d 조회/)
  const k = e.out.requests.find(r => r.url.includes('publictraffic'))
  assert.match(k.url, /start_x=127\.1&start_y=37\.6/)
})

test('지금 위치에서 내 경로와 같은 경로가 없으면 출발지 기준으로 다시 조회하고 알린다', async () => {
  const other = { legs: [{ type: 'BUS', from: '없는정류장', to: '없는역', names: ['777'] }], summary: '777' }
  const e = makeEnv({ nowMs: WED('08:10'), loc: { lat: 37.55, lon: 127.05 }, mode: 'widget', family: 'large', libDir: withSettings({ places: PLACES, routes: { toWork: other } }) })
  await e.run()
  const t = widgetText(e.out.widget)
  assert.match(t, /지금 위치에선 내 경로 없음 · 집 기준/)
  assert.equal(e.out.requests.filter(r => r.url.includes('publictraffic')).length, 2)
})

test('단축어: 재택·휴가면 보내지 않고, 오전 반차면 아침 알림만 건너뛴다', async () => {
  const s = { places: PLACES, routes: { toWork: HOME_MINE } }
  let e = makeEnv({ nowMs: WED('07:30'), inApp: true, shortcutParameter: '출근', libDir: withDay(s, { date: '2026-12-16', status: 'remote' }) })
  await e.run()
  assert.equal(e.out.shortcutOutput, '오늘은 재택이라 알림을 보내지 않았어요')
  assert.equal(e.out.notifications.length, 0)
  e = makeEnv({ nowMs: WED('07:30'), inApp: true, shortcutParameter: '출근', libDir: withDay(s, { leave: { from: '2026-12-15', to: '2026-12-18' } }) })
  await e.run()
  assert.match(e.out.shortcutOutput, /연차·휴가/)
  e = makeEnv({ nowMs: WED('07:30'), inApp: true, shortcutParameter: '출근', libDir: withDay(s, { date: '2026-12-16', status: 'halfAm' }) })
  await e.run()
  assert.equal(e.out.shortcutOutput, '오늘은 오전 반차 · 13:00 출근이라 이 시간 출근 알림은 건너뛰었어요')
  // 어제 상태는 오늘 자동으로 풀린다 → 보냄
  e = makeEnv({ nowMs: WED('07:30'), inApp: true, shortcutParameter: '출근', libDir: withDay(s, { date: '2026-12-15', status: 'remote' }) })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
  // force 면 그대로 보냄
  e = makeEnv({ nowMs: WED('07:30'), inApp: true, shortcutParameter: '출근 force', libDir: withDay(s, { date: '2026-12-16', status: 'remote' }) })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
})

test('앱 카드 화면: 오늘 근무 줄에서 야근으로 바꾸고, 설정에 근무시간', async () => {
  const lib = withSettings({ places: PLACES, routes: { toHome: HOME_MINE } })
  // 오늘 근무 → 야근(1) → 퇴근 시각 입력 → 설정 → 뒤로
  const e = makeEnv({ nowMs: WED('17:00'), mode: 'app', libDir: lib, web: ['day', 'sheet:1', 'sheetok:21:30', 'settings', 'back'] })
  await e.run()
  const pages = e.out.web.pages
  assert.ok(pages.some(p => /data-a="day"><div class="sp"><span class="tiny">오늘 근무<\/span> <b>평소 근무<\/b>/.test(p)))
  assert.ok(pages.some(p => p.includes('야근 · 21:30 퇴근') && p.includes('퇴근 21:30–23:30')))
  const set = pages.find(p => p.includes('근무시간'))
  assert.match(set, /09:00–18:00/)
  assert.match(set, /이동 중엔 지금 위치에서/)
  const day = JSON.parse(fs.readFileSync(path.join(lib, 'day.json'), 'utf8'))
  assert.deepEqual([day.date, day.status, day.endAt], ['2026-12-16', 'overtime', 21 * 60 + 30])
})

test('한 번 정한 뒤 고치기: 직접 넣은 버스 빼기·지우기, 묶은 정류장 하나씩 풀기, 내 경로 바꾸기·해제', async () => {
  const leg0 = { ...MINE.legs[0], names: ['5530', '7777'], extraStops: [{ provider: 'seoul', id: '22002', name: '앞정류장', no: '22002' }] }
  const lib = withSettings({ places: PLACES, routes: { toWork: { ...MINE, legs: [leg0, MINE.legs[1]] } } })
  const saved = () => JSON.parse(fs.readFileSync(path.join(lib, 'settings.json'), 'utf8')).routes.toWork
  // 버스 메뉴: 0 탈 버스 고르기, 1 버스 빼기: 5530, 2 버스 빼기: 7777, 3 정류장 바꾸기, 4 같은 정류장 묶기, 5 묶음 풀기: 22002
  let e = makeEnv({ mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['bus:0', 'sheet:2', 'sheet:0'] })
  await e.run()
  assert.deepEqual(saved().legs[0].names, ['5530'])
  assert.ok(e.out.web.pages.some(p => p.includes('버스 빼기: 7777') && p.includes('<b>묶음 풀기: 앞정류장</b><span>22002</span>')))
  assert.ok(e.out.web.pages.some(p => p.includes('22001+22002 묶음 · 앞정류장')))
  // 버스가 하나면 "버스 빼기" 없음 → 4번이 묶음 풀기
  e = makeEnv({ mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['bus:0', 'sheet:3', 'sheet:0'] })
  await e.run()
  assert.equal(saved().legs[0].extraStops, undefined)
  assert.equal(saved().legs[0].stop.id, '22001')
  // 탈 버스 고르기에서 직접 넣은 버스는 해제하면 목록에서도 지워진다
  e = makeEnv({ mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['bus:0', 'sheet:0', 'sheet:3', 'sheetok:1234', 'sheet:3', 'sheet:0', 'sheet:0'] })
  await e.run()
  const pick = e.out.web.pages.filter(p => p.includes('class="tt">탈 버스 고르기'))
  assert.ok(pick.some(p => p.includes('<span class="ck on" aria-label="고름">') && p.includes('<b>1234 · 직접 입력</b><span>누르면 지우기</span>')))
  assert.ok(!pick[pick.length - 1].includes('1234'))
  assert.deepEqual(saved().legs[0].names, ['5530'])
  // 내 경로 줄: 다시 고르기 / 해제
  e = makeEnv({ mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['unpin', 'sheet:1', 'sheet:0'] })
  await e.run()
  assert.equal(saved(), null)
})

test('휴가 기간은 지우지 않고 바꿀 수 있다', async () => {
  const lib = withDay({ places: PLACES }, { leave: { from: '2026-12-20', to: '2026-12-22' } })
  const e = makeEnv({ nowMs: WED('12:00'), mode: 'app', libDir: lib, web: ['day', 'sheet:7', 'sheetok:12-21', 'sheetok:12-24'] })
  await e.run()
  assert.ok(e.out.web.pages.some(p => p.includes('<b>연차·휴가 기간 바꾸기</b><span>2026-12-20 ~ 2026-12-22</span>') && p.includes('연차·휴가 기간 지우기')))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(lib, 'day.json'), 'utf8')).leave, { from: '2026-12-21', to: '2026-12-24' })
})

test('위젯 배경 투명(유리): iOS 27.2 이상이면 배경화면이 비치고 카드는 반투명, 그 아래 버전은 기본', async () => {
  const lib = withSettings({ places: PLACES, routes: { toWork: MINE }, widgetBg: 'glass' })
  let e = makeEnv({ iosVersion: '27.2', mode: 'widget', family: 'medium', widgetParameter: '출근', libDir: lib })
  await e.run()
  const w = e.out.widget
  assert.equal(w.backgroundStyle, 'transparent')
  const card = w.stacks.find(st => st.url)
  assert.ok(card.backgroundColor.a.alpha < 1 && card.backgroundColor.b.alpha < 1)
  e = makeEnv({ iosVersion: '26.4', mode: 'widget', family: 'medium', widgetParameter: '출근', libDir: lib })
  await e.run()
  assert.equal(e.out.widget.backgroundStyle, undefined)
  assert.equal(e.out.widget.stacks.find(st => st.url).backgroundColor.a.alpha, 1)
  // 설정 기본값은 단색
  e = makeEnv({ iosVersion: '27.2', mode: 'widget', family: 'medium', widgetParameter: '출근', libDir: withSettings({ places: PLACES, routes: { toWork: MINE } }) })
  await e.run()
  assert.equal(e.out.widget.backgroundStyle, undefined)
})

test('앱 설정: 위젯 배경 바꾸기', async () => {
  const lib = withSettings({ places: PLACES })
  const e = makeEnv({ iosVersion: '27.2', mode: 'app', libDir: lib, web: ['settings', 'tog:bg', 'back'] })
  await e.run()
  assert.ok(e.out.web.pages.some(p => p.includes('위젯 배경') && p.includes('투명(유리)')))
  assert.equal(JSON.parse(fs.readFileSync(path.join(lib, 'settings.json'), 'utf8')).widgetBg, 'glass')
})

test('호출 줄이기: 한참 뒤 구간은 실시간 안 부름, 1분 안 실시간은 위젯끼리 같이 씀', async () => {
  // 버스 3분 뒤, 지하철은 35분 뒤에 탐 → 지하철 실시간은 부르지 않는다
  const far = { ...KAKAO, routes: [{ properties: { type: 'BUS_AND_SUBWAY', totalTime: 4200, transfers: 1 }, steps: [step('WALKING', 3), step('BUS', 30, ['앞정류장', '환승역'], ['5530']), step('WALKING', 2), step('SUBWAY', 20, ['환승역', '중간역', '도착역'], ['2호선']), step('WALKING', 5)] }] }
  const lib = withSettings({ places: PLACES, routes: { toWork: MINE } })
  const e = makeEnv({ override: { publictraffic: far }, mode: 'widget', family: 'medium', widgetParameter: '출근', libDir: lib })
  await e.run()
  assert.ok(!e.out.requests.some(r => r.url.includes('swopenAPI')))
  assert.equal(e.out.requests.filter(r => r.url.includes('getStationByUid')).length, 1)
  assert.match(widgetText(e.out.widget), /2 환승역 \d\d:\d\d 추정/)
  // 곧바로 다른 위젯: 버스 실시간은 1분 안이라 다시 부르지 않는다 (카카오 경로는 매번)
  const e2 = makeEnv({ override: { publictraffic: far }, mode: 'widget', family: 'large', widgetParameter: '출근', libDir: lib })
  await e2.run()
  assert.equal(e2.out.requests.filter(r => r.url.includes('getStationByUid')).length, 0)
  assert.equal(e2.out.requests.filter(r => r.url.includes('publictraffic')).length, 1)
  assert.match(widgetText(e2.out.widget), /5530 앞정류장 \d\d:\d\d 실시간/)
  // 저장된 것은 버스 도착(받은 시각 포함)뿐, 카카오 경로는 없다
  const live = JSON.parse(fs.readFileSync(path.join(lib, 'live.json'), 'utf8'))
  assert.deepEqual(Object.keys(live), ['bus:seoul:22001'])
  // 1분 지난 것은 버린다
  live['bus:seoul:22001'].at -= 61000
  fs.writeFileSync(path.join(lib, 'live.json'), JSON.stringify(live))
  const e3 = makeEnv({ override: { publictraffic: far }, mode: 'widget', family: 'medium', widgetParameter: '출근', libDir: lib })
  await e3.run()
  assert.equal(e3.out.requests.filter(r => r.url.includes('getStationByUid')).length, 1)
})

test('경기 버스 활용신청을 안 했으면 경기 검색을 건너뛴다 (연결 테스트가 성공하면 다시)', async () => {
  const lib = withSettings({ places: PLACES })
  const denied = '<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_ACCESS_DENIED_ERROR</returnAuthMsg><returnReasonCode>20</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'
  // 내 경로 지정(버스 정류장 찾기) → 경기 검색 실패(활용신청 필요) → 표시
  let e = makeEnv({ override: { '6410000': denied }, mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['choice:1', 'sheet:0', 'sheet:-1', 'sheet:0'] })
  await e.run()
  assert.ok(e.out.requests.some(r => r.url.includes('6410000')))
  assert.match(fs.readFileSync(path.join(lib, 'apis.json'), 'utf8'), /ggOff/)
  // 다음부터는 경기 검색 없음
  e = makeEnv({ mode: 'app', libDir: lib, query: { dir: 'toWork' }, web: ['pickAll', 'sheet:1', 'sheet:-1', 'sheet:0'] })
  await e.run()
  assert.ok(!e.out.requests.some(r => r.url.includes('6410000')))
  // 연결 테스트 성공 → 다시 씀
  e = makeEnv({ mode: 'app', libDir: lib, web: ['settings', 'key:dataGoKr', 'sheet:1', 'sheet:0', 'back'] })
  await e.run()
  assert.ok(e.out.requests.some(r => r.url.includes('6410000')))
  assert.doesNotMatch(fs.readFileSync(path.join(lib, 'apis.json'), 'utf8'), /ggOff/)
})

// ── 출퇴근 기록 ──
const readLog = lib => JSON.parse(fs.readFileSync(path.join(lib, 'commute.json'), 'utf8'))
function withLog (settings, days) {
  const dir = withSettings(settings)
  fs.writeFileSync(path.join(dir, 'commute.json'), JSON.stringify({ v: 1, days }))
  return dir
}
const tripDays = durs => Object.fromEntries(durs.map((d, i) => [`2026-12-${String(15 - i).padStart(2, '0')}`, { e: { depHome: { t: 450, src: 'sc' }, arrWork: { t: 450 + d, src: 'sc' } } }]))

test('단축어 위치 자동화: "집 출발"·"회사 도착" 기록(알림 없음), 시간대 밖·재택이면 안 함', async () => {
  const lib = withLog({ places: PLACES, routes: { toWork: HOME_MINE } }, tripDays([50, 52, 54]))
  let e = makeEnv({ nowMs: WED('07:36'), inApp: true, shortcutParameter: '집 출발', libDir: lib })
  await e.run()
  assert.equal(e.out.shortcutOutput, '집 출발 07:36 기록')
  assert.equal(e.out.notifications.length, 0)
  assert.equal(e.out.requests.length, 0)
  e = makeEnv({ nowMs: WED('08:33'), inApp: true, shortcutParameter: ['회사 도착'], libDir: lib })
  await e.run()
  assert.equal(e.out.shortcutOutput, '회사 도착 08:33 기록 · 57분 걸림 (평균 53분)')
  // 평균엔 오늘 57분도 들어감: (50+52+54+57)/4
  assert.deepEqual(readLog(lib).days['2026-12-16'].e, { depHome: { t: 456, src: 'sc', err: 0 }, arrWork: { t: 513, src: 'sc', err: 0 } })
  // 저녁에 집을 나섬 → 출근 기록 시간 밖
  e = makeEnv({ nowMs: WED('21:00'), inApp: true, shortcutParameter: '집 출발', libDir: lib })
  await e.run()
  assert.equal(e.out.shortcutOutput, '집 출발: 오늘은 출근 기록 시간(05:00–12:00) 밖이라 기록하지 않았어요')
  const r = withDay({ places: PLACES }, { date: '2026-12-16', status: 'remote' })
  e = makeEnv({ nowMs: WED('07:36'), inApp: true, shortcutParameter: '집 출발', libDir: r })
  await e.run()
  assert.equal(e.out.shortcutOutput, '집 출발: 오늘은 재택이라 기록하지 않았어요')
  assert.ok(!fs.existsSync(path.join(r, 'commute.json')))
})

test('위젯이 본 위치로 출발 추정 (좌표는 저장 안 함), 설정에서 끄면 안 함', async () => {
  const lib = withSettings({ places: PLACES, routes: { toWork: HOME_MINE } })
  let e = makeEnv({ nowMs: WED('07:20'), loc: { lat: 37.5001, lon: 127.0001 }, mode: 'widget', family: 'medium', libDir: lib })
  await e.run()
  e = makeEnv({ nowMs: WED('07:40'), loc: { lat: 37.55123456, lon: 127.0498765 }, mode: 'widget', family: 'medium', libDir: lib })
  await e.run()
  const log = readLog(lib)
  assert.deepEqual(log.days['2026-12-16'].e.depHome, { t: 450, src: 'loc', err: 10 })
  assert.deepEqual(log.days['2026-12-16'].seen, { w: 'away', t: 460 })
  assert.ok(!/37\.5|127\.0/.test(fs.readFileSync(path.join(lib, 'commute.json'), 'utf8')))
  const off = withSettings({ places: PLACES, routes: { toWork: HOME_MINE }, logByLocation: false })
  e = makeEnv({ nowMs: WED('07:20'), loc: { lat: 37.5001, lon: 127.0001 }, mode: 'widget', family: 'medium', libDir: off })
  await e.run()
  assert.ok(!fs.existsSync(path.join(off, 'commute.json')))
})

test('경로 조회가 안 되면 알림에 내 기록 평균으로 출발 시각 (개인 통계 추정)', async () => {
  const lib = withLog({ places: PLACES, routes: { toWork: HOME_MINE } }, tripDays([50, 52, 54]))
  const e = makeEnv({ nowMs: WED('07:00'), inApp: true, network: false, shortcutParameter: '출근', libDir: lib })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
  assert.match(e.out.notifications[0].body, /^경로 조회 불가 .*\n내 기록 평균 52분 → 09:00 도착하려면 08:08 출발 \(개인 통계 추정\)/)
})

test('앱: 설정의 출퇴근 기록 카드, 오늘 기록 직접 고치기, 통계 보기', async () => {
  const lib = withLog({ places: PLACES, routes: { toWork: HOME_MINE } }, tripDays([50, 52, 54]))
  // 설정 → 오늘 기록 → 집 출발(0) → 시각 입력(1) → 07:40 → 회사 도착(1) → 시각 입력 → 08:35 → 닫기 → 통계 → 확인 → 뒤로
  const e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, web: ['settings', 'log', 'sheet:0', 'sheet:1', 'sheetok:07:40', 'sheet:1', 'sheet:1', 'sheetok:08:35', 'sheet:-1', 'stats', 'sheet:0', 'back'] })
  await e.run()
  const pages = e.out.web.pages
  const set = pages.find(p => p.includes('출퇴근 기록'))
  assert.match(set, /출근 52분/)
  assert.ok(pages.some(p => p.includes('출근 07:40→08:35 55분')))
  assert.ok(pages.some(p => p.includes('최근 7일 평균 53분 (4번)')))
  assert.deepEqual(readLog(lib).days['2026-12-16'].e, { depHome: { t: 460, src: 'me', err: 0 }, arrWork: { t: 515, src: 'me', err: 0 } })
})

// ── 일정 경로 ──
const AGENDA = () => ({
  reminders: [{ identifier: 'r1', title: '치과', dueDate: new Date(WED('13:00')), dueDateIncludesTime: true, isCompleted: false, notes: '' },
    { identifier: 'r2', title: '시각 없는 할 일', dueDate: new Date(WED('00:00')), dueDateIncludesTime: false, isCompleted: false }],
  events: [{ identifier: 'c1', title: '회의', startDate: new Date(WED('15:00')), isAllDay: false, location: '어느 빌딩\n3층' }]
})

test('일정 경로: 미리 알림 일정 고르기 → 장소 검색 → 등록 → 홈에 다음 일정 카드 (출발 추정)', async () => {
  const lib = withSettings({ places: PLACES, routes: { toWork: HOME_MINE } })
  // 달력 버튼 → 일정 목록(0 = 13:00 치과) → 목적지: 장소 검색(0) → 검색어 → 결과 0 → 등록 안내 확인
  const e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: AGENDA(), web: ['agenda', 'sheet:0', 'sheet:0', 'sheetok:치과', 'sheet:0', 'sheet:0'] })
  await e.run()
  const pages = e.out.web.pages
  const list = pages.find(p => p.includes('일정 경로') && p.includes('오늘 13:00 치과'))
  assert.ok(list)
  assert.match(list, /오늘 15:00 회의/)
  assert.doesNotMatch(list, /시각 없는 할 일/)
  const saved = JSON.parse(fs.readFileSync(path.join(lib, 'plans.json'), 'utf8'))
  const { alerts, ...reg } = saved.items['rem:r1']
  assert.deepEqual(reg, { key: 'rem:r1', title: '치과', at: WED('13:00'), dest: { name: '테스트 회사', lat: 37.6, lon: 127.1 }, origin: 'auto', margin: 10 })
  // 24시간 안이라 앱을 열 때 출발 알림도 예약됨
  assert.deepEqual(Object.keys(alerts), ['0', '15'])
  const last = pages[pages.length - 1]
  assert.match(last, /다음 일정<small>카카오 예상 · 지금 조회 기준/)
  assert.match(last, /오늘 13:00 · 테스트 회사/)
  // 13:00 은 근무 시간 → 자동 출발지 = 회사
  assert.match(last, /\d\d:\d\d 출발<\/div>\n<div class="sub">회사 \(자동\)에서 \d+분 · 여유 10분</)
  assert.ok(e.out.requests.some(r => r.url.includes('local/search') && r.url.includes(encodeURIComponent('치과'))))
})

test('일정 경로: 캘린더 장소로 검색어 채움, 등록 후 고치기(여유시간·해제)', async () => {
  const lib = withSettings({ places: PLACES })
  fs.writeFileSync(path.join(lib, 'plans.json'), JSON.stringify({ v: 1, items: { 'cal:c1@2026-12-16': { key: 'cal:c1@2026-12-16', title: '회의', at: WED('15:00'), dest: { name: '빌딩', lat: 37.55, lon: 127.05 }, origin: 'auto', margin: 10 } } }))
  // 다음 일정 카드의 "일정 고치기" → 여유시간(2) → 20
  let e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: AGENDA(), web: ['trip', 'sheet:2', 'sheetok:20'] })
  await e.run()
  let saved = JSON.parse(fs.readFileSync(path.join(lib, 'plans.json'), 'utf8'))
  assert.equal(saved.items['cal:c1@2026-12-16'].margin, 20)
  assert.match(e.out.web.pages[e.out.web.pages.length - 1], /여유 20분/)
  // 달력 → 목록에서 회의(1, 경로 있음) → 해제(3) → 확인
  e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: AGENDA(), web: ['agenda', 'sheet:1', 'sheet:3', 'sheet:0'] })
  await e.run()
  assert.ok(e.out.web.pages.some(p => p.includes('<b>오늘 15:00 회의</b><span>경로 있음</span>')))
  saved = JSON.parse(fs.readFileSync(path.join(lib, 'plans.json'), 'utf8'))
  assert.deepEqual(saved.items, {})
  // 새로 등록할 때 캘린더 장소 첫 줄이 검색어로
  e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: AGENDA(), web: ['agenda', 'sheet:1', 'sheet:0'] })
  await e.run()
  assert.ok(e.out.web.pages.some(p => p.includes('일정 장소: 어느 빌딩') ))
  assert.ok(e.out.web.pages.some(p => p.includes('value="어느 빌딩"')))
})

test('일정 경로: 접근 거부면 안내, 24시간 넘게 남은 일정은 경로를 계산하지 않음, 위젯 읽기 확인', async () => {
  const lib = withSettings({ places: PLACES })
  let e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: { remError: 'denied', calError: 'denied' }, web: ['agenda'] })
  await e.run()
  assert.ok(e.out.web.pages.some(p => p.includes('미리 알림·캘린더를 읽지 못했어요')))
  const far = WED('09:30') + 3 * 86400000
  fs.writeFileSync(path.join(lib, 'plans.json'), JSON.stringify({ v: 1, items: { 'rem:r9': { key: 'rem:r9', title: '여행', at: far, dest: { name: '역', lat: 37.55, lon: 127.05 }, origin: 'home', margin: 10 } } }))
  e = makeEnv({ nowMs: WED('09:30'), mode: 'app', libDir: lib, agenda: { reminders: [{ identifier: 'r9', title: '여행', dueDate: new Date(far), isCompleted: false }] }, web: [] })
  await e.run()
  assert.match(e.out.web.pages[e.out.web.pages.length - 1], /일정 24시간 전부터 출발 시각을 계산해요/)
  assert.equal(e.out.requests.filter(r => r.url.includes('publictraffic') && r.url.includes('127.05')).length, 0)
  // 위젯: 등록 일정이 있으면 미리 알림·캘린더를 읽을 수 있는지 확인해 둠
  e = makeEnv({ nowMs: WED('10:30'), mode: 'widget', family: 'medium', libDir: lib, agenda: { reminders: [] } })
  await e.run()
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(lib, 'apis.json'), 'utf8')).agendaWidget, { ok: true, error: null, at: WED('10:30') })
})

test('일정 경로 위젯: 권장 출발 90분 전부터 일정 경로 + 출발 15분 전·출발 알림 예약, 출퇴근 시간대엔 출퇴근 우선', async () => {
  const plansFile = at => JSON.stringify({ v: 1, items: { 'rem:r1': { key: 'rem:r1', title: '치과', at, dest: { name: '치과의원', lat: 37.55, lon: 127.05 }, origin: 'home', margin: 10 } } })
  const ag = at => ({ reminders: [{ identifier: 'r1', title: '치과', dueDate: new Date(at), dueDateIncludesTime: true, isCompleted: false }] })
  const lib = withSettings({ places: PLACES, routes: { toWork: HOME_MINE, toHome: HOME_MINE } })
  fs.writeFileSync(path.join(lib, 'plans.json'), plansFile(WED('13:00')))
  let e = makeEnv({ nowMs: WED('11:30'), mode: 'widget', family: 'large', libDir: lib, agenda: ag(WED('13:00')) })
  await e.run()
  let t = widgetText(e.out.widget)
  assert.match(t, /일정 · 치과/)
  assert.match(t, /\d\d:\d\d 출발 출발까지 \[타이머/)
  assert.match(t, /13:00 치과의원 · \d+분 · 추정/)
  assert.match(t, /집에서 · 여유 10분 · 카카오 예상/)
  assert.match(t, /일정 경로 11:30/)
  // 출퇴근 경로는 부르지 않음 (일정 경로 1번만)
  assert.equal(e.out.requests.filter(r => r.url.includes('publictraffic')).length, 1)
  assert.deepEqual(e.out.notifications.map(n => n.id), ['mydaily.trip.rem:r1.15', 'mydaily.trip.rem:r1.0'])
  const n0 = e.out.notifications[1]
  assert.equal(n0.trigger - e.out.notifications[0].trigger, 15 * 60000)
  assert.match(e.out.notifications[0].title, /^15분 후 출발 · 치과$/)
  assert.match(n0.body, /출발 → 13:00 치과의원\n집에서 \d+분 · 여유 10분 · 카카오 예상\(11:30 조회 기준\)/)
  assert.match(n0.url, /section=trip/)
  const saved = JSON.parse(fs.readFileSync(path.join(lib, 'plans.json'), 'utf8')).items['rem:r1']
  assert.deepEqual(Object.keys(saved.alerts), ['0', '15'])
  // 출발 15분 전 알림 시각이 지난 뒤 다시 실행 → 15분 전 알림은 다시 안 보냄
  e = makeEnv({ nowMs: saved.alerts[15] + 60000, mode: 'widget', family: 'medium', libDir: lib, agenda: ag(WED('13:00')) })
  await e.run()
  assert.deepEqual(e.out.notifications.map(n => n.id), ['mydaily.trip.rem:r1.0'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(lib, 'plans.json'), 'utf8')).items['rem:r1'].sent[15], true)
  // 미리 알림에서 완료 → 예약 알림 지움, 위젯은 출퇴근으로
  e = makeEnv({ nowMs: WED('12:00'), mode: 'widget', family: 'medium', libDir: lib, agenda: { reminders: [] } })
  await e.run()
  assert.deepEqual(e.out.removed, ['mydaily.trip.rem:r1.15', 'mydaily.trip.rem:r1.0'])
  assert.doesNotMatch(widgetText(e.out.widget), /일정 ·/)
  // 출근 시간대(08:00)의 09:30 일정 → 출퇴근 경로, 큰 위젯에 한 줄
  const lib2 = withSettings({ places: PLACES, routes: { toWork: HOME_MINE } })
  fs.writeFileSync(path.join(lib2, 'plans.json'), plansFile(WED('09:30')))
  e = makeEnv({ nowMs: WED('08:00'), mode: 'widget', family: 'large', libDir: lib2, agenda: ag(WED('09:30')) })
  await e.run()
  t = widgetText(e.out.widget)
  assert.doesNotMatch(t, /일정 · 치과/)
  assert.match(t, /다음 일정 치과 · \d\d:\d\d 출발 \(추정\)/)
})
