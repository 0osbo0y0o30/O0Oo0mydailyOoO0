'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const K = require('../src/transit/kakao')
const R = require('../src/route')
const { msAtSeoul } = require('../src/time')
const { mergeSettings } = require('../src/config')
const { skipReasonOf } = require('../src/holidays')

function kroute (steps, totalMin) {
  return {
    properties: { type: 'BUS_AND_SUBWAY', totalTime: totalMin * 60, transfers: steps.filter(s => s[0] !== 'WALKING').length - 1, fare: { value: 1650 } },
    steps: steps.map(([type, min, stops, vehicles]) => ({
      properties: { type, time: min * 60, distance: 100, stops: (stops || []).map(name => ({ name })), vehicles: (vehicles || []).map(name => ({ name, type: '간선' })), guidance: '' },
      path: { points: [[127.0, 37.5], [127.001, 37.501]] }
    }))
  }
}
// 0: 추천(카카오 첫 번째) 50분 / 1: 내가 타는 버스+환승 58분 / 2: 최단 45분
const ROUTES = K.parseRoute({
  status: 'OK',
  properties: { landingURL: 'https://map.kakao.com/link/by/traffic/a' },
  routes: [
    kroute([['WALKING', 4], ['SUBWAY', 40, ['가역', '나역', '다역'], ['4호선']], ['WALKING', 6]], 50),
    kroute([['WALKING', 3], ['BUS', 10, ['앞정류장', '환승역'], ['5530', '3']], ['WALKING', 2], ['SUBWAY', 20, ['환승역', '중간역', '도착역'], ['2호선']], ['WALKING', 5]], 58),
    kroute([['WALKING', 5], ['BUS', 35, ['다른정류장', '도착'], ['9000']], ['WALKING', 5]], 45)
  ]
}).routes
const NOW = msAtSeoul('2026-12-16', 7 * 60 + 10)

test('카카오 경로에 구간 시작 좌표가 붙는다 (메모리용)', () => {
  assert.deepEqual(ROUTES[1].legs[0].start, { lon: 127.0, lat: 37.5 })
})

test('내 경로 저장 형태: 이름만, 시간·좌표 없음', () => {
  const sig = R.signatureOf(ROUTES[1])
  assert.deepEqual(sig.legs, [
    { type: 'BUS', from: '앞정류장', to: '환승역', names: ['5530', '3'] },
    { type: 'SUBWAY', from: '환승역', to: '도착역', names: ['2호선'] }
  ])
  assert.doesNotMatch(JSON.stringify(sig), /sec|min|lat|lon|start/)
  assert.equal(R.cleanPinned({ legs: [{ type: 'WALK', from: 'x' }] }), null)
  assert.equal(R.cleanPinned({ legs: [] }), null)
})

test('내 경로 · 추천 · 최단 고르기 (같은 경로면 합침)', () => {
  const pinned = R.cleanPinned(R.signatureOf(ROUTES[1]))
  const c = R.choices(ROUTES, pinned)
  assert.deepEqual(c.list.map(x => x.labels.join('·')), ['내 경로', '추천', '최단'])
  assert.equal(c.list[0].route, ROUTES[1])
  assert.equal(c.mineMissing, false)
  // 내 경로 없음 → 추천·최단만
  assert.deepEqual(R.choices(ROUTES, null).list.map(x => x.key), ['recommended', 'fastest'])
  // 이번 결과에 내 경로가 없음
  const gone = R.choices([ROUTES[0], ROUTES[2]], pinned)
  assert.equal(gone.mineMissing, true)
  // 내 경로가 곧 최단이면 합침
  const fastPin = R.signatureOf(ROUTES[2])
  assert.deepEqual(R.choices(ROUTES, fastPin).list.map(x => x.labels.join('·')), ['내 경로·최단', '추천'])
})

test('내 경로 찾기: 정류장·역 순서가 같으면 버스 번호가 달라도 찾는다', () => {
  const pinned = R.signatureOf(ROUTES[1])
  pinned.legs[0].names = ['100']
  assert.equal(R.findPinned(ROUTES, pinned), ROUTES[1])
  pinned.legs[1].to = '다른역'
  assert.equal(R.findPinned(ROUTES, pinned), null)
})

