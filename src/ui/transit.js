// 앱 화면: 교통 탭 + 설정(API 키·정류장·역) (Scriptable 전역 사용: UITable, Alert, Safari)

const K = require('./kit')
const T = require('../time')
const Sec = require('../secrets')
const F = require('../transit/fetch')
const { timesText, SOURCE_LABEL } = require('../transit/plan')
const { cleanStop, MAX_STOPS } = require('../config')
const { color } = require('./widget')

const clock = msv => T.formatTime(new Date(msv))
const DIR_LABEL = { toWork: '출근길', toHome: '퇴근길' }

function docsUrl (env, file) {
  const repo = (env.ctx && env.ctx.loader && env.ctx.loader.repo) || ''
  return 'https://github.com/' + repo + '/blob/main/docs/' + file
}

function segment (table, view, current) {
  const r = new UITableRow()
  r.height = 44
  for (const dir of ['toWork', 'toHome']) {
    const c = UITableCell.button(DIR_LABEL[dir] + (dir === current ? ' (보는 중)' : ''))
    c.widthWeight = 50
    c.titleColor = color(dir === current ? 'accent' : 'sub')
    c.titleFont = dir === current ? Font.boldSystemFont(15) : Font.systemFont(15)
    c.onTap = () => view.showTransit(dir)
    r.addCell(c)
  }
  table.addRow(r)
}

