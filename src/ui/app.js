// 앱 화면: 홈 / 날씨 / 근무 / 생활 / 설정 (Scriptable 전역 사용: UITable 등)

const K = require('./kit')
const T = require('../time')
const St = require('../state')
const { color } = require('./widget')
const { nextHoliday } = require('../holidays')
const { renderSettings } = require('./settings')
const { UMBRELLA } = require('../weather')
const { renderTransit } = require('./transit')

const TABS = [['home', '홈'], ['weather', '날씨'], ['transit', '교통'], ['work', '근무'], ['life', '생활'], ['settings', '설정']]

function tabBar (table, tab, go) {
  const r = new UITableRow()
  r.height = 48
  for (const [key, label] of TABS) {
    const c = UITableCell.button(label)
    c.widthWeight = 16
    c.titleColor = color(key === tab ? 'accent' : 'sub')
    c.titleFont = key === tab ? Font.boldSystemFont(15) : Font.systemFont(14)
    c.onTap = () => go(key)
    r.addCell(c)
  }
  table.addRow(r)
}

function timerText (line) {
  if (!line.timer) return line.value
  const left = Math.round((line.timer - Date.now()) / 60000)
  return left > 0 ? `${line.value} (${T.durationText(left)} 남음)` : line.value
}

function deg (v) { return v == null ? '–' : Math.round(v) + '°' }
function signed (v) { if (v == null) return '–'; const n = Math.round(v); return (n > 0 ? '+' : '') + n + '°' }

// ── 홈 ──
function renderHome (table, b, env) {
  K.header(table, `${b.dateText} · ${b.modeName}`, `${b.placeName} · ${b.resolved.reason}`)
  const wx = b.weather
  if (wx) {
    K.kv(table, `${wx.sky.word}`, `${deg(wx.temp)} (체감 ${deg(wx.feel)})`)
    K.line(table, wx.headline.text, { bold: true, tone: wx.headline.tone, sub: wx.tomorrowFocus ? '내일 아침 7:30 기준' : '어제 같은 시각 대비 (어제 값은 모델 기준)', height: 56 })
    K.kv(table, (wx.tomorrowFocus ? '내일 ' : '') + '우산', wx.umbrella.label + (wx.rain ? ` · ${wx.rain.text}` : ''), { tone: wx.umbrella.level >= 2 ? 'cold' : 'ink' })
    if (wx.outfit) K.line(table, wx.outfit.lines[0], { sub: wx.outfit.lines[1], height: 56 })
  } else {
    K.line(table, '날씨 조회 불가', { bold: true, sub: env.weatherError || '', height: 56 })
  }
  K.space(table)
  for (const l of b.focus) K.kv(table, l.label, timerText(l), { tone: l.tone, note: l.note })
  for (const a of b.alerts) K.line(table, a.text, { bold: true, tone: a.tone, sub: a.source, height: 52 })
  K.space(table)
  if (b.next) {
    K.action(table, `지금 기록: ${b.next.label}`, async () => {
      await env.record(b.next.type)
    })
  }
  if (b.route) K.action(table, b.route.label + (b.route.kind === 'kakao' ? ' (카카오맵)' : ' (단축어)'), () => Safari.open(b.route.url))
  K.action(table, '위젯 미리보기 (큰 크기)', () => env.preview('large'))
  K.action(table, '위젯 미리보기 (중간 크기)', () => env.preview('medium'))
  K.action(table, '새로고침', () => env.reload(true))
  K.line(table, (wx ? wx.dataLabel : '날씨 조회 불가') + ' · Open-Meteo', { small: true })
}