test('실시간 반영: 걸어서 못 타는 차는 건너뛰고 환승까지 계산', () => {
  const route = ROUTES[1]
  const rt = [
    { ok: true, times: [{ at: NOW + 2 * 60000, last: false }, { at: NOW + 8 * 60000, last: false }] }, // 버스: 3분 걸어야 함 → 8분 뒤 차
    { ok: true, times: [{ at: NOW + 19 * 60000, last: false }, { at: NOW + 24 * 60000, last: true }] } // 지하철: 8+10+2=20분 뒤 도착 → 24분 차
  ]
  const p = R.timeline(route, rt, NOW)
  assert.equal(p.firstRealtime, true)
  assert.equal(p.leaveBy, NOW + 5 * 60000) // 8분 뒤 버스 - 걷기 3분
  assert.equal(p.legs[0].boardAt, NOW + 8 * 60000)
  assert.equal(p.legs[1].boardAt, NOW + 24 * 60000)
  assert.equal(p.legs[1].last, true)
  assert.equal(p.arriveAt, NOW + (24 + 20 + 5) * 60000)
  assert.equal(R.headline(p, NOW), '07:15 출발 → 07:59 도착 (49분)')
  assert.equal(R.legLine(p.legs[0]), '버스 5530·3 · 앞정류장 07:18')
  assert.equal(R.legLine(p.legs[1]), '2호선 · 환승역 07:34 막차')
})

test('실시간을 못 받으면 카카오 소요시간으로 추정하고 그렇게 쓴다', () => {
  const p = R.timeline(ROUTES[1], [{ ok: false, times: [], error: '공공데이터포털 키 없음' }, { ok: true, times: [] }], NOW)
  assert.equal(p.firstRealtime, false)
  assert.equal(p.arriveAt, NOW + 40 * 60000) // 걷기·탑승 합 (대기 0)
  assert.equal(p.legs[0].note, '공공데이터포털 키 없음')
  assert.equal(p.legs[1].note, '다음 차 정보 없음')
  assert.match(R.headline(p, NOW), /^지금 출발하면 07:50 도착 \(추정, 40분\)$/)
  assert.match(R.legLine(p.legs[1]), / 추정$/)
})

test('지하철 방향은 다음 역 방면으로, 버스는 내 노선만', () => {
  const leg = ROUTES[1].legs[1] // 환승역 → 중간역 → 도착역 (2호선)
  const trains = [
    { line: '2호선', heading: 'X행 - 중간역방면', sec: 120, last: false },
    { line: '2호선', heading: 'Y행 - 반대역방면', sec: 60, last: false },
    { line: '4호선', heading: 'Z행 - 중간역방면', sec: 30, last: false },
    { line: '2호선', heading: 'X행 - 중간역방면', sec: null, last: false }
  ]
  assert.deepEqual(R.subwayTimes(trains, leg, NOW).map(t => (t.at - NOW) / 1000), [120])
  const arr = [{ route: '5530', buses: [{ sec: 300 }, { sec: 900, last: true }] }, { route: '100', buses: [{ sec: 60 }] }]
  assert.deepEqual(R.busTimes(arr, ['5530', '3'], NOW).map(t => (t.at - NOW) / 1000), [300, 900])
})

test('알림 문구', () => {
  const pinned = R.signatureOf(ROUTES[1])
  const c = R.choices(ROUTES, pinned).list
  c[0].plan = R.timeline(c[0].route, [{ ok: true, times: [{ at: NOW + 8 * 60000 }] }, { ok: true, times: [{ at: NOW + 24 * 60000 }] }], NOW)
  const m = R.buildMessage({ dir: 'toWork', nowMs: NOW, main: c[0], others: c.slice(1), mineMissing: false })
  assert.equal(m.title, '출근 · 내 경로 · 07:10')
  assert.match(m.body, /^07:15 출발 → 07:59 도착/)
  assert.match(m.body, /참고: 추천 08:00 · 최단 07:55 도착 \(카카오 예상\)/)
  const e = R.buildMessage({ dir: 'toHome', nowMs: NOW, error: '카카오 키 없음', main: null })
  assert.equal(e.body, '경로 조회 불가 (카카오 키 없음)')
  assert.equal(e.ok, false)
})

test('방향·입력 해석', () => {
  assert.equal(R.dirOf(NOW), 'toWork')
  assert.equal(R.dirOf(msAtSeoul('2026-12-16', 17 * 60)), 'toHome')
  assert.deepEqual(R.parseInput('퇴근 force'), { force: true, dir: 'toHome' })
  assert.deepEqual(R.parseInput('toWork'), { force: false, dir: 'toWork' })
  assert.deepEqual(R.parseInput(''), { force: false, dir: null })
})