// ── 교통 탭 ──
function renderTransit (table, b, view) {
  const trip = b.trip
  const dir = (trip && trip.dir) || b.transitDir
  K.header(table, trip ? trip.title : '교통', trip ? `${clock(trip.fetchedAt)} 조회 · 경로는 카카오맵, 도착은 실시간` : '출근길·퇴근길을 골라 조회하세요')
  segment(table, view, dir)
  if (!trip) {
    const anyKey = Sec.has('kakao') || Sec.has('seoulSubway') || Sec.has('dataGoKr')
    K.line(table, anyKey ? '지금 시간대에는 자동 조회하지 않아요. 위에서 출근길·퇴근길을 눌러 조회하세요.' : 'API 키가 없어서 교통 정보를 받을 수 없어요.', { small: true, height: 56 })
    if (!anyKey) K.action(table, '설정 → API 키 넣기', () => view.go('settings'))
    return
  }

  // 요약
  if (trip.dir === 'toWork' && b.late) {
    K.kv(table, '지각 위험', b.late.risk.label, { tone: b.late.risk.tone, note: `지금 출발 시 ${T.hm(b.late.estArrive)} 도착 예상 · ${trip.eta.label}` })
    K.kv(table, '권장 출발', T.hm(b.late.recommendedLeave), { note: trip.recommendedSource === 'kakao' ? `업무 시작 − 여유 − 카카오 경로 ${trip.route.totalMin}분` : SOURCE_LABEL[trip.recommendedSource] })
  } else {
    K.kv(table, trip.dir === 'toWork' ? '도착 예상' : '지금 출발 시 도착', clock(trip.eta.ms), { note: `${trip.travelMin}분 · ${trip.eta.label}` })
    if (trip.dir === 'toHome' && b.homeEta) K.kv(table, '정시 퇴근 시 귀가', T.hm(b.homeEta.onTime))
  }
  if (trip.board) {
    const left = Math.round((trip.board.leaveByMs - Date.now()) / 60000)
    K.kv(table, `${trip.board.route} 타려면`, `${clock(trip.board.leaveByMs)} 출발` + (left > 0 ? ` (${left}분 남음)` : ' (지금)'), { note: `${trip.board.stop} ${clock(trip.board.atMs)} 도착 · 걸어서 ${trip.board.walkMin}분 · 실시간` })
  }
  if (trip.slower) K.line(table, `평소보다 ${trip.delayMin}분 더 걸려요`, { bold: true, tone: 'caution', sub: `평소 ${trip.usualMin}분 (${trip.usualSource === 'personal' ? '내 기록 통계' : '카카오 경로'}) · 자체 추정`, height: 52 })
  for (const n of trip.notices) K.line(table, n.title, { bold: true, tone: 'danger', sub: '공식 공지 · 서울교통공사 · ' + (n.at ? clock(n.at) : ''), height: 52, onSelect: () => K.notice(n.title, n.body || '') })
  if (trip.noticeError) K.line(table, '지하철 공지 조회 불가: ' + trip.noticeError, { small: true, height: 52 })

  // 경로
  K.space(table)
  if (trip.route) {
    const r = trip.route
    K.header(table, '추천 경로 · ' + r.summary, `총 ${r.totalMin}분 · 환승 ${r.transfers}회${r.fare ? ' · ' + r.fare.toLocaleString() + '원' : ''} · 카카오맵 (실시간 아님)`)
    if (!r.usesMyStop && trip.stops.length) K.line(table, '설정한 정류장·역을 지나는 경로가 없어 가장 빠른 경로를 보여줘요', { small: true, height: 52 })
    for (const st of r.steps) K.line(table, st.text, { small: true })
    for (const a of trip.alternatives) K.kv(table, '대체: ' + a.summary, a.totalMin + '분', { note: `환승 ${a.transfers}회 · 카카오맵`, tone: trip.slower ? 'ok' : 'ink' })
  } else {
    K.header(table, '경로', trip.routeError || '경로 정보 없음')
    K.line(table, trip.routeError === '카카오 키 없음' ? '카카오 키를 넣으면 경로 소요시간을 계산해요' : `지금은 ${trip.eta.label}로 계산해요`, { small: true })
  }
  if (trip.landingURL) K.action(table, '카카오맵에서 경로 열기', () => Safari.open(trip.landingURL))
  if (b.route && b.route.kind === 'shortcut') K.action(table, b.route.label + ' (단축어)', () => Safari.open(b.route.url))

  // 실시간 도착
  K.space(table)
  K.header(table, '실시간 도착', '정류장·역은 설정 탭에서 바꿔요')
  if (!trip.stops.length) K.line(table, '설정한 정류장·역이 없어요 (설정 → ' + DIR_LABEL[trip.dir] + ' 정류장·역)', { small: true, height: 52 })
  for (const s of trip.stops) {
    K.line(table, s.name, { bold: true, sub: (s.kind === 'subway' ? '지하철역' : '버스 정류장') + ` · 걸어서 ${s.walkMin}분` + (s.fetchedAt ? ` · ${clock(s.fetchedAt)} 실시간` : ''), height: 52 })
    if (s.error) K.line(table, '조회 불가: ' + s.error, { small: true, tone: 'caution', height: 52 })
    for (const row of s.rows) {
      const away = row.times[0] && row.times[0].stopsAway ? `${row.times[0].stopsAway}번째 전` : null
      const seats = row.times[0] && row.times[0].seats != null ? `빈자리 ${row.times[0].seats}` : null
      K.kv(table, `${row.route}${row.dest ? ' · ' + row.dest : ''}`, timesText(row, 3), { tone: row.times.length ? 'ok' : 'sub', note: [away, seats, row.times.some(t => t.kind === 'estimated') ? '일부 추정' : null].filter(Boolean).join(' · ') || null })
    }
  }
  for (const l of trip.lastInfo.slice(0, 4)) K.line(table, l.text, { small: true, sub: l.kind === 'timetable' ? '시간표 기준' : '실시간', height: 48 })

  K.space(table)
  K.action(table, '다시 조회', () => view.showTransit(trip.dir))
  K.line(table, '오늘 호출: ' + (trip.usage || '–'), { small: true, height: 52 })
  K.line(table, '경로: 카카오맵 · 버스: 서울시·경기도 · 지하철: 서울시 · 공지: 서울교통공사', { small: true, height: 52 })
}

