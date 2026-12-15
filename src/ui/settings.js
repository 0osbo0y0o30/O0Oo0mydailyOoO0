// 설정 화면 (Scriptable 전역 사용: Location 등)
// 개인 설정은 이 아이폰의 로컬 파일에만 저장된다. 저장소·로그·위젯에 좌표를 표시하지 않는다.

const K = require('./kit')
const { SCHEDULE_TIME_KEYS, SCHEDULE_LABELS, validateSchedule } = require('../config')
const { updateStatusText } = require('../status')
const { formatKoreanDate, formatTime } = require('../time')
const Sec = require('../secrets')
const { renderTransitSettings, searchPlace } = require('./transit')

const TIME_ORDER = ['wake', 'leave', 'start', 'lunchStart', 'lunchEnd', 'end', 'overtimeEnd', 'bed']

async function editSchedule (env, view, key) {
  const s = env.settings()
  let v
  if (SCHEDULE_TIME_KEYS.includes(key)) {
    v = await K.pickTime(s.schedule[key])
  } else {
    const t = await K.ask(SCHEDULE_LABELS[key], '숫자만 입력 (분)', String(s.schedule[key]), '예: 90')
    if (t == null) return
    const n = Number(t.trim())
    if (!Number.isFinite(n) || n < 0 || n > 300) return K.notice('저장하지 않았어요', '0~300 사이 숫자를 입력해 주세요')
    v = Math.round(n)
  }
  if (v == null) return
  const next = { ...s, schedule: { ...s.schedule, [key]: v } }
  const errors = validateSchedule(next.schedule)
  if (errors.length) return K.notice('저장하지 않았어요', errors.join('\n'))
  env.saveSettings(next)
  await view.reload(false)
}

/**
 * 지도 앱 링크(또는 좌표 글자)로 집·회사 저장. 설정 화면과 공유 시트에서 함께 쓴다.
 * @returns {Promise<boolean>} 저장했는지
 */
async function savePlaceFromText (env, which, text) {
  const { resolvePlaceText } = require('../data')
  const label = which === 'home' ? '집' : '회사'
  const p = await resolvePlaceText(text)
  if (!p) {
    await K.notice('좌표를 찾지 못했어요',
      '이 링크에는 위치 좌표가 없어요.\n\nApple 지도에서 장소 → 공유 → "복사"로 받은 링크가 가장 잘 돼요. ' +
      '카카오맵·네이버 지도 장소 링크는 좌표가 빠져 있는 경우가 있어요. 카카오 키를 넣었다면 "이름으로 검색"을 써 보세요.')
    return false
  }
  return savePlacePoint(env, which, p)
}

/** 좌표 하나를 확인 → 이름 → 저장 (링크·검색 공통) */
async function savePlacePoint (env, which, p) {
  const { describePoint } = require('../data')
  const label = which === 'home' ? '집' : '회사'
  const lat = Math.round(p.lat * 1e5) / 1e5
  const lon = Math.round(p.lon * 1e5) / 1e5
  const where = await describePoint(lat, lon)
  for (;;) {
    const i = await K.choose(label + ' 위치 확인', ['이 위치로 저장', '지도에서 확인하기'],
      (p.name ? p.name + '\n' : '') + (where || '주소 확인 불가') + '\n(좌표는 이 아이폰에만 저장돼요)')
    if (i < 0) return false
    if (i === 1) {
      Safari.open('https://map.kakao.com/link/map/' + encodeURIComponent(p.name || label) + ',' + lat + ',' + lon)
      continue
    }
    break
  }
  const name = await K.ask(label + ' 이름', '위젯에 보일 짧은 이름', p.name || label)
  if (name == null) return false
  const s = env.settings()
  env.saveSettings({ ...s, places: { ...s.places, [which]: { name: name.trim().slice(0, 30) || label, lat, lon } } })
  return true
}

