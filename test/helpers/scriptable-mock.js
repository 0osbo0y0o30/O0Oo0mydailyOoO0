// Node 테스트용 최소 Scriptable 환경.
// 실제 Scriptable과 완전히 같지 않다. 로더의 흐름(설치·업데이트·대체 실행)을 확인하는 용도다.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')

const LOADER_PATH = path.join(__dirname, '..', '..', 'loader', 'MyDailyLoader.js')

function makeFileManager (libDir) {
  return {
    libraryDirectory: () => libDir,
    joinPath: (a, b) => path.join(a, b),
    fileExists: (p) => fs.existsSync(p),
    isDirectory: (p) => fs.existsSync(p) && fs.statSync(p).isDirectory(),
    createDirectory: (p, inter) => fs.mkdirSync(p, { recursive: !!inter }),
    readString: (p) => fs.readFileSync(p, 'utf8'),
    writeString: (p, s) => fs.writeFileSync(p, s),
    remove: (p) => fs.rmSync(p, { recursive: true, force: true }),
    listContents: (p) => fs.readdirSync(p)
  }
}

/**
 * @param {object} opts
 * @param {object} opts.routes  url → { status, body } | Error
 * @param {'app'|'widget'|'widgetAction'|'shortcut'} opts.mode
 * @param {string} [opts.libDir]  같은 "아이폰"을 이어서 쓰려면 이전 결과의 libDir 전달
 * @param {boolean} [opts.importModuleFails]
 */
async function runLoader (opts) {
  const libDir = opts.libDir || fs.mkdtempSync(path.join(os.tmpdir(), 'mydaily-'))
  const requests = []
  const ran = []
  const shown = { widget: null, alerts: [] }
  const mode = opts.mode || 'app'
  const routes = opts.routes || {}

  class Request {
    constructor (url) { this.url = url; this.headers = {}; this.timeoutInterval = 60; this.response = null }
    async loadString () {
      requests.push({ url: this.url, headers: this.headers, timeout: this.timeoutInterval })
      const r = routes[this.url]
      if (!r) throw new Error('네트워크 오류(테스트): ' + this.url)
      if (r instanceof Error) throw r
      this.response = { statusCode: r.status || 200 }
      return r.body
    }
  }

  class Alert {
    constructor () { this.actions = [] }
    addAction (t) { this.actions.push(t) }
    async presentAlert () { shown.alerts.push(this.message); return 0 }
  }

  class ListWidget {
    constructor () { this.texts = [] }
    addText (t) { this.texts.push(t); return {} }
    addSpacer () {}
  }

  const sandbox = {
    console,
    FileManager: { local: () => makeFileManager(libDir) },
    Request,
    Alert,
    ListWidget,
    Font: { semiboldSystemFont: () => ({}), systemFont: () => ({}) },
    URLScheme: { forRunningScript: () => 'scriptable:///run/My%20Daily' },
    Script: { setWidget: (w) => { shown.widget = w }, complete: () => {} },
    config: {
      runsInWidget: mode === 'widget' || mode === 'widgetAction',
      runsInApp: mode === 'app',
      widgetFamily: mode.startsWith('widget') ? 'large' : null
    },
    args: { widgetAction: mode === 'widgetAction' ? { id: 'x' } : null },
    __ran: ran
  }
  const context = vm.createContext(sandbox)
  sandbox.importModule = (p) => {
    if (opts.importModuleFails) throw new Error('importModule 실패(테스트)')
    const code = fs.readFileSync(p, 'utf8')
    const m = { exports: {} }
    vm.runInContext('(function (module, exports) {\n' + code + '\n})', context)(m, m.exports)
    return m.exports
  }

  const code = fs.readFileSync(LOADER_PATH, 'utf8')
  await vm.runInContext('(async () => {\n' + code + '\n})()', context)

  const statePath = path.join(libDir, 'MyDaily', 'loader-state.json')
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : null
  const codeDir = path.join(libDir, 'MyDaily', 'code')
  const files = fs.existsSync(codeDir) ? fs.readdirSync(codeDir).sort() : []
  return { libDir, requests, ran, shown, state, files }
}

module.exports = { runLoader }
