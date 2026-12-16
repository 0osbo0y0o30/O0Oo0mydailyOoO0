// 앱 화면 (Scriptable 앱에서 My Daily 를 눌렀을 때) — 집 앞 버스 알림 설정
// Scriptable 전역 사용: UITable, Alert, Safari

const K = require('./kit')
const Sec = require('../secrets')
const F = require('../fetch')
const { MAX_STOPS, cleanStop } = require('../config')
const { updateStatusText } = require('../status')

const DOCS = 'https://github.com/0osbo0y0o30/O0Oo0mydailyOoO0/blob/main/docs/'

function stopLabel (s) {
  return `${s.name}${s.no ? ' (' + s.no + ')' : ''}`
}
function stopNote (s) {
  return `${s.provider === 'seoul' ? '서울' : '경기'} · 걸어서 ${s.walkMin}분 · ${s.routes.length ? '노선 ' + s.routes.join(', ') : '모든 노선'}`
}

/** 노선 여러 개 고르기. 취소하면 null, 빈 배열이면 "모든 노선" */
async function pickRoutes (env, stop, current) {
  let list
  try {
    list = await F.busRoutesAt(env.store, stop)
  } catch (e) {
    await K.notice('노선을 불러오지 못했어요', Sec.safeMessage(e) + '\n\n모든 노선을 알림에 넣을게요. 나중에 다시 고를 수 있어요.')
    return current || []
  }
  const seen = new Set()
  list = list.filter(r => !seen.has(r.route) && seen.add(r.route))
  if (!list.length) return current || []
  const chosen = new Set(current || [])
  for (;;) {
    const opts = list.map(r => (chosen.has(r.route) ? '[선택] ' : '') + r.route + (r.dest ? ' → ' + r.dest : ''))
    opts.unshift(chosen.size ? `완료 (${chosen.size}개)` : '완료 (모든 노선)')
    const i = await K.choose('탈 노선 고르기', opts, '누를 때마다 선택/해제돼요. 다 고르면 "완료"')
    if (i === -1) return null
    if (i === 0) return [...chosen]
    const r = list[i - 1].route
    if (chosen.has(r)) chosen.delete(r)
    else chosen.add(r)
  }
}

async function askWalk (current) {
  const v = await K.ask('정류장까지 걷는 시간(분)', '이 시간보다 먼저 오는 버스는 "못 탐"으로 보고, 탈 수 있는 첫 차 기준으로 출발 시각을 알려 드려요.', String(current == null ? 5 : current), '5')
  if (v == null) return null
  const n = Math.round(Number(String(v).replace(/[^\d.]/g, '')))
  if (!Number.isFinite(n) || n < 0 || n > 60) { await K.notice('0~60 사이 숫자로 넣어 주세요'); return null }
  return n
}