async function editPlace (env, view, which) {
  const label = which === 'home' ? '집' : '회사'
  const s = env.settings()
  const cur = s.places[which]
  const opts = ['지도 앱 링크 붙여넣기', '지금 있는 곳으로 지정']
  if (Sec.has('kakao')) opts.push('이름으로 검색 (카카오)')
  if (cur) opts.push('이름 바꾸기', '지우기')
  const i = await K.choose(label + ' 위치', opts,
    '지도 앱에 저장해 둔 ' + label + ' → 공유 → 복사 한 뒤 "링크 붙여넣기"를 고르세요. 지금 그곳에 있다면 "지금 있는 곳"도 돼요.')
  if (i < 0) return
  if (i === 0) {
    let clip = ''
    try { clip = Pasteboard.pasteString() || '' } catch (e) { /* 클립보드 없음 */ }
    const text = await K.ask(label + ' 링크', '복사한 지도 링크를 붙여넣으세요 (좌표 "37.5, 127.0" 도 돼요)', /https?:|\d+\.\d+/.test(clip) ? clip : '', '링크 또는 좌표')
    if (!text) return
    if (await savePlaceFromText(env, which, text)) await view.reload(true)
    return
  }
  if (opts[i] === '이름으로 검색 (카카오)') {
    if (await searchPlace(env, which, savePlacePoint)) await view.reload(true)
    return
  }
  if (i === 1) {
    let loc
    try {
      Location.setAccuracyToBest()
      loc = await Location.current()
    } catch (e) {
      return K.notice('위치를 가져오지 못했어요', '설정 앱 → 개인정보 보호 및 보안 → 위치 서비스 → Scriptable 에서 위치 접근을 허용해 주세요.')
    }
    let suggestion = label
    try {
      const g = (await Location.reverseGeocode(loc.latitude, loc.longitude, 'ko_KR'))[0]
      if (g) suggestion = g.subLocality || g.locality || label
    } catch (e) { /* 이름 제안 없이 */ }
    const name = await K.ask(label + ' 이름', '위젯에 보일 짧은 이름 (동네 이름 권장)', suggestion)
    if (name == null) return
    const lat = Math.round(loc.latitude * 1e5) / 1e5
    const lon = Math.round(loc.longitude * 1e5) / 1e5
    env.saveSettings({ ...s, places: { ...s.places, [which]: { name: name.trim().slice(0, 30) || label, lat, lon } } })
  } else if (opts[i] === '이름 바꾸기') {
    const name = await K.ask(label + ' 이름', null, cur.name)
    if (name == null) return
    env.saveSettings({ ...s, places: { ...s.places, [which]: { ...cur, name: name.trim().slice(0, 30) || label } } })
  } else {
    if (!(await K.confirm(label + ' 위치 지우기', '저장된 위치를 지울까요?', '지우기', true))) return
    env.saveSettings({ ...s, places: { ...s.places, [which]: null } })
  }
  await view.reload(true)
}

async function editShortcut (env, view, key) {
  const s = env.settings()
  const label = key === 'toWork' ? '회사 가는 길' : '집 가는 길'
  const v = await K.ask(label + ' 단축어',
    '단축어 앱에 있는 단축어 이름을 그대로 적어 주세요 (예: 네이버 지도 "대중교통으로 회사 길찾기").\n비워 두면 카카오맵 대중교통 길찾기를 열어요.',
    s.routeShortcuts[key], '단축어 이름')
  if (v == null) return
  env.saveSettings({ ...s, routeShortcuts: { ...s.routeShortcuts, [key]: v.trim().slice(0, 60) } })
  await view.reload(false)
}

async function resetData (env, view, what) {
  const names = { settings: '설정(근무시간·장소·단축어·정류장)', state: '출퇴근 기록과 근무 상태', weather: '날씨·공휴일·공지 임시 저장', keys: '저장된 API 키 전부' }
  if (!(await K.confirm('초기화', names[what] + '을(를) 지울까요? 되돌릴 수 없어요.', '지우기', true))) return
  if (what === 'settings') env.store.resetSettings()
  if (what === 'state') env.store.resetState()
  if (what === 'weather') env.store.resetCaches()
  if (what === 'keys') Sec.removeAll()
  await view.reload(true)
}

