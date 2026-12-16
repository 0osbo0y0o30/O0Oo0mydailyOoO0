'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const C = require('../src/transit/common')
const B = require('../src/transit/bus')
const Q = require('../src/transit/quota')
const H = require('../src/holidays')

// ── 공통 ──
test('이름 비교: 역·공백·괄호를 무시한다', () => {
  assert.equal(C.normName('강남역 (2호선)'), '강남')
  assert.ok(C.sameName('사당역', '사당'))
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

// ── 버스 ──
test('서울 버스 도착 메시지 해석', () => {
  assert.deepEqual(B.parseArrMsg('2분후[2번째 전]'), { sec: 120, stopsAway: 2, status: 'run' })
  assert.deepEqual(B.parseArrMsg('3분12초후[1번째 전]'), { sec: 192, stopsAway: 1, status: 'run' })
  assert.equal(B.parseArrMsg('곧 도착').sec, 30)
  assert.equal(B.parseArrMsg('운행종료').status, 'end')
  assert.equal(B.parseArrMsg('출발대기').status, 'wait')
})

test('서울 버스: JSON 응답 (ServiceResult 감싸기 유무 모두)', () => {
  const item = { rtNm: '5530', adirection: '사당', arrmsg1: '4분후[2번째 전]', arrmsg2: '12분후[7번째 전]', isLast1: '0', isLast2: '1', firstTm: '0430', lastTm: '2310', term: '8' }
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
  assert.equal(B.parseGgRoutes({ response: { msgBody: { busRouteList: [{ routeName: 11, routeDestName: '범계' }] } } })[0].route, '11')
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
