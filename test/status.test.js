'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { updateStatusText } = require('../src/status')

const code = { hash: 'aaaa', version: '0.0.1' }

test('업데이트 상태 문구', () => {
  assert.equal(updateStatusText(undefined, code).text, '아직 확인 안 함')
  assert.equal(updateStatusText({ latest: { hash: 'aaaa', version: '0.0.1' } }, code).level, 'ok')
  const nv = updateStatusText({ latest: { hash: 'bbbb', version: '0.0.2' } }, code)
  assert.equal(nv.level, 'warn')
  assert.match(nv.text, /0\.0\.2/)
  const fail = updateStatusText({ latest: { hash: 'aaaa' }, lastCheckError: 'HTTP 500' }, code)
  assert.match(fail.text, /확인 실패/)
})
