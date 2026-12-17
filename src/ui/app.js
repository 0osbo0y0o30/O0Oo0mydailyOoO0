// 앱 화면 (Scriptable 앱에서 My Daily 를 눌렀을 때) — 날씨·경로 비교·내 경로 지정·설정
// Scriptable 전역 사용: UITable, Alert, Safari, Location, Pasteboard

const K = require('./kit')
const Sec = require('../secrets')
const F = require('../fetch')
const R = require('../route')
const W = require('../weather')
const { kakaoRouteURL } = require('../placeLink')
const { updateStatusText } = require('../status')
const { formatTime, seoulDateKey, seoulMinutesOfDay, addDays, parseHHMM } = require('../time')
const D = require('../workday')
const C = require('../commute')
const A = require('../agenda')

const DOCS = 'https://github.com/0osbo0y0o30/O0Oo0mydailyOoO0/blob/main/docs/'
const PLACE_LABEL = { home: '집', work: '회사' }
const KEY_ORDER = ['kakao', 'seoulSubway', 'dataGoKr']

const hm = ms => formatTime(new Date(ms))
// 메뉴·확인창: 카드 화면에서는 화면 안 시트(env.ui), 목록 화면에서는 iOS 알림창(K)
const U = env => env.ui || K
const routeTitle = r => `${r.summary} · ${r.totalMin}분 · 환승 ${r.transfers}회`

// ── 장소 ──

async function savePlacePoint (env, which, p) {
  const label = PLACE_LABEL[which]
  const lat = Math.round(p.lat * 1e5) / 1e5
  const lon = Math.round(p.lon * 1e5) / 1e5
  const where = await F.describePoint(lat, lon)
  for (;;) {
    const i = await U(env).choose(label + ' 위치 확인', ['이 위치로 저장', '지도에서 확인하기'],
      (p.name ? p.name + '\n' : '') + (where || '주소 확인 불가') + '\n(좌표는 이 아이폰에만 저장돼요)')
    if (i < 0) return false
    if (i === 1) { Safari.open('https://map.kakao.com/link/map/' + encodeURIComponent(p.name || label) + ',' + lat + ',' + lon); continue }
    break
  }
  const name = await U(env).ask(label + ' 이름', '화면에 보일 짧은 이름', p.name || label)
  if (name == null) return false
  const s = env.settings()
  s.places[which] = { name: name.trim().slice(0, 30) || label, lat, lon }
  env.saveSettings(s)
  return true
}

async function savePlaceFromText (env, which, text) {
  const p = await F.resolvePlaceText(text)
  if (!p) {
    await U(env).notice('좌표를 찾지 못했어요',
      '이 링크에는 위치 좌표가 없어요.\n\nApple 지도에서 장소 → 공유 → "복사"로 받은 링크가 가장 잘 돼요. 카카오 키를 넣었다면 "이름으로 검색"을 써 보세요.')
    return false
  }
  return savePlacePoint(env, which, p)
}

async function editPlace (env, which) {
  const label = PLACE_LABEL[which]
  const s = env.settings()
  const cur = s.places[which]
  const opts = ['지도 앱 링크 붙여넣기', '지금 있는 곳으로 지정']
  if (Sec.has('kakao')) opts.push('이름으로 검색 (카카오)')
  if (cur) opts.push('지우기')
  const i = await U(env).choose(label + ' 위치', opts, '지도 앱에 저장해 둔 ' + label + ' → 공유 → 복사 한 뒤 "링크 붙여넣기"를 고르세요.')
  if (i < 0) return
  const op = opts[i]
  if (op === '지도 앱 링크 붙여넣기') {
    let clip = ''
    try { clip = Pasteboard.pasteString() || '' } catch (e) { /* 클립보드 없음 */ }
    const text = await U(env).ask(label + ' 링크', '복사한 지도 링크를 붙여넣으세요 (좌표 "37.5, 127.0" 도 돼요)', /https?:|\d+\.\d+/.test(clip) ? clip : '', '링크 또는 좌표')
    if (text) await savePlaceFromText(env, which, text)
  } else if (op === '지금 있는 곳으로 지정') {
    let loc
    try {
      Location.setAccuracyToBest()
      loc = await Location.current()
    } catch (e) {
      await U(env).notice('위치를 가져오지 못했어요', '설정 앱 → 개인정보 보호 및 보안 → 위치 서비스 → Scriptable 에서 위치 접근을 허용해 주세요.')
      return
    }
    await savePlacePoint(env, which, { lat: loc.latitude, lon: loc.longitude })
  } else if (op === '이름으로 검색 (카카오)') {
    const q = await U(env).ask(label + ' 검색', '장소·건물·주소 이름', '', '검색어')
    if (!q || !q.trim()) return
    const near = which === 'work' ? s.places.home : s.places.work
    let list
    try { list = await F.searchPlaces(env.store, q.trim(), near) } catch (e) { await U(env).notice('검색 실패', Sec.safeMessage(e)); return }
    if (!list.length) { await U(env).notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return }
    const j = await U(env).choose(label + ' 고르기', list.map(p => `${p.name} · ${p.address}`))
    if (j >= 0) await savePlacePoint(env, which, list[j])
  } else if (await U(env).confirm(label + ' 위치 지우기', '저장된 위치를 지울까요?', '지우기', true)) {
    s.places[which] = null
    env.saveSettings(s)
  }
}

// ── 키 ──

async function keyMenu (env, name) {
  const info = Sec.KEYS[name]
  const has = Sec.has(name)
  const opts = [has ? '키 바꾸기' : '키 넣기']
  if (has) opts.push('연결 테스트', '키 삭제')
  opts.push('키 받는 방법 (안내 문서)')
  const i = await U(env).choose(info.label, opts, (has ? '저장됨 (값은 보여 주지 않아요)' : '아직 없어요') + '\n쓰는 곳: ' + info.use)
  if (i < 0) return
  const op = opts[i]
  if (op === '키 넣기' || op === '키 바꾸기') {
    const v = await U(env).askSecret(info.label, '복사한 키를 붙여넣어 주세요. 이 아이폰의 Keychain 에만 저장돼요.')
    if (v == null) return
    try {
      const warn = Sec.set(name, v)
      await U(env).notice('저장했어요', (warn ? warn + '\n\n' : '') + '"연결 테스트"로 확인해 보세요.')
    } catch (e) {
      await U(env).notice('저장하지 못했어요', Sec.safeMessage(e))
    }
  } else if (op === '연결 테스트') {
    const r = await F.testKey(env.store, name)
    const fail = r.filter(x => !x.ok).length
    await U(env).notice(fail ? `${fail}개 실패` : '모두 성공', r.map(x => `${x.ok ? '성공' : '실패'} · ${x.label}: ${x.message}`).join('\n') + (fail ? '\n\n방금 신청했다면 1시간쯤 뒤 다시 해 보세요.' : ''))
  } else if (op === '키 삭제') {
    if (await U(env).confirm('키 삭제', info.label, '삭제', true)) Sec.remove(name)
  } else {
    Safari.open(DOCS + 'setup-02-api-keys.md')
  }
}

// ── 경로 ──


/**
 * 버스 구간에서 탈 버스 고르기 (여러 개). 고른 버스 중 먼저 (목적지에) 도착하는 차로 계산한다.
 * 후보: 지금 고른 것 + 카카오 경로에 나온 같은 정류장 버스 + 정류장을 지나는 모든 노선
 * @returns {Promise<string[]|null>} 취소하면 null
 */