// ── 날씨 ──
function renderWeather (table, b, env) {
  const wx = b.weather
  if (!wx) {
    K.header(table, '날씨', '조회 불가')
    K.line(table, env.weatherError || '위치를 확인해 주세요', { small: true, height: 56 })
    return
  }
  K.header(table, `${b.placeName} · ${wx.sky.word} ${deg(wx.temp)}`, wx.dataLabel)
  K.line(table, wx.headline.text, { bold: true, tone: wx.headline.tone })
  const [prevName, curName] = wx.tomorrowFocus ? ['오늘', '내일'] : ['어제', '오늘']
  K.kv(table, `시간 (${prevName} → ${curName})`, '차이', { tone: 'sub' })
  for (const r of wx.table) {
    const tone = r.diff == null ? 'sub' : r.tone
    const word = r.diff == null ? '' : r.tone === 'warm' ? ' 상승' : r.tone === 'cold' ? ' 하강' : ' 비슷'
    K.kv(table, `${r.name}  ${deg(r.prev)} → ${deg(r.cur)}`, signed(r.diff) + word, { tone })
  }
  K.space(table)
  K.kv(table, (wx.tomorrowFocus ? '내일 ' : '') + '우산', wx.umbrella.label, { tone: wx.umbrella.level >= 2 ? 'cold' : 'ink' })
  for (const i of wx.umbrella.items) K.kv(table, '  ' + i.name, UMBRELLA[i.state].label, { tone: 'sub' })
  if (wx.rain) K.kv(table, '비·눈 예상 시간', wx.rain.text.replace(' 비·눈 예상', ''))
  if (wx.outfit) {
    K.line(table, '옷차림: ' + wx.outfit.lines[0], { bold: true, sub: wx.outfit.lines[1], height: 56 })
  }
  K.space(table)
  K.kv(table, '최고 · 최저', `${deg(wx.hi)} · ${deg(wx.lo)}`)
  K.kv(table, '바람 · 습도', `${wx.wind == null ? '–' : Math.round(wx.wind) + 'm/s'} · ${wx.humidity == null ? '–' : Math.round(wx.humidity) + '%'}`)
  K.kv(table, '자외선 지수', wx.uv == null ? '–' : String(Math.round(wx.uv)))
  K.kv(table, '미세먼지', wx.air.level < 0 ? '확인 불가' : `${wx.air.label} (${wx.air.pm10 == null ? '–' : Math.round(wx.air.pm10)} · ${wx.air.pm25 == null ? '–' : Math.round(wx.air.pm25)}㎍/㎥)`, { tone: wx.air.level >= 2 ? wx.air.tone : 'ink', note: '모델 추정 (CAMS, 약 45km 격자)' })
  if (wx.sunrise) K.kv(table, '일출 · 일몰', `${T.formatTime(new Date(wx.sunrise * 1000))} · ${T.formatTime(new Date(wx.sunset * 1000))}`)
  K.line(table, '날씨: Open-Meteo. 어제 값은 관측이 아닌 예보 모델값입니다.', { small: true, height: 52 })
}

