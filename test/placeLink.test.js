'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { parseCoordinates, firstUrl, mercatorToWgs84, kakaoRouteURL } = require('../src/placeLink')

// 모두 임의 좌표 (개인 위치 아님)
test('Apple 지도 링크 (공식 Unified Map URL 형식과 옛 형식)', () => {
  const a = parseCoordinates('https://maps.apple.com/place?coordinate=35.123456,129.054321&name=%ED%9A%8C%EC%82%AC')
  assert.deepEqual([a.lat, a.lon, a.name, a.source], [35.123456, 129.054321, '회사', 'apple'])
  const b = parseCoordinates('https://maps.apple.com/?ll=36.5,127.25&q=Office')
  assert.deepEqual([b.lat, b.lon, b.name], [36.5, 127.25, 'Office'])
  assert.equal(parseCoordinates('https://maps.apple.com/frame?center=36.1,128.2').lat, 36.1)
})

test('카카오맵 지도 URL', () => {
  const k = parseCoordinates('https://map.kakao.com/link/map/%EC%97%AD%EC%82%BC,35.5,128.5')
  assert.deepEqual([k.lat, k.lon, k.name, k.source], [35.5, 128.5, '역삼', 'kakao'])
})

test('네이버 지도: lat/lng, c=경위도, c=웹 메르카토르', () => {
  assert.equal(parseCoordinates('https://map.naver.com/?lat=36.2&lng=127.3').lon, 127.3)
  const c = parseCoordinates('https://map.naver.com/p?c=127.3,36.2,15,0,0,0,dh')
  assert.deepEqual([c.lat, c.lon], [36.2, 127.3])
  const merc = parseCoordinates('https://map.naver.com/p?c=14170000.0,4330000.0,15,0,0,0,dh')
  const ref = mercatorToWgs84(14170000, 4330000)
  assert.ok(Math.abs(merc.lat - ref.lat) < 1e-9 && merc.lon > 127 && merc.lon < 128 && merc.lat > 36 && merc.lat < 37)
})

test('구글 지도, 페이지 안 좌표, 그냥 숫자', () => {
  assert.equal(parseCoordinates('https://www.google.com/maps/place/X/@35.9,128.6,17z').lat, 35.9)
  assert.equal(parseCoordinates('{"latitude": 35.1, "longitude": 129.0}').lon, 129.0)
  assert.deepEqual(['lat', 'lon'].map(k => parseCoordinates('위치 35.15, 129.05 입니다')[k]), [35.15, 129.05])
  // 순서가 뒤바뀐 숫자(경도, 위도)는 한국 범위로 보고 바로잡음
  assert.deepEqual(['lat', 'lon'].map(k => parseCoordinates('129.05, 35.15')[k]), [35.15, 129.05])
})

test('좌표가 없으면 null, 링크 찾기', () => {
  assert.equal(parseCoordinates('https://kko.to/abc'), null)
  assert.equal(parseCoordinates('https://naver.me/xyz'), null)
  assert.equal(parseCoordinates(''), null)
  assert.equal(firstUrl('공유합니다 https://maps.apple/p/AbC 확인'), 'https://maps.apple/p/AbC')
})

test('카카오맵 앱 대중교통 길찾기 주소 (공식 URL Scheme)', () => {
  assert.equal(kakaoRouteURL({ lat: 37.5, lon: 127 }, { lat: 37.6, lon: 127.1 }), 'kakaomap://route?sp=37.500000,127.000000&ep=37.600000,127.100000&by=publictransit')
  assert.equal(kakaoRouteURL(null, { lat: 37.6, lon: 127.1 }), null)
  assert.equal(kakaoRouteURL({ lat: 0, lon: 0 }, { lat: 37.6, lon: 127.1 }), null)
})
