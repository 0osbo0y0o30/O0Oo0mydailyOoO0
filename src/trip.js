// 일정 경로: 미리 알림·캘린더 읽기, 다음 일정 출발 계산, 출발 알림 예약 (Scriptable 전역 사용)
// 앱(다음 일정 카드)·위젯(출발 90분 전부터)이 같이 쓴다. 판단 규칙은 agenda.js (순수 함수).

const A = require('./agenda')
const F = require('./fetch')
const R = require('./route')
const Sec = require('./secrets')
const { kakaoRouteURL } = require('./placeLink')
const { seoulDateKey } = require('./time')

const PLACE_LABEL = { home: '집', work: '회사' }

/**
 * 미리 알림(시각 있는 미완료)·캘린더 일정(종일 제외)을 30분 전 ~ 7일 뒤까지 읽는다.
 * 처음 읽을 때 iOS 가 접근 허용을 묻는다. 한쪽이 안 되면 그쪽 오류만 남기고 나머지는 쓴다.
 * @returns {Promise<{ items, errors:{rem?, cal?} }>}
 */
async function readAgenda (timeoutS = 8) {
  const now = Date.now()
  const from = new Date(now - 30 * 60000)
  const to = new Date(now + 7 * 86400000)
  const out = { items: [], errors: {} }
  const one = async (name, fn, map) => {
    try {
      if (typeof fn !== 'function') throw new Error('이 실행에서는 쓸 수 없음')
      const list = await F.withTimeout(fn(), timeoutS, '시간 초과')
      out.items.push(...(list || []).map(map).filter(Boolean))
    } catch (e) { out.errors[name] = Sec.safeMessage(e) }
  }
  await Promise.all([
    one('rem', typeof Reminder !== 'undefined' && (() => Reminder.incompleteDueBetween(from, to)), A.fromReminder),
    one('cal', typeof CalendarEvent !== 'undefined' && (() => CalendarEvent.between(from, to)), A.fromEvent)
  ])
  out.items = A.candidates(out.items, now)
  return out
}

/** 경로 등록한 일정 (정리해서) */
function loadPlans (store) {
  return A.cleanPlans(store.loadPlans ? store.loadPlans() : null, Date.now())
}

/** 다시 읽은 일정으로 맞추기. 지워졌거나 완료된 일정의 예약 알림은 지운다 */
async function syncPlans (store, plans, agenda) {
  if (!agenda) return
  let changed = A.sync(plans, agenda.items, ['rem', 'cal'].filter(k => !agenda.errors[k]))
  for (const p of Object.values(plans.items)) {
    if (p.gone && p.alerts) {
      await removeAlerts(p.key)
      delete p.alerts
      changed = true
    }
  }
  if (changed) store.savePlans(plans)
}

/** 이 일정의 예약 알림 지우기 */
async function removeAlerts (key) {
  try { await Notification.removePending(A.ALERT_KINDS.map(k => A.alertId(key, k))) } catch (e) { /* 없음 */ }
}

/**
 * 다음 등록 일정의 출발 계획. withinMin 안의 일정이면 카카오 추천 경로(지금 조회 기준 소요시간)로 권장 출발을 계산한다.
 * 경로 응답은 이번 실행의 화면·알림에만 쓰고 저장하지 않는다.
 * @param {object} p
 * @param {object|null} p.agenda readAgenda 결과 (없으면 저장된 제목·시각)
 * @param {number} p.withinMin 이 시간 안의 일정만 경로 계산 (앱 24시간, 위젯 4시간)
 * @returns {Promise<object|null>} { key, title, when, at, dest, margin, fetchedAt, later?, error?, from, totalMin, departAt, legs, kakaoURL }
 */
async function nextTrip ({ store, settings, agenda = null, withinMin = A.ROUTE_WITHIN_H * 60, timeoutS = 10 }) {
  const plans = loadPlans(store)
  if (!Object.keys(plans.items).length) return null
  await syncPlans(store, plans, agenda)
  const now = Date.now()
  const p = A.next(plans, now)
  if (!p) return null
  const out = { key: p.key, title: p.title, when: A.whenText(p.at, now), at: p.at, dest: p.dest.name, margin: p.margin, fetchedAt: now }
  if (p.at - now > withinMin * 60000) { out.later = true; return out }
  if (!Sec.has('kakao')) { out.error = '카카오 키를 먼저 넣어 주세요'; return out }
  const plan = await F.planFor({ store, settings, dateKey: seoulDateKey(new Date(p.at)) }).catch(() => null)
  const wantHere = p.origin === 'here' || (p.origin === 'auto' && p.at - now <= 120 * 60000)
  const here = wantHere ? await F.currentLocation(Math.min(6, timeoutS)).catch(() => null) : null
  const o = A.resolveOrigin(p, now, plan, !!here)
  const round = v => Math.round(v * 1e4) / 1e4
  const from = o === 'here' ? { lat: round(here.lat), lon: round(here.lon), name: '지금 위치' } : settings.places[o] ? { ...settings.places[o], name: PLACE_LABEL[o] } : null
  out.from = A.ORIGIN_LABEL[o] + (p.origin === 'auto' ? ' (자동)' : '')
  if (!from) { out.error = `${PLACE_LABEL[o]} 위치를 먼저 지정해 주세요`; return out }
  const r = await F.tripRoute({ store, from, to: p.dest, timeoutS })
  if (!r.ok) { out.error = r.error; return out }
  out.totalMin = r.route.totalMin
  out.departAt = A.departAt(p.at, r.route.totalMin, p.margin)
  out.legs = R.timeline(r.route, [], Math.max(out.departAt, now)).legs
  out.kakaoURL = kakaoRouteURL(from, p.dest) || r.landingURL
  await scheduleAlerts(store, plans, p, out)
  return out
}

/**
 * 출발 15분 전·출발 시각 알림 예약 (같은 식별자 → 다시 계산하면 바뀐 시각으로 덮어씀, 이미 울린 건 다시 안 보냄)
 */
async function scheduleAlerts (store, plans, p, trip) {
  try {
    const now = Date.now()
    const r = A.alertsToSchedule(p, trip.departAt, now)
    const base = URLScheme.forRunningScript()
    for (const a of r.schedule) {
      const n = new Notification()
      const t = A.alertText(trip, a.kind)
      n.identifier = A.alertId(p.key, a.kind)
      n.threadIdentifier = 'mydaily.trip'
      n.title = t.title
      n.body = t.body
      n.openURL = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'section=trip'
      n.setTriggerDate(new Date(a.at))
      await n.schedule()
    }
    if (r.changed) store.savePlans(plans)
  } catch (e) { /* 알림 실패는 화면에 영향 없음 */ }
}

module.exports = { readAgenda, loadPlans, nextTrip, removeAlerts }
