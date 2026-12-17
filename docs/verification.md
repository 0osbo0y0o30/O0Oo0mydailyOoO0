# 검증 기록 (Phase 0~2, 0.3·0.4 범위 조정)

작성일: 2026-12-15 · 원칙: 구현 전에 공식 문서로 확인하고, 확인하지 못한 것은 "미확인"으로 남긴다.

표기
- **공식 확인**: 공식 문서 원문을 직접 읽고 확인함
- **기기 확인 필요**: 문서상 가능하지만 실제 아이폰에서 동작을 확인해야 함
- **미확인**: 공식 문서에서 찾지 못했거나 접속하지 못함
- **비공식**: 커뮤니티 글 등 공식이 아닌 출처

> 참고: Scriptable 문서는 `docs.scriptable.app` 에서 **`https://scriptable.app/docs/`** 로 옮겨졌다(기존 주소는 301 이동 후 404).

---

## 1. Scriptable

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| Keychain | 공식 확인 | `set/get/contains/remove`. "Values are securely stored in an encrypted database." `get`은 키가 없으면 오류 → 먼저 `contains`. iCloud 동기화 여부는 문서에 없음(**미확인**) | https://scriptable.app/docs/reference/keychain/ |
| Notification | 공식 확인 | `setTriggerDate`, `setDailyTrigger`, `setWeeklyTrigger`, `schedule()`(수정 후에도 다시 호출), `remove()`, `removePending(ids)`, `allPending()`, `identifier`(같은 값이면 덮어씀), `threadIdentifier`, `userInfo`, `openURL`, `addAction(title,url)`. **`removeAllPending()`은 다른 스크립트 알림까지 지우므로 사용 금지** | https://scriptable.app/docs/reference/notification/ |
| 알림에서 스크립트 실행 | 공식 확인 | `openURL`에 `scriptable:///run/…` URL을 넣으면 탭 시 실행. 실행 시 `args.notification.userInfo` 로 내용 확인 | 위 링크, https://scriptable.app/docs/reference/args/ |
| ListWidget | 공식 확인 | `refreshAfterDate`: "It is not guaranteed that the widget will refresh at exactly the specified date. The refresh rate of a widget is partly up to iOS/iPadOS." 위젯 실행에는 메모리 제한이 있음(수치는 미공개) | https://scriptable.app/docs/reference/listwidget/ |
| **위젯 버튼 (신규)** | 공식 확인 · **기기 확인 완료** | `addButton(title,{id})`, `addToggle`, `addRefreshButton`. "Interactive controls require iOS or iPadOS 17 or later". 버튼을 누르면 위젯 안에서 스크립트가 실행되고 `args.widgetAction.id` 로 구분 → **앱을 열지 않고 출퇴근 기록 가능**. Phase 0 위젯의 "눌러서 테스트" 버튼으로 확인 | https://scriptable.app/docs/reference/listwidget/ , https://scriptable.app/docs/reference/args/ |
| 영역별 탭 URL | 공식 확인 | WidgetStack/Text/Image 의 `url`: "This is only supported in medium and large widgets." | https://scriptable.app/docs/reference/widgetstack/ |
| 다크 모드 | 공식 확인 | `Color.dynamic(light, dark)`. `Device.isUsingDarkAppearance()`는 위젯에서 미지원 | https://scriptable.app/docs/reference/color/ , https://scriptable.app/docs/reference/device/ |
| UITable / Alert | 공식 확인 | `addTextField`, `addSecureTextField`(키 입력용, 가림 표시), `textFieldValue(i)`. **텍스트 입력은 `presentAlert()`에서만** (`presentSheet()`는 입력창 미지원) | https://scriptable.app/docs/reference/alert/ , https://scriptable.app/docs/reference/uitable/ |
| Location | 공식 확인 · 기기 확인 필요 | `current()`, 정확도 설정, `reverseGeocode`. 위젯에서 동작하는지는 문서에 언급 없음 → 실패 시 설정한 집/회사 좌표로 대체 | https://scriptable.app/docs/reference/location/ |
| FileManager | 공식 확인 | `local()` / `iCloud()`. `libraryDirectory()`는 파일 앱에 보이지 않는 장기 보관 위치 → **설정·기록·코드 저장 위치로 사용** | https://scriptable.app/docs/reference/filemanager/ |
| importModule | 공식 확인 · **기기 확인 완료** | 찾는 순서: ①가져오는 파일 기준 상대 경로 ②iCloud Scriptable 폴더 ③앱 그룹 폴더 ④로컬 폴더. "You can specify a file path rather than the name of a file e.g. importModule('/lib/foo')". `libraryDirectory()` 같은 **임의 절대 경로를 받는지는 명시 없음** → 로더는 importModule 실패 시 파일을 직접 읽어 실행하도록 대비했고, 어떤 방식이 쓰였는지 위젯에 표시 | https://scriptable.app/docs/reference/importmodule/ |
| args | 공식 확인 | `queryParameters`(URL), `shortcutParameter`(단축어 Run Script 입력), `widgetParameter`, `notification`, `widgetAction` | https://scriptable.app/docs/reference/args/ |
| URL 스킴 | 공식 확인 | `scriptable:///run/스크립트이름` (이름은 URL 인코딩), `scriptable:///open/…`, `scriptable:///add`. `https://open.scriptable.app/run/…` 도 가능. `URLScheme.forRunningScript()` | https://scriptable.app/docs/reference/urlscheme/ |
| Request | 공식 확인 | `headers`(→ `Authorization: KakaoAK …` 지정 가능), `timeoutInterval`(초), `loadString/loadJSON`, 완료 후 `response.statusCode` | https://scriptable.app/docs/reference/request/ |
| Script | 공식 확인 | `setWidget`, `complete()`, `setShortcutOutput`. `App.close()` 같은 API는 없음 | https://scriptable.app/docs/reference/script/ |
| 스택 안의 버튼·진행 막대 | 공식 확인 | WidgetStack 에도 `addButton`, `addRefreshButton`, `addProgress(value,{style:'linear'})`. "Interactive controls take precedence over a URL on the containing stack." | https://scriptable.app/docs/reference/widgetstack/ |
| WidgetDate | 공식 확인 | `applyTimerStyle()` 로 위젯 안에서 남은 시간이 스스로 줄어듦(갱신 없이) | https://scriptable.app/docs/reference/widgetdate/ |
| Timer | 공식 확인 | `setTimeout` 대신 `Timer.schedule(ms, repeats, fn)`, `invalidate()` → 위치·네트워크 시간 제한에 사용 | https://scriptable.app/docs/reference/timer/ |
| DatePicker | 공식 확인 | `pickTime()`, `pickDate()` → 설정 화면 시각·날짜 입력 | https://scriptable.app/docs/reference/datepicker/ |
| XMLParser | 공식 확인 | XML 응답 파싱용 (서울 버스 API가 XML 전용이라 필요) | https://scriptable.app/docs/reference/xmlparser/ |

## 2. iOS / Apple

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 위젯 갱신 주기 | 공식 확인 | "For a widget the user frequently views, a daily budget typically includes from 40 to 70 refreshes. This rate roughly translates to widget reloads every 15 to 60 minutes" | https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date |
| 단축어 → Scriptable 파라미터 | 공식 확인(Scriptable 측) | "Run Script" 액션 입력값이 `args.shortcutParameter` 로 전달(텍스트·목록·사전) | https://scriptable.app/docs/reference/args/ |
| 위치 도착/출발·Wi‑Fi 자동화의 "즉시 실행" | **미확인** | support.apple.com 이 요청 제한(HTTP 429)으로 열리지 않음. 버전별 Apple 가이드 요약이 서로 다름. 비공식 정보로는 iOS 17 이후 대부분 즉시 실행 가능 → **Phase 3에서 사용자 아이폰으로 확인** | https://support.apple.com/guide/shortcuts/apd602971e63/ios (접속 실패), 비공식: https://matthewcassinelli.com/automations-run-immediately-shortcuts-notifications/ |
| 단축어 URL 실행 `shortcuts://run-shortcut?name=…` | **미확인** | Apple 문서 접속 실패(429). 널리 쓰이는 방식이며 Phase 2에서 기기로 확인 (네이버 지도 길찾기 단축어 연결용) | — |

## 3. 배포 (GitHub)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| raw 캐시 | 직접 확인 | `raw.githubusercontent.com` 응답 헤더 `cache-control: max-age=300` → 브랜치 주소는 최대 5분 늦게 반영 | `curl -sI` 로 확인 |
| 최신 커밋 SHA 조회 | 공식 확인 | `GET /repos/{owner}/{repo}/commits/{ref}` + `Accept: application/vnd.github.sha` → SHA 문자열만 반환 | https://docs.github.com/en/rest/commits/commits |
| 비인증 호출 한도 | 공식 확인 | "The primary rate limit for unauthenticated requests is 60 requests per hour." (IP 기준) → 로더는 **앱 실행 시**와 위젯에서 **6시간에 1번**만 호출 | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api |

