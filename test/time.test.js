'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const t = require('../src/time')

// 2026-12-15 07:05 KST = 2026-12-14 22:05 UTC
const morning = new Date(Date.UTC(2026, 11, 14, 22, 5))

test('서울 시간으로 날짜·요일을 계산한다 (UTC 전날이어도)', () => {
  const p = t.seoulParts(morning)
  assert.deepEqual([p.year, p.month, p.day, p.hour, p.minute, p.weekday], [2026, 12, 15, 7, 5, 2])
  assert.equal(t.formatKoreanDate(morning), '12월 15일 (화)')
  assert.equal(t.formatTime(morning), '07:05')
  assert.equal(t.seoulDateKey(morning), '2026-12-15')
})

test('서울 자정 직전·직후의 날짜 경계', () => {
  const before = new Date(Date.UTC(2026, 11, 31, 14, 59)) // 23:59 KST
  const after = new Date(Date.UTC(2026, 11, 31, 15, 0)) // 다음 해 00:00 KST
  assert.equal(t.seoulDateKey(before), '2026-12-31')
  assert.equal(t.seoulDateKey(after), '2027-01-01')
  assert.equal(t.formatKoreanDate(after), '1월 1일 (금)')
})

test('HH:MM 파싱', () => {
  assert.equal(t.parseHHMM('07:30'), 450)
  assert.equal(t.parseHHMM('7:30'), 450)
  assert.equal(t.parseHHMM('24:00'), 1440)
  assert.equal(t.parseHHMM('24:01'), null)
  assert.equal(t.parseHHMM('12:60'), null)
  assert.equal(t.parseHHMM('abc'), null)
  assert.equal(t.parseHHMM(''), null)
})

test('자정 이후 경과 분', () => {
  assert.equal(t.seoulMinutesOfDay(morning), 7 * 60 + 5)
})

test('경과 시간 문구', () => {
  const now = new Date(Date.UTC(2026, 11, 15, 3, 0))
  const ago = (min) => t.formatAgo(new Date(now.getTime() - min * 60000), now)
  assert.equal(ago(0), '방금')
  assert.equal(ago(5), '5분 전')
  assert.equal(ago(125), '2시간 전')
  assert.equal(ago(60 * 26), '1일 전')
})
