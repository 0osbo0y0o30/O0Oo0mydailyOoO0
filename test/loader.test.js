'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { runLoader } = require('./helpers/scriptable-mock')

const REPO = '0osbo0y0o30/O0Oo0mydailyOoO0'
const API = `https://api.github.com/repos/${REPO}/commits/main`
const raw = (ref, p) => `https://raw.githubusercontent.com/${REPO}/${ref}/${p}`
const END = '/* MYDAILY-BUNDLE-END */'

// 가짜 배포본: run() 이 호출되면 __ran 에 기록한다
function release (version, { throws = false, minLoaderVersion = 1 } = {}) {
  const code = `module.exports = { run: async (ctx) => {
  ${throws ? "throw new Error('고장난 버전')" : ''}
  __ran.push({ version: ${JSON.stringify(version)}, ctx })
} }
${END}
`
  const hash = crypto.createHash('sha256').update(code).digest('hex').slice(0, 16)
  const sha = crypto.createHash('sha1').update(version).digest('hex')
  const manifest = {
    version,
    minLoaderVersion,
    bundle: { path: 'dist/mydaily.js', hash, length: code.length, endMarker: END }
  }
  return { version, code, hash, sha, manifest }
}

function routesFor (rel, { apiDown = false, corrupt = false } = {}) {
  const r = {}
  if (!apiDown) r[API] = { body: rel.sha + '\n' }
  const ref = apiDown ? 'main' : rel.sha
  r[raw(ref, 'manifest.json')] = { body: JSON.stringify(rel.manifest) }
  r[raw(ref, 'dist/mydaily.js')] = { body: corrupt ? rel.code.slice(0, 20) : rel.code }
  return r
}

test('첫 설치: 커밋 SHA로 고정된 주소에서 받아 실행한다', async () => {
  const v1 = release('0.0.1')
  const r = await runLoader({ mode: 'app', routes: routesFor(v1) })
  assert.equal(r.ran.length, 1)
  assert.equal(r.ran[0].version, '0.0.1')
  assert.equal(r.state.current.hash, v1.hash)
  assert.deepEqual(r.files, [v1.hash + '.js'])
  assert.ok(r.requests.some(q => q.url === raw(v1.sha, 'dist/mydaily.js')))
  assert.equal(r.requests[0].headers.Accept, 'application/vnd.github.sha')
  const ctx = r.ran[0].ctx
  assert.equal(ctx.loadMethod, 'importModule')
  assert.equal(ctx.usedFallback, false)
  assert.equal(ctx.code.hash, v1.hash)
})

test('앱 실행 시 새 버전이 있으면 교체하고 직전 버전 하나만 남긴다', async () => {
  const v1 = release('0.0.1')
  const v2 = release('0.0.2')
  const v3 = release('0.0.3')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  await runLoader({ mode: 'app', routes: routesFor(v2), libDir: a.libDir })
  const c = await runLoader({ mode: 'app', routes: routesFor(v3), libDir: a.libDir })
  assert.equal(c.ran[0].version, '0.0.3')
  assert.equal(c.state.current.hash, v3.hash)
  assert.equal(c.state.previous.hash, v2.hash)
  assert.deepEqual(c.files, [v2.hash + '.js', v3.hash + '.js'].sort())
})

test('같은 버전이면 다시 받지 않는다', async () => {
  const v1 = release('0.0.1')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const b = await runLoader({ mode: 'app', routes: routesFor(v1), libDir: a.libDir })
  assert.ok(!b.requests.some(q => q.url.endsWith('dist/mydaily.js')))
  assert.equal(b.ran[0].version, '0.0.1')
})

test('네트워크 실패 시 마지막으로 받은 버전으로 실행한다', async () => {
  const v1 = release('0.0.1')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const b = await runLoader({ mode: 'app', routes: {}, libDir: a.libDir })
  assert.equal(b.ran.length, 1)
  assert.equal(b.ran[0].version, '0.0.1')
  assert.match(b.state.lastCheckError, /네트워크/)
  assert.ok(b.ran[0].ctx.update.lastCheckError)
})

test('받은 파일이 잘렸으면 저장하지 않고 기존 버전으로 실행한다', async () => {
  const v1 = release('0.0.1')
  const v2 = release('0.0.2')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const b = await runLoader({ mode: 'app', routes: routesFor(v2, { corrupt: true }), libDir: a.libDir })
  assert.equal(b.ran[0].version, '0.0.1')
  assert.deepEqual(b.files, [v1.hash + '.js'])
  assert.match(b.state.lastCheckError, /완전하지/)
})