→ 로더 설계: 최신 SHA 확인 → SHA 고정 주소에서 `manifest.json`과 번들 다운로드(내용이 바뀌지 않는 주소라 캐시 문제 없음) → 길이·끝 표시 검증 후 교체. SHA 조회 실패 시 브랜치 주소로 대체.

## 4. 날씨 (Open-Meteo)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 시간별 변수 | 공식 확인 | `temperature_2m`, `apparent_temperature`, `precipitation_probability`, `precipitation`, `weather_code`, `wind_speed_10m`, `uv_index`, `is_day` | https://open-meteo.com/en/docs |
| 일별 변수 | 공식 확인 | `temperature_2m_max`, `apparent_temperature_max`, `precipitation_sum`, `precipitation_probability_max`, `uv_index_max`, `sunrise`, `wind_speed_10m_max` 등. 일별 변수를 쓰면 `timezone` 필수 | 위 링크 |
| 시간대 | 공식 확인 | "Any name from the time zone database is supported." → `Asia/Seoul` | 위 링크 |
| 어제 데이터 | 공식 확인 | `past_days` 0–92. **어제 값은 관측값이 아니라 모델값** → UI에 "모델 기준" 표기 | 위 링크 |
| 미세먼지 | 확인(검색 요약) | Air Quality API `pm10`, `pm2_5`, `uv_index`. 한국은 CAMS 전지구 영역(약 45km, 3시간 간격) → 해상도가 거침. 에어코리아를 선택 옵션으로 Phase 1/2에서 재검토 | https://open-meteo.com/en/docs/air-quality-api |
| 이용 조건 | 공식 확인 | "Less than 10'000 API calls per day, 5'000 per hour and 600 per minute." 비상업 용도, 출처 표기 필요 → 앱 정보 화면에 "날씨: Open-Meteo" 표기 | https://open-meteo.com/en/terms |

## 5. 카카오

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 대중교통 경로 | 공식 확인 | `GET https://dapi.kakao.com/v2/routing/publictraffic`, 헤더 `Authorization: KakaoAK {키}`. 필수 `start_x, start_y, end_x, end_y`(경도·위도). 선택 `s_name, e_name, input_coord, output_coord`. **출발시각·정렬 파라미터 없음** | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 응답 | 공식 확인 | `status`(OK/STARTNODES_NULL/ENDNODES_NULL/EQUAL_POINTS/INVALID_REQUEST/NO_RESULTS), `properties.landingURL`(카카오맵 길찾기 화면, 응답 전체에 1개), `routes[].properties.totalTime`(**초**), `transfers`, `fare`, `routes[].steps[]` | 위 링크 |
| 무료 쿼터 | 공식 확인 | 일 쿼터: 대중교통 경로 **1,000건**, 키워드 장소 검색 100,000건. 초과 시 유료(경로 10원/건). "첫 번째로 활성화한 앱에만 무료 쿼터" | https://developers.kakao.com/docs/latest/ko/getting-started/quota |
| **응답 저장 금지 범위** | 카카오 답변 확인 (약관 원문 미확인) | 카카오 측 답변(2026-10-15): 소요시간의 '차이 여부'만 저장하는 것은 가능하나 "API에서 제공한 소요시간 자체를 저장하는 것"은 해당 안 됨 | https://devtalk.kakao.com/t/api/152146 |

→ 설계 결정
- 카카오 응답(소요시간 포함)은 **화면에 표시할 때만 메모리에서 쓰고 파일에 저장하지 않는다.** 위젯 갱신마다 새로 조회하되 쿼터(일 1,000건)를 넘지 않게 호출 간격을 제한한다.
- 개인 통계는 **사용자가 직접 기록한 출발·도착 시각**(위젯 버튼·단축어·수동 입력)만 저장한다. 이는 카카오 응답이 아니므로 별개다.

## 6. 공공 API

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 서울 실시간 지하철 도착 | 공식 확인 | `http://swopenAPI.seoul.go.kr/api/subway/(인증키)/json/realtimeStationArrival/0/5/역명` (json/xml). "현재시각과 recptnDt의 차이 만큼 열차가 더 진행한 것으로 보정해서 사용해야 합니다." 서울시 구간 외 역은 미제공. 하루 1,000건 제한은 **미확인**(키 신청 화면에서 확인) | https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do |
| 서울 버스 도착 | 공식 확인 | 공공데이터포털 15000314, **XML 전용**, 개발계정 1,000건/일. `ws.bus.go.kr/api/rest/arrive/…` (http) → `XMLParser`로 파싱 | https://www.data.go.kr/data/15000314/openapi.do |
| 서울 정류소 정보 | 공식 확인 | 15000303, JSON+XML, `getStationByName`(stSrch) 등 | https://www.data.go.kr/data/15000303/openapi.do |
| 경기 버스 도착 | 확인(검색 요약) | `apis.data.go.kr/6410000/busarrivalservice/v2`, JSON 지원. 정류소는 "경기도_정류소 조회"(15080666) | https://www.data.go.kr/data/15080346/openapi.do |
| 특일정보(공휴일) | 확인(검색 요약) | `apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo` (solYear, solMonth). 키 없을 때를 위해 기본 목록을 코드에 포함 | https://www.data.go.kr/data/15012690/openapi.do |
| 지하철 운행 장애 공지 | 공식 확인(데이터셋 존재) | 서울교통공사_지하철알림정보: 지연·사고·무정차·시간표 변경 공지, 1분마다 갱신, JSON+XML. 세부 파라미터는 Phase 2에서 확인 | https://www.data.go.kr/data/15144070/openapi.do |
| TOPIS 공지 | 미확인 | 서울시 교통 공지 API 후보 (OA-12601) | https://data.seoul.go.kr/dataList/OA-12601/S/1/datasetView.do |

## 6-1. 키 없이 쓰는 지도 링크·공휴일 (Phase 1)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 카카오맵 길찾기 URL | 공식 확인 | `https://map.kakao.com/link/by/{이동수단}/이름,위도,경도/이름,위도,경도`. 이동수단: 자동차 `car`, **대중교통 `traffic`**, 도보 `walk`, 자전거 `bicycle`. 대중교통은 경유지 불가. **API 키 불필요** (사용자의 Claude 위젯 아티팩트에서 쓰던 방식과 같음) | https://apis.map.kakao.com/web/guide/ (지도 URL) |
| 공휴일 목록 | 공식 자료 | 한국천문연구원 달력자료 2026·2027·2028. 2027·2028은 "월력요항 공식 발표 전 자료"(V1.0a, 2026-06-30 생성) → 코드 기본값으로 넣고 Phase 2에서 특일정보 API로 보완. 2027부터 노동절·제헌절 공휴일 반영됨 | https://astro.kasi.re.kr/life/post/calendarData?year=2027 |

| Apple 지도 장소 URL | 공식 확인 · 기기 확인 필요 | `https://maps.apple.com/place?coordinate=위도,경도&name=…` 형식이 공식. 실제 "공유 → 복사" 링크가 이 형식인지, 단축 링크(maps.apple/p/…)를 열면 좌표가 나오는지는 기기 확인 필요 → 링크에서 좌표를 못 찾으면 한 번 열어 최종 주소·페이지에서 다시 찾음 | https://developer.apple.com/documentation/mapkit/unified-map-urls |
| 카카오맵·네이버 공유 링크 | 미확인 | 장소 공유는 단축 링크(kko.to, naver.me)로 장소 ID만 담는 경우가 많아 좌표가 없을 수 있음. 키 없이는 장소 ID → 좌표 변환 불가 → Phase 2 카카오 장소 검색으로 해결 | — |

참고: 사용자의 Claude 위젯 아티팩트("My Daily")를 검토해 모드·우산·옷차림·생활 지수 규칙의 아이디어를 참고했다. 그 파일의 집·회사 좌표는 **저장소에 옮기지 않았다**(개인 위치). 좌표는 앱 설정 화면에서 아이폰 로컬에만 저장한다.

## 7. 사용자 결정 (Phase 0 질문 답변)

