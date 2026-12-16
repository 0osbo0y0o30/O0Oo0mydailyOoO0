'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const C = require('../src/transit/common')
const K = require('../src/transit/kakao')
const Sub = require('../src/transit/subway')
const B = require('../src/transit/bus')
const Q = require('../src/transit/quota')
const H = require('../src/holidays')

// ── 공통 ──
test('이름 비교: 역·공백·괄호를 무시한다', () => {
  assert.equal(C.normName('강남역 (2호선)'), '강남')
  assert.ok(C.sameName('중앙역', '중앙'))
  assert.ok(C.sameName('판교역동편', '판교역 동편'))
  assert.ok(!C.sameName('강남', '강남구청'.slice(0, 1)))
})

test('인증키: Encoding 키는 그대로, Decoding 키는 인코딩', () => {
  assert.equal(C.encodeKey('ab+c/d=='), 'ab%2Bc%2Fd%3D%3D')
  assert.equal(C.encodeKey('ab%2Bc'), 'ab%2Bc')
})

test('오류 문구에서 키를 지운다', () => {
  const key = 'SECRETKEY+abc/123=='
  const msg = 'GET https://apis.data.go.kr/x?serviceKey=' + C.encodeKey(key) + '&a=1 failed ' + key
  const r = C.redact(msg, [key])
  assert.doesNotMatch(r, /SECRETKEY/)
  assert.match(r, /serviceKey=••••/)
  assert.doesNotMatch(C.redact('http://swopenAPI.seoul.go.kr/api/subway/MYKEY123/json', []), /MYKEY123/)
  assert.doesNotMatch(C.redact('Authorization: KakaoAK abcdef0123', []), /abcdef0123/)
})

test('공공데이터포털 게이트웨이 오류를 한국어로', () => {
  const xml = '<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'
  assert.match(C.publicApiError(xml), /등록되지 않은 인증키/)
  assert.match(C.publicApiError('<returnReasonCode>20</returnReasonCode>'), /활용신청/)
  assert.equal(C.publicApiError('{"ok":1}'), null)
})

test('거리 계산', () => {
  const d = C.distanceM({ lat: 37.5, lon: 127.0 }, { lat: 37.501, lon: 127.0 })
  assert.ok(d > 100 && d < 120)
})

// ── 카카오 ──
function kakaoRoute (steps, totalMin) {
  return {
    properties: { type: 'BUS_AND_SUBWAY', totalTime: totalMin * 60, transfers: steps.filter(s => s[0] !== 'WALKING').length - 1, fare: { value: 1650 } },
    steps: steps.map(([type, min, stops, vehicles]) => ({
      properties: { type, time: min * 60, distance: 100, stops: (stops || []).map(name => ({ name })), vehicles: (vehicles || []).map(name => ({ name, type: '간선' })), guidance: '' }
    }))
  }
}
const KAKAO = {
  status: 'OK',
  properties: { total: 3, landingURL: 'https://map.kakao.com/link/by/traffic/a' },
  routes: [
    kakaoRoute([['WALKING', 4], ['SUBWAY', 40, ['테스트역', '중간역', '도착역'], ['4호선']], ['WALKING', 6]], 50),
    kakaoRoute([['WALKING', 3], ['BUS', 30, ['앞정류장', '환승역'], ['5530', '3']], ['SUBWAY', 20, ['환승역', '도착역'], ['2호선']], ['WALKING', 5]], 58),
    kakaoRoute([['WALKING', 5], ['BUS', 55, ['다른정류장', '도착'], ['9000']], ['WALKING', 5]], 65)
  ]
}

test('카카오 경로 응답을 정리한다', () => {
  const r = K.parseRoute(KAKAO)
  assert.ok(r.ok)
  assert.equal(r.routes.length, 3)
  assert.equal(r.routes[0].totalMin, 50)
  assert.equal(r.routes[1].summary, '5530·3 → 2호선')
  assert.equal(r.landingURL, 'https://map.kakao.com/link/by/traffic/a')
  assert.equal(K.parseRoute({ status: 'NO_RESULTS' }).ok, false)
  assert.match(K.parseRoute({ status: 'STARTNODES_NULL' }).error, /출발지/)
})