test('주말·공휴일 판단', () => {
  assert.equal(skipReasonOf('2026-12-16', null), null)
  assert.equal(skipReasonOf('2026-12-19', null), '주말')
  assert.ok(skipReasonOf('2026-12-25', null))
})

test('설정: 예전 집·회사 위치는 가져오고 이상한 값은 버린다', () => {
  const s = mergeSettings({ places: { home: { name: '집', lat: 37.5, lon: 127 }, work: { lat: 'x' } }, stops: [{}], routes: { toWork: R.signatureOf(ROUTES[1]), toHome: { legs: 'bad' } } })
  assert.deepEqual(s.places.home, { name: '집', lat: 37.5, lon: 127 })
  assert.equal(s.places.work, null)
  assert.equal(s.routes.toWork.legs.length, 2)
  assert.equal(s.routes.toHome, null)
  assert.equal(s.skipHolidays, true)
})

test('환승역: 실시간 목록보다 늦게 도착하면 배차 간격으로 추정', () => {
  const rt = [
    { ok: true, times: [{ at: NOW + 8 * 60000 }] },
    { ok: true, times: [{ at: NOW + 2 * 60000 }, { at: NOW + 8 * 60000 }] } // 6분 간격(2·8·14·20…), 20분 뒤 도착 → 20분 차
  ]
  const p = R.timeline(ROUTES[1], rt, NOW)
  assert.equal(p.legs[1].boardAt, NOW + 20 * 60000)
  assert.equal(p.legs[1].kind, 'estimated')
  assert.equal(p.legs[1].note, '배차 간격 추정')
  assert.equal(R.projectByHeadway([{ at: 0 }], 1), null)
  assert.equal(R.projectByHeadway([{ at: 0 }, { at: 60000 }], 1e6), null) // 간격이 너무 짧음
  assert.equal(R.projectByHeadway([{ at: 0 }, { at: 600000, last: true }], 1e7), null) // 막차
})

test('노선 배지: 지하철 공식색, 버스 유형색 (유형 글자 → 번호 규칙)', () => {
  assert.deepEqual(R.lineStyle({ type: 'SUBWAY', name: '2호선' }), { label: '2', color: '#00A84D' })
  assert.deepEqual(R.lineStyle({ type: 'SUBWAY', name: '신분당선' }), { label: '신분당', color: '#D4003B' })
  assert.equal(R.lineStyle({ type: 'SUBWAY', name: '어딘가선' }).color, '#6B7A8F')
  assert.equal(R.busKind('5530', '간선'), 'trunk')
  assert.equal(R.busKind('100', ''), 'trunk')
  assert.equal(R.busKind('9401', ''), 'express')
  assert.equal(R.busKind('3000', ''), 'branch')
  assert.equal(R.busKind('가나01', ''), 'branch')
  assert.equal(R.busKind('M5107', ''), 'express')
  assert.deepEqual(R.lineStyle({ type: 'BUS', name: '5530·3', vtype: '' }), { label: '5530·3', color: '#53B332' })
  assert.equal(R.kindLabel({ kind: 'realtime' }), '실시간')
  assert.equal(R.kindLabel({ kind: 'realtime', last: true }), '막차')
  assert.equal(R.kindLabel({ kind: 'estimated' }), '추정')
})

test('버스 후보: 카카오 경로 목록에서 같은 정류장 구간의 버스를 모은다', () => {
  const leg = (from, to, names) => ({ type: 'BUS', stops: [from, to], vehicles: names.map(name => ({ name })) })
  const routes = [{ legs: [leg('가정류장', '나정류장', ['100'])] }, { legs: [leg('가정류장', '나정류장', ['200', '100'])] }, { legs: [leg('다른곳', '나정류장', ['300'])] }]
  assert.deepEqual(R.busCandidates(routes, '가정류장', '나정류장'), ['100', '200'])
  const pinned = { legs: [{ type: 'BUS', from: '가정류장', to: '나정류장', names: ['100'] }, { type: 'SUBWAY', from: 'A역', to: 'B역', names: ['2호선'] }], summary: '100 → 2호선' }
  const p2 = R.setLegNames(pinned, 0, ['100', '200', '100', ''])
  assert.deepEqual(p2.legs[0].names, ['100', '200'])
  assert.equal(p2.summary, '100·200 → 2호선')
  assert.deepEqual(R.setLegNames(pinned, 1, ['x']).legs[1].names, ['2호선']) // 지하철 구간은 그대로
})