// ── 설정: API 키 ──
async function keyMenu (env, view, name) {
  const info = Sec.KEYS[name]
  const has = Sec.has(name)
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('발급 방법 보기')
  const i = await K.choose(info.label, opts, `쓰는 곳: ${info.use}\n키는 이 아이폰 Keychain에만 저장되고 화면에 표시하지 않아요.`)
  if (i < 0) return
  const pick = opts[i]
  if (pick === '키 넣기' || pick === '키 바꾸기') {
    const a = new Alert()
    a.title = info.label
    a.message = '복사한 키를 붙여넣으세요'
    a.addSecureTextField('키', '')
    a.addAction('저장')
    a.addCancelAction('취소')
    if ((await a.presentAlert()) === -1) return
    const v = a.textFieldValue(0)
    if (!v || !v.trim()) return
    let warn
    try { warn = Sec.set(name, v) } catch (e) { return K.notice('저장하지 못했어요', Sec.safeMessage(e)) }
    if (warn) await K.notice('저장했어요 (확인 필요)', warn)
    if (await K.confirm('연결 테스트', '지금 키가 동작하는지 확인할까요?', '테스트')) await runTest(env, name)
  } else if (pick === '연결 테스트') {
    await runTest(env, name)
  } else if (pick === '키 삭제') {
    if (!(await K.confirm('키 삭제', info.label + '를 지울까요?', '삭제', true))) return
    Sec.remove(name)
  } else {
    Safari.open(docsUrl(env, 'setup-02-api-keys.md'))
  }
  await view.reload(false)
}

async function runTest (env, name) {
  const results = await F.testKey(env.store, name)
  const ok = results.every(r => r.ok)
  await K.notice(ok ? '연결 성공' : '일부 실패', results.map(r => `${r.label}: ${r.ok ? '성공' : '실패'} · ${r.message}`).join('\n\n') +
    (ok ? '' : '\n\n공공데이터포털은 API마다 따로 "활용신청"을 해야 하고, 승인 후 1시간쯤 지나야 동작할 수 있어요.'))
}

// ── 설정: 정류장·역 ──
function stopDetail (s) {
  if (s.kind === 'subway') return s.dirLabel || s.lineName
  return s.routes.length ? s.routes.join(', ') : '모든 노선'
}

function startPlace (settings, dir) {
  return dir === 'toWork' ? settings.places.home : settings.places.work
}

async function askWalk (title, current) {
  const t = await K.ask(title, '출발지(집·회사)에서 이 정류장·역까지 걸어서 몇 분? (숫자)', String(current == null ? 5 : current), '예: 5')
  if (t == null) return null
  const n = Number(String(t).trim())
  return Number.isFinite(n) && n >= 0 && n <= 60 ? Math.round(n) : 5
}

async function pickRoutes (routes, current) {
  const sel = new Set(current || [])
  const uniq = []
  for (const r of routes) if (!uniq.some(u => u.route === r.route)) uniq.push(r)
  for (;;) {
    const opts = [`완료 (${sel.size ? sel.size + '개 선택' : '모든 노선'})`, ...uniq.map(r => (sel.has(r.route) ? '[선택] ' : '') + r.route + (r.dest ? ' → ' + r.dest : ''))]
    const i = await K.choose('탈 노선 고르기', opts, '여러 개 고를 수 있어요. 고르지 않으면 모든 노선을 보여줘요.')
    if (i < 0) return null
    if (i === 0) return [...sel]
    const r = uniq[i - 1].route
    if (sel.has(r)) sel.delete(r)
    else sel.add(r)
  }
}

