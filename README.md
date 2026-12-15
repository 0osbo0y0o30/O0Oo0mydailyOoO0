# My Daily

아이폰 홈 화면용 개인 생활 비서 위젯입니다. [Scriptable](https://scriptable.app/) 앱 위에서 동작합니다.
현재 시간·요일·날씨·근무 상태·출퇴근 교통을 종합해 "지금 필요한 정보"를 보여주는 것이 목표입니다.

> 현재 단계: **Phase 2 — 교통 (카카오 경로 + 서울·경기 버스·서울 지하철 실시간, 지각 위험)**

## 설치

1. [설치 1단계 — Scriptable 설치하고 위젯 올리기](docs/setup-01-scriptable.md)
2. [설치 2단계 — 교통 API 키 받기 · 정류장·역 등록](docs/setup-02-api-keys.md)
3. 설치 3단계 — 출퇴근 자동화 단축어 (Phase 3에서 추가 예정)

문제가 생기면 [문제 해결](docs/troubleshooting.md)을 보세요.

## 개인 정보

- 이 저장소는 **공개**입니다. API 키·집/회사 위치·정류장 정보는 저장소에 들어가지 않습니다.
- API 키는 아이폰의 **Scriptable Keychain**에, 설정과 기록은 아이폰 **로컬 파일**에만 저장됩니다.
- 아이폰에 붙여넣는 [로더](loader/MyDailyLoader.js)에는 저장소 주소 외의 정보가 없습니다.

## 구조

```
loader/MyDailyLoader.js  아이폰에 붙여넣는 유일한 파일. GitHub에서 최신 코드를 받아 실행
manifest.json            버전과 배포 파일 정보 (빌드 시 자동 갱신)
dist/mydaily.js          src/ 를 하나로 묶은 배포 파일 (자동 생성, 직접 수정 금지)
src/                     실제 코드 (main.js 진입점, 순수 로직은 Scriptable 없이 테스트 가능)
test/                    Node 테스트 (로더는 가짜 Scriptable 환경에서 시험)
tools/                   빌드·비밀 정보 점검 스크립트
docs/                    설치 안내, 검증 기록, 원본 요구사항
```

## 개발

```bash
node tools/build.js          # src/ → dist/mydaily.js, manifest.json 갱신
node tools/check-secrets.js  # 키처럼 보이는 문자열 점검
npm test                     # Node 테스트
npm run check                # 위 세 가지 모두 (커밋 전에 실행)
```

`src/` 를 고친 뒤에는 반드시 빌드해서 `dist/` 와 `manifest.json` 을 함께 커밋해야 아이폰에 반영됩니다. (테스트가 이를 확인합니다)

## 데이터 출처

- 날씨·미세먼지: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
- 공휴일: [한국천문연구원 달력자료](https://astro.kasi.re.kr/life/post/calendarData)
- 교통·장소: 카카오맵 API(경로·장소 검색), 서울 열린데이터광장(지하철 실시간), 공공데이터포털(서울·경기 버스, 특일정보, 서울교통공사 알림정보)

자세한 검증 결과와 공식 문서 링크는 [docs/verification.md](docs/verification.md), 화면의 판단 기준은 [날씨·생활](docs/rules-weather.md), [교통·지각 위험](docs/rules-transit.md)에 있습니다.