test('버스 여러 개: 먼저 오는 버스를 타고, 다른 버스의 다음 차를 alt 로', () => {
  const NOW = Date.UTC(2026, 11, 16, 0, 0)
  const route = { steps: [{ type: 'WALKING', sec: 120 }, { type: 'BUS', sec: 600, stops: ['가', '나'], vehicles: [{ name: '100' }] }], legs: [] }
  const rt = [{ ok: true, names: ['100', '200'], times: [{ at: NOW + 60000, route: '200' }, { at: NOW + 4 * 60000, route: '100' }, { at: NOW + 9 * 60000, route: '200' }] }]
  const p = R.timeline(route, rt, NOW)
  assert.equal(p.legs[0].name, '100')
  assert.equal(p.legs[0].boardAt, NOW + 4 * 60000)
  assert.equal(p.legs[0].alt.name, '200')
  assert.equal(p.legs[0].alt.at, NOW + 9 * 60000)
  assert.equal(p.legs[0].alt.arriveAt, p.arriveAt + 5 * 60000)
  assert.match(R.legLine(p.legs[0]), /^버스 100 · 가 \d\d:\d\d \(다음 200 \d\d:\d\d → \d\d:\d\d 도착\)$/)
  // 실시간이 없으면 고른 버스들 이름
  const q = R.timeline(route, [{ ok: false, error: 'x', names: ['100', '200'], times: [] }], NOW)
  assert.equal(q.legs[0].name, '100·200')
})

test('같은 정류장 묶기: 이름이 같고 80m 안인 다른 번호만, 가까운 순', () => {
  const base = { provider: 'seoul', id: '1', name: '앞정류장' }
  const found = [
    { provider: 'seoul', id: '1', name: '앞정류장', lat: 37.5, lon: 127.0 },
    { provider: 'seoul', id: '2', name: '앞정류장', lat: 37.5003, lon: 127.0 }, // 약 33m
    { provider: 'seoul', id: '3', name: '앞정류장', lat: 37.5, lon: 127.0002 }, // 약 18m
    { provider: 'seoul', id: '4', name: '앞정류장', lat: 37.502, lon: 127.0 }, // 약 220m
    { provider: 'seoul', id: '5', name: '다른곳', lat: 37.5, lon: 127.0001 }
  ]
  const c = R.sameStopCandidates(found, base)
  assert.equal(c.located, true)
  assert.deepEqual(c.list.map(s => s.id), ['3', '2'])
  assert.deepEqual(R.sameStopCandidates(found, { ...base, id: '9' }).list.map(s => s.id).sort(), ['1', '2', '3', '4'])
})

test('같은 정류장 묶기: 저장·정리·해제', () => {
  const pinned = { legs: [{ type: 'BUS', from: '앞정류장', to: '환승역', names: ['100'], stop: { provider: 'seoul', id: '1', name: '앞정류장', no: '1' } }, { type: 'SUBWAY', from: '환승역', to: '도착역', names: ['2호선'] }], summary: '100 → 2호선' }
  const s = { provider: 'seoul', id: '2', name: '앞정류장', no: '2' }
  const p = R.setLegStops(pinned, 0, [s, s, pinned.legs[0].stop])
  assert.deepEqual(p.legs[0].extraStops, [s]) // 중복·기본 정류장 제외
  assert.deepEqual(R.legStops(p.legs[0]).map(x => x.id), ['1', '2'])
  assert.equal(p.summary, '100 → 2호선')
  assert.deepEqual(R.setLegNames(p, 0, ['100', '200']).legs[0].extraStops, [s]) // 버스 고르기에도 유지
  assert.equal(R.setLegStops(p, 0, []).legs[0].extraStops, undefined)
})

