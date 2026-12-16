'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { homeHTML, esc } = require('../src/ui/home')
const { mergeSettings } = require('../src/config')

test('카드 화면: 글자는 HTML 로 해석되지 않게', () => {
  assert.equal(esc('<b>"a"&\'</b>'), '&lt;b&gt;&quot;a&quot;&amp;&#39;&lt;/b&gt;')
  const s = mergeSettings({})
  const h = homeHTML({ dir: 'toWork', result: { ok: false, error: '<script>x</script>', list: [] }, weather: { ok: false, error: '없음' } }, s, Date.now())
  assert.match(h, /경로 조회 불가 \(&lt;script&gt;x&lt;\/script&gt;\)/)
  assert.doesNotMatch(h, /<script>x/)
})

test('카드 화면: 조회 중·내 경로 없음', () => {
  const s = mergeSettings({})
  const h = homeHTML({ dir: 'toHome', loading: true, result: null, weather: null }, s, Date.now())
  assert.match(h, /경로 조회 중/)
  assert.match(h, /날씨 조회 중/)
  assert.match(h, /data-a="dir:toHome" class="on">퇴근/)
  assert.match(h, /퇴근 내 경로/)
  assert.match(h, /미지정/)
  assert.match(h, /prefers-color-scheme:dark/)
})