test('카카오 장소 검색 결과', () => {
  const r = K.parseSearch({ documents: [{ id: '1', place_name: '어느 회사', road_address_name: '서울 어딘가로 1', x: '127.01', y: '37.51' }, { place_name: '좌표없음' }] })
  assert.equal(r.length, 1)
  assert.equal(r[0].lat, 37.51)
  assert.match(K.searchUrl('회사 이름', { lat: 37.5, lon: 127 }), /query=%ED%9A%8C/)
})

// ── 지하철 ──
const NOW = Date.UTC(2026, 11, 15, 23, 10, 30) // 2026-12-16 08:10:30 KST
const rec = '2026-12-16 08:10:00'
function train (o) {
  return { subwayId: '1004', updnLine: '상행', trainLineNm: '당고개행 - 다음역방면', statnNm: '테스트', bstatnNm: '당고개', barvlDt: '0', recptnDt: rec, arvlMsg2: '', arvlCd: '99', lstcarAt: '0', btrainSttus: '일반', ...o }
}

test('지하철: 남은 시간을 정보 생성 시각만큼 보정한다', () => {
  const r = Sub.parseArrivals({ realtimeArrivalList: [
    train({ barvlDt: '180' }),
    train({ arvlMsg2: '5분 후 (어느역)' }),
    train({ arvlMsg2: '[4]번째 전역 (앞역)' }),
    train({ arvlCd: '2', arvlMsg2: '테스트 출발' }),
    train({ arvlCd: '1', arvlMsg2: '테스트 도착' }),
    train({ updnLine: '하행', trainLineNm: '오이도행 - 앞역방면', barvlDt: '60' })
  ] }, NOW)
  assert.ok(r.ok)
  const secs = r.trains.map(t => t.sec)
  assert.deepEqual(secs, [0, 30, 150, 270, 510]) // 30초 지연 보정, 출발한 열차 제외
  assert.equal(r.trains.find(t => t.sec === 510).kind, 'estimated')
  const dirs = Sub.directionsOf(r.trains)
  assert.equal(dirs.length, 2)
  assert.match(dirs[0].label, /4호선 상행 · 다음역 방면/)
  assert.equal(Sub.trainsFor(r.trains, { subwayId: '1004', updn: '하행' }).length, 1)
})

test('지하철: 서울 밖 역·키 오류', () => {
  const a = Sub.parseArrivals({ status: 500, code: 'INFO-200', message: '해당하는 데이터가 없습니다.' }, NOW)
  assert.equal(a.ok, false)
  assert.ok(a.notCovered)
  assert.match(Sub.parseArrivals({ errorMessage: { code: 'INFO-100', message: '인증키' } }, NOW).error, /인증키/)
  assert.equal(Sub.stationQueryName('중앙역'), '중앙')
  assert.equal(Sub.stationQueryName('서울역'), '서울')
  assert.match(Sub.arrivalUrl('k', '중앙역'), /realtimeStationArrival\/0\/30\/%EC%A4%91%EC%95%99$/)
})

// ── 버스 ──
test('서울 버스 도착 메시지 해석', () => {
  assert.deepEqual(B.parseArrMsg('2분후[2번째 전]'), { sec: 120, stopsAway: 2, status: 'run' })
  assert.deepEqual(B.parseArrMsg('3분12초후[1번째 전]'), { sec: 192, stopsAway: 1, status: 'run' })
  assert.equal(B.parseArrMsg('곧 도착').sec, 30)
  assert.equal(B.parseArrMsg('운행종료').status, 'end')
  assert.equal(B.parseArrMsg('출발대기').status, 'wait')
})

test('서울 버스: JSON 응답 (ServiceResult 감싸기 유무 모두)', () => {
  const item = { rtNm: '5530', adirection: '중앙', arrmsg1: '4분후[2번째 전]', arrmsg2: '12분후[7번째 전]', isLast1: '0', isLast2: '1', firstTm: '0430', lastTm: '2310', term: '8' }
  for (const j of [{ msgHeader: { headerCd: '0' }, msgBody: { itemList: [item, { rtNm: '9000', arrmsg1: '운행종료', arrmsg2: '운행종료' }] } }, { ServiceResult: { msgHeader: { headerCd: '0' }, msgBody: { itemList: item } } }]) {
    const r = B.parseSeoulArrivals(j)
    assert.equal(r[0].route, '5530')
    assert.deepEqual(r[0].buses.map(b => b.sec), [240, 720])
    assert.equal(r[0].buses[1].last, true)
    assert.equal(r[0].lastTm, '23:10')
    if (r[1]) assert.equal(r[1].status, 'end')
  }
  assert.throws(() => B.parseSeoulArrivals({ msgHeader: { headerCd: '3' } }), /정류소/)
})