// ── 근무 ──
function renderWork (table, b, env) {
  const p = b.progress
  K.header(table, '근무', `${St.STATUS_LABELS[b.resolved.status] || (b.resolved.workday ? '근무일' : '쉬는 날')} · ${b.resolved.reason}`)
  if (p) {
    K.kv(table, '오늘 진행률', `${p.pct}%`, { note: `${T.durationText(p.workedMin)} / ${T.durationText(p.totalMin)} (점심 제외)` })
    K.kv(table, '업무 시간', `${T.hm(b.sched.start)} ~ ${T.hm(b.sched.normalEnd)}`)
    if (b.sched.end > b.sched.normalEnd) K.kv(table, '추가 근무', `${T.durationText(p.overtimeMin)} (~${T.hm(b.sched.end)})`)
  } else {
    K.line(table, '오늘은 쉬는 날이에요', { bold: true })
  }
  K.kv(table, '이번 주 진행률', `${b.week.pct}%`, { note: `남은 근무일 ${b.week.workdaysLeft}일 · 공휴일·연차·반차 반영` })
  const nh = nextHoliday(b.todayKey, b.extraHolidays)
  if (nh) {
    const days = Math.round((T.msAtSeoul(nh.key, 0) - T.msAtSeoul(b.todayKey, 0)) / 86400000)
    K.kv(table, '다음 공휴일', `${nh.name} · ${days === 0 ? '오늘' : 'D-' + days}`, { note: T.formatDateKey(nh.key) })
  }
  K.kv(table, '출근 소요(예상)', T.durationText(b.go.minutes), { note: b.go.source === 'personal' ? `개인 통계 · 최근 ${b.go.count}회 평균` : '설정값 (기록 3회 이상이면 개인 통계)' })
  K.kv(table, '퇴근 소요(예상)', T.durationText(b.back.minutes), { note: b.back.source === 'personal' ? `개인 통계 · 최근 ${b.back.count}회 평균` : '설정값' })

  K.space(table)
  K.header(table, '오늘 기록', '눌러서 지금 기록 · 시각 수정 · 삭제')
  for (const type of St.EVENT_ORDER) {
    const t = b.events[type]
    K.kv(table, St.EVENT_LABELS[type], t ? T.formatTime(new Date(t)) : '기록 없음', { tone: t ? 'ink' : 'sub', onSelect: () => env.editEvent(type) })
  }
  K.action(table, '마지막 기록 취소', () => env.undo(), { destructive: true })

  K.space(table)
  K.header(table, '근무 상태')
  K.action(table, '오늘 상태 바꾸기', () => env.changeStatus())
  K.action(table, '기간 설정 (휴가·재택·출장)', () => env.periods())
}

// ── 생활 ──
function renderLife (table, b) {
  const wx = b.weather
  K.header(table, (wx && wx.tomorrowFocus ? '내일' : '오늘') + '의 생활 지수', '자체 산정 · 기준은 저장소 docs/rules-weather.md')
  if (!wx) { K.line(table, '날씨 정보가 없어 판단할 수 없어요', { small: true }); return }
  for (const l of wx.life) {
    const tone = l.level === '매우 좋음' || l.level === '좋음' ? 'ok' : l.level === '나쁨' ? 'caution' : l.level === '판단 불가' ? 'sub' : 'ink'
    K.kv(table, l.name, l.level, { tone, note: l.bestAt != null ? `가장 좋은 때 ${T.hm(l.bestAt)}` : l.kind === 'vent' && l.score == null ? '미세먼지 정보 없음' : null })
  }
  K.space(table)
  K.kv(table, '우산', wx.umbrella.label)
  K.kv(table, '미세먼지', wx.air.label, { note: '모델 추정' })
  if (wx.sunrise) K.kv(table, '일출 · 일몰', `${T.formatTime(new Date(wx.sunrise * 1000))} · ${T.formatTime(new Date(wx.sunset * 1000))}`)
}

/**
 * env: {
 *   load(force) → Promise<{ b, weatherError }>, settings(), saveSettings(s), state(), saveState(s),
 *   ctx, store, preview(family), now()
 * }
 */
