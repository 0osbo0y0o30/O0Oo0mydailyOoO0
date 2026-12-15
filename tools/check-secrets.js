#!/usr/bin/env node
// 커밋 전 점검: 저장소(공개)에 API 키처럼 보이는 문자열이 들어가지 않았는지 확인한다.
// 사용법: node tools/check-secrets.js   (문제가 있으면 종료 코드 1)
//
// git 이 추적하는 파일 + 아직 추가하지 않았지만 .gitignore 에 걸리지 않은 파일을 검사한다.
'use strict'
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')

const PATTERNS = [
  { name: '카카오 REST 키 (KakaoAK 뒤 32자리)', re: /KakaoAK\s+[0-9a-f]{32}\b/i },
  { name: '따옴표 안의 32자리 16진수 (카카오 키 형태)', re: /['"`][0-9a-f]{32}['"`]/i },
  { name: '공공데이터포털 serviceKey 값', re: /serviceKey=(?!\$\{|\{|%7B|YOUR|발급)[A-Za-z0-9%+/=]{20,}/i },
  { name: '공공데이터포털 인증키 형태 (긴 Base64)', re: /[A-Za-z0-9+/]{80,}={0,2}/ },
  { name: '서울 열린데이터 키가 들어간 URL', re: /seoul\.go\.kr[^\s'"`]*\/api\/subway\/(?!\$\{|\(|\{|sample\b)[A-Za-z0-9]{20,}/i },
  { name: 'GitHub 토큰', re: /\bgh[pousr]_[A-Za-z0-9]{30,}/ },
  { name: '개인 키', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }
]

function listFiles () {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  return out.split('\n').filter(Boolean)
}

function scanText (text) {
  const hits = []
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    for (const p of PATTERNS) {
      if (p.re.test(line)) hits.push({ line: i + 1, name: p.name })
    }
  })
  return hits
}

function scanRepo () {
  const problems = []
  for (const rel of listFiles()) {
    const full = path.join(ROOT, rel)
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue
    const buf = fs.readFileSync(full)
    if (buf.includes(0)) continue // 바이너리
    for (const h of scanText(buf.toString('utf8'))) problems.push({ file: rel, ...h })
  }
  return problems
}

if (require.main === module) {
  const problems = scanRepo()
  if (problems.length) {
    console.error('키로 보이는 문자열이 있습니다. 커밋하지 마세요:')
    for (const p of problems) console.error(`  ${p.file}:${p.line}  ${p.name}`)
    process.exit(1)
  }
  console.log('비밀 정보 점검 통과')
}

module.exports = { scanText, scanRepo, PATTERNS }
