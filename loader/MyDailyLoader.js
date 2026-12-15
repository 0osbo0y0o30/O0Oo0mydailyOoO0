// ─────────────────────────────────────────────────────────────
// My Daily 로더
//
// 이 파일 전체를 Scriptable의 새 스크립트에 붙여넣으세요 (스크립트 이름: My Daily).
// 이 파일에는 GitHub 저장소 주소만 있고, API 키·위치 같은 개인 정보는 없습니다.
// 개인 설정과 키는 앱 화면의 설정 메뉴에서 입력하며 이 아이폰 안에만 저장됩니다.
//
// 하는 일
//  1) 앱에서 실행하면: GitHub에 새 버전이 있는지 확인하고, 있으면 받아서 이 아이폰에 저장
//  2) 위젯에서 실행하면: 다운로드 없이 저장된 버전을 바로 실행 (몇 시간에 한 번 짧게 확인만)
//  3) 인터넷이 안 되거나 새 버전에 문제가 있으면: 마지막으로 정상이던 버전으로 실행
// ─────────────────────────────────────────────────────────────

const REPO = '0osbo0y0o30/O0Oo0mydailyOoO0'
const BRANCH = 'main'
const LOADER_VERSION = 1

const APP_TIMEOUT_S = 20
const WIDGET_TIMEOUT_S = 4
const FIRST_INSTALL_TIMEOUT_S = 15
const WIDGET_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

const fm = FileManager.local()
const ROOT = fm.joinPath(fm.libraryDirectory(), 'MyDaily')
const CODE_DIR = fm.joinPath(ROOT, 'code')
const STATE_PATH = fm.joinPath(ROOT, 'loader-state.json')

function ensureDir (p) {
  if (!fm.fileExists(p)) fm.createDirectory(p, true)
}

function readState () {
  try {
    if (fm.fileExists(STATE_PATH)) return JSON.parse(fm.readString(STATE_PATH)) || {}
  } catch (e) { /* 손상된 상태 파일은 무시하고 새로 시작 */ }
  return {}
}

function writeState (s) {
  ensureDir(ROOT)
  fm.writeString(STATE_PATH, JSON.stringify(s))
}

function errText (e) {
  return String((e && e.message) || e).slice(0, 200)
}

async function fetchText (url, timeout, headers) {
  const req = new Request(url)
  req.timeoutInterval = timeout
  if (headers) req.headers = headers
  const body = await req.loadString()
  const code = req.response && req.response.statusCode
  if (code !== 200) throw new Error('HTTP ' + code)
  return body
}

function rawUrl (ref, path) {
  return 'https://raw.githubusercontent.com/' + REPO + '/' + ref + '/' + path
}

// raw.githubusercontent.com 의 브랜치 주소는 최대 5분 캐시된다.
// 그래서 최신 커밋 SHA를 먼저 묻고, SHA로 고정된 주소에서 받는다 (실패하면 브랜치 주소 사용).
async function latestSha (timeout) {
  try {
    const sha = (await fetchText(
      'https://api.github.com/repos/' + REPO + '/commits/' + BRANCH,
      timeout,
      { Accept: 'application/vnd.github.sha' }
    )).trim()
    if (/^[0-9a-f]{40}$/.test(sha)) return sha
  } catch (e) { /* GitHub API 한도(시간당 60회) 등 → 브랜치 주소로 대체 */ }
  return null
}

function validateManifest (m) {
  const b = m && m.bundle
  if (!b || typeof b.hash !== 'string' || !/^[0-9a-f]{8,64}$/.test(b.hash)) throw new Error('manifest 형식 오류(hash)')
  if (typeof b.path !== 'string' || !/^[A-Za-z0-9_\-/.]+$/.test(b.path) || b.path.indexOf('..') !== -1) throw new Error('manifest 형식 오류(path)')
  if (typeof b.length !== 'number' || typeof b.endMarker !== 'string') throw new Error('manifest 형식 오류(length)')
  return m
}

async function fetchManifest (timeout) {
  const sha = await latestSha(timeout)
  const ref = sha || BRANCH
  const m = validateManifest(JSON.parse(await fetchText(rawUrl(ref, 'manifest.json'), timeout)))
  return { manifest: m, ref }
}

async function download (manifest, ref, timeout) {
  const b = manifest.bundle
  const code = await fetchText(rawUrl(ref, b.path), timeout)
  // 일부만 받았거나 다른 내용이면 저장하지 않는다
  if (code.length !== b.length || code.trim().slice(-b.endMarker.length) !== b.endMarker) {
    throw new Error('받은 파일이 완전하지 않습니다')
  }
  ensureDir(CODE_DIR)
  const file = b.hash + '.js'
  fm.writeString(fm.joinPath(CODE_DIR, file), code)
  return file
}