async function pickBuses (env, from, stops, current, kakaoNames) {
  let stopNames = []
  let err = null
  const stop = stops[0]
  if (stop) { try { stopNames = await F.stopRouteNames(env.store, stops) } catch (e) { err = Sec.safeMessage(e) } }
  const all = []
  for (const n of [...current, ...kakaoNames, ...stopNames]) if (n && !all.includes(n)) all.push(n)
  const sel = new Set(current)
  // 직접 넣은 버스: 카카오 경로에도, 정류장 노선 목록에도 없는 것 → 해제하면 목록에서도 지운다
  const manual = n => stopNames.length > 0 && !kakaoNames.includes(n) && !stopNames.includes(n)
  const where = stops.map(s => s.name + (s.no ? ` (${s.no})` : '')).join(', ')
  for (;;) {
    const opts = [`완료 (${sel.size}개 선택)`, ...all.map(n => `${sel.has(n) ? '● ' : '○ '}${n}${kakaoNames.includes(n) ? ' · 카카오 경로' : ''}${manual(n) ? ' · 직접 입력 (누르면 지우기)' : stopNames.length && !stopNames.includes(n) ? ' · 이 번호 도착정보 없음' : ''}`), '+ 목록에 없는 버스 직접 입력']
    const msg = `${from} 에서 탈 버스를 모두 고르세요. ● 누르면 빼고 ○ 누르면 넣어요. 다 고르면 맨 위 "완료".\n고른 버스 중 먼저 도착하는 차로 계산해요.` +
      (stop ? `\n조회 정류장: ${where}\n타는 버스가 목록에 없으면 정류장 번호가 다를 수 있어요 → "정류장 바꾸기"나 "같은 정류장 묶기"` : '\n(정류장을 찾지 못해 카카오 경로의 버스만 보여요)') + (err ? `\n(정류장 노선 목록 조회 실패: ${err})` : '')
    const i = await U(env).choose('탈 버스 고르기', opts, msg)
    if (i < 0) return null
    if (i === opts.length - 1) {
      const t = await U(env).ask('버스 번호 입력', '예: 마을버스 이름이나 번호', '', '버스 번호')
      const n = t && t.trim().slice(0, 20)
      if (n && !all.includes(n)) all.push(n)
      if (n) sel.add(n)
      continue
    }
    if (i === 0) {
      if (sel.size) return all.filter(n => sel.has(n))
      await U(env).notice('하나 이상 골라 주세요')
      continue
    }
    const n = all[i - 1]
    if (sel.has(n)) {
      sel.delete(n)
      if (manual(n)) all.splice(all.indexOf(n), 1)
    } else sel.add(n)
  }
}

const WIDGET_HINT = '\n\n위젯은 다음 갱신 때 바뀌어요. 바로 보려면 위젯 오른쪽 아래 ⟳ 를 누르세요.'

/**
 * 내 경로 버스 구간 메뉴. 지금 설정을 보여 주고, 바꾸기·빼기·풀기를 각각 따로 고를 수 있게 한다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function busLegMenu (env, state, i) {
  const route = env.settings().routes[state.dir]
  const leg = route && route.legs[i]
  if (!leg || leg.type !== 'BUS') return false
  const extra = leg.extraStops || []
  const no = s => s.no ? ` (${s.no})` : ''
  const ui = U(env)
  const opts = []
  const acts = []
  const add = (label, fn) => { opts.push(label); acts.push(fn) }
  const save = fn => { const n = env.settings(); n.routes[state.dir] = fn(n.routes[state.dir]); env.saveSettings(n) }

  add(`탈 버스 고르기 (지금 ${leg.names.join('·') || '없음'})`, async () => {
    const kakao = R.busCandidates(state.result && state.result.all, leg.from, leg.to)
    const names = await pickBuses(env, leg.from, R.legStops(leg), leg.names, kakao)
    if (!names) return false
    save(p => R.setLegNames(p, i, names))
    await ui.notice('저장했어요', `탈 버스: ${names.join(', ')}` + WIDGET_HINT)
    return true
  })
  // 버스가 둘 이상이면 하나씩 바로 빼기 (직접 넣은 버스 포함)
  if (leg.names.length > 1) {
    for (const n of leg.names) {
      add(`버스 빼기: ${n}`, async () => {
        save(p => R.setLegNames(p, i, leg.names.filter(x => x !== n)))
        await ui.notice('뺐어요', `${n} 을(를) 뺐어요. 남은 버스: ${leg.names.filter(x => x !== n).join(', ')}` + WIDGET_HINT)
        return true
      })
    }
  }
  add('정류장 바꾸기 (번호로 고르기)', async () => {
    let r
    try { r = await F.searchBusStops(env.store, leg.from.replace(/\.\S*$/, ''), null, 40) } catch (e) { await ui.notice('찾지 못했어요', Sec.safeMessage(e)); return false }
    const list = r.stops.filter(s => !leg.stop || !(s.provider === leg.stop.provider && s.id === leg.stop.id)).sort((a, b) => String(a.no).localeCompare(String(b.no)))
    if (!list.length) { await ui.notice('다른 정류장이 없어요', r.stops.length ? '같은 이름의 다른 번호가 없어요.' : (r.errors.join(', ') || '검색 결과 없음')); return false }
    const j = await ui.choose('정류장 고르기', list.map(s => `${s.name}${no(s)} · ${s.region}`),
      `지금: ${leg.stop ? leg.stop.name + no(leg.stop) : '없음'}\n카카오맵 경로에 나온 정류장 번호(예: 정류장 이름 옆 다섯 자리)와 같은 것을 고르세요.` + (extra.length ? '\n바꾸면 묶은 정류장은 풀려요.' : ''))
    if (j < 0) return false
    const s = list[j]
    save(p => { const c = JSON.parse(JSON.stringify(p)); c.legs[i].stop = { provider: s.provider, id: s.id, name: s.name, no: s.no }; c.legs[i].extraStops = []; return R.cleanPinned(c) })
    await ui.notice('바꿨어요', `${s.name}${no(s)} 의 도착정보로 조회해요. 탈 버스가 맞는지 "탈 버스 고르기"에서 확인하세요.` + WIDGET_HINT)
    return true
  })
  if (leg.stop && extra.length < 2) {
    add('같은 정류장 묶기 (번호가 나뉜 곳)', async () => {
      let r
      try { r = await F.sameStopCandidates(env.store, leg.stop) } catch (e) { await ui.notice('찾지 못했어요', Sec.safeMessage(e)); return false }
      const cand = r.list.filter(s => !extra.some(x => x.provider === s.provider && x.id === s.id))
      if (!cand.length) {
        await ui.notice('묶을 정류장이 없어요', `"${leg.stop.name}" 과 이름이 같은 다른 번호가 80m 안에 없어요.` + (r.errors.length ? `\n(${r.errors.join(', ')})` : ''))
        return false
      }
      const routesText = s => !s.routes ? '노선 조회 실패' : s.routes.slice(0, 4).map(x => x.route + (x.dest ? `→${x.dest}` : '')).join(', ') + (s.routes.length > 4 ? ` 외 ${s.routes.length - 4}` : '')
      const j = await ui.choose('같은 정류장 고르기', cand.map(s => `${s.name}${no(s)}${s.distance != null ? ' · ' + Math.round(s.distance) + 'm' : ''} — ${routesText(s)}`),
        `지금 정류장: ${leg.stop.name}${no(leg.stop)}\n길 건너편도 같은 이름이라 섞여 나와요. 노선 방향(→)이 지금 정류장과 같은지, 카카오맵의 정류장 번호와 같은지 확인하고 고르세요.`)
      if (j < 0) return false
      const s = cand[j]
      save(p => R.setLegStops(p, i, [...extra, { provider: s.provider, id: s.id, name: s.name, no: s.no }]))
      await ui.notice('묶었어요', `${leg.stop.name}${no(leg.stop)} 과 ${s.name}${no(s)} 의 도착정보를 합쳐서 먼저 도착하는 차로 계산해요. 이 정류장에만 서는 버스는 "탈 버스 고르기"에서 추가하세요.` + WIDGET_HINT)
      return true
    })
  }
  // 묶은 정류장은 하나씩 풀기
  for (const x of extra) {
    add(`묶음 풀기: ${x.name}${no(x)}`, async () => {
      save(p => R.setLegStops(p, i, extra.filter(y => !(y.provider === x.provider && y.id === x.id))))
      await ui.notice('풀었어요', `이제 ${R.legStops({ stop: leg.stop, extraStops: extra.filter(y => y !== x) }).map(s => s.name + no(s)).join(', ')} 만 조회해요.` + WIDGET_HINT)
      return true
    })
  }
  const msg = leg.stop
    ? `조회하는 정류장: ${R.legStops(leg).map(s => s.name + no(s)).join(', ')}\n탈 버스: ${leg.names.join(', ') || '없음'}`
    : '정류장을 찾지 못한 구간이에요. "정류장 바꾸기"로 골라 주세요.'
  const k = await ui.choose(`버스 · ${leg.from}`, opts, msg)
  if (k < 0) return false
  return acts[k]()
}

/** 카카오 경로 하나를 이 방향의 "내 경로"로 저장 */
async function pin (env, dir, route, allRoutes) {
  if (!Sec.has('dataGoKr') && route.legs.some(l => l.type === 'BUS')) {
    if (!await U(env).confirm('버스 실시간 없이 저장할까요?', '공공데이터포털 키가 없어 버스 정류장을 찾을 수 없어요. 키를 넣은 뒤 다시 지정하면 버스 실시간이 나와요.', '그래도 저장')) return false
  }
  const { pinned, unresolved } = await F.pinRoute(env.store, route)
  if (!pinned) { await U(env).notice('저장하지 못했어요'); return false }
  // 자동으로 못 찾은 버스 정류장은 직접 고르기
  for (const i of unresolved) {
    const leg = route.legs[i]
    let r
    try { r = await F.searchBusStops(env.store, leg.stops[0].replace(/\.\S*$/, ''), leg.start) } catch (e) { r = { stops: [], errors: [Sec.safeMessage(e)] } }
    if (!r.stops.length) continue
    const opts = r.stops.map(s => `${s.name}${s.no ? ' (' + s.no + ')' : ''} · ${s.region}${s.distance != null ? ' · ' + Math.round(s.distance) + 'm' : ''}`)
    const j = await U(env).choose(`"${leg.stops[0]}" 정류장 고르기`, opts, `버스 ${leg.vehicles.map(v => v.name).join('·')} 타는 정류장을 골라 주세요. 길 건너편은 번호가 달라요.`)
    if (j >= 0) { const s = r.stops[j]; pinned.legs[i].stop = { provider: s.provider, id: s.id, name: s.name, no: s.no } }
  }
  // 버스 구간마다 탈 버스 고르기 (같은 정류장에서 여러 버스를 탈 수 있을 때)
  let saved = R.cleanPinned(pinned)
  for (let i = 0; saved && i < saved.legs.length; i++) {
    const leg = saved.legs[i]
    if (leg.type !== 'BUS') continue
    const kakao = R.busCandidates(allRoutes || [route], leg.from, leg.to)
    if (!leg.stop && kakao.length <= leg.names.length) continue
    const names = await pickBuses(env, leg.from, R.legStops(leg), leg.names, kakao)
    if (names) saved = R.setLegNames(saved, i, names)
  }
  const s = env.settings()
  s.routes[dir] = saved
  env.saveSettings(s)
  const miss = pinned.legs.filter(l => l.type === 'BUS' && !l.stop).length
  await U(env).notice(`${R.DIR_LABEL[dir]} 내 경로로 저장했어요`, (saved ? saved.summary : pinned.summary) + (miss ? `\n\n버스 정류장 ${miss}곳을 못 찾아 그 구간은 "추정"으로 나와요.` : ''))
  return true
}