test('버스 여러 개: 버스마다 소요시간이 다르면 먼저 "도착하는" 버스를 탄다', () => {
  const NOW = Date.UTC(2026, 11, 16, 0, 0)
  const route = { steps: [{ type: 'BUS', sec: 600, stops: ['가', '나'], vehicles: [{ name: '100' }] }, { type: 'WALKING', sec: 60 }], legs: [] }
  // 100: 1분 뒤 타서 20분, 200: 3분 뒤 타서 5분 → 200 이 먼저 도착
  const rt = [{ ok: true, names: ['100', '200'], rides: { 100: 1200, 200: 300 }, times: [{ at: NOW + 60000, route: '100' }, { at: NOW + 3 * 60000, route: '200' }] }]
  const p = R.timeline(route, rt, NOW)
  assert.equal(p.legs[0].name, '200')
  assert.equal(p.arriveAt, NOW + (3 + 5 + 1) * 60000)
  assert.equal(p.legs[0].alt.name, '100')
  assert.equal(p.legs[0].alt.arriveAt, NOW + (1 + 20 + 1) * 60000)
  // 소요시간: 카카오 경로 목록에서 같은 구간의 버스별
  const routes = [
    { legs: [{ type: 'BUS', sec: 300, stops: ['가', '나'], vehicles: [{ name: '200' }] }] },
    { legs: [{ type: 'BUS', sec: 1200, stops: ['가', '중간', '나'], vehicles: [{ name: '100' }, { name: '300' }] }] },
    { legs: [{ type: 'BUS', sec: 900, stops: ['다른', '나'], vehicles: [{ name: '400' }] }] }
  ]
  assert.deepEqual(R.busRideSecs(routes, '가', '나'), { 200: 300, 100: 1200, 300: 1200 })
})

test('지금 위치에서: 내 경로의 남은 구간과 같은 경로만 고른다', () => {
  const leg = (type, stops, names, sec = 600) => ({ type, sec, stops, vehicles: names.map(name => ({ name })) })
  const pinned = { legs: [
    { type: 'BUS', from: '앞정류장', to: '환승역', names: ['100', '200'], stop: { provider: 'seoul', id: '22001', name: '앞정류장', no: '22001' } },
    { type: 'SUBWAY', from: '환승역', to: '도착역', names: ['2호선'] },
    { type: 'BUS', from: '도착역', to: '집앞', names: ['300'] }
  ], summary: '100 → 2호선 → 300' }
  const r = (legs, totalSec) => ({ legs, totalSec, steps: legs })
  // 지하철을 타고 가는 중: 같은 호선 다음 역에서 타는 것으로 나옴 → 2·3번째 구간과 같음
  const riding = r([leg('SUBWAY', ['중간역', '도착역'], ['2호선']), leg('BUS', ['도착역', '집앞'], ['300'])], 1500)
  // 다른 노선을 끼운 경로 / 마지막 버스가 다른 경로 → 내 경로 아님
  const other = r([leg('BUS', ['길가', '도착역'], ['999']), leg('BUS', ['도착역', '집앞'], ['300'])], 900)
  const wrongLast = r([leg('SUBWAY', ['중간역', '도착역'], ['2호선']), leg('BUS', ['도착역', '다른곳'], ['300'])], 800)
  const m = R.matchFromHere([other, wrongLast, riding], pinned)
  assert.equal(m.route, riding)
  assert.equal(m.skipped, 1)
  // 첫 구간은 탄 곳이 달라 저장된 정류장 대신 이름으로, 고른 노선은 그대로
  assert.equal(m.pinned.legs[0].from, '중간역')
  assert.equal(m.pinned.legs[0].stop, undefined)
  assert.equal(m.pinned.legs[1].names[0], '300')
  // 처음부터(집에서) 나온 같은 경로 → 저장된 정류장 그대로
  const full = r([leg('BUS', ['앞정류장', '환승역'], ['200']), leg('SUBWAY', ['환승역', '도착역'], ['2호선']), leg('BUS', ['도착역', '집앞'], ['300'])], 3000)
  const m2 = R.matchFromHere([full], pinned)
  assert.equal(m2.skipped, 0)
  assert.equal(m2.pinned.legs[0].stop.id, '22001')
  // 같은 노선의 다른 정류장에서 타도 인정, 다른 노선이면 아님
  assert.ok(R.matchFromHere([r([leg('BUS', ['옆정류장', '집앞'], ['300'])], 600)], pinned))
  assert.equal(R.matchFromHere([r([leg('BUS', ['옆정류장', '집앞'], ['400'])], 600)], pinned), null)
  assert.equal(R.matchFromHere([riding], null), null)
  // choices: 찾은 경로를 내 경로로
  const c = R.choices([other, riding], m.pinned, riding)
  assert.equal(c.list[0].route, riding)
  assert.deepEqual(c.list[0].labels, ['내 경로'])
  assert.equal(R.headLabel('toHome', true), '퇴근 중 · 지금 위치에서')
  assert.equal(R.headLabel('toWork', false), '출근 · 내 경로')
})