function renderSettings (table, env, view) {
  const s = env.settings()
  K.header(table, '근무시간', '눌러서 변경 · 모드 전환과 진행률 계산에 쓰여요')
  for (const k of TIME_ORDER) K.kv(table, SCHEDULE_LABELS[k], s.schedule[k], { onSelect: () => editSchedule(env, view, k) })
  K.kv(table, SCHEDULE_LABELS.commuteMin, s.schedule.commuteMin + '분', { note: '출퇴근 기록이 3회 이상 쌓이면 개인 통계를 우선 사용', onSelect: () => editSchedule(env, view, 'commuteMin') })
  K.kv(table, SCHEDULE_LABELS.marginMin, s.schedule.marginMin + '분', { onSelect: () => editSchedule(env, view, 'marginMin') })

  K.space(table)
  K.header(table, '장소', '지도 앱 링크 붙여넣기 또는 지금 있는 곳 · 좌표는 이 아이폰에만 저장')
  K.kv(table, '집', s.places.home ? s.places.home.name : '미지정', { tone: s.places.home ? 'ink' : 'sub', onSelect: () => editPlace(env, view, 'home') })
  K.kv(table, '회사', s.places.work ? s.places.work.name : '미지정', { tone: s.places.work ? 'ink' : 'sub', onSelect: () => editPlace(env, view, 'work') })
  K.kv(table, '현재 위치로 날씨 보기', s.useCurrentLocation ? '켜짐' : '꺼짐', {
    note: '끄면 집·회사 좌표만 사용',
    onSelect: async () => { env.saveSettings({ ...s, useCurrentLocation: !s.useCurrentLocation }); await view.reload(true) }
  })

  K.space(table)
  K.header(table, '길찾기 연결', '위젯의 길찾기를 누르면 열 단축어')
  K.kv(table, '회사 가는 길', s.routeShortcuts.toWork || '카카오맵', { tone: s.routeShortcuts.toWork ? 'ink' : 'sub', onSelect: () => editShortcut(env, view, 'toWork') })
  K.kv(table, '집 가는 길', s.routeShortcuts.toHome || '카카오맵', { tone: s.routeShortcuts.toHome ? 'ink' : 'sub', onSelect: () => editShortcut(env, view, 'toHome') })

  K.space(table)
  renderTransitSettings(table, env, view)

  K.space(table)
  K.header(table, '데이터 초기화')
  K.action(table, '설정 초기화', () => resetData(env, view, 'settings'), { destructive: true })
  K.action(table, '출퇴근 기록 초기화', () => resetData(env, view, 'state'), { destructive: true })
  K.action(table, '임시 저장 지우기 (날씨·공휴일·공지)', () => resetData(env, view, 'weather'), { destructive: true })
  K.action(table, 'API 키 모두 삭제', () => resetData(env, view, 'keys'), { destructive: true })

  K.space(table)
  const c = env.ctx
  const st = updateStatusText(c.update, c.code)
  K.header(table, '정보')
  K.kv(table, '코드 버전', `${c.code.version} (${String(c.code.hash).slice(0, 7)})`)
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : 'ink' })
  if (c.update && c.update.lastCheckAt) K.kv(table, '마지막 확인', `${formatKoreanDate(new Date(c.update.lastCheckAt))} ${formatTime(new Date(c.update.lastCheckAt))}`)
  if (c.update && c.update.lastCheckError) K.line(table, '확인 오류: ' + c.update.lastCheckError, { small: true, height: 52 })
  K.kv(table, '로더 · 불러오기', `v${c.loader.version} · ${c.loadMethod}`)
  K.line(table, '날씨·미세먼지: Open-Meteo (CC BY 4.0)', { small: true })
  K.line(table, '공휴일: 한국천문연구원 (기본 2026~2028 + 특일정보 API)', { small: true })
  K.line(table, '교통: 카카오맵 · 서울시 · 경기도 · 서울교통공사', { small: true })
}

module.exports = { renderSettings, savePlaceFromText, savePlacePoint }