async function choiceMenu (env, state, ch) {
  const isMine = ch.labels.includes('내 경로')
  const opts = []
  if (!isMine) opts.push('이 경로를 내 경로로 지정')
  const ends = F.endsFor(env.settings(), state.dir)
  const kakao = kakaoRouteURL(ends.from, ends.to) || (state.result && state.result.landingURL)
  if (kakao) opts.push('카카오맵에서 열기')
  if (!opts.length) return false
  const i = await U(env).choose(ch.labels.join(' · '), opts, routeTitle(ch.route))
  if (i < 0) return false
  if (opts[i] === '카카오맵에서 열기') { Safari.open(kakao); return false }
  return pin(env, state.dir, ch.route, state.result && state.result.all)
}

/** "내 경로" 줄: 다른 경로로 바꾸기 / 해제. 바뀌면 true */
async function mineMenu (env, state) {
  const ui = U(env)
  const pinned = env.settings().routes[state.dir]
  if (!pinned) { await ui.notice('내 경로가 없어요', '위 경로 카드를 누르거나 "전체 경로에서 고르기"로 지정하세요.'); return false }
  const i = await ui.choose(`${R.DIR_LABEL[state.dir]} 내 경로`, ['전체 경로에서 다시 고르기', '내 경로 해제'], pinned.summary + '\n버스·정류장만 바꾸려면 아래 "버스 · 정류장" 줄을 누르세요.')
  if (i < 0) return false
  if (i === 0) return pickFromAll(env, state)
  if (!await ui.confirm('내 경로 해제', pinned.summary, '해제', true)) return false
  const n = env.settings(); n.routes[state.dir] = null; env.saveSettings(n)
  return true
}

async function pickFromAll (env, state) {
  const all = (state.result && state.result.all) || []
  if (!all.length) { await U(env).notice('먼저 경로를 조회해 주세요'); return false }
  const i = await U(env).choose(`${R.DIR_LABEL[state.dir]} 경로 ${all.length}개`, all.map(routeTitle), '내가 실제로 타는 환승 경로를 고르세요. 버스 번호가 여러 개인 구간은 그중 아무거나 타는 것으로 봐요.')
  if (i < 0) return false
  return pin(env, state.dir, all[i], all)
}

const KIND_TONE = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