async function runApp (env, initialTab) {
  const table = new UITable()
  table.showSeparators = true
  let tab = TABS.some(t => t[0] === initialTab) ? initialTab : 'home'
  let transitDir = null
  let data = await env.load(false)

  const view = {
    weatherError: null,
    async reload (force) {
      data = await env.load(!!force, transitDir)
      render()
    },
    /** 교통 탭에서 출근길·퇴근길 고르기 → 그 방향으로 다시 조회 */
    async showTransit (dir) {
      transitDir = dir
      tab = 'transit'
      data = await env.load(false, dir)
      render()
    },
    go (key) { tab = key; render() },
    async record (type) {
      env.saveState(St.recordEvent(env.state(), data.b.todayKey, type, Date.now()))
      await view.reload(false)
    },
    async undo () {
      const r = St.removeEvent(env.state(), data.b.todayKey)
      if (!r.removed) return K.notice('기록 취소', '오늘 기록이 없어요')
      if (!(await K.confirm('기록 취소', `"${St.EVENT_LABELS[r.removed]}" 기록을 지울까요?`, '지우기', true))) return
      env.saveState(r.state)
      await view.reload(false)
    },
    async editEvent (type) {
      const i = await K.choose(St.EVENT_LABELS[type], ['지금 시각으로 기록', '시각 직접 고르기', '이 기록 삭제'])
      if (i === 0) return view.record(type)
      if (i === 1) {
        const cur = data.b.events[type] ? T.formatTime(new Date(data.b.events[type])) : T.formatTime(new Date())
        const v = await K.pickTime(cur)
        if (!v) return
        const min = T.parseHHMM(v)
        env.saveState(St.recordEvent(env.state(), data.b.todayKey, type, T.msAtSeoul(data.b.todayKey, min)))
        return view.reload(false)
      }
      if (i === 2) {
        env.saveState(St.removeEvent(env.state(), data.b.todayKey, type).state)
        return view.reload(false)
      }
    },
    async changeStatus () {
      const opts = [
        ['auto', '자동 (요일·공휴일·기록으로 판단)'],
        ['ev:arrive', '출근 완료 (지금 회사 도착 기록)'],
        ['ev:out', '퇴근 시작 (지금 퇴근 출발 기록)'],
        ['ev:home', '귀가 완료 (지금 귀가 기록)'],
        ['remote', '재택'], ['amHalf', '오전 반차'], ['pmHalf', '오후 반차'], ['off', '연차 (오늘 하루)'],
        ['late', '야근'], ['trip', '출장'], ['holidayWork', '휴일 근무']
      ]
      const i = await K.choose('오늘 상태', opts.map(o => o[1]), '오늘만 적용되고 내일은 자동으로 돌아가요')
      if (i < 0) return
      const key = opts[i][0]
      if (key.startsWith('ev:')) return view.record(key.slice(3))
      env.saveState(St.setDayStatus(env.state(), data.b.todayKey, key))
      await view.reload(false)
    },
    async periods () {
      const st = env.state()
      const list = st.periods.map(p => `${St.STATUS_LABELS[p.type]} ${p.from} ~ ${p.to}`)
      const i = await K.choose('기간 설정', ['새 기간 추가', ...list.map(l => '삭제: ' + l)], list.length ? null : '등록된 기간이 없어요')
      if (i < 0) return
      if (i === 0) {
        const t = await K.choose('종류', ['연차·휴가', '재택', '출장'])
        if (t < 0) return
        const from = await K.pickDate(new Date())
        if (!from) return
        await K.notice('끝나는 날', '이어서 끝나는 날을 고르세요')
        const to = await K.pickDate(new Date())
        if (!to) return
        try {
          env.saveState(St.addPeriod(env.state(), ['off', 'remote', 'trip'][t], from, to))
        } catch (e) {
          return K.notice('저장하지 못했어요', e.message)
        }
      } else {
        if (!(await K.confirm('기간 삭제', list[i - 1], '삭제', true))) return
        env.saveState(St.removePeriod(env.state(), i - 1))
      }
      await view.reload(false)
    },
    preview: family => env.preview(family)
  }

  function render () {
    table.removeAllRows()
    tabBar(table, tab, key => { tab = key; render() })
    view.weatherError = data.weatherError
    try {
      if (tab === 'home') renderHome(table, data.b, view)
      else if (tab === 'weather') renderWeather(table, data.b, view)
      else if (tab === 'transit') renderTransit(table, data.b, view)
      else if (tab === 'work') renderWork(table, data.b, view)
      else if (tab === 'life') renderLife(table, data.b, view)
      else renderSettings(table, env, view)
    } catch (e) {
      K.line(table, '화면을 그리는 중 문제가 생겼어요', { bold: true, tone: 'danger', sub: String(e.message || e).slice(0, 120), height: 56 })
    }
    table.reload()
  }

  render()
  await table.present(true)
}

module.exports = { runApp, TABS }
