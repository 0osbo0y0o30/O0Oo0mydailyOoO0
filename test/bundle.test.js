'use strict'
// 실제 dist/mydaily.js 를 가짜 Scriptable 환경에서 실행해 본다.
// 화면 모양은 확인할 수 없지만, 오타·없는 함수 호출·예외·빠진 문구는 여기서 잡힌다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')

const BUNDLE = fs.readFileSync(path.join(__dirname, '..', 'dist', 'mydaily.js'), 'utf8')
const KEY = 'TESTKEY' + 'x'.repeat(30) + '=='
const KEY_ID = 'mydaily.key.dataGoKr'

function apiResponse (url) {
  if (url.includes('ws.bus.go.kr') && url.includes('getStationByUid')) {
    return { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ rtNm: '5530', adirection: '사당', arrmsg1: '6분후[3번째 전]', arrmsg2: '15분후[8번째 전]' }, { rtNm: '9000', arrmsg1: '2분후[1번째 전]' }] } }
  }
  if (url.includes('ws.bus.go.kr')) return { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ arsId: '22001', stNm: '테스트정류장', tmX: '127.0', tmY: '37.5' }] } }
  if (url.includes('getBusArrivalListv2')) return { response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: [{ routeName: 11, routeDestName: '종점', predictTime1: 7, predictTime2: 20, remainSeatCnt1: 5, flag: 'RUN' }] } } }
  if (url.includes('6410000')) return { response: { msgHeader: { resultCode: 4 } } }
  if (url.includes('B090041')) return { response: { header: { resultCode: '00' }, body: { items: '' } } }
  return null
}

function makeEnv ({ mode, libDir, shortcutParameter, network = true, keys = {} }) {
  const out = { widgetTexts: [], shortcutOutput: null, notifications: [], table: null, requests: [] }

  class Request {
    constructor (url) { this.url = url; this.response = null; this.headers = {} }
    async loadString () {
      out.requests.push(this.url)
      if (!network) throw new Error('네트워크 없음 ' + this.url)
      const t = apiResponse(this.url)
      if (!t) throw new Error('모르는 주소 ' + this.url)
      this.response = { statusCode: 200 }
      return JSON.stringify(t)
    }
  }
  class Notification {
    async schedule () { out.notifications.push({ id: this.identifier, thread: this.threadIdentifier, title: this.title, body: this.body }) }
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
    async presentAlert () { return 0 }
    async presentSheet () { return -1 }
  }
  class ListWidget {
    addText (t) { out.widgetTexts.push(t); return {} }
    addSpacer () {}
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
    setTimeout,
    clearTimeout,
    ListWidget,
    UITable,
    UITableRow,
    Alert,
    Notification,
    Color: Object.assign(function Color (hex) { this.hex = hex }, { dynamic: (a, b) => ({ a, b }), gray: () => ({}) }),
    Font: { boldSystemFont: () => ({}), systemFont: () => ({}), semiboldSystemFont: () => ({}) },
    URLScheme: { forRunningScript: () => 'scriptable:///run/My%20Daily' },
    Script: { setWidget () {}, setShortcutOutput: v => { out.shortcutOutput = v } },
    Safari: { open () {} },
    FileManager: { local: () => fm },
    Request,
    Location: { setAccuracyToHundredMeters () {}, current: async () => ({ latitude: 37.5, longitude: 127.0 }) },
    config: { runsInWidget: mode === 'widget', runsInApp: mode === 'app', widgetFamily: mode === 'widget' ? 'large' : null },
    args: { queryParameters: {}, shortcutParameter: shortcutParameter || null },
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
const seoulStop = { kind: 'bus', provider: 'seoul', id: '22001', no: '22001', name: '집앞정류장', region: '서울', routes: ['5530'], walkMin: 3 }
const ggStop = { kind: 'bus', provider: 'gg', id: '200000001', no: '12345', name: '경기정류장', region: '경기', routes: [], walkMin: 2 }
function withSettings (s) {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(s))
  return dir
}
const tableText = t => t.rows.flatMap(r => r.cells.flatMap(c => [c.title, c.subtitle])).filter(Boolean).join('\n')

test('위젯은 더 이상 쓰지 않는다는 안내만 그린다', async () => {
  const e = makeEnv({ mode: 'widget', libDir: tmp() })
  await e.run()
  assert.match(e.out.widgetTexts.join('\n'), /위젯을 제거해 주세요/)
  assert.equal(e.out.requests.length, 0)
})

test('단축어 force 실행 → 알림 1개, 설정한 노선과 남은 시간, 키는 안 보임', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: 'force', libDir: withSettings({ stops: [seoulStop, ggStop] }), keys: { [KEY_ID]: KEY } })
  await e.run()
  assert.equal(e.out.notifications.length, 1)
  const n = e.out.notifications[0]
  assert.equal(n.id, 'mydaily.bus')
  assert.match(n.title, /^집 앞 버스 · \d\d:\d\d$/)
  assert.match(n.body, /5530 \(사당\) 6분 · 15분 → \d\d:\d\d 출발/)
  assert.doesNotMatch(n.body, /9000/) // 설정 안 한 노선
  assert.match(n.body, /11 \(종점\) 7분\(빈자리 5\)/)
  assert.ok(!(n.body + e.out.shortcutOutput).includes(KEY))
  assert.match(e.out.shortcutOutput, /집 앞 버스/)
})

