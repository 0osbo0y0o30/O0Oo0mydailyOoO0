'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('child_process')
const path = require('path')
const { scanText, scanRepo } = require('../tools/check-secrets')

const ROOT = path.resolve(__dirname, '..')

test('dist/ 와 manifest.json 이 src/ 와 일치한다 (빌드 후 커밋했는지)', () => {
  execFileSync(process.execPath, ['tools/build.js', '--check'], { cwd: ROOT, stdio: 'pipe' })
})

test('저장소에 키처럼 보이는 문자열이 없다', () => {
  assert.deepEqual(scanRepo(), [])
})

test('키 점검이 실제 키 형태를 잡아낸다', () => {
  // 테스트 파일 자체가 걸리지 않도록 실행 중에 문자열을 만든다
  const hex32 = 'a1b2c3d4'.repeat(4)
  assert.ok(scanText('Authorization: KakaoAK ' + hex32).length > 0)
  assert.ok(scanText("const k = '" + hex32 + "'").length > 0)
  assert.ok(scanText('?serviceKey=' + 'Ab12'.repeat(10)).length > 0)
  assert.ok(scanText('http://swopenapi.seoul.go.kr/api/subway/' + 'x7'.repeat(12) + '/json').length > 0)
  assert.ok(scanText('gh' + 'p_' + 'A'.repeat(36)).length > 0)
  // 자리표시자는 통과
  assert.deepEqual(scanText('?serviceKey=${key}&numOfRows=10'), [])
  assert.deepEqual(scanText('Authorization: KakaoAK ${key}'), [])
  assert.deepEqual(scanText('http://swopenAPI.seoul.go.kr/api/subway/(인증키)/xml/realtimeStationArrival/0/5/서울'), [])
})