- 출퇴근 지역: **서울↔경기** → 서울 버스 API + 경기 버스 API를 함께 사용
- 교통수단: **버스+지하철** → 서울 지하철 실시간 + 버스 실시간
- 근무 기본값: 기상 06:00 / 출발 07:30 / 업무 09:00–18:00 / 점심 12:00–13:00 / 편도 90분 / 여유 10분 / 취침 23:00 (설정 화면에서 변경)
- 배포 브랜치: **main** (작업은 별도 브랜치 → PR → main 병합 후 아이폰 반영)
- 아이폰 자동화 적극 활용. 사용자는 **네이버 지도 단축어("대중교통으로 회사/집 길찾기")**를 이미 사용 중
  - 다른 앱의 위젯을 My Daily 위젯 안에 넣는 것은 iOS 구조상 불가
  - 대신 My Daily 위젯의 한 영역을 탭하면 그 단축어를 실행하도록 연결 가능(`shortcuts://run-shortcut?name=…` — 기기 확인 필요). Phase 2에서 설정 화면에 "길찾기 단축어 이름" 항목 추가 예정

## 8. Phase 0 기기 확인 결과 (2026-12-15, 사용자 아이폰 스크린샷)

- [x] 로더 첫 실행 시 코드 다운로드 성공 (0.0.1, `a7b0b81`, "최신 버전")
- [x] **importModule 이 `FileManager.local().libraryDirectory()` 안의 절대 경로를 받는다** → 화면의 "불러오기 방식: importModule". 대체 실행 경로는 안전장치로 유지
- [x] **위젯 버튼(iOS 17+)이 동작한다** → "버튼 테스트 5회". 앱을 열지 않고 위젯 안에서 기록 가능 → Phase 1 수동 출퇴근 기록을 위젯 버튼으로 구현
- [x] 다크 모드 표시 정상
- [ ] 라이트 모드 표시
- [ ] 버튼 외 영역 탭 시 앱 메뉴 열림
- [ ] 15–60분 간격 자동 갱신

## 9. Phase 2 — 교통 (2026-12-15 공식 문서로 확인)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 카카오 대중교통 경로 응답 구조 | 공식 확인 | `routes[].steps[].properties`: `type`(BUS/SUBWAY/WALKING), `time`(초), `distance`, `stops[].name`, `vehicles[].name/type`, `guidance`. → 첫 탑승 정류장·노선을 알 수 있어 **설정 정류장의 실시간 도착과 연결** 가능 | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 카카오 키워드 장소 검색 | 공식 확인 | `GET /v2/local/search/keyword.json?query=&x=&y=&radius=(≤20000)`, `documents[].place_name/x/y/road_address_name`. 하루 100,000건 | 위 링크 |
| 카카오맵 API 사용 설정 | 공식 확인 | 앱 생성 → [카카오맵] > [사용 설정] 상태 ON. **계정 기준 처음 켠 앱 하나에만 무료 쿼터**. REST API 키는 [앱] > [플랫폼 키] > [REST API 키] (호출 허용 IP는 선택). 무료량 초과 시 HTTP 400, 코드 -10 | https://developers.kakao.com/docs/latest/ko/kakaomap/common , https://developers.kakao.com/docs/latest/ko/app-setting/app |
| 서울 정류소정보조회 | 공식 확인 (활용가이드 docx) | `http://ws.bus.go.kr/api/rest/stationinfo/getStationByName?stSrch=` → `stId, stNm, tmX, tmY(WGS84), arsId`. `getStationByUid?arsId=` → 정류장의 노선별 `rtNm, adirection, arrmsg1/2('2분후[2번째 전]'), traTime1/2(초), isLast1/2, firstTm, lastTm, term`. **`resultType=json` 지원**. headerCd 0 정상, 3 정류소 없음, 4 결과 없음, 8 운행 종료. 개발계정 1,000건/일, 자동승인 | https://www.data.go.kr/data/15000303/openapi.do (서울특별시_정류소정보조회_서비스_활용가이드_20250924.docx) |
| 서울 버스도착정보조회 | 공식 확인 | 노선 기준 기능(getArrInfoByRouteAll 등)만 있음 → 정류장 기준 도착은 위 `getStationByUid` 사용 | https://www.data.go.kr/data/15000314/openapi.do |
| 경기 정류소 조회 v2 | 공식 확인 (페이지 내 명세) | `apis.data.go.kr/6410000/busstationservice/v2/getBusStationListv2?keyword=&format=json` → `stationId, stationName, mobileNo, x, y, regionName`. `getBusStationViaRouteListv2?stationId=` → `routeName, routeDestName` | https://www.data.go.kr/data/15080666/openapi.do |
| 경기 버스도착정보 v2 | 공식 확인 (페이지 내 명세) | `.../busarrivalservice/v2/getBusArrivalListv2?stationId=&format=json` → `routeName, routeDestName, predictTime1/2(분), locationNo1/2, remainSeatCnt1/2(-1 정보없음), flag(RUN/PASS/STOP/WAIT)` | https://www.data.go.kr/data/15080346/openapi.do |
| 서울 실시간 지하철 | 공식 확인 + 기기 확인 필요 | "서울시 이외의 역구간은 미제공 (예, 광명, 서동탄, 춘천 등)". recptnDt 보정 필요. 샘플키로는 '서울'역만. 응답 항목(`barvlDt, arvlMsg2, arvlCd, updnLine, trainLineNm, bstatnNm, lstcarAt`)은 널리 쓰이는 형식 기준으로 구현 → **사용자 키로 연결 테스트에서 확인** | https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do |
| 서울교통공사 지하철 알림정보 | 공식 확인 (페이지 내 명세) | `apis.data.go.kr/B553766/ntce/getNtceList?dataType=JSON&srchStartNoftOcrnYmd=&srchEndNoftOcrnYmd=` → `noftTtl, noftCn, noftOcrnDt, lineNmLst, xcseSitnBgngDt, xcseSitnEndDt, nonstopYn` | https://www.data.go.kr/data/15144070/openapi.do |
| 특일정보(공휴일) | 공식 확인 | 개발계정 10,000건, 자동승인. `getRestDeInfo?solYear=&_type=json` → `locdate, dateName, isHoliday`. 그 해 자료가 오면 코드 기본 목록 대신 API 목록을 기준으로 함 | https://www.data.go.kr/data/15012690/openapi.do |
| 공공데이터포털 오류 | 공식 확인 | 게이트웨이 오류 코드(20 서비스 접근 거부, 22 한도 초과, 30 미등록 키 등)를 한국어로 안내 | 위 각 페이지 "에러코드" 표 |
| http 주소 | **기기 확인 필요** | 서울 버스(`ws.bus.go.kr`)·서울 지하철(`swopenAPI.seoul.go.kr`) 공식 주소가 http. Scriptable `Request` 가 http 를 허용하는지는 연결 테스트로 확인 | — |
| 버스 운행 장애 공식 API | 미확인 | 찾지 못함 → 실시간 도착 이상·소요시간 증가로 대체하고 그 사실을 표시 | — |

→ 설계 결정
- 카카오 경로 응답은 **저장하지 않는다**(테스트로 확인: 앱 실행 후 어떤 파일에도 경로 내용이 없음). 저장하는 것은 하루 호출 수(숫자)뿐.
- 공공 API 응답 중 저장하는 것: 공휴일 목록(30일), 지하철 공지(10분). 실시간 도착은 저장하지 않는다(오래된 도착 시간은 오해를 부름 → 실패 시 "조회 불가").
- 오류 문구는 표시 전에 키 값·`serviceKey=`·`KakaoAK`·지하철 URL의 키 부분을 지운다(`redact`, 테스트 포함).
- 하루 호출 한도를 우리 쪽에서 먼저 센다 (0.2 문서 rules-transit.md 는 0.3에서 삭제)

## 10. 범위 조정 — 0.3 "집 앞 버스 알림" (2026-12-16)

사용자 결정: 길찾기·소요시간은 카카오맵·네이버 지도 앱의 위젯을 쓰기로 하고, My Daily는 **출근할 때 집 앞 버스 알림**만 남긴다.
- 형태: **아이폰 알림** (위젯 없음)
- 시점: 평일 아침 정해 둔 몇 개 시각(예: 07:10/07:20/07:30)에 **단축어 "특정 시간" 자동화**가 스크립트 실행

뺀 것: 위젯 전체, 날씨·어제 비교·우산·옷차림·생활 지수, 근무 상태·진행률·출퇴근 기록, 카카오 경로·장소 검색, 서울 지하철 실시간, 지하철 공지, 지각 위험.
(코드는 git 기록 `1d1460a` 이전에 남아 있음. 다시 필요하면 되살릴 수 있음)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| "특정 시간" 자동화를 묻지 않고 실행 | 공식 확인 | "묻지 않고 자동화를 실행하도록 활성화하기 … '실행 전에 묻기'를 끈 다음 '묻지 않음'". 자동 실행 가능 목록에 **특정 시간**이 있음. (참고: "출퇴근 전" 트리거는 자동 실행 불가) | https://support.apple.com/ko-kr/guide/shortcuts/apd602971e63/9.0/ios/26 , https://support.apple.com/ko-kr/guide/shortcuts/apd690170742/ios |
| 단축어에서 실행한 Scriptable 의 `Notification.schedule()` | **기기 확인 필요** | 트리거 날짜 없이 `schedule()` 하면 바로 표시. 단축어(백그라운드) 실행에서도 표시되는지는 사용자 아이폰에서 확인 | https://scriptable.app/docs/reference/notification/ |
| 같은 `identifier` 로 다시 보내면 바꿔 씀 | 공식 확인 | 알림이 시각마다 쌓이지 않고 최신 1개만 | 위 링크 |
| http 주소 (서울 버스 `ws.bus.go.kr`) | **기기 확인 필요** | 0.2에서 연결 테스트로 확인 예정이던 항목 그대로 | — |