test('정류장이 없으면 앱에서 등록하라는 알림', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: 'force', libDir: tmp(), keys: { [KEY_ID]: KEY } })
  await e.run()
  assert.match(e.out.notifications[0].body, /정류장을 먼저 등록/)
})

test('네트워크가 끊기거나 키가 없으면 조회 불가로 알린다 (지어내지 않음)', async () => {
  const e = makeEnv({ mode: 'shortcut', shortcutParameter: 'force', network: false, libDir: withSettings({ stops: [seoulStop] }), keys: { [KEY_ID]: KEY } })
  await e.run()
  assert.match(e.out.notifications[0].body, /집앞정류장: 조회 불가 \(/)
  assert.ok(!e.out.notifications[0].body.includes(KEY))
  const e2 = makeEnv({ mode: 'shortcut', shortcutParameter: 'force', libDir: withSettings({ stops: [seoulStop] }) })
  await e2.run()
  assert.match(e2.out.notifications[0].body, /조회 불가 \(공공데이터포털 키 없음\)/)
})

test('자동 실행: 주말·공휴일이면 보내지 않고, 평일이면 보낸다', async () => {
  const e = makeEnv({ mode: 'shortcut', libDir: withSettings({ stops: [seoulStop] }), keys: { [KEY_ID]: KEY } })
  await e.run()
  const kst = new Date(Date.now() + 9 * 3600000)
  const weekend = kst.getUTCDay() === 0 || kst.getUTCDay() === 6
  if (/쉬는 날/.test(e.out.shortcutOutput)) assert.equal(e.out.notifications.length, 0)
  else assert.equal(e.out.notifications.length, 1)
  if (weekend) assert.match(e.out.shortcutOutput, /쉬는 날\(주말\)/)
})

test('앱 화면: 정류장·키 상태·예전 데이터 정리 버튼', async () => {
  const dir = withSettings({ transit: { toWork: [seoulStop], toHome: [] }, schedule: {} })
  fs.writeFileSync(path.join(dir, 'state.json'), '{}')
  const e = makeEnv({ mode: 'app', libDir: dir, keys: { [KEY_ID]: KEY, 'mydaily.key.kakao': 'old' } })
  await e.run()
  const text = tableText(e.out.table)
  assert.match(text, /지금 알림 보내기/)
  assert.match(text, /집앞정류장 \(22001\)/) // 예전 출근 정류장을 그대로 가져옴
  assert.match(text, /서울 · 걸어서 3분 · 노선 5530/)
  assert.match(text, /공공데이터포털 인증키\n[^\n]*\n저장됨/)
  assert.match(text, /예전 버전 데이터·키 지우기/)
  assert.ok(!text.includes(KEY))

  // "지금 알림 보내기" → 알림 + 화면에 결과
  const btn = e.out.table.rows.find(r => r.cells.some(c => c.title === '지금 알림 보내기'))
  await btn.onSelect()
  assert.equal(e.out.notifications.length, 1)
  assert.match(tableText(e.out.table), /5530 \(사당\)/)

  // 예전 데이터 지우기 (확인 창은 0 = 지우기)
  const legacy = e.out.table.rows.find(r => r.cells.some(c => c.title === '예전 버전 데이터·키 지우기'))
  await legacy.onSelect()
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), false)
  assert.doesNotMatch(tableText(e.out.table), /예전 버전 데이터/)
})

test('앱 화면: 처음 실행 (키·정류장 없음)', async () => {
  const e = makeEnv({ mode: 'app', libDir: tmp() })
  await e.run()
  const text = tableText(e.out.table)
  assert.match(text, /정류장 \(0\/3\)/)
  assert.match(text, /\+ 정류장 추가/)
  assert.match(text, /공공데이터포털 인증키\n[^\n]*\n없음/)
  assert.doesNotMatch(text, /예전 버전/)
})
