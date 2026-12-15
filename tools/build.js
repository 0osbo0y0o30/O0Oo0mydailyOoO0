#!/usr/bin/env node
// src/ 의 모듈들을 하나의 파일(dist/mydaily.js)로 묶고 manifest.json을 갱신한다.
//
// 왜 한 파일로 묶는가:
//  - Scriptable importModule이 임의의 절대 경로를 받는지 공식 문서에 명시되어 있지 않다
//    (docs/verification.md 참고). 모듈끼리 서로 importModule 하면 기기마다 동작이 달라질 위험이 있다.
//  - 한 파일이면 로더가 "전부 받았는지"를 확인하기 쉽고, 업데이트가 원자적이다.
//  - src/ 의 각 파일은 평범한 CommonJS(require/module.exports)라서 Node 테스트에서 그대로 쓸 수 있다.
//
// 사용법: node tools/build.js          → dist/mydaily.js, manifest.json 작성
//         node tools/build.js --check  → 파일을 쓰지 않고, 커밋된 결과물이 src와 일치하는지만 확인

'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const DIST_REL = 'dist/mydaily.js'
const DIST = path.join(ROOT, DIST_REL)
const MANIFEST = path.join(ROOT, 'manifest.json')
const END_MARKER = '/* MYDAILY-BUNDLE-END */'

function listJs (dir) {
  const out = []
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    if (fs.statSync(full).isDirectory()) out.push(...listJs(full))
    else if (name.endsWith('.js')) out.push(full)
  }
  return out
}

function moduleId (file) {
  return path.relative(SRC, file).split(path.sep).join('/').replace(/\.js$/, '')
}

function buildBundle (version) {
  const files = listJs(SRC)
  const ids = files.map(moduleId)
  if (!ids.includes('main')) throw new Error('src/main.js 가 없습니다')

  const defs = files.map((file, i) => {
    const code = fs.readFileSync(file, 'utf8')
    return `  ${JSON.stringify(ids[i])}: function (module, exports, require) {\n${code}\n  }`
  }).join(',\n')

  return `// My Daily ${version} — 자동 생성 파일입니다. 직접 수정하지 말고 src/ 를 고친 뒤 \`node tools/build.js\` 를 실행하세요.
'use strict'
const __defs = {
${defs}
}
const __cache = {}
function __resolve (fromId, request) {
  if (!request.startsWith('.')) return request.replace(/\\.js$/, '')
  const parts = fromId.split('/').slice(0, -1)
  for (const seg of request.replace(/\\.js$/, '').split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  const id = parts.join('/')
  return (__defs[id] || !__defs[id + '/index']) ? id : id + '/index'
}
function __makeRequire (fromId) {
  return function (request) {
    const id = __resolve(fromId, request)
    if (!__defs[id]) throw new Error('My Daily 모듈을 찾을 수 없습니다: ' + request)
    if (!__cache[id]) {
      const m = { exports: {} }
      __cache[id] = m
      __defs[id](m, m.exports, __makeRequire(id))
    }
    return __cache[id].exports
  }
}
module.exports = __makeRequire('')('./main')
${END_MARKER}
`
}

function main () {
  const checkOnly = process.argv.includes('--check')
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
  const bundle = buildBundle(manifest.version)
  const hash = crypto.createHash('sha256').update(bundle, 'utf8').digest('hex').slice(0, 16)
  const next = {
    ...manifest,
    bundle: {
      path: DIST_REL,
      hash,
      // 로더는 Scriptable loadString() 결과의 String.length 로 비교한다 (UTF-16 코드 단위 수)
      length: bundle.length,
      endMarker: END_MARKER
    }
  }
  const nextJson = JSON.stringify(next, null, 2) + '\n'

  if (checkOnly) {
    const current = fs.existsSync(DIST) ? fs.readFileSync(DIST, 'utf8') : ''
    const ok = current === bundle && fs.readFileSync(MANIFEST, 'utf8') === nextJson
    if (!ok) {
      console.error('dist/ 또는 manifest.json 이 src/ 와 다릅니다. `node tools/build.js` 를 실행하세요.')
      process.exit(1)
    }
    console.log('빌드 결과물이 최신입니다.')
    return
  }
  fs.mkdirSync(path.dirname(DIST), { recursive: true })
  fs.writeFileSync(DIST, bundle)
  fs.writeFileSync(MANIFEST, nextJson)
  console.log(`빌드 완료: ${DIST_REL} (${bundle.length}자, hash ${hash})`)
}

if (require.main === module) main()
module.exports = { buildBundle, END_MARKER }