→ 설계 결정
- 알림 문구는 순수 함수(`src/busAlert.js`)로 만들고 Node 테스트로 확인.
- "몇 시에 나가면 되나" = 걷는 시간 이후 도착하는 첫 차 도착 − 걷는 시간. 조회 후 지난 시간도 반영.
- 실시간을 못 받으면 정류장별로 "조회 불가 (이유)". 예전 값·추정값으로 채우지 않음. 버스 도착 응답은 저장하지 않음.
- 자동 실행은 주말·공휴일 건너뜀(설정으로 끔). 단축어 입력 `force` 또는 앱의 "지금 알림 보내기"는 항상 보냄.
- 예전 설정의 출근길 버스 정류장은 자동으로 옮김. 예전 파일(출퇴근 기록·날씨·공지 임시 저장)과 카카오·지하철 키는 앱에서 지울 수 있게 함.

## 11. 범위 조정 — 0.4 "출퇴근 경로 (내 경로·추천·최단)" (2026-12-16)

사용자 결정(0.3 직후): 지하철을 다시 넣고, **최단 / 추천 / 내가 지정한 경로**를 고를 수 있게. 출퇴근 노선은 여러 개지만 실제 환승 방법은 정해져 있음.
- 보는 곳: **알림**(내 경로, 없으면 추천) + **앱**(세 경로 비교) + **위젯**(내 경로만)
- 방향: 출근·퇴근 둘 다
- 내 경로 지정: **카카오 경로 결과에서 골라 고정**

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 카카오 대중교통 경로의 정렬·옵션 | 공식 확인 | 요청 파라미터는 출발·도착 좌표·이름·좌표계뿐. **정렬(최단·최소환승) 옵션 없음, 출발 시각 지정 없음** → "추천" = 응답 첫 번째, "최단" = `totalTime` 최소로 정의 | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 구간 시작 좌표 | 공식 확인 | `steps[].path.points` ([x, y]) → 버스 탑승 정류장 이름과 함께 공공 API 정류장을 300m 안에서 찾는 데 **메모리에서만** 사용 | 위 링크 |
| 지하철 방향 | 설계 | 카카오 구간의 두 번째 정류장(다음 역) = 서울 실시간 `trainLineNm` 의 "○○방면" 과 같으면 그 방향 | — |

→ 설계 결정
- 카카오 응답(소요시간·좌표·경로)은 저장하지 않는다. **"내 경로"로 저장하는 것은 사용자가 고른 구간의 종류, 탑승·하차 정류장·역 이름, 노선 이름**, 그리고 공공데이터포털에서 찾은 버스 정류장 번호뿐(테스트로 확인). 매번 카카오 목록에서 같은 이름 순서의 경로를 다시 찾아 그 시점의 소요시간을 쓴다.
- 내 경로가 이번 목록에 없으면 알림은 추천 경로로 보여 주고 그 사실을 쓴다. 위젯은 내 경로만 보여 주기로 했으므로 안내 문구만.
- 시간 계산: 지금부터 걷기 → 탑승 정류장 도착 시각 이후의 첫 실시간 차 → 카카오 구간 소요 → 환승 걷기 → … 실시간이 없는 구간은 대기 0으로 보고 **추정** 표시. 첫 구간이 실시간이면 "HH:MM 출발"(= 탈 차 − 걷는 시간), 아니면 "지금 출발하면 … (추정)".
- 알림의 다른 경로(추천·최단)는 실시간 조회 없이 카카오 예상 도착만(호출 절약).
- 위젯: 매 갱신마다 카카오 1회 + 구간별 실시간. 한도(카카오 800, 지하철 800, 버스 800 /일, 자체 한도) 안.

## 12. 0.4 기기 확인 결과와 0.4.1 수정 (2026-12-16)

- [x] 앱: 추천·최단 표시, 내 경로 지정, 구간별 탑승 시각 — 카카오맵·네이버 지도 실시간과 비슷
- [x] 위젯: 내 경로 출발·도착 시각
- [ ] 지하철 첫 역·환승역 모두 "추정" → 원인 확인 중 (서울시 밖 역 / 환승역 도착 시각이 실시간 목록 밖)
- [ ] 단축어 ▶ 실행: 화면 멈춤 + "Another script is running" → Scriptable 은 스크립트를 한 번에 하나만 실행. 앱에 My Daily 화면이 열린 채로 단축어를 실행한 것으로 추정 (**기기 재확인 필요**)

0.4.1 변경
- 단축어 실행은 알림창을 띄우지 않고, 오류도 알림으로 알린다(실행 중 화면 표시 금지).
- 단축어 실행에서는 공휴일 네트워크 조회를 하지 않는다(앱 실행 때 갱신, 없으면 기본 목록).
- 단축어 실행의 요청 시간 제한 7초.
- 카카오 응답의 경로 좌표를 구간별 첫 점만 남기고 버린 뒤 해석 → 메모리 절약(단축어·위젯 실행은 메모리 제한이 작음).
- 환승역 도착이 실시간 목록(보통 2대)보다 늦으면, 보이는 열차 간격으로 이어서 추정("배차 간격 추정").

## 13. 단축어 실행 판별 (0.4.2, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 단축어 Run Script 의 실행 위치 | 공식 확인 + **기기 확인 완료** | "Shortcut actions run in the Scriptable app process." → `config.runsInApp` 이 true. 0.4.1 까지는 이를 앱 실행으로 보고 앱 화면(UITable)을 열었음 → 단축어가 끝나지 않고 "Another script is running", 화면 멈춤. 사용자 스크린샷으로 확인 | https://scriptable.app/docs/reference/args/ , https://scriptable.app/docs/reference/config/ |
| `args.shortcutParameter` | 공식 확인 | 단축어에서 넘긴 입력(텍스트·목록·사전·파일) | https://scriptable.app/docs/reference/args/ |

→ 0.4.2: Parameter 가 있으면(비어 있지 않으면) 단축어 실행으로 보고 알림만 보낸다. Parameter 를 **필수**로 안내(`출근`/`퇴근`/`자동`).
- 앱 화면의 실시간(스크린샷): 버스 첫 구간은 실시간, 지하철 환승역은 "배차 간격 추정"·"다음 차 정보 없음" 으로 표시됨 → 0.4.1 추정 방식 동작 확인

## 14. 새 "Run Script" 동작 (0.4.3, 2026-12-16 기기 확인)

- 새 동작 화면: `Run saved script named …`, **Input Type**(None/Text/Numbers/…/Dictionary or List), Allow Long Running, 실행 시 보기, **실행 시 열기**
- [x] Input Type **Text** + "실행 시 열기" 끔 → 앱 화면 없이 알림 도착 (사용자 스크린샷)
- Text 입력이 **목록**(항목 추가 형태)으로 보임 → `args.shortcutParameter` 가 배열일 수 있어 글자·배열·사전 모두 읽도록 수정 (0.4.2는 글자만 읽어 방향 입력이 무시될 수 있었음)

## 15. 날씨 다시 넣기 (0.5.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| Open-Meteo 예보 변수 | 공식 문서 재확인 | hourly `temperature_2m`, `apparent_temperature`, `precipitation_probability`, `precipitation`, `weather_code`, `wind_speed_10m` / daily `temperature_2m_max`, `temperature_2m_min`, `uv_index_max` / `past_days`, `forecast_days`, `timezone`, `timeformat=unixtime`, `wind_speed_unit=ms` 모두 문서에 있음 | https://open-meteo.com/en/docs |
| 키·저장 | 공식 확인(Phase 1 기록과 같음) | 비상업 무료, 키 없음. 카카오와 달리 응답 저장 제한 없음 → 정리한 예보를 `weather.json` 에 30분 재사용 | https://open-meteo.com/en/terms |
| 어제 값 | 설계 | `past_days=1` 은 관측이 아닌 모델값 → 앱에 "어제 값은 관측이 아닌 모델값" 표시 | — |
| 실제 응답 | **기기 확인 필요** | 이 개발 환경에서는 api.open-meteo.com 접속이 막혀 실제 응답을 받아 보지 못함. 응답 해석은 Phase 1 때 기기에서 확인된 코드와 같은 형식 | — |