test('GitHub API가 막히면 브랜치 주소로 받는다', async () => {
  const v1 = release('0.0.1')
  const r = await runLoader({ mode: 'app', routes: routesFor(v1, { apiDown: true }) })
  assert.equal(r.ran[0].version, '0.0.1')
  assert.ok(r.requests.some(q => q.url === raw('main', 'manifest.json')))
})

test('위젯에서는 새 버전을 확인만 하고 내려받지 않는다', async () => {
  const v1 = release('0.0.1')
  const v2 = release('0.0.2')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  // 마지막 확인을 오래전으로 돌려 위젯이 확인하게 만든다
  const fs = require('fs')
  const path = require('path')
  const sp = path.join(a.libDir, 'MyDaily', 'loader-state.json')
  const s = JSON.parse(fs.readFileSync(sp, 'utf8'))
  s.lastCheckAt = Date.now() - 7 * 3600 * 1000
  fs.writeFileSync(sp, JSON.stringify(s))

  const w = await runLoader({ mode: 'widget', routes: routesFor(v2), libDir: a.libDir })
  assert.equal(w.ran[0].version, '0.0.1')
  assert.equal(w.state.latest.hash, v2.hash)
  assert.ok(!w.requests.some(q => q.url.endsWith('dist/mydaily.js')))
  assert.ok(w.requests.every(q => q.timeout <= 4))
})

test('위젯은 최근에 확인했으면 네트워크를 쓰지 않는다', async () => {
  const v1 = release('0.0.1')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const w = await runLoader({ mode: 'widget', routes: routesFor(v1), libDir: a.libDir })
  assert.equal(w.requests.length, 0)
  assert.equal(w.ran[0].version, '0.0.1')
})

test('위젯 버튼 동작은 네트워크 없이 바로 실행한다', async () => {
  const v1 = release('0.0.1')
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const w = await runLoader({ mode: 'widgetAction', routes: routesFor(release('0.0.9')), libDir: a.libDir })
  assert.equal(w.requests.length, 0)
  assert.equal(w.ran.length, 1)
})

test('새 버전 실행이 실패하면 이전 버전으로 실행한다', async () => {
  const v1 = release('0.0.1')
  const bad = release('0.0.2', { throws: true })
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const b = await runLoader({ mode: 'app', routes: routesFor(bad), libDir: a.libDir })
  assert.equal(b.ran.length, 1)
  assert.equal(b.ran[0].version, '0.0.1')
  assert.equal(b.ran[0].ctx.usedFallback, true)
})

test('importModule 이 실패해도 직접 실행 방식으로 대체한다', async () => {
  const v1 = release('0.0.1')
  const r = await runLoader({ mode: 'app', routes: routesFor(v1), importModuleFails: true })
  assert.equal(r.ran[0].ctx.loadMethod, 'function')
  assert.equal(r.state.loadMethod, 'function')
})

test('처음 설치인데 인터넷이 없으면 안내를 보여준다', async () => {
  const r = await runLoader({ mode: 'app', routes: {} })
  assert.equal(r.ran.length, 0)
  assert.match(r.shown.alerts[0], /인터넷/)
  const w = await runLoader({ mode: 'widget', routes: {} })
  assert.ok(w.shown.widget.texts.some(t => /인터넷/.test(t)))
})

test('manifest 의 경로·해시가 이상하면 설치하지 않는다', async () => {
  const v1 = release('0.0.1')
  const routes = routesFor(v1)
  const m = { ...v1.manifest, bundle: { ...v1.manifest.bundle, hash: '../../evil' } }
  routes[raw(v1.sha, 'manifest.json')] = { body: JSON.stringify(m) }
  const r = await runLoader({ mode: 'app', routes })
  assert.equal(r.ran.length, 0)
  assert.match(r.state.lastCheckError, /manifest/)
})

test('더 새 로더가 필요한 버전은 설치하지 않고 이유를 남긴다', async () => {
  const v1 = release('0.0.1')
  const v2 = release('0.0.2', { minLoaderVersion: 99 })
  const a = await runLoader({ mode: 'app', routes: routesFor(v1) })
  const b = await runLoader({ mode: 'app', routes: routesFor(v2), libDir: a.libDir })
  assert.equal(b.ran[0].version, '0.0.1')
  assert.match(b.state.lastCheckError, /로더/)
})