test('경기 버스: 도착·정류장·노선', () => {
  const r = B.parseGgArrivals({ response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: [
    { routeName: 3, routeDestName: '수원역', predictTime1: 5, predictTime2: 17, locationNo1: 2, remainSeatCnt1: -1, flag: 'PASS' },
    { routeName: '9', predictTime1: '', predictTime2: '', flag: 'STOP' }
  ] } } })
  assert.equal(r[0].route, '3')
  assert.deepEqual(r[0].buses.map(b => b.sec), [300, 1020])
  assert.equal(r[0].buses[0].seats, null)
  assert.equal(r[1].status, 'end')
  const st = B.parseGgStations({ response: { msgHeader: { resultCode: 0 }, msgBody: { busStationList: { stationId: 123, stationName: '어느정류장', mobileNo: ' 12345', x: 127.1, y: 37.4, regionName: '수원' } } } })
  assert.equal(st[0].id, '123')
  assert.equal(st[0].no, '12345')
  assert.equal(B.parseGgStations({ response: { msgHeader: { resultCode: 4 } } }).length, 0)
  assert.equal(B.parseGgRoutes({ response: { msgBody: { busRouteList: [{ routeName: 11, routeDestName: '종점' }] } } })[0].route, '11')
  assert.equal(B.routesFor(r, { routes: ['3'] }).length, 1)
  assert.equal(B.routesFor(r, { routes: [] }).length, 2)
  assert.match(B.ggArrivalUrl('a+b', 7), /serviceKey=a%2Bb&stationId=7&format=json/)
})

test('서울 정류장 검색', () => {
  const r = B.parseSeoulStations({ msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ arsId: '22001', stId: '1', stNm: '어느정류장', tmX: '127.0', tmY: '37.5' }, { arsId: '0', stNm: '가상' }] } })
  assert.equal(r.length, 1)
  assert.equal(r[0].provider, 'seoul')
  assert.equal(B.parseSeoulStations({ msgHeader: { headerCd: '4' } }).length, 0)
})

// ── 호출 한도 ──
test('하루 호출 한도', () => {
  let q = null
  assert.ok(Q.canCall(q, 'seoulBus', '2026-12-16'))
  for (let i = 0; i < 800; i++) q = Q.count(q, 'seoulBus', '2026-12-16')
  assert.equal(Q.canCall(q, 'seoulBus', '2026-12-16'), false)
  assert.ok(Q.canCall(q, 'seoulBus', '2026-12-17')) // 날짜가 바뀌면 초기화
  assert.match(Q.usageText(q, '2026-12-16'), /서울 버스 800\/800/)
})

// ── 공휴일 API ──
test('특일정보 응답 → 공휴일 목록, 그 해는 API 자료를 기준으로', () => {
  const extra = H.parseRestDe({ response: { header: { resultCode: '00' }, body: { items: { item: [
    { locdate: 20290101, dateName: '1월1일', isHoliday: 'Y' },
    { locdate: 20290301, dateName: '삼일절', isHoliday: 'Y' },
    { locdate: 20290305, dateName: '어떤기념일', isHoliday: 'N' }
  ] } } } })
  assert.deepEqual(Object.keys(extra), ['2029-01-01', '2029-03-01'])
  assert.equal(H.holidayName('2029-03-01', extra), '삼일절')
  assert.ok(H.isYearCovered(2029, extra))
  // 2027 자료가 API로 오면 기본 목록 대신 API 목록을 따른다
  const api2027 = { '2027-01-01': '1월1일' }
  assert.equal(H.holidayName('2027-03-01', api2027), null)
  assert.equal(H.holidayName('2027-03-01', extra), '3·1절') // extra 에 2027 없음 → 기본 목록
  const single = H.parseRestDe({ response: { header: { resultCode: '00' }, body: { items: { item: { locdate: 20291225, dateName: '기독탄신일', isHoliday: 'Y' } } } } })
  assert.equal(single['2029-12-25'], '기독탄신일')
  assert.deepEqual(H.parseRestDe({ response: { header: { resultCode: '00' }, body: { items: '' } } }), {})
  assert.match(H.restDeUrl('k', 2027), /solYear=2027/)
})