async function addBusStop (env) {
  if (!Sec.has('dataGoKr')) { await K.notice('공공데이터포털 키가 필요해요', '설정 → API 키 → 공공데이터포털 인증키를 먼저 넣어 주세요.'); return null }
  const q = await K.ask('버스 정류장 검색', '정류장 이름 일부를 적으세요 (예: 시청역)', '', '정류장 이름')
  if (!q || !q.trim()) return null
  let res
  try { res = await F.searchBusStops(env.store, q.trim(), env.near) } catch (e) { await K.notice('검색 실패', Sec.safeMessage(e)); return null }
  if (!res.stops.length) { await K.notice('검색 결과 없음', res.errors.join('\n') || '다른 이름으로 검색해 보세요.'); return null }
  const labels = res.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.provider === 'seoul' ? '서울' : '경기 ' + s.region}${s.distance != null ? ' · ' + (s.distance >= 1000 ? (s.distance / 1000).toFixed(1) + 'km' : s.distance + 'm') : ''}`)
  const i = await K.choose('정류장 고르기', labels, '같은 이름이 여러 개면 정류장 번호·거리로 방향을 구분하세요.' + (res.errors.length ? '\n(' + res.errors.join(' / ') + ')' : ''))
  if (i < 0) return null
  const st = res.stops[i]
  let routes = []
  try { routes = await F.busRoutesAt(env.store, st) } catch (e) { /* 노선 목록 없이 직접 입력 */ }
  let chosen
  if (routes.length) chosen = await pickRoutes(routes, [])
  else {
    const t = await K.ask('노선 번호', '노선 목록을 받지 못했어요. 탈 노선 번호를 쉼표로 적어 주세요 (비우면 모든 노선)', '', '예: 5530, 3')
    if (t == null) return null
    chosen = t.split(/[,\s]+/).map(x => x.trim()).filter(Boolean)
  }
  if (chosen == null) return null
  const walkMin = await askWalk('걸어서 걸리는 시간', 5)
  if (walkMin == null) return null
  return cleanStop({ kind: 'bus', provider: st.provider, id: st.id, no: st.no, name: st.name, region: st.region, routes: chosen, walkMin })
}

async function addSubwayStop (env) {
  if (!Sec.has('seoulSubway')) { await K.notice('서울 지하철 키가 필요해요', '설정 → API 키 → 서울 실시간 지하철 인증키를 먼저 넣어 주세요.'); return null }
  const q = await K.ask('지하철역', '역 이름을 적으세요 (예: 사당)', '', '역 이름')
  if (!q || !q.trim()) return null
  let r
  try { r = await F.subwayDirections(env.store, q.trim()) } catch (e) { await K.notice('조회 실패', Sec.safeMessage(e)); return null }
  if (!r.ok) {
    await K.notice('이 역은 쓸 수 없어요', r.error + (r.notCovered ? '\n\n서울시 실시간 지하철 정보는 서울시 안의 역만 제공돼요. 이 역은 실시간 없이 카카오 경로 추정으로 계산돼요.' : ''))
    return null
  }
  if (!r.dirs.length) { await K.notice('운행 정보 없음', '지금 다니는 열차가 없어 방향을 알 수 없어요. 운행 시간에 다시 시도해 주세요.'); return null }
  const i = await K.choose(r.name + '역 · 탈 방향', r.dirs.map(d => d.label), '타는 쪽 방향을 고르세요')
  if (i < 0) return null
  const d = r.dirs[i]
  const walkMin = await askWalk('걸어서 걸리는 시간', 5)
  if (walkMin == null) return null
  return cleanStop({ kind: 'subway', name: r.name, subwayId: d.subwayId, lineName: d.line, updn: d.updn, dirLabel: d.label.replace(d.line + ' ', ''), walkMin })
}

async function addStop (env, view, dir) {
  const i = await K.choose(DIR_LABEL[dir] + ' 정류장·역 추가', ['버스 정류장', '지하철역'])
  if (i < 0) return
  const s0 = env.settings()
  const stop = await (i === 0 ? addBusStop : addSubwayStop)({ ...env, near: startPlace(s0, dir) })
  if (!stop) return
  const s = env.settings()
  const list = [...s.transit[dir], stop].slice(0, MAX_STOPS)
  env.saveSettings({ ...s, transit: { ...s.transit, [dir]: list } })
  await K.notice('추가했어요', `${stop.name} · ${stopDetail(stop)}`)
  await view.reload(false)
}

async function stopMenu (env, view, dir, idx) {
  const s = env.settings()
  const stop = s.transit[dir][idx]
  const opts = ['걸어서 걸리는 시간 바꾸기']
  if (stop.kind === 'bus') opts.push('노선 다시 고르기')
  if (idx > 0) opts.push('맨 위로 (우선 사용)')
  opts.push('삭제')
  const i = await K.choose(stop.name, opts, stopDetail(stop) + ` · 걸어서 ${stop.walkMin}분`)
  if (i < 0) return
  const list = [...s.transit[dir]]
  const pick = opts[i]
  if (pick === '걸어서 걸리는 시간 바꾸기') {
    const w = await askWalk(stop.name, stop.walkMin)
    if (w == null) return
    list[idx] = { ...stop, walkMin: w }
  } else if (pick === '노선 다시 고르기') {
    let routes = []
    try { routes = await F.busRoutesAt(env.store, stop) } catch (e) { return K.notice('노선을 받지 못했어요', Sec.safeMessage(e)) }
    const chosen = await pickRoutes(routes, stop.routes)
    if (chosen == null) return
    list[idx] = { ...stop, routes: chosen }
  } else if (pick === '맨 위로 (우선 사용)') {
    list.splice(idx, 1)
    list.unshift(stop)
  } else {
    if (!(await K.confirm('삭제', stop.name + '을(를) 지울까요?', '삭제', true))) return
    list.splice(idx, 1)
  }
  env.saveSettings({ ...s, transit: { ...s.transit, [dir]: list } })
  await view.reload(false)
}

/** 카카오 장소 검색으로 집·회사 지정 → 고른 장소의 좌표를 savePoint 로 넘긴다 */
async function searchPlace (env, which, savePoint) {
  const label = which === 'home' ? '집' : '회사'
  const q = await K.ask(label + ' 검색', '장소·건물·주소 이름 (예: 회사 건물 이름)', '', '검색어')
  if (!q || !q.trim()) return false
  const s = env.settings()
  const near = which === 'work' ? s.places.home : s.places.work
  let list
  try { list = await F.searchPlaces(env.store, q.trim(), near) } catch (e) { await K.notice('검색 실패', Sec.safeMessage(e)); return false }
  if (!list.length) { await K.notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return false }
  const i = await K.choose(label + ' 고르기', list.map(p => `${p.name} · ${p.address}`))
  if (i < 0) return false
  return savePoint(env, which, { lat: list[i].lat, lon: list[i].lon, name: list[i].name })
}

function renderTransitSettings (table, env, view) {
  const s = env.settings()
  K.header(table, 'API 키', '이 아이폰 Keychain에만 저장 · 값은 표시하지 않아요')
  for (const name of Object.keys(Sec.KEYS)) {
    const has = Sec.has(name)
    K.kv(table, Sec.KEYS[name].label, has ? '저장됨' : '없음', { tone: has ? 'ok' : 'sub', note: Sec.KEYS[name].use, onSelect: () => keyMenu(env, view, name) })
  }
  K.action(table, '키 발급 방법 (안내 문서)', () => Safari.open(docsUrl(env, 'setup-02-api-keys.md')))

  for (const dir of ['toWork', 'toHome']) {
    K.space(table)
    K.header(table, DIR_LABEL[dir] + ' 정류장·역', `최대 ${MAX_STOPS}개 · 위에 있을수록 우선 · 이 아이폰에만 저장`)
    s.transit[dir].forEach((st, i) => {
      K.kv(table, st.name, stopDetail(st), { note: `${st.kind === 'subway' ? '지하철' : st.provider === 'seoul' ? '서울 버스' : '경기 버스'} · 걸어서 ${st.walkMin}분`, onSelect: () => stopMenu(env, view, dir, i) })
    })
    if (s.transit[dir].length < MAX_STOPS) K.action(table, '+ 정류장·역 추가', () => addStop(env, view, dir))
  }
}

module.exports = { renderTransit, renderTransitSettings, searchPlace, keyMenu }