→ 설계 결정
- 날씨 위치는 집(없으면 회사, 앱에서만 지금 위치). 좌표는 소수 3자리(약 100m)로 보내고 저장소에는 넣지 않음.
- 단축어 알림은 경로와 날씨를 **동시에** 조회(날씨 5초 제한, 캐시 우선). 날씨 실패는 알림을 막지 않는다.
- 위젯 날씨는 Large 에만(사용자 선택). Medium·Small 은 경로만.
- 미세먼지·생활 지수는 이번 범위에서 뺌.

## 16. 위젯 새로고침 버튼 (0.5.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| `ListWidget/WidgetStack.addRefreshButton(title)` | 공식 확인 | "Tapping the button reloads the widget and runs its normal render." iOS·iPadOS 17 이상, 그 크기가 대화형 요소를 지원할 때. "Interactive controls take precedence over a URL on the containing stack" → 버튼은 새로고침, 나머지 영역은 앱 열기 | https://scriptable.app/docs/reference/listwidget/ , https://scriptable.app/docs/reference/widgetstack/ |
| 옛 Scriptable | 설계 | 함수가 없으면 버튼 없이 "갱신은 iOS가 정해요" 문구만 (테스트로 확인) | — |
| 실제 동작 | **기기 확인 필요** | 버튼 모양·위치, 눌렀을 때 다시 조회되는지 | — |

## 17. 0.5.1 기기 확인과 0.5.2 (2026-12-16)