function cleanup (state) {
  // 현재 버전과 직전 버전 하나만 남긴다
  const keep = [state.current, state.previous].filter(Boolean).map(function (c) { return c.file })
  if (!fm.fileExists(CODE_DIR)) return
  for (const name of fm.listContents(CODE_DIR)) {
    if (keep.indexOf(name) === -1) {
      try { fm.remove(fm.joinPath(CODE_DIR, name)) } catch (e) { /* 다음에 다시 시도 */ }
    }
  }
}

async function checkForUpdate (state, timeout, allowDownload) {
  state.lastCheckAt = Date.now()
  try {
    const got = await fetchManifest(timeout)
    const m = got.manifest
    state.latest = { hash: m.bundle.hash, version: String(m.version || '') }
    state.lastCheckError = null
    if (state.current && state.current.hash === m.bundle.hash) return
    if ((m.minLoaderVersion || 1) > LOADER_VERSION) {
      state.lastCheckError = '새 버전을 쓰려면 로더를 다시 붙여넣어야 해요 (docs/troubleshooting.md)'
      return
    }
    if (!allowDownload) return
    const file = await download(m, got.ref, timeout)
    if (state.current) state.previous = state.current
    state.current = { hash: m.bundle.hash, version: String(m.version || ''), file: file, installedAt: Date.now() }
    cleanup(state)
  } catch (e) {
    state.lastCheckError = errText(e)
  }
}

function loadBundle (file) {
  const path = fm.joinPath(CODE_DIR, file)
  if (!fm.fileExists(path)) throw new Error('저장된 코드 파일이 없습니다')
  try {
    const mod = importModule(path)
    if (mod && typeof mod.run === 'function') return { mod: mod, method: 'importModule' }
  } catch (e) { /* importModule 이 절대 경로를 받지 않는 경우 대비 → 아래 방식 */ }
  const module = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', fm.readString(path))(module, module.exports)
  if (typeof module.exports.run !== 'function') throw new Error('코드 형식 오류')
  return { mod: module.exports, method: 'function' }
}

function showError (message) {
  if (config.runsInWidget) {
    const w = new ListWidget()
    const t = w.addText('My Daily')
    t.font = Font.semiboldSystemFont(15)
    w.addSpacer(6)
    const m = w.addText(message)
    m.font = Font.systemFont(13)
    w.url = URLScheme.forRunningScript()
    Script.setWidget(w)
    return null
  }
  const a = new Alert()
  a.title = 'My Daily'
  a.message = message
  a.addAction('확인')
  return a.presentAlert()
}

async function main () {
  const state = readState()
  const inWidget = config.runsInWidget
  const isWidgetAction = inWidget && args.widgetAction

  if (isWidgetAction) {
    // 위젯 버튼: 네트워크 없이 바로 실행
  } else if (!state.current) {
    // 처음 설치: 어디서 실행되든 한 번은 받아야 한다
    await checkForUpdate(state, inWidget ? FIRST_INSTALL_TIMEOUT_S : APP_TIMEOUT_S, true)
  } else if (config.runsInApp) {
    await checkForUpdate(state, APP_TIMEOUT_S, true)
  } else if (!state.lastCheckAt || Date.now() - state.lastCheckAt > WIDGET_CHECK_INTERVAL_MS) {
    // 위젯·단축어: 짧게 확인만, 다운로드는 앱에서
    await checkForUpdate(state, WIDGET_TIMEOUT_S, false)
  }
  writeState(state)

  const candidates = [state.current, state.previous].filter(Boolean)
  if (candidates.length === 0) {
    await showError('처음 설치에는 인터넷 연결이 필요해요. 연결을 확인한 뒤 Scriptable 앱에서 My Daily를 다시 실행해 주세요.' +
      (state.lastCheckError ? '\n(' + state.lastCheckError + ')' : ''))
    return
  }

  const errors = []
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]
    let loaded
    try {
      loaded = loadBundle(c.file)
    } catch (e) {
      errors.push(errText(e))
      continue
    }
    try {
      await loaded.mod.run({
        loader: { version: LOADER_VERSION, repo: REPO, branch: BRANCH },
        code: { version: c.version, hash: c.hash },
        update: { latest: state.latest || null, lastCheckAt: state.lastCheckAt || null, lastCheckError: state.lastCheckError || null },
        loadMethod: loaded.method,
        usedFallback: i > 0,
        storageDir: ROOT
      })
      if (state.loadMethod !== loaded.method) {
        state.loadMethod = loaded.method
        writeState(state)
      }
      return
    } catch (e) {
      errors.push(errText(e))
    }
  }
  await showError('실행 중 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.\n(' + errors.join(' / ') + ')')
}

await main()
Script.complete()