async function addStop (env) {
  if (!Sec.has('dataGoKr')) { await K.notice('키가 먼저 필요해요', '"공공데이터포털 인증키"를 먼저 넣어 주세요.'); return }
  const settings = env.settings()
  if (settings.stops.length >= MAX_STOPS) { await K.notice(`정류장은 ${MAX_STOPS}곳까지예요`); return }
  const name = await K.ask('정류장 이름 검색', '정류장 이름 일부를 넣어 주세요. 집 근처에서 검색하면 가까운 순으로 보여요.', '', '정류장 이름')
  if (!name || !name.trim()) return
  const near = await F.currentLocation(5)
  let r
  try {
    r = await F.searchBusStops(env.store, name.trim(), near)
  } catch (e) {
    await K.notice('검색하지 못했어요', Sec.safeMessage(e)); return
  }
  if (!r.stops.length) {
    await K.notice('검색 결과가 없어요', (r.errors.join('\n') || '이름을 바꿔 다시 검색해 보세요.'))
    return
  }
  const opts = r.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.region}${s.distance != null ? ' · ' + (s.distance < 1000 ? Math.round(s.distance) + 'm' : (s.distance / 1000).toFixed(1) + 'km') : ''}`)
  const i = await K.choose('정류장 고르기', opts, '같은 이름이 여러 개면 정류장 번호·거리로 구분하세요. (길 건너편은 번호가 달라요)' + (r.errors.length ? '\n' + r.errors.join('\n') : ''))
  if (i < 0) return
  const picked = r.stops[i]
  const stop = { kind: 'bus', provider: picked.provider, id: picked.id, no: picked.no, name: picked.name, region: picked.region, routes: [], walkMin: 5 }
  const routes = await pickRoutes(env, stop, [])
  if (routes == null) return
  stop.routes = routes
  const walk = await askWalk(5)
  if (walk != null) stop.walkMin = walk
  const s = env.settings()
  const clean = cleanStop(stop)
  if (!clean) { await K.notice('저장하지 못했어요'); return }
  s.stops = [...s.stops, clean].slice(0, MAX_STOPS)
  env.saveSettings(s)
}

async function editStop (env, idx) {
  const s = env.settings()
  const stop = s.stops[idx]
  if (!stop) return
  const opts = ['걷는 시간 바꾸기', '노선 다시 고르기']
  if (idx > 0) opts.push('맨 위로')
  opts.push('삭제')
  const i = await K.choose(stopLabel(stop), opts, stopNote(stop))
  if (i < 0) return
  const op = opts[i]
  if (op === '걷는 시간 바꾸기') {
    const w = await askWalk(stop.walkMin)
    if (w == null) return
    stop.walkMin = w
  } else if (op === '노선 다시 고르기') {
    const r = await pickRoutes(env, stop, stop.routes)
    if (r == null) return
    stop.routes = r
  } else if (op === '맨 위로') {
    s.stops.splice(idx, 1)
    s.stops.unshift(stop)
  } else {
    if (!await K.confirm('정류장 삭제', stopLabel(stop), '삭제', true)) return
    s.stops.splice(idx, 1)
  }
  env.saveSettings(s)
}

async function keyMenu (env) {
  const has = Sec.has('dataGoKr')
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('키 받는 방법 (안내 문서)')
  const i = await K.choose('공공데이터포털 인증키', opts, has ? '저장됨 (값은 보여 주지 않아요)' : '아직 없어요')
  if (i < 0) return
  const op = opts[i]
  if (op === '키 넣기' || op === '키 바꾸기') {
    const a = new Alert()
    a.title = '공공데이터포털 인증키'
    a.message = '"일반 인증키(Decoding)"를 복사해 붙여넣어 주세요. 이 아이폰의 Keychain 에만 저장돼요.'
    a.addSecureTextField('인증키', '')
    a.addAction('저장')
    a.addCancelAction('취소')
    if ((await a.presentAlert()) === -1) return
    try {
      const warn = Sec.set('dataGoKr', a.textFieldValue(0))
      await K.notice('저장했어요', (warn ? warn + '\n\n' : '') + '"연결 테스트"로 확인해 보세요.')
    } catch (e) {
      await K.notice('저장하지 못했어요', Sec.safeMessage(e))
    }
  } else if (op === '연결 테스트') {
    const r = await F.testKey(env.store)
    const fail = r.filter(x => !x.ok).length
    await K.notice(fail ? `${fail}개 실패` : '모두 성공', r.map(x => `${x.ok ? '성공' : '실패'} · ${x.label}: ${x.message}`).join('\n') + (fail ? '\n\n방금 활용신청했다면 1~2시간 뒤 다시 해 보세요.' : ''))
  } else if (op === '키 삭제') {
    if (await K.confirm('키 삭제', '알림이 "조회 불가"로 바뀌어요.', '삭제', true)) Sec.remove('dataGoKr')
  } else {
    Safari.open(DOCS + 'setup-02-api-keys.md')
  }
}

function render (env, table, state) {
  table.removeAllRows()
  const s = env.settings()
  const hasKey = Sec.has('dataGoKr')
  const reload = () => render(env, table, state)
  const run = fn => async () => { await fn(); reload() }

  K.header(table, '집 앞 버스 알림', '출근 전 아이폰 알림으로 버스 도착을 알려 드려요')
  K.action(table, '지금 알림 보내기', run(async () => {
    const r = await env.sendNow()
    state.last = r
  }), { sub: '설정이 잘 됐는지 바로 확인해 보세요' })
  if (state.last) K.line(table, state.last.body, { small: true, height: Math.min(220, 30 + state.last.body.split('\n').length * 18) })

  K.space(table)
  K.header(table, `정류장 (${s.stops.length}/${MAX_STOPS})`)
  if (!s.stops.length) K.line(table, '아직 없어요. 아래에서 집 앞 정류장을 추가해 주세요.', { small: true })
  s.stops.forEach((st, i) => K.line(table, stopLabel(st), { sub: stopNote(st), height: 56, onSelect: run(() => editStop(env, i)) }))
  if (s.stops.length < MAX_STOPS) K.action(table, '+ 정류장 추가', run(() => addStop(env)))

  K.space(table)
  K.header(table, '설정')
  K.kv(table, '공공데이터포털 인증키', hasKey ? '저장됨' : '없음', { tone: hasKey ? 'ok' : 'danger', note: '누르면 넣기·테스트·삭제', onSelect: run(() => keyMenu(env)) })
  K.kv(table, '주말·공휴일엔 알림 안 보냄', s.skipHolidays ? '켜짐' : '꺼짐', {
    note: '자동 실행일 때만. "지금 알림 보내기"는 항상 보내요',
    onSelect: run(async () => { const n = env.settings(); n.skipHolidays = !n.skipHolidays; env.saveSettings(n) })
  })
  K.action(table, '출근 시간 자동 알림 만들기 (단축어 안내)', () => Safari.open(DOCS + 'setup-03-shortcuts.md'))

  const legacyKeys = Sec.legacyIds().length
  if (env.store.hasLegacy() || legacyKeys) {
    K.space(table)
    K.action(table, '예전 버전 데이터·키 지우기', run(async () => {
      if (!await K.confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨 임시 저장과 카카오·지하철 키를 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
      Sec.removeLegacy()
    }), { destructive: true, sub: '이제 쓰지 않는 기록·키가 남아 있어요' })
  }

  K.space(table)
  K.header(table, '정보')
  const ctx = env.ctx || {}
  const st = updateStatusText(ctx.update, ctx.code || {})
  K.kv(table, '버전', (ctx.code && ctx.code.version) || '–')
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : st.level === 'ok' ? 'ok' : 'sub' })
  K.kv(table, '로더', (ctx.loader && ctx.loader.version) || '–', { note: ctx.usedFallback ? '받아 둔 버전으로 실행 중' : null })
  K.kv(table, '오늘 호출 수', env.usage())
  K.line(table, '데이터: 서울시·경기도 버스 실시간 도착 정보 (공공데이터포털). 못 받으면 "조회 불가"로 알려 드려요.', { small: true, height: 56 })
  table.reload()
}

async function runApp (env) {
  const table = new UITable()
  table.showSeparators = true
  render(env, table, { last: null })
  await table.present(false)
}

module.exports = { runApp, render, pickRoutes }