/** 경로 하나의 머리 줄: 큰 글자 "11:27 출발 → 12:35 도착", 아래 "내 경로 · 최단 · 5530 → 2호선 · 52분", 오른쪽 남은 시간 */
function planRow (table, ch, nowMs, onSelect) {
  const p = ch.plan
  const meta = `${ch.labels.join(' · ')} · ${ch.route.summary}`
  if (!p) {
    return K.cells(table, [{ text: `${hm(nowMs + ch.route.totalSec * 1000)} 도착`, size: 19, weight: 'bold', sub: `${meta} · 카카오 예상 ${ch.route.totalMin}분`, w: 100 }], { height: 64, onSelect, bg: 'card' })
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  const left = Math.round((p.leaveBy - nowMs) / 60000)
  const go = p.firstRealtime ? (left >= 1 ? `${hm(p.leaveBy)} 출발` : '지금 출발') : '지금 출발'
  const right = p.firstRealtime && left >= 1
    ? { text: `${left}분 후`, sub: '출발까지', tone: left < 5 ? 'danger' : 'accent' }
    : { text: est ? '추정' : '지금', sub: est ? '카카오 소요시간' : '출발', tone: est ? 'caution' : 'danger' }
  return K.cells(table, [
    { text: `${go} → ${hm(p.arriveAt)} 도착`, size: 19, weight: 'bold', sub: `${meta} · ${p.minutes}분${est ? ' · 일부 추정' : ''}`, w: 76 },
    { ...right, size: 17, weight: 'bold', right: true, w: 24 }
  ], { height: 66, onSelect, bg: 'card' })
}

/** 구간 한 줄: 노선(노선색 글자) · 탑승 정류장 · 시각 · 실시간/추정 */
function legRow (table, l) {
  const st = R.lineStyle(l)
  const kind = R.kindLabel(l)
  const name = l.type === 'SUBWAY' ? l.name : '버스 ' + l.name
  K.cells(table, [
    { text: '▍' + name, size: 14, weight: 'bold', tone: st.color, w: 30 },
    { text: l.from, size: 14, sub: l.alt ? R.altText(l.alt) : l.missing ? `${l.missing.join('·')} 도착정보 없음` : l.kind !== 'realtime' && l.note ? l.note : null, w: 44 },
    { text: hm(l.boardAt), size: 15, weight: 'semibold', tone: l.kind === 'realtime' ? 'ink' : 'sub', right: true, w: 14 },
    { text: kind, size: 12, weight: 'semibold', tone: KIND_TONE[kind], right: true, w: 12 }
  ], { height: l.kind !== 'realtime' && l.note || l.alt || l.missing ? 44 : 36, bg: 'card' })
}

function renderResult (table, env, state, reload) {
  const res = state.result
  if (state.loading) { K.line(table, '경로 조회 중…', { small: true }); return }
  if (!res) return
  if (!res.ok) { K.line(table, '경로 조회 불가 (' + res.error + ')', { tone: 'danger', height: 56 }); return }
  if (res.mineMissing) K.line(table, '이번 조회에서 내 경로를 못 찾았어요 (카카오 경로 목록에 없음)', { tone: 'caution', small: true, height: 50 })
  res.list.forEach((ch, i) => {
    if (i) K.space(table, 14)
    planRow(table, ch, res.fetchedAt, async () => { if (await choiceMenu(env, state, ch)) await reload(true) })
    if (ch.plan) for (const l of ch.plan.legs) legRow(table, l)
  })
  K.line(table, `${hm(res.fetchedAt)} 조회 · 경로를 누르면 내 경로 지정·카카오맵\n실시간: 버스·지하철 도착 정보 / 추정: 카카오 소요시간 기준`, { small: true, height: 50 })
}

// ── 날씨 ──

const TONE_WORD = { warm: '높음', cold: '낮음', same: '비슷' }

function renderWeather (table, state) {
  const wx = state.weather
  K.header(table, '날씨', wx && wx.place ? wx.place + ' 기준' : null)
  if (!wx) { K.line(table, state.weatherLoading ? '날씨 조회 중…' : '날씨 정보 없음', { small: true }); return }
  if (!wx.ok) { K.line(table, '날씨 조회 불가 (' + wx.error + ')', { tone: 'danger', height: 50 }); return }
  const b = wx.brief
  const h = b.headline
  const tone = h.tone === 'same' ? 'ink' : h.tone
  K.cells(table, [
    { text: `${W.deg(b.now.temp)} ${b.now.sky.word}`, size: 24, weight: 'bold', sub: `지금 · 체감 ${W.deg(b.now.feel)}${b.now.wind != null ? ' · 바람 ' + Math.round(b.now.wind) + 'm/s' : ''}`, w: 60 },
    { text: `${W.deg(b.hi)} / ${W.deg(b.lo)}`, size: 17, weight: 'semibold', sub: `${b.dayLabel} 최고 / 최저`, right: true, w: 40 }
  ], { height: 66 })
  K.line(table, (h.tone === 'warm' ? '▲ ' : h.tone === 'cold' ? '▼ ' : '= ') + h.text, { bold: true, tone })
  K.cells(table, [
    { text: b.umbrella.label, size: 16, weight: b.umbrella.level >= 1 ? 'bold' : null, tone: b.umbrella.level >= 2 ? 'cold' : 'ink', sub: b.umbrella.items.length ? b.umbrella.items.map(i => `${i.name} ${W.UMBRELLA[i.state].label.replace(/ (권장|주의)$/, '')}`).join(' · ') + (b.rain ? ' · ' + b.rain.text : '') : '남은 시간대 없음', w: 100 }
  ], { height: 56 })
  if (b.outfit) K.line(table, b.outfit.lines[0], { bold: true, sub: b.outfit.lines[1], height: 56 })
  for (const r of b.table) {
    const diff = r.diff == null ? '' : `${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}° ${TONE_WORD[r.tone]}`
    K.cells(table, [
      { text: `${b.dayLabel} ${r.name}`, size: 14, tone: 'sub', w: 44 },
      { text: W.deg(r.cur), size: 16, weight: 'semibold', right: true, w: 18 },
      { text: `${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}`, size: 13, tone: 'sub', right: true, w: 20 },
      { text: diff, size: 13, weight: 'semibold', tone: r.tone === 'same' ? 'sub' : r.tone, right: true, w: 18 }
    ], { height: 38 })
  }
  K.line(table, `Open-Meteo 예보 · ${hm(wx.fetchedAt)} 조회${wx.stale ? ' (지난 자료)' : ''} · 어제 값은 관측이 아닌 모델값`, { small: true, height: 40 })
}

function render (env, table, state) {
  table.removeAllRows()
  const s = env.settings()
  const reload = async (refetch) => { if (refetch) await load(env, table, state); else render(env, table, state) }
  const run = fn => async () => { await fn(); render(env, table, state) }
  const dirLabel = R.DIR_LABEL[state.dir]
  const pinned = s.routes[state.dir]

  if (state.mode === 'settings') { renderSettings(env, table, state, s, run); table.reload(); return }
  // 위젯 날씨 카드로 열면 날씨를 맨 위에
  if (state.section === 'weather') { renderWeather(table, state); K.space(table) }
  K.header(table, '경로', '출퇴근 · 버스·지하철 실시간')
  K.cells(table, [
    { text: state.dir === 'toWork' ? '출근  집 → 회사' : '퇴근  회사 → 집', size: 17, weight: 'bold', sub: '누르면 방향 바꾸기', w: 70 },
    { text: '새로 조회', size: 15, weight: 'semibold', tone: 'accent', right: true, w: 30 }
  ], {
    height: 56,
    onSelect: async () => {
      const i = await K.choose('경로', [`${state.dir === 'toWork' ? '퇴근' : '출근'}으로 바꾸기`, '지금 방향 새로 조회'])
      if (i < 0) return
      if (i === 0) { state.dir = state.dir === 'toWork' ? 'toHome' : 'toWork'; state.result = null }
      await load(env, table, state)
    }
  })
  renderResult(table, env, state, reload)
  if (state.section !== 'weather') { K.space(table); renderWeather(table, state) }

  K.space(table)
  K.header(table, `${dirLabel} 내 경로`)
  K.kv(table, '내 경로', pinned ? pinned.summary : '미지정', {
    tone: pinned ? 'ink' : 'sub',
    note: pinned ? '알림·위젯에 이 경로가 나와요. 누르면 바꾸기·해제' : '위 경로를 누르거나 아래에서 골라 지정',
    onSelect: async () => { if (await mineMenu(env, state)) await load(env, table, state); else render(env, table, state) }
  })
  if (pinned) {
    pinned.legs.forEach((leg, i) => {
      if (leg.type !== 'BUS') return
      const extra = (leg.extraStops || []).length
      K.kv(table, `버스 · ${leg.from}${extra ? ` (+${extra}곳)` : ''}`, leg.names.join(' · ') || '–', {
        note: (leg.names.length > 1 ? '먼저 도착하는 차로 계산' : '탈 버스 추가') + (extra ? ' · 묶은 정류장도 같이 조회' : '') + ' · 누르면 메뉴',
        onSelect: run(async () => busLegMenu(env, state, i))
      })
    })
  }
  K.action(table, '전체 경로에서 내 경로 고르기', async () => { if (await pickFromAll(env, state)) await load(env, table, state) })
  K.action(table, `지금 ${dirLabel} 알림 보내기`, run(async () => { state.last = await env.sendNow(state.dir) }), { sub: '알림이 잘 오는지 확인' })
  if (state.last) K.line(table, state.last.title + '\n' + state.last.body, { small: true, height: Math.min(260, 36 + state.last.body.split('\n').length * 18) })

  renderSettings(env, table, state, s, run)
  table.reload()
}

/** 설정 구획들 (목록 화면 아래쪽, 카드 화면의 "설정") */
function renderSettings (env, table, state, s, run) {
  if (state.mode === 'settings') K.header(table, '설정', '닫으면 카드 화면으로 돌아가요')
  K.space(table)
  K.header(table, '장소')
  for (const w of ['home', 'work']) {
    K.kv(table, PLACE_LABEL[w], s.places[w] ? s.places[w].name : '미지정', { tone: s.places[w] ? 'ink' : 'danger', onSelect: run(() => editPlace(env, w)) })
  }

  K.space(table)
  K.header(table, '근무', '출퇴근 시간대·반차·야근 계산 기준')
  K.kv(table, '오늘 근무', state.today ? state.today.label : '확인 중', {
    note: (state.today ? state.today.detail + ' · ' : '') + '야근·반차·재택·휴가는 누르면 바꾸기',
    onSelect: run(async () => { if (await dayMenu(env)) state.today = await homeActions(env).today() })
  })
  K.kv(table, '근무시간', `${s.work.start}–${s.work.end}`, { note: '출근 시간대: 시작 2시간 전~시작 · 퇴근: 끝~2시간 뒤', onSelect: run(async () => { if (await workMenu(env, 'hours')) state.today = await homeActions(env).today() }) })
  K.kv(table, '점심시간', `${s.work.lunchStart}–${s.work.lunchEnd}`, { note: '반차 계산에 써요', onSelect: run(async () => { if (await workMenu(env, 'lunch')) state.today = await homeActions(env).today() }) })
  K.kv(table, '이동 중엔 지금 위치에서', s.liveRoute ? '켜짐' : '꺼짐', {
    note: '출퇴근 시간대에 집·회사 밖이면 내 경로의 남은 구간으로 계산 · 위치는 저장 안 함',
    onSelect: run(async () => { const n = env.settings(); n.liveRoute = !n.liveRoute; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, '출퇴근 기록', '단축어·위치로 자동 · 좌표는 저장 안 함')
  const ls = logSummary(env)
  K.kv(table, '오늘', ls.short || '없음', { note: ls.today || '누르면 보기·고치기 (지난 날도)', onSelect: run(() => logMenu(env)) })
  K.kv(table, '통계', ls.avg || '기록 모으는 중', { note: '최근 30일 평균 · 요일별 · 튀는 날 빼고', onSelect: run(() => statsMenu(env)) })
  K.kv(table, '위치로 자동 추정', s.logByLocation ? '켜짐' : '꺼짐', {
    note: '위젯·앱이 출퇴근 시간대에 본 집·회사·밖으로 시각 짐작',
    onSelect: run(async () => { const n = env.settings(); n.logByLocation = !n.logByLocation; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, 'API 키')
  for (const n of KEY_ORDER) {
    const has = Sec.has(n)
    K.kv(table, Sec.KEYS[n].label, has ? '저장됨' : '없음', { tone: has ? 'ok' : 'danger', note: Sec.KEYS[n].use, onSelect: run(() => keyMenu(env, n)) })
  }

  K.space(table)
  K.header(table, '알림')
  K.kv(table, '주말·공휴일엔 알림 안 보냄', s.skipHolidays ? '켜짐' : '꺼짐', {
    note: '자동 실행일 때만. "지금 알림 보내기"는 항상 보내요',
    onSelect: run(async () => { const n = env.settings(); n.skipHolidays = !n.skipHolidays; env.saveSettings(n) })
  })
  K.action(table, '출퇴근 시간 자동 알림 만들기 (단축어 안내)', () => Safari.open(DOCS + 'setup-03-shortcuts.md'))

  K.space(table)
  K.header(table, '위젯')
  K.kv(table, '경로 카드를 누르면', s.widgetTap === 'kakao' ? '카카오맵 경로' : 'My Daily 경로 화면', {
    note: '누르면 바꾸기 · 날씨 카드는 항상 My Daily 날씨',
    onSelect: run(async () => { const n = env.settings(); n.widgetTap = n.widgetTap === 'kakao' ? 'app' : 'kakao'; env.saveSettings(n) })
  })
  K.kv(table, '위젯 배경', s.widgetBg === 'glass' ? '투명(유리)' : '기본', {
    note: require('./widget').glassSupported() ? '누르면 바꾸기 · 위젯은 다음 갱신이나 ⟳ 때 바뀌어요' : 'iOS 27.2 이상에서만 투명(유리) · 지금은 기본으로 보여요',
    onSelect: run(async () => { const n = env.settings(); n.widgetBg = n.widgetBg === 'glass' ? 'default' : 'glass'; env.saveSettings(n) })
  })

  K.space(table)
  K.header(table, '앱 화면')
  K.kv(table, '앱을 열면', s.appView === 'list' ? '목록 화면' : '카드 화면', {
    note: '누르면 바꾸기 · 다음에 앱을 열 때부터 적용',
    onSelect: run(async () => { const n = env.settings(); n.appView = n.appView === 'list' ? 'html' : 'list'; env.saveSettings(n) })
  })

  if (env.store.hasLegacy()) {
    K.space(table)
    K.action(table, '예전 버전 데이터 지우기', run(async () => {
      if (!await K.confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨·공지 임시 저장을 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
    }), { destructive: true, sub: '이제 쓰지 않는 기록이 남아 있어요' })
  }

  K.space(table)
  K.header(table, '정보')
  const ctx = env.ctx || {}
  const st = updateStatusText(ctx.update, ctx.code || {})
  K.kv(table, '버전', (ctx.code && ctx.code.version) || '–')
  K.kv(table, '업데이트', st.text, { tone: st.level === 'warn' ? 'caution' : st.level === 'ok' ? 'ok' : 'sub' })
  K.kv(table, '로더', (ctx.loader && ctx.loader.version) || '–', { note: ctx.usedFallback ? '받아 둔 버전으로 실행 중' : null })
  K.kv(table, '오늘 호출 수', env.usage())
}

async function load (env, table, state) {
  const s = env.settings()
  if (!s.places.home || !s.places.work || !Sec.has('kakao')) {
    state.result = { ok: false, error: !Sec.has('kakao') ? '카카오 키를 먼저 넣어 주세요' : '집·회사 위치를 먼저 지정해 주세요', list: [] }
    render(env, table, state)
    return
  }
  state.loading = true
  render(env, table, state)
  try {
    const sit = env.situation ? await env.situation(state.dir).catch(() => null) : null
    state.result = await F.evaluate({ store: env.store, settings: s, dir: state.dir, detail: 'all', origin: sit ? sit.origin : null })
  } finally {
    state.loading = false
  }
  render(env, table, state)
}

/**
 * 오늘 근무 상태 고르기 (야근·반차·재택·출장·휴일 근무 / 연차·휴가 기간).
 * 하루짜리 상태는 날짜와 함께 저장되어 다음 날 자동으로 '자동'이 된다. 위치는 저장하지 않는다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function dayMenu (env) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const day = D.cleanDay(env.store.loadDay(), today)
  const w = env.settings().work
  const m = D.workMinutes(w)
  const opts = [
    '자동 (평소대로)',
    '야근 (퇴근 시각 입력)',
    `오전 반차 (${w.lunchEnd} 출근)`,
    `오후 반차 (${w.lunchStart} 퇴근)`,
    '재택 (출퇴근 알림 끔)',
    '출장 (출퇴근 알림 끔)',
    '휴일 근무 (쉬는 날에도 출퇴근)',
    day.leave ? `연차·휴가 기간 바꾸기 (${day.leave.from} ~ ${day.leave.to})` : '연차·휴가 기간 정하기'
  ]
  if (day.leave) opts.push('연차·휴가 기간 지우기')
  const now = D.STATUS[day.status] + (day.status === 'overtime' && day.endAt != null ? ' ' + D.hhmm(day.endAt) : '')
  const i = await ui.choose('오늘 근무', opts, `지금: ${now}\n하루짜리 상태는 내일 자동으로 돌아가요`)
  if (i < 0) return false
  if (i === 8) {
    if (!await ui.confirm('휴가 기간 지우기', `${day.leave.from} ~ ${day.leave.to}`, '지우기', true)) return false
    env.store.saveDay({ ...day, leave: null })
    return true
  }
  if (i === 7) {
    const cur = day.leave || { from: today, to: today }
    const from = D.parseDateInput(await ui.ask('휴가 첫날', '예: 12-24 (연도 없으면 올해)', cur.from.slice(5)), today)
    if (!from) { await ui.notice('날짜를 12-24 처럼 넣어 주세요'); return false }
    const to = D.parseDateInput(await ui.ask('휴가 마지막 날', '하루면 첫날과 같게', (cur.to >= from ? cur.to : from).slice(5)), from)
    if (!to || to < from) { await ui.notice('마지막 날은 첫날과 같거나 뒤여야 해요'); return false }
    env.store.saveDay({ ...day, leave: { from, to } })
    return true
  }
  const status = D.STATUS_ORDER[i]
  let endAt = null
  if (status === 'overtime') {
    const t = await ui.ask('야근 퇴근 시각', `예: 21:00 (업무 시작 ${w.start} 뒤)`, D.hhmm(Math.min(m.end + 180, 1440)))
    if (t == null) return false
    endAt = require('../time').parseHHMM(t)
    if (endAt == null || endAt <= m.start) { await ui.notice('시각을 21:00 처럼 넣어 주세요'); return false }
    if (endAt >= 1440) endAt = 1439
  }
  env.store.saveDay({ ...day, date: today, status, endAt })
  return true
}

// ── 출퇴근 기록 ──

const logOf = env => env.log ? env.log() : C.cleanLog(env.store.loadCommute ? env.store.loadCommute() : null, seoulDateKey(new Date()))
const saveLog = (env, l) => env.saveLog ? env.saveLog(l) : env.store.saveCommute(l)
const shortDate = k => `${+k.slice(5, 7)}/${+k.slice(8)}`

/**
 * 출퇴근 기록 보기·고치기. 오늘(또는 고른 날)의 네 사건을 지금 시각·직접 입력으로 바꾸거나 지운다.
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function logMenu (env, dateKey = null) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const key = dateKey || today
  let changed = false
  for (;;) {
    const log = logOf(env)
    const day = log.days[key] || { e: {} }
    const opts = C.EVENTS.map(k => `${C.EVENT_LABEL[k]}  ${C.eventText(day.e[k])}`)
    opts.push(key === today ? '다른 날 기록 보기·고치기' : '오늘로 돌아가기')
    const msg = (C.dayText(log, key) || '기록 없음') + '\n단축어 > 직접 고친 값 > 위치 추정 순으로 믿어요'
    const i = await ui.choose(`출퇴근 기록 · ${key === today ? '오늘' : shortDate(key)}`, opts, msg)
    if (i < 0) return changed
    if (i === 4) {
      if (key !== today) return (await logMenu(env, today)) || changed
      const k = C.parsePastDate(await ui.ask('어느 날', '예: 12-16 (최근 120일)', shortDate(addDays(today, -1)).replace('/', '-')), today)
      if (!k) { await ui.notice('날짜를 12-16 처럼 넣어 주세요 (최근 120일)'); continue }
      return (await logMenu(env, k)) || changed
    }
    const kind = C.EVENTS[i]
    const cur = day.e[kind]
    const sub = [key === today ? '지금 시각으로' : null, '시각 입력', cur ? '지우기' : null].filter(Boolean)
    const j = await ui.choose(C.EVENT_LABEL[kind], sub, cur ? `지금: ${C.eventText(cur)}` : '기록 없음')
    if (j < 0) continue
    const what = sub[j]
    if (what === '지우기') {
      C.remove(log, key, kind)
    } else {
      let min
      if (what === '지금 시각으로') min = seoulMinutesOfDay(new Date())
      else {
        const t = await ui.ask(`${C.EVENT_LABEL[kind]} 시각`, '예: 07:42', cur ? D.hhmm(cur.t) : '')
        if (t == null) continue
        min = parseHHMM(t)
        if (min == null || min >= 1440) { await ui.notice('시각을 07:42 처럼 넣어 주세요'); continue }
      }
      C.record(log, { dateKey: key, kind, min, src: 'me' })
      const e = log.days[key].e
      const [a, b] = C.EVENT_DIR[kind] === 'toWork' ? ['depHome', 'arrWork'] : ['depWork', 'arrHome']
      if (e[a] && e[b] && e[b].t <= e[a].t) await ui.notice('도착이 출발보다 이르거나 같아서 소요시간은 계산하지 않아요')
    }
    saveLog(env, log)
    changed = true
  }
}

/** 통계 보기 (최근 30일, 튀는 날 뺌) */
async function statsMenu (env) {
  const ui = U(env)
  const today = seoulDateKey(new Date())
  const i = await ui.choose('출퇴근 통계 · 최근 30일', ['확인', '기록 모두 지우기'], C.statsText(logOf(env), today))
  if (i !== 1) return false
  if (!await ui.confirm('기록 모두 지우기', '출퇴근 기록과 통계를 모두 지워요. 되돌릴 수 없어요.', '지우기', true)) return false
  if (env.clearLog) env.clearLog(); else env.store.removeCommute()
  return true
}

/** 설정·홈에 보여 줄 한 줄 요약 */
function logSummary (env) {
  const today = seoulDateKey(new Date())
  const log = logOf(env)
  const w = C.stats(log, today, 'toWork')
  const h = C.stats(log, today, 'toHome')
  const avg = (name, s) => s.avg30 != null ? `${name} ${s.avg30}분` : null
  return {
    today: C.dayText(log, today),
    short: C.dayShort(log, today),
    avg: [avg('출근', w), avg('퇴근', h)].filter(Boolean).join(' · ') || null
  }
}

// ── 일정 경로 (미리 알림·캘린더) ──

/** 읽기 오류 → 안내 한 줄 */
function agendaErrorText (errors) {
  const e = errors || {}
  if (e.rem && e.cal) return '미리 알림·캘린더를 읽지 못했어요. 설정 앱 → Scriptable → 미리 알림·캘린더 접근을 허용해 주세요'
  if (e.rem) return '미리 알림을 읽지 못했어요 (설정 앱 → Scriptable → 미리 알림)'
  if (e.cal) return '캘린더를 읽지 못했어요 (설정 앱 → Scriptable → 캘린더 → 전체 접근)'
  return ''
}

/** 목적지 고르기: 카카오 장소 검색(일정 장소·메모·제목으로 미리 채움) 또는 집·회사 */
async function pickDest (env, item, current) {
  const ui = U(env)
  const s = env.settings()
  const opts = ['장소 검색 (카카오)']
  if (s.places.home) opts.push('집')
  if (s.places.work) opts.push('회사')
  const i = await ui.choose('목적지', opts, item.place ? `일정 장소: ${item.place}` : '미리 알림의 위치는 읽을 수 없어 여기서 골라요')
  if (i < 0) return null
  if (opts[i] === '집') return { ...s.places.home, name: '집' }
  if (opts[i] === '회사') return { ...s.places.work, name: '회사' }
  if (!Sec.has('kakao')) { await ui.notice('카카오 키가 필요해요', '설정 → API 키에서 카카오 키를 넣어 주세요'); return null }
  const q = await ui.ask('목적지 검색', '장소·건물·주소 이름', current || A.searchQuery(item), '검색어')
  if (!q || !q.trim()) return null
  let list
  try { list = await F.searchPlaces(env.store, q.trim(), s.places.home || s.places.work) } catch (e) { await ui.notice('검색 실패', Sec.safeMessage(e)); return null }
  if (!list.length) { await ui.notice('검색 결과 없음', '다른 이름으로 검색해 보세요'); return null }
  const j = await ui.choose('목적지 고르기', list.map(p => `${p.name} · ${p.address}`))
  return j >= 0 ? { name: list[j].name, lat: list[j].lat, lon: list[j].lon } : null
}

/** 등록한 일정 고치기: 목적지 · 출발지 · 여유시간 · 해제 */
async function editPlan (env, key) {
  const ui = U(env)
  const plans = env.plans()
  const p = plans.items[key]
  if (!p) return false
  const opts = [`목적지 바꾸기 (${p.dest.name})`, `출발지: ${A.ORIGIN_LABEL[p.origin]}`, `여유시간: ${p.margin}분`, '경로 등록 해제']
  const j = await ui.choose(p.title || '일정', opts, A.whenText(p.at, Date.now()) + (p.gone ? '\n미리 알림·캘린더에서 찾을 수 없어요 (지워졌거나 완료)' : ''))
  if (j < 0) return false
  if (j === 0) {
    const d = await pickDest(env, { title: p.title, place: null, hint: '' }, p.dest.name)
    if (!d) return false
    p.dest = d
  } else if (j === 1) {
    const os = ['자동 (2시간 안이면 지금 위치, 근무 중이면 회사, 아니면 집)', '집', '회사', '지금 위치 (출발할 때 있는 곳)']
    const k = await ui.choose('출발지', os, `지금: ${A.ORIGIN_LABEL[p.origin]}`)
    if (k < 0) return false
    p.origin = A.ORIGIN[k]
  } else if (j === 2) {
    const t = await ui.ask('여유시간 (분)', '일정 시각보다 몇 분 먼저 도착할지 (0~120)', String(p.margin))
    const n = Number(String(t || '').trim())
    if (t == null) return false
    if (!Number.isInteger(n) || n < 0 || n > 120) { await ui.notice('0~120 사이 숫자로 넣어 주세요'); return false }
    p.margin = n
  } else {
    if (!await ui.confirm('경로 등록 해제', `${p.title}\n미리 알림·캘린더 일정은 그대로 남아요`, '해제', true)) return false
    delete plans.items[key]
  }
  env.savePlans(plans)
  return true
}

/**
 * 일정 고르기 → 등록(목적지 고르기) 또는 고치기
 * @returns {Promise<boolean>} 바뀌었는지
 */
async function agendaMenu (env) {
  const ui = U(env)
  if (!env.agenda) { await ui.notice('일정 경로', '이 화면에서는 쓸 수 없어요'); return false }
  const now = Date.now()
  const ag = await env.agenda()
  const plans = env.plans()
  const err = agendaErrorText(ag.errors)
  const okSrc = ['rem', 'cal'].filter(k => !ag.errors[k])
  if (A.sync(plans, ag.items, okSrc)) env.savePlans(plans)
  // 목록 = 7일 안 일정 + (목록에 없는) 등록해 둔 일정
  const list = ag.items.map(x => ({ x, reg: !!plans.items[x.key] }))
  for (const p of Object.values(plans.items)) if (!ag.items.some(x => x.key === p.key)) list.push({ x: { key: p.key, title: p.title, at: p.at }, reg: true, gone: p.gone })
  list.sort((a, b) => a.x.at - b.x.at)
  if (!list.length) { await ui.notice('일정 경로', (err ? err + '\n\n' : '') + '앞으로 7일 안에 시각이 있는 미리 알림·캘린더 일정이 없어요'); return false }
  const i = await ui.choose('일정 경로', list.map(e => A.itemLabel(e.x, now, e.reg) + (e.gone ? ' (찾을 수 없음)' : '')), err || '경로를 붙일 일정을 고르세요\n7일 안, 시각이 있는 미리 알림·캘린더 일정')
  if (i < 0) return false
  const { x, reg } = list[i]
  if (reg) return editPlan(env, x.key)
  const dest = await pickDest(env, x)
  if (!dest) return false
  A.register(plans, x, dest)
  env.savePlans(plans)
  await ui.notice('등록했어요', `${x.title}\n목적지 ${dest.name} · 출발지 자동 · 여유 ${A.DEFAULT_MARGIN}분\n일정 24시간 전부터 홈에 출발 시각이 나와요`)
  return true
}

/**
 * 다음 등록 일정의 출발 계획 (홈 카드). 24시간 안이면 카카오 추천 경로로 소요시간(지금 조회 기준) → 권장 출발.
 * 경로 응답은 이번 실행의 화면에만 쓰고 저장하지 않는다.
 */
async function nextTrip (env) {
  if (!env.plans) return null
  const plans = env.plans()
  if (!Object.keys(plans.items).length) return null
  const ag = env.agenda ? await env.agenda().catch(() => null) : null
  if (ag && A.sync(plans, ag.items, ['rem', 'cal'].filter(k => !ag.errors[k]))) env.savePlans(plans)
  const now = Date.now()
  const p = A.next(plans, now)
  if (!p) return null
  const s = env.settings()
  const out = { key: p.key, title: p.title, when: A.whenText(p.at, now), at: p.at, dest: p.dest.name, margin: p.margin, fetchedAt: now }
  if (!A.routeDue(p.at, now)) { out.later = true; return out }
  if (!Sec.has('kakao')) { out.error = '카카오 키를 먼저 넣어 주세요'; return out }
  const plan = await F.planFor({ store: env.store, settings: s, dateKey: seoulDateKey(new Date(p.at)) }).catch(() => null)
  const wantHere = p.origin === 'here' || (p.origin === 'auto' && p.at - now <= 120 * 60000)
  const here = wantHere ? await F.currentLocation().catch(() => null) : null
  const o = A.resolveOrigin(p, now, plan, !!here)
  const round = v => Math.round(v * 1e4) / 1e4
  const from = o === 'here' ? { lat: round(here.lat), lon: round(here.lon), name: '지금 위치' } : s.places[o] ? { ...s.places[o], name: PLACE_LABEL[o] } : null
  out.from = A.ORIGIN_LABEL[o] + (p.origin === 'auto' ? ' (자동)' : '')
  if (!from) { out.error = `${PLACE_LABEL[o]} 위치를 먼저 지정해 주세요`; return out }
  const r = await F.tripRoute({ store: env.store, from, to: p.dest })
  if (!r.ok) { out.error = r.error; return out }
  out.totalMin = r.route.totalMin
  out.departAt = A.departAt(p.at, r.route.totalMin, p.margin)
  out.legs = R.timeline(r.route, [], Math.max(out.departAt, now)).legs
  out.kakaoURL = kakaoRouteURL(from, p.dest) || r.landingURL
  return out
}

/** 근무시간·점심시간 바꾸기 ('hours' | 'lunch') */
async function workMenu (env, which) {
  const ui = U(env)
  const s = env.settings()
  const w = s.work
  const lunch = which === 'lunch'
  const cur = lunch ? `${w.lunchStart}-${w.lunchEnd}` : `${w.start}-${w.end}`
  const t = await ui.ask(lunch ? '점심시간' : '근무시간', lunch ? '반차 계산에 써요 (오전 반차 = 점심 끝에 출근)' : '출근 시간대 = 시작 2시간 전~시작\n퇴근 시간대 = 끝~2시간 뒤', cur, '09:00-18:00')
  if (t == null) return false
  const r = D.parseRange(t)
  if (!r) { await ui.notice('09:00-18:00 처럼 넣어 주세요'); return false }
  const next = lunch ? { ...w, lunchStart: D.hhmm(r[0]), lunchEnd: D.hhmm(r[1]) } : { ...w, start: D.hhmm(r[0]), end: D.hhmm(r[1]) }
  const cleaned = D.cleanWork(next)
  if (JSON.stringify(cleaned) !== JSON.stringify(next)) { await ui.notice('점심시간은 근무시간 안에 있어야 해요'); return false }
  s.work = cleaned
  env.saveSettings(s)
  return true
}

/** 카드 화면(HTML)에서 쓰는 동작들 */
function homeActions (env) {
  const kakaoOf = state => {
    const ends = F.endsFor(env.settings(), state.dir)
    return kakaoRouteURL(ends.from, ends.to) || (state.result && state.result.landingURL)
  }
  return {
    async load (state) {
      const s = env.settings()
      if (!s.places.home || !s.places.work || !Sec.has('kakao')) {
        return { ok: false, error: !Sec.has('kakao') ? '카카오 키를 먼저 넣어 주세요 (오른쪽 위 설정)' : '집·회사 위치를 먼저 지정해 주세요 (오른쪽 위 설정)', list: [] }
      }
      // 출퇴근 시간대에 이동 중이면 지금 위치에서 (위치는 이번 실행에서만, 1분 동안 다시 씀)
      const sit = env.situation ? await env.situation(state.dir).catch(() => null) : null
      const res = await F.evaluate({ store: env.store, settings: s, dir: state.dir, detail: 'all', origin: sit ? sit.origin : null })
      // 경로를 못 받으면 내 기록 평균으로 (개인 통계 추정 표시)
      if (!res.ok) {
        try { res.personal = C.personalLine(logOf(env), seoulDateKey(new Date()), state.dir, sit ? sit.plan : null, seoulMinutesOfDay(new Date())) } catch (e) { /* 없음 */ }
      }
      return res
    },
    // 오늘 근무 상태 한 줄 { label, detail }
    async today () {
      const sit = env.situation ? await env.situation(null, false).catch(() => null) : null
      if (!sit) return null
      const rec = logSummary(env).today
      return { label: sit.plan.label || '평소 근무', detail: D.windowText(sit.plan), rec: rec ? '오늘 ' + rec : null }
    },
    day: () => dayMenu(env),
    work: which => workMenu(env, which),
    log: () => logMenu(env),
    agenda: () => agendaMenu(env),
    trip: key => editPlan(env, key),
    nextTrip: () => nextTrip(env).catch(e => ({ error: Sec.safeMessage(e) })),
    tripKakao (t) { if (t && t.kakaoURL) Safari.open(t.kakaoURL) },
    stats: () => statsMenu(env),
    weather: () => env.weather ? env.weather().catch(e => ({ ok: false, error: Sec.safeMessage(e) })) : Promise.resolve({ ok: false, error: '날씨 없음' }),
    choice: (state, i) => state.result && state.result.list[i] ? choiceMenu(env, state, state.result.list[i]) : false,
    bus: (state, i) => busLegMenu(env, state, i),
    pickAll: state => pickFromAll(env, state),
    unpin: state => mineMenu(env, state),
    async kakao (state) {
      const u = kakaoOf(state)
      if (u) Safari.open(u)
      else await U(env).notice('집·회사 위치를 먼저 지정해 주세요')
    },
    notify: dir => env.sendNow(dir),
    // ── 카드 화면 안 설정 ──
    settingsInfo () {
      const s = env.settings()
      const ctx = env.ctx || {}
      const st = updateStatusText(ctx.update, ctx.code || {})
      return {
        places: { home: s.places.home ? s.places.home.name : null, work: s.places.work ? s.places.work.name : null },
        keys: KEY_ORDER.map(n => ({ name: n, label: Sec.KEYS[n].label, use: Sec.KEYS[n].use, has: Sec.has(n) })),
        skipHolidays: s.skipHolidays,
        widgetTap: s.widgetTap,
        widgetBg: s.widgetBg,
        glassOk: require('./widget').glassSupported(),
        appView: s.appView,
        work: s.work,
        liveRoute: s.liveRoute,
        logByLocation: s.logByLocation,
        log: logSummary(env),
        plans: env.plans ? Object.keys(env.plans().items).length : null,
        agendaWidget: env.agendaWidget ? env.agendaWidget() : null,
        version: (ctx.code && ctx.code.version) || '–',
        update: st,
        loader: (ctx.loader && ctx.loader.version) || '–',
        usage: env.usage ? env.usage() : '',
        legacy: !!(env.store.hasLegacy && env.store.hasLegacy())
      }
    },
    // 경로 조회에 영향을 주는 설정이 바뀌었는지 보려고 (집·회사·내 경로·키)
    routeKey () {
      const s = env.settings()
      return JSON.stringify([s.places, s.routes, s.liveRoute]) + KEY_ORDER.map(n => Sec.has(n)).join()
    },
    place: which => editPlace(env, which),
    key: name => keyMenu(env, name),
    toggle (what) {
      const n = env.settings()
      if (what === 'skip') n.skipHolidays = !n.skipHolidays
      if (what === 'tap') n.widgetTap = n.widgetTap === 'kakao' ? 'app' : 'kakao'
      if (what === 'view') n.appView = n.appView === 'list' ? 'html' : 'list'
      if (what === 'live') n.liveRoute = !n.liveRoute
      if (what === 'bg') n.widgetBg = n.widgetBg === 'glass' ? 'default' : 'glass'
      if (what === 'logloc') n.logByLocation = !n.logByLocation
      env.saveSettings(n)
    },
    docs: () => Safari.open(DOCS + 'setup-03-shortcuts.md'),
    async legacy () {
      if (!await U(env).confirm('예전 데이터 지우기', '예전 위젯이 쓰던 출퇴근 기록·날씨·공지 임시 저장을 지워요. 지금 기능에는 영향이 없어요.', '지우기', true)) return
      env.store.removeLegacy()
    }
  }
}

async function runApp (env, dir, section) {
  // 방향: 단축어·알림·위젯에서 정해 왔으면 그대로, 아니면 근무 상태·위치로
  if (!dir && env.situation) dir = await env.situation(null).then(x => x.dir, () => null)
  dir = dir || R.dirOf(Date.now())
  // 카드 화면 (WebView). 없거나 실패하면 목록 화면으로
  if (env.settings().appView !== 'list' && typeof WebView !== 'undefined') {
    try {
      await require('./home').runHome(env, homeActions(env), dir, section)
      return
    } catch (e) {
      console.error('카드 화면 실패, 목록 화면으로: ' + Sec.safeMessage(e))
    }
  }
  const table = new UITable()
  table.showSeparators = true
  const state = { section: section === 'weather' ? 'weather' : 'route', dir, result: null, last: null, loading: false, weather: null, weatherLoading: !!env.weather }
  render(env, table, state)
  const shown = table.present(false)
  const wx = env.weather
    ? env.weather().catch(e => ({ ok: false, error: Sec.safeMessage(e) })).then(w => { state.weather = w; state.weatherLoading = false; render(env, table, state) })
    : null
  homeActions(env).today().then(t => { state.today = t; render(env, table, state) }, () => null)
  await load(env, table, state)
  await wx
  await shown
}

module.exports = { runApp, render, savePlaceFromText }
