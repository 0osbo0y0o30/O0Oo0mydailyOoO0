'use strict'
// 실제 dist/mydaily.js 를 가짜 Scriptable 위젯 API 위에서 실행해 본다.
// 화면 모양은 확인할 수 없지만, 오타·없는 함수 호출·예외는 여기서 잡힌다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')

const BUNDLE = fs.readFileSync(path.join(__dirname, '..', 'dist', 'mydaily.js'), 'utf8')

// 어떤 메서드를 불러도 기록하고, 새 요소(스텁)를 돌려주는 객체
function stub (name, log) {
  const target = function () {}
  return new Proxy(target, {
    get (t, prop) {
      if (prop in t && typeof prop === 'symbol') return t[prop]
      if (prop === 'then') return undefined
      if (!(prop in t)) {
        t[prop] = (...a) => {
          log.push(`${name}.${String(prop)}(${a.map(x => typeof x === 'string' ? JSON.stringify(x) : typeof x).join(',')})`)
          return stub(`${name}.${String(prop)}`, log)
        }
      }
      return t[prop]
    },
    set (t, prop, value) { t[prop] = value; return true }
  })
}

function env (mode, libDir) {
  const log = []
  let widget = null
  class ListWidget {
    constructor () {
      const s = stub('w', log)
      // 실제 iOS 17+ Scriptable 에는 addButton 이 있다
      return s
    }
  }
  const fm = {
    joinPath: (a, b) => path.join(a, b),
    fileExists: (p) => fs.existsSync(p),
    createDirectory: (p) => fs.mkdirSync(p, { recursive: true }),
    readString: (p) => fs.readFileSync(p, 'utf8'),
    writeString: (p, s) => fs.writeFileSync(p, s)
  }
  const sandbox = {
    console,
    ListWidget,
    Color: Object.assign(function Color (hex) { this.hex = hex }, { dynamic: (a, b) => ({ a, b }) }),
    Font: stub('Font', log),
    Size: function Size (w, h) { this.w = w; this.h = h },
    SFSymbol: { named: (n) => ({ applyFont () {}, image: { sym: n } }) },
    URLScheme: { forRunningScript: () => 'scriptable:///run/My%20Daily' },
    Script: { setWidget: (w) => { widget = w }, setShortcutOutput () {} },
    FileManager: { local: () => fm },
    config: {
      runsInWidget: mode.startsWith('widget'),
      runsInApp: mode === 'app',
      widgetFamily: mode === 'widget-small' ? 'small' : 'large'
    },
    args: { widgetAction: mode === 'widget-action' ? { id: 'hello-tap' } : null }
  }
  const context = vm.createContext(sandbox)
  const m = { exports: {} }
  vm.runInContext('(function (module, exports) {\n' + BUNDLE + '\n})', context)(m, m.exports)
  const ctx = {
    loader: { version: 1, repo: 'r', branch: 'main' },
    code: { version: '0.0.1', hash: 'abcdef1234567890' },
    update: { latest: { hash: 'abcdef1234567890', version: '0.0.1' }, lastCheckAt: Date.now(), lastCheckError: null },
    loadMethod: 'importModule',
    usedFallback: false,
    storageDir: libDir
  }
  return { run: () => m.exports.run(ctx), log, getWidget: () => widget }
}

test('번들이 run 함수를 내보낸다', () => {
  const e = env('app', fs.mkdtempSync(path.join(os.tmpdir(), 'md-')))
  assert.equal(typeof e.run, 'function')
})

test('큰 위젯·작은 위젯을 오류 없이 그린다', async () => {
  for (const mode of ['widget', 'widget-small']) {
    const e = env(mode, fs.mkdtempSync(path.join(os.tmpdir(), 'md-')))
    await e.run()
    assert.ok(e.getWidget(), mode + ' 위젯이 설정되어야 한다')
    assert.ok(e.log.some(l => l.includes('"My Daily"')))
  }
})

test('위젯 버튼을 누르면 횟수가 저장되고 다시 그린다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-'))
  const e1 = env('widget-action', dir)
  await e1.run()
  const e2 = env('widget-action', dir)
  await e2.run()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'phase0.json'), 'utf8'))
  assert.equal(saved.tapCount, 2)
  assert.ok(e2.log.some(l => l.includes('버튼 테스트 2회')))
  assert.ok(e2.log.some(l => l.startsWith('w.addButton(')))
})