- [x] 새로고침 버튼: 작은·중간·큰·세로로 긴 위젯 모두 표시됨 (사용자 스크린샷)
- [x] 큰 위젯 날씨 2줄 표시 ("5° 이슬비 · 오늘 최고 5° 최저 4°", "어제와 비슷한 기온이에요 · 우산 필요") → 실제 Open-Meteo 응답 해석 확인
- 세로로 긴 위젯이 중간 위젯 모양으로 나와 아래가 비어 있었음 → `config.widgetFamily` 의 `extraLarge`/`extraLargePortrait` 를 큰 위젯으로 보고 날씨 비교표 추가 (값 목록: https://scriptable.app/docs/reference/config/)
- 큰 위젯 아래 빈 곳 → 우산 시간대·옷차림 추가
- 작은 위젯 버튼이 "새로/고침" 두 줄로 접힘 → "갱신"

## 18. 보기 쉽게 다듬기 (0.5.3, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 카운트다운 | 공식 확인 | `WidgetStack.addDate(date)` + `WidgetDate.applyTimerStyle()` — 날짜까지 남은 시간을 iOS가 위젯을 다시 그리지 않고 표시 | https://scriptable.app/docs/reference/widgetdate/ |
| 노선 배지 | 공식 확인 | `WidgetStack.backgroundColor`, `cornerRadius`, `setPadding`, `size` | https://scriptable.app/docs/reference/widgetstack/ |
| 노선색 | 설계 | 서울 지하철 노선 공식색, 서울 버스 유형색(간선 파랑·지선 초록·광역 빨강·순환 노랑). 카카오 `vehicles[].type` 글자가 있으면 그것으로, 없으면 번호 규칙으로 추정. 색은 꾸밈이고 번호·이름 글자를 항상 함께 표시 | — |
| 앱 화면 | 설계 | 경로를 맨 위로, 경로마다 큰 글자 "출발 → 도착"과 "N분 후", 구간은 노선·정류장·시각·실시간/추정 칸으로 나눔. 날씨는 그 아래 | — |
| 실제 모양 | **기기 확인 필요** | 중간 위젯 높이에 3구간 + 버튼이 들어가는지, 카운트다운 칸 너비 | — |

## 19. 카드·카드별 이동, 여러 버스 (0.6.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 스택별 누르기 | 공식 확인 | `WidgetStack.url` 문서: "This is only supported in medium and large widgets. Small widgets can only have a single tap target, which is specified by the url on the widget." (문서 문장은 "when the text is tapped" 로 되어 있으나 WidgetStack 항목) → 카드마다 다른 주소, 작은 위젯은 위젯 전체 하나 | https://scriptable.app/docs/reference/widgetstack/ |
| 버튼과 카드 | 공식 확인 | "Interactive controls take precedence over a URL on the containing stack" → 경로 카드 안 새로고침 버튼은 버튼으로 동작 | 위 링크 |
| 앱 구획 열기 | 설계 | 위젯 주소에 `section=weather|route` → 앱이 그 구획을 맨 위에(UITable 은 원하는 줄로 스크롤하는 기능이 없음) | https://scriptable.app/docs/reference/uitable/ |
| 정류장의 모든 노선 | 공식 확인(이전 기록) | 서울: `getStationByUid` 도착 목록에 정류장 경유 노선 전체, 경기: `getBusStationViaRouteListv2` | 10절·11절 링크 |
| 여러 버스 계산 | 설계 | 고른 버스들의 실시간 도착을 합쳐 걷는 시간 뒤 첫 차를 탐. 다른 버스의 다음 차는 `다음 ○○ HH:MM` 으로 표시. 이후 구간 소요시간은 그날 카카오 경로 기준(추정) | — |
| 문서 규칙 | 사용자 결정 | CLAUDE.md 9장 "카드 중첩 금지" → "카드 한 겹, 카드 안에는 배지 같은 작은 표식만" | — |
| 실제 모양 | **기기 확인 필요** | 중간·큰 위젯 높이, 카드 여백, 카드별 누르기 | — |

## 20. 새로고침 아이콘, 카카오맵 앱 열기, 다크 모드 (0.6.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 글자 없는 새로고침 | 공식 확인 | `WidgetStack.setAction(title, options)`: "Run a widget action when the stack is tapped. Uses the stack contents as the action's appearance on iOS or iPadOS 17 or later." title 은 접근성 이름. → 화살표 SF Symbol 하나만 담은 스택에 `setAction('새로고침', {id:'refresh'})`. 스크립트는 위젯에서 다시 실행되어 평소처럼 그린다. `setAction` 이 없는 버전은 `addRefreshButton('↻')`, 둘 다 없으면 "갱신은 iOS가 정해요" | https://scriptable.app/docs/reference/widgetstack |
| 카카오맵 경로가 안 열림 | 원인 추정 + 공식 대안 | 지금까지는 응답의 `landingURL`(https 웹 주소 `map.kakao.com/link/by/traffic/…`)을 위젯 주소로 썼다. 기기에서 열리지 않았다는 보고 → 카카오맵 **앱** URL Scheme 으로 바꿈: `kakaomap://route?sp=위도,경도&ep=위도,경도&by=publictransit` (카카오맵 6.0.0+, 대중교통은 경유지 미지원). 좌표는 기기 설정의 집·회사, 주소는 저장하지 않음. 앱 화면의 "카카오맵에서 열기"도 같은 주소 | https://apis.map.kakao.com/ios_v2/docs/getting-started/urlscheme/ , landingURL: https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 다크 모드 구획 | 수정 | 위젯: 바탕 `#000000`, 카드 `#232326` + 1pt 테두리 `#48484A`. 앱: 경로 덩어리 `#26262B`, 구획 제목 띠 `#2F2D66`(보라 기운, 라이트는 `#E4E3F7`) | — |

## 21. 같은 정류장 묶기, 카드 곡률 (0.6.2, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 번호가 나뉜 정류장 | 설계 | 공공 API 정류장 검색은 같은 이름의 여러 번호(arsId/stationId)와 좌표를 준다. 같은 자리인데 번호가 둘인 곳과 길 건너편이 모두 "같은 이름·가까운 거리"라 거리만으로는 구분할 수 없음 → **자동으로 묶지 않고** 이름이 같고 80m 안인 후보를 번호·거리·노선 방향(서울 `adirection`, 경기 `routeDestName`)과 함께 보여 주고 사용자가 고른다. 묶은 번호(최대 2곳)는 `extraStops` 로 기기에만 저장, 실시간 조회 때 도착정보를 합친다(기본 정류장 조회가 실패할 때만 오류) | 기존 §서울·경기 버스 API |
| 카드 곡률 | 수정 | 위젯 바깥 여백 12→8, 카드 곡률 12→15 (위젯 모서리 약 22pt − 여백 8 ≈ 같은 중심 곡선). 기기 확인 필요 | — |

## 22. 앱 카드 화면 (HTML, 0.7.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| HTML 화면 | 공식 확인 | `WebView.loadHTML(html, baseURL)`, `present(fullscreen)` ("Promise that is fulfilled when the presented web view is dismissed"), `evaluateJavaScript(javaScript, useCallback)`: useCallback 이 true 면 페이지의 전역 `completion` 이 불릴 때까지 기다리고 그 값을 돌려준다 | https://scriptable.app/docs/reference/webview |
| 누름 → 스크립트 | 설계 | 누를 곳마다 `data-a="동작"`. 화면을 그릴 때마다 `evaluateJavaScript(첫 누름 기다리기, true)` → 동작 처리 → `loadHTML` 로 다시 그림(페이지마다 기다림 한 번). 닫힘은 `present()` 약속과 경쟁(race) | 위 링크 |
| 카드 화면 위에 알림창·설정 표 | **기기 확인 필요** | 동작 처리 중 `Alert`·`UITable.present()` 를 웹 화면 위에 띄운다. 문서에 명시는 없음 → 안 되면 설정 → 앱 화면 → 목록으로. 카드 화면 실행 중 오류가 나면 자동으로 목록 화면 | — |
| 다크 모드 | 설계 | CSS `prefers-color-scheme` + `color-scheme: light dark`. 위젯과 같은 색 체계 | — |
| 개인정보 | 설계 | 화면에는 정류장·역 이름과 시각만. 키·좌표는 넣지 않음, 외부 파일·글꼴을 불러오지 않음(인라인 CSS·SVG) | — |

## 23. 카드 화면 멈춤 수정, 버스 "도착정보 없음" (0.7.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 카드 화면 멈춤 | 기기 보고 → 수정 | 경로 카드 → 메뉴 취소 뒤 카드가 흐린 채로 남고 아무것도 눌리지 않음. 0.7.0 은 동작마다 `loadHTML` 로 페이지를 새로 불러온 뒤 누름 기다리기를 붙였는데, 새 페이지가 다 뜨기 전에 기다리기가 옛 페이지(이미 한 번 눌린 상태)에 붙으면 멈출 수 있다. → `loadHTML` 은 처음 한 번만, 그다음은 `evaluateJavaScript` 로 본문만 바꾸고(`__render`), 판 번호(`data-ver`)가 다르면 다시 시도. 기다리는 사이 누른 것은 줄에 넣었다가 돌려주고, 기다리기 시작할 때 흐린 표시를 지운다. Chromium 에서 누르기→취소→다시 누르기, 옛 판 기다림, 미리 누름을 확인 | https://scriptable.app/docs/reference/webview |
| 고른 버스 중 하나만 나옴 | 진단 추가 | 원인 후보: 조회 정류장 번호에 그 버스가 없음(같은 이름 다른 번호, 번호가 나뉜 곳), 또는 그 시간 운행 없음. 고른 버스가 정류장 도착 목록에 아예 없으면 구간 아래 "○○ 도착정보 없음" 표시. 버스 메뉴에 **정류장 바꾸기(번호로 고르기)**, 버스 고르기에 **직접 입력** 추가. 카카오 경로 응답의 정류장에는 이름만 있고 번호가 없어(공식 문서 Stop: `name` 만) 자동으로 번호를 맞출 수 없음 | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 경기 키 없음 | 수정 | 정류장 검색에서 서울 결과가 있으면 경기 API 오류는 보여 주지 않음 | — |

## 24. 카드 화면: 메뉴를 화면 안 시트로 (0.7.2, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 멈춤 재발 | 기기 보고 | 0.7.1 에서도 경로 카드·내 경로를 한 번 누른 뒤(메뉴·확인창이 뜬 뒤) 다시 누를 수 없음. 공통점은 **웹 화면 위에 iOS 알림창(Alert)을 띄운 뒤**. 추정 원인: 전체 화면 웹 화면 위에 다른 화면을 띄웠다 닫으면 `present()` 약속이 끝난 것으로 처리돼 스크립트가 "화면 닫힘"으로 보고 끝남(문서에 겹쳐 띄우기 동작은 명시 없음) | https://scriptable.app/docs/reference/webview |
| 수정 | 설계 | 카드 화면이 떠 있는 동안에는 **iOS 알림창·표를 하나도 띄우지 않는다**. 메뉴·확인·알림·글자 입력을 웹 페이지 안의 아래쪽 시트로 그린다(`env.ui` → app.js 메뉴 함수들이 사용). 설정(목록 표)은 카드 화면을 닫은 **다음에** 띄우고, 설정을 닫으면 카드 화면을 다시 연다. Chromium 에서 시트 고르기·바깥 누르면 취소·글자 입력 확인 | — |

## 25. 버스별 소요시간 (0.7.3, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 버스마다 도착 시각 | 수정 | 한 구간에 버스를 여러 개 고르면 지금까지는 먼저 오는 차 + 지정한 경로의 소요시간 하나로 계산. → 그때 받은 카카오 경로 목록에서 같은 탑승·하차 정류장 구간의 버스별 소요시간(step `properties.time`, 초)을 모아(메모리에서만, 저장 안 함) 버스마다 (탈 시각 + 소요시간)을 비교해 **먼저 도착하는 버스**를 고른다. 다른 버스는 "다음 ○○ HH:MM → HH:MM 도착"(뒤 구간은 같다고 보고 차이만큼 이동한 추정) | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |

## 26. 설정을 카드 화면 안으로, 호출 줄이기, 위젯 새로고침 표시 (0.8.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 설정 | 수정 | 0.7.2 는 웹 화면 위에 표를 겹치지 않으려고 "닫기 → 설정"이었음. → 설정(장소·키·알림·위젯·앱 화면·정보)을 카드 화면 안의 페이지로. 메뉴·입력은 화면 안 시트. 키 입력은 `type="password"` 칸이고, 값은 completion 으로 스크립트에 넘겨 바로 Keychain 에 저장, 화면에는 다시 넣지 않음(저장됨/없음만) | https://scriptable.app/docs/reference/webview |
| 앱 호출 줄이기 | 수정 | 방향별 조회 결과를 **이번 실행 동안 메모리에만** 90초 기억(방향을 왔다 갔다 해도 다시 부르지 않음). 설정에서 돌아올 때·버스 메뉴 뒤에는 집·회사·키·내 경로가 바뀐 경우에만 다시 조회. 새로고침 아이콘은 항상 다시 조회. 카카오 응답을 저장하지 않는 원칙은 그대로(파일에 쓰지 않음) | — |
| 위젯 호출 줄이기 | 수정 | `refreshAfterDate` 를 시간대별로: 평일 06:00–09:30·16:30–20:30 은 10분, 그 밖 60분, 00–05시 120분, 쉬는 날 60분. 실제 갱신은 iOS 가 정함 | https://scriptable.app/docs/reference/listwidget |
| 새로고침 눌렀는지 | 수정 | `setAction(…, {id:'refresh'})` 로 다시 실행되면 `args.widgetAction.id === 'refresh'` → 아래 줄을 강조색 "✓ 새로 고침함 HH:MM:SS"로(다음 자동 갱신 때 원래대로). 옛 버전의 `addRefreshButton` 은 "The render receives no widget action" 이라 표시 안 됨 | https://scriptable.app/docs/reference/widgetstack |

## 27. 새로고침 버튼 모양 (0.8.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| "새로 고침함" 표시 | 기기에서 안 보임 | 0.8.0 의 `args.widgetAction.id === 'refresh'` 표시가 기기에서 나오지 않음 → `setAction` 으로 다시 실행될 때 widgetAction 이 넘어오지 않는 것으로 보임(문서는 addButton 에만 명시). 표시는 남겨 두되 의존하지 않음 | https://scriptable.app/docs/reference/widgetstack |
| 버튼 모양 | 수정 | 사용자 요청(카카오맵 위젯처럼): 회색 동그라미(26pt, 중간 위젯 22pt) 안에 화살표. `setAction` 은 "스택 내용을 버튼 모양으로" 쓰므로 누르는 동안 iOS 가 흐리게 표시 → 눌린 것이 보임. 기기 확인 필요 | 위 링크 |

## 28. 근무 상태(야근·반차 등)와 출퇴근 중 지금 위치에서 경로 (0.9.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| `Location.current()` | 확인 | GPS·Wi-Fi·셀룰러로 위치를 받고, 위도·경도·고도와 **수평·수직 정확도(m)** 를 돌려준다. 처음 쓸 때 권한을 묻고, 거부하면 위치를 못 받는다. 정확도가 1km보다 나쁘면 쓰지 않음 | https://scriptable.app/docs/reference/location |
| 위젯에서 위치 | 기기 확인 필요 | 위젯 실행 중 위치는 iOS 위치 권한이 "앱 또는 위젯을 사용하는 동안"일 때만. 못 받으면(거부·시간 초과 4초) 위치 없이 근무시간으로만 방향을 정하고 출발지 기준으로 계산 | 위 링크 |
| 출퇴근 시간대 | 설계 | 근무시간에서 계산: 출근 = 시작 2시간 전~시작, 퇴근 = 끝~2시간 뒤 (기본 09:00–18:00 → 07:00–09:00 / 18:00–20:00, 사용자 확인). 오전 반차 = 점심 끝 출근, 오후 반차 = 점심 시작 퇴근, 야근 = 입력한 퇴근 시각(없으면 3시간 뒤) | — |
| 방향 | 설계 | 회사 400m 안 → 퇴근(야근이어도), 집 400m 안 → 출근(반차로 늦게 나가거나 저녁이면 내일 출근), 그 밖(이동 중) → 그 방향 시간대, 위치 모름 → 근무 시작·끝의 가운데 시각(기본 13:30) 전이면 출근. 예전의 "14시 기준"을 대신함 | — |
| 지금 위치에서 | 설계 | 이동 중이고 그 방향 시간대(+1시간 여유)일 때만 지금 위치 → 목적지로 카카오 경로를 받고, **내 경로의 뒤쪽 구간들과 차례로 같은 것**(종류·하차 정류장/역, 둘째 구간부터는 탑승 정류장도; 첫 구간은 노선이 같으면 다른 곳에서 타도 인정)만 쓴다. 없으면 다른 경로로 바꾸지 않고 출발지 기준으로 다시 조회하고 그 사실을 표시(카카오 2회) | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 위치 저장 | 없음 | 위치는 실행 중 메모리에서만(앱은 1분 동안 다시 씀). 파일에는 근무 상태·날짜·휴가 기간만(`day.json`). 카카오에는 소수 넷째 자리(약 10m)로 줄여 보냄. CLAUDE.md §6 "이동 경로는 저장하지 않는다" | — |
| 단축어 알림 | 설계 | 재택·출장·연차·쉬는 날 → 안 보냄. 그 밖엔 그 방향 시간대 앞뒤 1시간(기본 06:00–10:00 / 17:00–21:00) 안에서만 보냄 → 반차·야근 날 원래 시각 알림은 건너뛰고, 야근용 늦은 자동화는 평소엔 건너뜀. `force` 는 항상 보냄. 하루짜리 상태는 다음 날 자동 해제 | — |
| 위젯 갱신 요청 | 수정 | 시간대 앞뒤 1시간은 10분, 그 밖 60분, 00–05시 120분, 출퇴근 안 하는 날 60분 (야근·반차면 같이 밀림) | https://scriptable.app/docs/reference/listwidget |

## 29. 정한 뒤 고치기 (0.9.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 보고 | 재현 안 됨 | "직접 입력한 버스 삭제 불가", "같은 정류장 묶기 해제 불가". 가짜 Scriptable 환경(카드 화면)에서는 해제·풀기가 저장됨. 앱에서 바꿔도 위젯은 iOS 갱신 때까지 예전 내용이라 안 바뀐 것처럼 보였을 가능성, 그리고 ●/○ 누르기·"묶은 정류장 풀기"가 눈에 잘 안 띄었던 것으로 판단 | — |
| 수정 | 설계 | 버스 구간 메뉴에 지금 상태(조회 정류장 번호·탈 버스)를 보여 주고 **버스 빼기: 번호**, **묶음 풀기: 정류장(번호)** 를 하나씩. 탈 버스 고르기에서 직접 넣은 버스는 해제하면 목록에서도 지움. 내 경로 줄은 해제만 → 다시 고르기/해제 메뉴. 휴가 기간은 지우기만 → 바꾸기/지우기. 저장 후 "위젯은 ⟳ 누르면 바로" 안내 | — |

## 30. 위젯 배경 투명(유리) (0.10.0, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| `ListWidget.backgroundStyle` | 확인 | `"transparent"` 로 두면 홈 화면 배경화면이 비친다. **iOS·iPadOS 27.2 이상**. "홈 화면 모양에 따라 iOS 가 자체 테두리나 유리 효과를 입힐 수 있다". 기본값 `"default"` 는 배경색·이미지·그라데이션 사용. 지원되는 위젯에서는 transparent 가 그 배경들을 대신함. 유리 질감·흐림을 스크립트가 정하는 API 는 없음 | https://scriptable.app/docs/reference/listwidget |
| iOS 버전 확인 | 확인 | `Device.systemVersion()` 으로 27.2 이상일 때만 적용. 낮은 버전은 예전 단색 그대로(카드도 불투명) | https://scriptable.app/docs/reference/device |
| 반투명 카드 | 설계 | `new Color(hex, alpha)` 로 카드(밝게 32% / 어둡게 10% 흰색)·테두리·새로고침 버튼을 반투명하게 → 배경화면·유리 효과를 가리지 않음. 배경화면 밝기를 알 수 없어 보조 글자 대비를 높임(밝게 #3A3A3C, 어둡게 #D1D1D6). 노선 배지·상태 글자는 그대로 | https://scriptable.app/docs/reference/color |
| 설정 | 설계 | 앱 설정 → 위젯 → 위젯 배경: 기본 / 투명(유리). 기본값은 기본. 실제 모양은 기기 확인 필요 | — |

## 31. 설정 줄 글자 잘림·줄바꿈 (0.10.1, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 보고 | 기기 사진 | 값이 "투명(유..."처럼 잘리고, 설명이 제목 칸 폭에 맞춰 갑자기 두 줄이 됨 ("오늘 호출 수"도 잘림) | — |
| 수정 | 설계 | 줄을 격자로: 첫 줄 = 제목 · 값(잘리지 않게 오른쪽에 통째로) · >, 둘째 줄 = 설명(전체 폭, 항상 한 줄, 넘치면 …). 설명 글을 짧게. 긴 값(오늘 호출 수)은 제목 아래 줄에 항목마다 한 줄. 내 경로 카드의 버스 줄은 제목 "버스", 정류장 번호·이름은 설명 줄로. iPhone 폭(393pt) Chromium 화면으로 확인 | — |

## 32. 유리 배경 가독성, 시각별 비교 칸 (0.10.2, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 보고 | 기기 사진 | 투명(유리) 배경에서 카드가 너무 옅어 글자(특히 보라 머리글·파란 우산 줄)가 배경화면에 묻히고, 카드 세로 테두리가 잘 안 보임. 위젯 바깥 테두리·유리 효과는 iOS 가 그림(스크립트로 못 바꿈) | https://scriptable.app/docs/reference/listwidget |
| 수정 | 설계 | 유리 배경일 때 카드를 더 불투명하게(밝게 흰색 72%, 어둡게 #1C1C1E 62%), 테두리를 진하게(밝게 흰색 95%, 어둡게 흰색 32%, 두께 1.5). 새로고침 버튼도 같은 바탕 | https://scriptable.app/docs/reference/color |
| 시각별 비교 | 수정 | 글자 표 → 아침·점심·저녁·밤 4칸. 칸마다 그 시각 하늘 아이콘(SF Symbol, 18시 이후 밤 아이콘), 비 확률 30% 이상이면 %, 기온, 전날보다 ↑/↓ 몇 도(색 + 화살표 + 글자, 비슷하면 "비슷"), 전날 기온 | https://scriptable.app/docs/reference/sfsymbol |

## 33. 호출 수 줄이기 (0.10.3, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 보고 | 기기 사진 | 하루 호출: 서울 지하철 800/800(자체 한도에 닿아 이후 지하철 "추정"), 서울 버스 644/800, 카카오 512/800, 경기 버스 69. 원인: 퇴근 경로 지하철 3구간 × 위젯 2~3개(각자 10분마다) × 앱의 경로 3개 조회 × 새로고침 | — |
| 한도 | 유지 | 사용자 결정: 자체 한도 800 유지(서울 지하철 공식 1,000건은 문서로 미확인) | — |
| 먼 구간 | 수정 | 지금부터 탈 때까지(카카오 소요시간 합) 지하철 20분, 버스 30분 넘게 남은 구간은 실시간을 부르지 않고 "추정"(…분 넘게 남아 카카오 시간 기준). 실시간 목록은 보통 다음 2대까지라 그만큼 뒤의 차는 어차피 잡히지 않음 | https://data.seoul.go.kr/dataList/OA-12764/F/1/datasetView.do |
| 실시간 공유 | 수정 | 버스 정류장·지하철 역별 도착 정보(받은 시각 포함)를 `live.json` 에 **1분 동안만** 두고 위젯 여러 개·앱이 같이 씀(1분 지나면 버리고 다시 받음, 호출 수에 안 셈). 시각은 받은 시각 기준으로 계산해 밀리지 않음. 카카오 경로 응답은 여전히 저장하지 않음(정책) | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 경기 버스 | 수정 | "경기 버스 69"는 성공이 아니라 **시도 횟수**(서울·경기 동시 검색, 실패해도 셈). 활용신청·인증 오류(코드 20/30, SERVICE_ACCESS_DENIED 등)가 나면 `apis.json` 에 표시하고 7일 동안 경기 검색을 건너뜀. 연결 테스트에서 경기 버스가 성공하면 바로 다시 사용 | https://www.data.go.kr/data/15080666/openapi.do |

## 34. 위젯 날씨 상세 위쪽 (0.10.4, 2026-12-16)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 요청 | 수정 | "내일 날씨 상단 글부분도 심심함" → 우산·옷차림 줄을 **아이콘 칸(옅은 색 둥근 네모 안 SF Symbol) + 굵은 제목 + 작은 설명** 두 줄로. 아이콘 칸은 카드 안 작은 표식(§9 규칙: 카드 안 카드 아님) | — |
| 우산 줄 | 수정 | 제목 = 상태("우산 필요" 등, 글자로 상태를 말함), 설명 = 해당 구간(출근길·점심·퇴근길) · 비 시작·끝 시각. 필요 이상이면 파란색. 필요 없으면 회색 아이콘 + "비 소식 없음" | — |
| 옷차림 줄 | 수정 | `tshirt` 아이콘, 첫 줄 굵게, 둘째 줄 작게 | https://developer.apple.com/sf-symbols/ |
| 시각별 칸 아이콘 | 수정 | 하늘 코드가 구름·해여도 비 올 확률 60% 이상이면 비 아이콘(`cloud.rain`, 밤 `cloud.moon.rain`). 해 아이콘 옆에 97% 가 같이 나오던 어긋남 해소 | https://open-meteo.com/en/docs |

## 35. 출퇴근 시간 자동 기록·통계 (0.11.0, 2026-12-17)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 사용자 요청 | 구현 | "출퇴근시간 통계 자동기록" → 단축어 위치 자동화 + 위젯·앱 위치 추정 + 직접 고치기, 통계 화면 | — |
| 단축어 위치 자동화 | 설계 | "떠날 때/도착할 때" 자동화 → Run Script(My Daily), Text 입력 `집 출발`·`회사 도착`·`회사 출발`·`집 도착` → 시각만 기록, 알림 없음. **즉시 실행 가능 여부는 여전히 미확인**(§4 표 46행) → 사용자 아이폰에서 확인. 안 되면 위치 추정·직접 기록으로 대체 | https://support.apple.com/guide/shortcuts/apd602971e63/ios |
| 기록 시간 제한 | 설계 | 출근 사건: 출근 시간대 2시간 전~3시간 뒤, 퇴근 사건: 퇴근 시간대 3시간 전~5시간 뒤. 쉬는 날·재택·연차·출장은 기록 안 함(휴일 근무는 기록) | — |
| 위치 추정 | 설계 | 출퇴근 시간대에 위젯·앱·단축어가 이미 확인하는 위치(§29, 새 위치 요청 없음)의 집/회사/밖이 바뀌면 그 사이 가운데 시각, 오차 = 간격 절반. 집→회사로 바로 넘어가면 오차 = 간격 전체 | — |
| 믿는 순서 | 설계 | 직접 > 단축어 > 위치 추정. 출발은 나중 것, 도착은 처음 것 | — |
| 통계 | 설계 | 최근 7·30일 평균, 보통 출발·도착 시각, 요일별. 기록 4번 이상이면 가운데 값에서 max(15분, 30%) 넘게 벗어난 날을 튀는 날로 빼고 따로 표시. 오차 15분 초과·5분 미만·4시간 초과는 제외 | — |
| 개인 통계 사용 | 구현 | 경로 조회 불가일 때 알림·앱에 "내 기록 평균 N분 → … (개인 통계 추정)". 30일 기록 3번 이상일 때만. 실시간·카카오 값이 있으면 그대로 그것을 씀 | — |
| 저장·개인정보 | 확인 | `commute.json`(기기 로컬): 날짜별 사건 시각(분)·방법·오차, 오늘의 "마지막으로 본 곳"(집/회사/밖 + 시각)만. 좌표·경로 없음, 120일 뒤 삭제. 카카오 응답은 저장하지 않음(§2 정책) | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |

## 36. 일정 경로 1단계 — 미리 알림·캘린더 읽기, 등록, 앱 카드 (0.12.0, 2026-12-17)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| 문서 주소 | 확인 | Scriptable 문서는 `https://scriptable.app/docs/reference/…` (예전 docs.scriptable.app 경로는 404) | https://scriptable.app/docs/ |
| Reminder | 공식 확인 | 속성: calendar, completionDate, creationDate, dueDate, dueDateIncludesTime, identifier, isCompleted, isOverdue, notes, priority, title. **위치 속성 없음** → 목적지는 앱에서 고름. `incompleteDueBetween(start, end, calendars)` 사용 | https://scriptable.app/docs/reference/reminder/ |
| CalendarEvent | 공식 확인 | startDate, endDate, isAllDay, **location(string)**, notes, title, identifier. `between(start, end, calendars)` (calendars 기본 = 전체) | https://scriptable.app/docs/reference/calendarevent/ |
| 반복 일정 ID | 설계 | 캘린더 반복 일정은 같은 identifier 일 수 있어 `cal:ID@날짜` 로 구분. 반복 미리 알림은 다음 회차로 넘어가면 같은 등록이 따라감 | — |
| 접근 권한 | **기기 확인 필요** | 처음 읽을 때 iOS 허용 창(캘린더는 iOS 17부터 "전체 접근" 필요할 수 있음). 거부 시 오류 → 안내 문구 | — |
| 위젯에서 읽기 | **기기 확인 필요** | 등록 일정이 있으면 위젯 실행 때 시험으로 읽고 결과(ok/오류)만 `apis.json` 에 → 설정 "위젯에서 일정 읽기". 다음 단계(위젯 표시) 설계에 반영 | — |
| 카카오 경로 | 공식 확인(§3) | 출발 시각 파라미터 없음 → 권장 출발 = 일정 − 여유 − **지금 조회 기준** 소요시간, "카카오 예상 · 지금 조회 기준" + 구간 "추정" 표시. 응답 저장 안 함 | https://developers.kakao.com/docs/latest/ko/kakaomap/rest-api |
| 호출 절약 | 설계 | 다음 일정 하나만, 24시간 안일 때만, 앱을 열거나 새로고침할 때 카카오 1번 | — |
| 자동 출발지 | 설계 | 2시간 안 + 위치 있음 → 지금 위치(소수 넷째 자리로 줄여 카카오에만), 그 날 근무 시간 안 → 회사, 그 밖(재택·휴가·주말 포함) → 집 | — |

## 37. 일정 경로 2단계 — 위젯·출발 알림, 선택 창 디자인 (0.13.0, 2026-12-17)

| 항목 | 결과 | 내용 | 출처 |
|---|---|---|---|
| Notification 예약 | 공식 확인 | `setTriggerDate(date)` 로 그 시각에 울림, 같은 `identifier` 로 다시 예약하면 바뀜("To reschedule a notification, use the identifier of an existing notification"), `Notification.removePending(ids)` 로 예약 취소 | https://scriptable.app/docs/reference/notification/ |
| 알림 중복 방지 | 설계 | 식별자 `mydaily.trip.<일정>.<15/0>`. 예약 시각이 지나면 울린 것으로 보고 `sent` 표시 → 다시 안 보냄. 일정 시각이 바뀌거나 목적지·출발지·여유를 고치면 새로. 완료·삭제·해제 시 예약 취소 | — |
| 위젯 우선순위 | 사용자 결정 | 권장 출발 90분 전 ~ 일정 시각 일정 경로, 출퇴근 시간대(근무 계획 기준, 여유 없이)에는 출퇴근 우선 + 큰 위젯 한 줄 | — |
| 위젯 호출 | 설계 | 일정 4시간 안일 때만 카카오 1번/갱신, 일정 경로를 보여 줄 때는 출퇴근 경로 조회 안 함. 3시간 안이면 갱신 요청 10분 | — |
| 위젯에서 일정 읽기 | 기기 확인 필요 | 매 갱신 때 읽어 보고 ok/오류만 저장 → 설정 카드에 표시. 안 되면 저장된 제목·시각 사용 | — |
| 선택 창 | 수정 | 사용자 요청 "선택지 선택창도 더 꾸며주면" → 손잡이, 왼쪽 정렬 제목, 묶음 목록(번호·굵은 글자·작은 설명·›), 여러 개 고르기는 동그라미 체크, 지우기·해제는 빨강, 확인 하나뿐이면 큰 버튼, 긴 안내는 상자, 취소 따로 | — |
