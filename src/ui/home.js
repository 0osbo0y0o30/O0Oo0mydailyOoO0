// 앱 홈 화면 — HTML 카드 화면 (Scriptable WebView)
//
// 구성: 방향 탭 · 날씨 카드 · 경로 카드(내 경로·추천·최단) · 내 경로 관리 카드 · 설정
// 규칙: 카드는 한 겹, 카드 안에는 노선 배지 같은 작은 표식만. 색만으로 상태를 구분하지 않는다
// (실시간/추정/막차 글자, 화살표 + "추워요" 같은 글자). 이모지 없음, 아이콘은 SVG.
//
// 화면과 스크립트 사이: 누를 수 있는 곳에 data-a="동작" 을 달고,
// evaluateJavaScript(…, true) 로 누름을 기다렸다가 completion(동작) 으로 받는다.
// 화면은 처음 한 번만 loadHTML, 그다음은 본문만 바꾼다(__render). 판 번호(data-ver)로 옛 화면에 기다림이 붙지 않게.
// 키·좌표는 화면에 넣지 않는다 (정류장·역 이름, 시각만).
//
// 문서: https://scriptable.app/docs/reference/webview

const R = require('../route')
const W = require('../weather')
const { formatTime } = require('../time')
const { inkOn } = require('./widget')

const hm = ms => formatTime(new Date(ms))

function esc (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

const ICON = {
  refresh: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="15" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  up: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 2v8M2.5 6.5 6 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  same: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4.5h8M2 7.5h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 12 20" width="12" height="20" aria-hidden="true"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  chevron: '<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true"><path d="M1.5 1.5 6.5 7l-5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
}

const CSS = `
:root{--bg:#F2F2F7;--card:#FFFFFF;--line:#E5E5EA;--ink:#1C1C1E;--sub:#6C6C70;--accent:#4B49C9;--ok:#1E7B34;--caution:#7A5600;--danger:#C4231A;--warm:#B24A00;--cold:#0A5BC4;--chip:#EEEEF3;--seg:#E3E3E8;--onaccent:#FFFFFF}
@media (prefers-color-scheme:dark){:root{--bg:#000000;--card:#1C1C1E;--line:#38383A;--ink:#F2F2F7;--sub:#AEAEB2;--accent:#A5A3FF;--ok:#30D158;--caution:#FFD60A;--danger:#FF6961;--warm:#FF9F0A;--cold:#64B5FF;--chip:#2C2C2E;--seg:#1C1C1E;--onaccent:#1C1C1E}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.35 -apple-system,system-ui,sans-serif;padding:16px 16px 40px}
.top{display:flex;align-items:center;gap:10px;margin:4px 0 14px}
.seg{flex:1;display:flex;background:var(--seg);border-radius:12px;padding:3px}
.seg b{flex:1;text-align:center;padding:8px 0;border-radius:9px;font-weight:600;color:var(--sub)}
.seg b.on{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.ib{width:40px;height:40px;border-radius:12px;background:var(--card);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;color:var(--sub)}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:12px}
.card[data-a]:active,.row[data-a]:active,.ib:active,.btn:active,.busy{opacity:.55}
.h{font-size:13px;font-weight:600;color:var(--accent);margin:0 0 6px;display:flex;justify-content:space-between;align-items:center}
.h small{font-weight:400;color:var(--sub)}
.big{font-size:30px;font-weight:700;letter-spacing:-.5px;line-height:1.1}
.sub{color:var(--sub);font-size:14px}
.tiny{color:var(--sub);font-size:12px}
.flex{display:flex;align-items:center;gap:8px}
.sp{flex:1}
.pill{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--chip);color:var(--ink);margin-right:4px}
.pill.mine{background:var(--accent);color:var(--onaccent)}
.count{text-align:right}
.count b{display:block;font-size:22px;font-weight:700;color:var(--accent)}
.count.hot b{color:var(--danger)}
.legs{margin-top:12px;border-top:1px solid var(--line);padding-top:8px}
.leg{display:flex;align-items:center;gap:8px;padding:5px 0}
.badge{font-size:12px;font-weight:700;padding:2px 7px;border-radius:6px;min-width:24px;text-align:center;white-space:nowrap}
.leg .st{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.leg .t{font-weight:600;font-variant-numeric:tabular-nums}
.leg .k{width:38px;text-align:right;font-size:12px;font-weight:600}
.alt{font-size:12px;color:var(--sub);margin:-2px 0 2px 40px}
.est{color:var(--sub)}
.ok{color:var(--ok)}.caution{color:var(--caution)}.danger{color:var(--danger)}.warm{color:var(--warm)}.cold{color:var(--cold)}.same{color:var(--sub)}
.temp{font-size:44px;font-weight:700;letter-spacing:-1px;line-height:1}
.wx{display:grid;grid-template-columns:1fr auto;gap:2px 12px;margin-top:12px;font-size:14px}
.wx span:nth-child(even){text-align:right;font-variant-numeric:tabular-nums}
.note{margin-top:10px;font-size:15px}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;column-gap:8px;align-items:center;padding:11px 0;border-top:1px solid var(--line)}
.row:first-of-type{border-top:0}
.row .l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .v{color:var(--sub);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:62vw}
.row .n{grid-column:1/-1;margin-top:2px;font-size:12px;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .n.full{font-size:15px;white-space:pre-line}
.row svg{color:var(--sub)}
.row .v.ok{color:var(--ok)}.row .v.danger{color:var(--danger)}.row .v.caution{color:var(--caution)}
.btns{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.btn{flex:1;min-width:120px;text-align:center;padding:11px 8px;border-radius:12px;background:var(--chip);font-weight:600;font-size:15px}
.msg{padding:14px 16px;border-radius:14px;background:var(--card);border:1px solid var(--line);margin-bottom:12px}
.dim{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;z-index:9;animation:fade .18s ease-out}
.sheet{width:100%;max-height:84vh;overflow:auto;background:var(--card);border-radius:22px 22px 0 0;padding:10px 16px calc(16px + env(safe-area-inset-bottom));animation:up .22s cubic-bezier(.2,.8,.2,1)}
@keyframes up{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}
@keyframes fade{from{background:rgba(0,0,0,0)}}
.sheet .grab{width:38px;height:5px;border-radius:3px;background:var(--line);margin:0 auto 14px}
.sheet .tt{font-weight:700;font-size:19px;letter-spacing:-.3px;padding:0 4px}
.sheet .mm{color:var(--sub);font-size:14px;white-space:pre-line;margin:6px 4px 0;line-height:1.45}
.sheet .mm.box{background:var(--chip);color:var(--ink);border-radius:14px;padding:12px 14px;margin:12px 0 0;font-size:14px}
.sheet .ops{background:var(--chip);border-radius:16px;overflow:hidden;margin-top:14px}
.sheet .op{display:flex;align-items:center;gap:12px;padding:13px 14px;font-size:16px}
.sheet .op+.op{border-top:1px solid var(--line)}
.sheet .op:active,.sheet .op.busy{background:var(--line);opacity:1}
.sheet .op .ot{flex:1;min-width:0}
.sheet .op .ot b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sheet .op .ot span{display:block;font-size:12.5px;color:var(--sub);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sheet .op svg{color:var(--sub);flex:none}
.sheet .op .no{flex:none;width:26px;height:26px;border-radius:8px;background:var(--card);color:var(--accent);font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center}
.sheet .op .ck{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--line);color:transparent;display:flex;align-items:center;justify-content:center}
.sheet .op .ck.on{background:var(--accent);border-color:var(--accent);color:var(--onaccent)}
.sheet .op .ck svg{color:inherit}
.sheet .op.red b,.sheet .op.red .no{color:var(--danger)}
.sheet .btn1{display:block;text-align:center;padding:14px;border-radius:14px;font-size:17px;font-weight:600;margin-top:10px}
.sheet .ok1{background:var(--accent);color:var(--onaccent)}
.sheet .cx{background:var(--chip);color:var(--accent)}
.sheet .btn1:active{opacity:.6}
.sheet input{width:100%;font-size:17px;padding:13px 14px;border-radius:14px;border:1px solid var(--line);background:var(--chip);color:var(--ink);margin-top:14px;outline:none}
.sheet input:focus{border-color:var(--accent)}
.today{display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:14px;background:var(--card);border:1px solid var(--line);margin:-4px 0 14px}
.today b{font-weight:600}
.today svg{color:var(--sub)}
.today[data-a]:active{opacity:.55}
.foot{font-size:12px;color:var(--sub);text-align:center;margin-top:16px;line-height:1.6}
`

// 남은 시간 표시를 1분마다 갱신 (화면을 다시 그리지 않아도)
const PAGE_JS = `
window.__render=function(h,v){document.getElementById('root').innerHTML=h;document.body.setAttribute('data-ver',String(v));window.__q=null;tick()};
document.addEventListener('click',function(e){var el=e.target.closest('[data-a]');if(!el)return;var a=el.getAttribute('data-a');if(a==='noop')return;if(a==='sheetok'){var i=document.getElementById('sheetin');a='sheetok:'+(i?i.value:'')}el.classList.add('busy');if(window.__cb){var cb=window.__cb;window.__cb=null;cb(a)}else if(!window.__q){window.__q=a}});
function tick(){var n=Date.now();document.querySelectorAll('[data-leave]').forEach(function(el){var m=Math.round((+el.dataset.leave-n)/60000);var b=el.querySelector('b');if(m>=1){b.textContent=m+'분 후';el.classList.toggle('hot',m<5)}else{b.textContent='지금';el.classList.add('hot')}})}
tick();setInterval(tick,15000);
`

const KIND_CLASS = { 실시간: 'ok', 추정: 'caution', 막차: 'danger' }

function badge (l) {
  const st = R.lineStyle(l)
  return `<span class="badge" style="background:${st.color};color:${inkOn(st.color)}">${esc(st.label)}</span>`
}

function legHTML (l) {
  const kind = R.kindLabel(l)
  const est = l.kind !== 'realtime'
  return `<div class="leg">${badge(l)}<span class="st${est ? ' est' : ''}">${esc(l.from)}</span><span class="t${est ? ' est' : ''}">${hm(l.boardAt)}</span><span class="k ${KIND_CLASS[kind]}">${kind}</span></div>` +
    (l.alt ? `<div class="alt">${esc(R.altText(l.alt))}</div>` : est && l.note ? `<div class="alt">${esc(l.note)}</div>` : '') +
    (l.missing ? `<div class="alt caution">${esc(l.missing.join('·'))} 도착정보 없음 (이 정류장 번호에 없음)</div>` : '')
}

function routeCard (ch, i, nowMs) {
  const pills = ch.labels.map(x => `<span class="pill${x === '내 경로' ? ' mine' : ''}">${esc(x)}</span>`).join('')
  const p = ch.plan
  if (!p) {
    return `<div class="card" data-a="choice:${i}"><div>${pills}</div><div class="big" style="margin-top:8px">${hm(nowMs + ch.route.totalSec * 1000)} 도착</div><div class="sub">${esc(ch.route.summary)} · 카카오 예상 ${ch.route.totalMin}분</div></div>`
  }
  const est = p.legs.some(l => l.kind !== 'realtime')
  const live = p.firstRealtime && p.leaveBy - nowMs >= 60000
  const go = live ? `${hm(p.leaveBy)} 출발` : '지금 출발'
  const right = live
    ? `<div class="count" data-leave="${p.leaveBy}"><b>${Math.round((p.leaveBy - nowMs) / 60000)}분 후</b><span class="tiny">출발까지</span></div>`
    : `<div class="count"><b style="color:var(--${est ? 'caution' : 'danger'})">${est ? '추정' : '지금'}</b><span class="tiny">${est ? '카카오 소요시간' : '출발'}</span></div>`
  return `<div class="card" data-a="choice:${i}">
<div class="flex"><div>${pills}</div></div>
<div class="flex" style="margin-top:8px"><div class="sp"><div class="big${live ? '' : ' danger'}">${go}</div>
<div class="sub">${hm(p.arriveAt)} 도착 · ${p.minutes}분${est ? ' · 일부 추정' : ''}</div></div>${right}</div>
<div class="legs">${p.legs.map(legHTML).join('')}</div></div>`
}

/**
 * 다음 일정 카드 (등록한 일정이 있을 때). t: app.js nextTrip() 결과
 * 출발 시각은 카카오 소요시간(지금 조회 기준) 추정 → 항상 "추정" 표시
 */
function tripCard (t, nowMs) {
  if (!t) return ''
  if (!t.title) return t.error ? `<div class="msg danger">다음 일정을 불러오지 못했어요 (${esc(t.error)})</div>` : ''
  const head = `<div class="h">다음 일정<small>${t.departAt ? '카카오 예상 · 지금 조회 기준' : ''}</small></div>`
  const name = `<div style="font-weight:600">${esc(t.title)}</div><div class="sub">${esc(t.when)} · ${esc(t.dest)}</div>`
  let body
  if (t.later) body = '<div class="sub" style="margin-top:10px">일정 24시간 전부터 출발 시각을 계산해요</div>'
  else if (t.error) body = `<div class="danger" style="margin-top:10px">경로 조회 불가 (${esc(t.error)})</div>`
  else {
    const late = t.departAt <= nowMs
    const right = late
      ? '<div class="count hot"><b>지금</b><span class="tiny">늦을 수 있어요</span></div>'
      : `<div class="count" data-leave="${t.departAt}"><b>${Math.round((t.departAt - nowMs) / 60000)}분 후</b><span class="tiny">출발까지</span></div>`
    body = `<div class="flex" style="margin-top:10px"><div class="sp"><div class="big${late ? ' danger' : ''}">${late ? '지금 출발' : hm(t.departAt) + ' 출발'}</div>
<div class="sub">${esc(t.from)}에서 ${t.totalMin}분 · 여유 ${t.margin}분</div></div>${right}</div>
<div class="legs">${(t.legs || []).map(legHTML).join('')}</div>`
  }
  const btns = `<div class="btns">${t.kakaoURL ? '<div class="btn" data-a="tripKakao">카카오맵에서 열기</div>' : ''}<div class="btn" data-a="trip">일정 고치기</div></div>`
  return `<div class="card">${head}${name}${body}${btns}</div>`
}

function weatherCard (wx) {
  if (!wx) return '<div class="msg sub">날씨 조회 중…</div>'
  if (!wx.ok) return `<div class="msg danger">날씨 조회 불가 (${esc(wx.error)})</div>`
  const b = wx.brief
  const h = b.headline
  const arrow = h.tone === 'warm' ? ICON.up : h.tone === 'cold' ? ICON.down : ICON.same
  const um = b.umbrella
  const umItems = um.items.length ? um.items.map(i => `${i.name} ${W.UMBRELLA[i.state].label.replace(/ (권장|주의)$/, '')}`).join(' · ') : ''
  const rows = b.table.map(r => {
    const diff = r.diff == null ? '' : ` <span class="${r.tone}">(${r.diff > 0 ? '+' : ''}${Math.round(r.diff)}°)</span>`
    return `<span class="sub">${esc(r.name)}</span><span><b>${W.deg(r.cur)}</b> <span class="sub">${b.evening ? '오늘' : '어제'} ${W.deg(r.prev)}</span>${diff}</span>`
  }).join('')
  return `<div class="card" id="weather">
<div class="h">날씨<small>${esc(wx.place ? wx.place + ' 기준 · ' : '')}${hm(wx.fetchedAt)} 조회${wx.stale ? ' (지난 자료)' : ''}</small></div>
<div class="flex"><span class="temp">${W.deg(b.now.temp)}</span><div class="sp"><div style="font-weight:600">${esc(b.now.sky.word)}</div><div class="sub">체감 ${W.deg(b.now.feel)}${b.now.wind != null ? ' · 바람 ' + Math.round(b.now.wind) + 'm/s' : ''}</div></div>
<div style="text-align:right"><div style="font-weight:600">${W.deg(b.hi)} / ${W.deg(b.lo)}</div><div class="tiny">${esc(b.dayLabel)} 최고 / 최저</div></div></div>
<div class="note ${h.tone}" style="font-weight:600">${arrow} ${esc(h.text)}</div>
<div class="note"><span style="font-weight:600" class="${um.level >= 2 ? 'cold' : ''}">${esc(um.label)}</span>${umItems ? ` <span class="sub">· ${esc(umItems)}</span>` : ''}${b.rain ? ` <span class="sub">· ${esc(b.rain.text)}</span>` : ''}</div>
${b.outfit ? `<div class="note">${esc(b.outfit.lines[0])}<div class="sub">${esc(b.outfit.lines[1] || '')}</div></div>` : ''}
<div class="wx">${rows}</div>
<div class="tiny" style="margin-top:8px">Open-Meteo 예보 · ${b.evening ? '내일과 오늘' : '오늘과 어제'} 같은 시각 비교 · 어제 값은 관측이 아닌 모델값</div></div>`
}

function mineCard (settings, dir, state) {
  const pinned = settings.routes[dir]
  const label = R.DIR_LABEL[dir]
  const rows = []
  rows.push(rowHTML({ a: 'unpin', label: '내 경로', value: pinned ? pinned.summary : '미지정', note: pinned ? '누르면 다시 고르기·해제' : null }))
  if (pinned) {
    pinned.legs.forEach((leg, i) => {
      if (leg.type !== 'BUS') return
      const extra = (leg.extraStops || []).length
      const nos = R.legStops(leg).map(x => x.no).filter(Boolean).join('+')
      // 정류장 이름은 길 수 있어 설명 줄로 (제목이 잘리지 않게)
      rows.push(rowHTML({ a: 'bus:' + i, label: '버스', value: leg.names.join(' · ') || '–', note: (nos ? nos + (extra ? ` 묶음` : '') + ' · ' : '') + leg.from }))
    })
  }
  return `<div class="card"><div class="h">${label} 내 경로<small>알림·위젯에 나오는 경로</small></div>${rows.join('')}
<div class="btns"><span class="btn" data-a="pickAll">전체 경로에서 고르기</span><span class="btn" data-a="kakao">카카오맵에서 열기</span><span class="btn" data-a="notify">${label} 알림 보내기</span></div>
${state.last ? `<div class="tiny" style="margin-top:10px;white-space:pre-line">${esc(state.last.title + '\n' + state.last.body)}</div>` : ''}</div>`
}

/**
 * 목록 줄: 제목 · 값 · (누르는 줄이면 >) 한 줄, 설명은 그 아래 한 줄(전체 폭).
 * 값은 오른쪽에 통째로 (길면 그 줄 안에서만 줄임표). 설명은 제목 칸에 끼워 넣지 않아 갑자기 줄바꿈되지 않는다.
 */
function rowHTML ({ a, label, value, tone, note, chevron = !!a }) {
  return `<div class="row"${a ? ` data-a="${a}"` : ''}><span class="l">${esc(label)}</span><span class="v${tone ? ' ' + tone : ''}">${esc(value)}</span>${chevron ? ICON.chevron : '<span></span>'}${note ? `<div class="n">${esc(note)}</div>` : ''}</div>`
}

/** 화면 안 시트 (iOS 알림창 대신. 웹 화면 위에 다른 화면을 띄우지 않으려고) */
/** 선택지 글자 → [굵은 줄, 작은 설명]: "야근 (퇴근 시각 입력)" / "오늘 13:00 치과 · 경로 있음" */
function optionParts (o) {
  const s = String(o).trim()
  const m = /^(.+?)\s*\(([^()]+)\)$/.exec(s)
  if (m) return [m[1], m[2]]
  const i = s.indexOf(' · ')
  if (i > 0) return [s.slice(0, i), s.slice(i + 3)]
  const j = s.indexOf('  ')
  if (j > 0) return [s.slice(0, j), s.slice(j).trim()]
  return [s, '']
}

const RED_WORDS = /지우기|해제|삭제|모두 지우기/

/** 화면 안 시트 (iOS 알림창 대신. 웹 화면 위에 다른 화면을 띄우지 않으려고) */
function sheetHTML (sh) {
  if (!sh) return ''
  // 긴 안내(통계 등 여러 줄)는 상자에
  const long = sh.message && String(sh.message).split('\n').length > 3
  const head = `<div class="grab"></div><div class="tt">${esc(sh.title)}</div>${sh.message ? `<div class="mm${long ? ' box' : ''}">${esc(sh.message)}</div>` : ''}`
  let body = ''
  if (sh.kind === 'ask' || sh.kind === 'secret') {
    body = `<input id="sheetin" ${sh.kind === 'secret' ? 'type="password" ' : ''}value="${esc(sh.current || '')}" placeholder="${esc(sh.placeholder || '')}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="btn1 ok1" data-a="sheetok">${esc(sh.okLabel || '저장')}</div>`
  } else if (sh.options.length === 1 && !sh.destructive) {
    // 확인 하나뿐(안내): 큰 버튼
    body = `<div class="btn1 ok1" data-a="sheet:0">${esc(sh.options[0])}</div>`
  } else {
    const ops = sh.options.map((o, i) => {
      // 여러 개 고르는 목록("● 고름 / ○ 안 고름")은 동그라미 체크, 나머지는 번호
      const mk = /^([●○])\s*/.exec(String(o))
      const [main, note] = optionParts(mk ? String(o).slice(mk[0].length) : o)
      const red = (sh.destructive && i === 0) || RED_WORDS.test(main)
      const lead = mk ? `<span class="ck${mk[1] === '●' ? ' on' : ''}" aria-label="${mk[1] === '●' ? '고름' : '안 고름'}">${ICON.check}</span>` : `<span class="no">${i + 1}</span>`
      return `<div class="op${red ? ' red' : ''}" data-a="sheet:${i}">${lead}<span class="ot"><b>${esc(main)}</b>${note ? `<span>${esc(note)}</span>` : ''}</span>${mk ? '' : ICON.chevron}</div>`
    }).join('')
    body = `<div class="ops">${ops}</div>`
  }
  const cancel = sh.noCancel ? '' : '<div class="btn1 cx" data-a="sheet:-1">취소</div>'
  return `<div class="dim" data-a="sheet:-1"><div class="sheet" data-a="noop">${head}${body}${cancel}</div></div>`
}

/** 설정 화면 본문 (순수 함수). info: app.js homeActions.settingsInfo() — 키 값은 없고 "저장됨/없음"만 */
function settingsBody (info) {
  const row = (a, label, value, tone, note) => rowHTML({ a, label, value, tone, note })
  const card = (title, rows, sub) => `<div class="card"><div class="h">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>${rows.join('')}</div>`
  const plain = (label, value, tone) => rowHTML({ label, value, tone })
  // 긴 값(오늘 호출 수 등): 제목 아래 줄에 통째로
  const long = (label, value) => `<div class="row"><span class="l">${esc(label)}</span><span></span><span></span><div class="n full">${esc(value)}</div></div>`
  const up = info.update || {}
  return [
    `<div class="top"><span class="ib" data-a="back" aria-label="뒤로">${ICON.back}</span><div class="sp" style="font-size:20px;font-weight:700">설정</div></div>`,
    card('장소', [row('set:home', '집', info.places.home || '미지정', info.places.home ? '' : 'danger'), row('set:work', '회사', info.places.work || '미지정', info.places.work ? '' : 'danger')], '좌표는 이 아이폰에만'),
    info.work ? card('근무', [
      row('day', '오늘 근무', info.today ? info.today.label : '평소 근무', '', '야근·반차·재택·출장·휴가'),
      row('work:hours', '근무시간', `${info.work.start}–${info.work.end}`, '', '출퇴근 시간대: 시작 2시간 전 · 끝 2시간 뒤'),
      row('work:lunch', '점심시간', `${info.work.lunchStart}–${info.work.lunchEnd}`, '', '반차 계산에 써요'),
      row('tog:live', '이동 중엔 지금 위치에서', info.liveRoute ? '켜짐' : '꺼짐', '', '출퇴근 중 집·회사 밖일 때 · 위치 저장 안 함')
    ], '출퇴근 시간대 기준') : '',
    info.plans != null ? card('일정 경로', [
      row('agenda', '미리 알림·캘린더 일정', info.plans ? `${info.plans}개 등록` : '등록 없음', '', '경로 붙일 일정 고르기 · 홈 위 달력 버튼과 같아요'),
      rowHTML({ label: '위젯에서 일정 읽기', value: info.agendaWidget ? (info.agendaWidget.ok ? '확인됨' : '안 됨') : '아직 모름', tone: info.agendaWidget ? (info.agendaWidget.ok ? 'ok' : 'caution') : '', note: info.agendaWidget && !info.agendaWidget.ok ? info.agendaWidget.error : '등록 일정이 있으면 위젯이 갱신될 때 확인해요' })
    ], '이 아이폰에만 저장') : '',
    info.log ? card('출퇴근 기록', [
      row('log', '오늘', info.log.short || '없음', '', info.log.today || '누르면 보기·고치기 (지난 날도)'),
      row('stats', '통계', info.log.avg || '기록 모으는 중', '', '최근 30일 평균 · 요일별 · 튀는 날 빼고'),
      row('tog:logloc', '위치로 자동 추정', info.logByLocation ? '켜짐' : '꺼짐', '', '출퇴근 시간대에 본 집·회사·밖으로 짐작')
    ], '좌표는 저장 안 함') : '',
    card('API 키', info.keys.map(k => row('key:' + k.name, k.label, k.has ? '저장됨' : '없음', k.has ? 'ok' : 'danger', k.use)), '값은 보여 주지 않아요'),
    card('알림', [row('tog:skip', '주말·공휴일엔 알림 안 보냄', info.skipHolidays ? '켜짐' : '꺼짐', '', '자동 실행일 때만'), row('docs', '출퇴근 시간 자동 알림 만들기', '안내', '', '단축어 설정 문서')]),
    card('위젯', [
      row('tog:tap', '경로 카드를 누르면', info.widgetTap === 'kakao' ? '카카오맵 경로' : '앱 경로 화면', '', '날씨 카드는 항상 My Daily 날씨'),
      row('tog:bg', '위젯 배경', info.widgetBg === 'glass' ? '투명(유리)' : '기본', '', info.glassOk ? '배경화면이 비치는 유리 효과' : '투명(유리)은 iOS 27.2 이상에서만')
    ]),
    card('앱 화면', [row('tog:view', '앱을 열면', info.appView === 'list' ? '목록 화면' : '카드 화면', '', '다음에 앱을 열 때부터')]),
    info.legacy ? card('정리', [row('legacy', '예전 버전 데이터 지우기', '', 'danger', '이제 쓰지 않는 기록')]) : '',
    card('정보', [plain('버전', info.version), plain('업데이트', up.text || '–', up.level === 'warn' ? 'caution' : up.level === 'ok' ? 'ok' : ''), plain('로더', info.loader), long('오늘 호출 수', (info.usage || '–').split(' · ').join('\n'))])
  ].join('\n')
}

/**
 * 홈 화면 본문 (순수 함수) — 처음엔 homeHTML 로 통째로, 그다음부터는 __render 로 본문만 바꾼다
 * @param {object} state { dir, section, result, loading, weather, last }
 * @param {object} settings
 * @param {number} nowMs
 */
function homeBody (state, settings, nowMs) {
  if (state.view === 'settings' && state.info) return settingsBody(state.info) + '\n' + sheetHTML(state.sheet)
  const res = state.result
  const parts = []
  parts.push(`<div class="top"><div class="seg"><b data-a="dir:toWork" class="${state.dir === 'toWork' ? 'on' : ''}">출근</b><b data-a="dir:toHome" class="${state.dir === 'toHome' ? 'on' : ''}">퇴근</b></div>
<span class="ib" data-a="refresh" aria-label="새로고침">${ICON.refresh}</span><span class="ib" data-a="agenda" aria-label="일정 경로">${ICON.cal}</span><span class="ib" data-a="settings" aria-label="설정">${ICON.gear}</span></div>`)
  // 오늘 근무 상태 (누르면 야근·반차 등 고르기)
  if (state.today) parts.push(`<div class="today" data-a="day"><div class="sp"><span class="tiny">오늘 근무</span> <b>${esc(state.today.label)}</b><div class="tiny">${esc(state.today.detail)}</div>${state.today.rec ? `<div class="tiny">${esc(state.today.rec)}</div>` : ''}</div>${ICON.chevron}</div>`)
  const routes = []
  const fromHere = res && res.fromHere && !state.loading
  const ends = state.dir === 'toWork' ? (fromHere ? '지금 위치 → 회사' : '집 → 회사') : (fromHere ? '지금 위치 → 집' : '회사 → 집')
  routes.push(`<div class="h" style="margin:2px 4px 8px">${ends}<small>${res && res.fetchedAt && !state.loading ? hm(res.fetchedAt) + ' 조회' : ''}</small></div>`)
  if (state.loading) routes.push('<div class="msg sub">경로 조회 중…</div>')
  else if (res && !res.ok) {
    routes.push(`<div class="msg danger">경로 조회 불가 (${esc(res.error)})</div>`)
    if (res.personal) routes.push(`<div class="msg caution">${esc(res.personal)}</div>`)
  }
  else if (res) {
    if (res.hereNote) routes.push(`<div class="msg caution">${esc(res.hereNote)}</div>`)
    if (res.mineMissing) routes.push('<div class="msg caution">이번 조회에서 내 경로를 못 찾았어요 (카카오 경로 목록에 없음)</div>')
    res.list.forEach((ch, i) => routes.push(routeCard(ch, i, res.fetchedAt || nowMs)))
  }
  const wx = weatherCard(state.weather)
  // 다음 일정: 출발이 3시간 안이면 맨 위, 아니면 경로 아래
  const trip = tripCard(state.trip, nowMs)
  const soon = state.trip && (state.section === 'trip' || (state.trip.departAt && state.trip.departAt - nowMs <= 3 * 3600000))
  if (soon) parts.push(trip)
  if (state.section === 'weather') parts.push(wx, ...routes)
  else parts.push(...routes, wx)
  if (!soon) parts.push(trip)
  parts.push(mineCard(settings, state.dir, state))
  parts.push('<div class="foot">경로 카드를 누르면 내 경로 지정·카카오맵<br>실시간: 버스·지하철 도착 정보 · 추정: 카카오 소요시간 기준</div>')
  parts.push(sheetHTML(state.sheet))
  return parts.join('\n')
}

/** 홈 화면 HTML 전체 (처음 한 번) */
function homeHTML (state, settings, nowMs, ver = 0) {
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta name="color-scheme" content="light dark"><style>${CSS}</style></head><body data-ver="${ver}"><div id="root">${homeBody(state, settings, nowMs)}</div><script>${PAGE_JS}</script></body></html>`
}

/**
 * 누름 기다리기 (페이지 쪽은 PAGE_JS 의 클릭 처리).
 * - 화면 판(ver)이 기대와 다르면 바로 '__retry' (아직 새 본문이 안 들어간 경우)
 * - 기다리는 동안 이미 누른 게 있으면 그것을 바로 돌려준다
 * - 흐리게 해 둔 곳(취소한 메뉴 등)은 원래대로
 */
const waitJS = ver => `(function(){var b=document.body;if(!b||b.getAttribute('data-ver')!=='${ver}'||!window.__render){completion('__retry');return}
document.querySelectorAll('.busy').forEach(function(x){x.classList.remove('busy')});
if(window.__q){var a=window.__q;window.__q=null;completion(a);return}
window.__cb=completion})()`

const pause = ms => new Promise(resolve => typeof Timer !== 'undefined' ? Timer.schedule(ms, false, resolve) : setTimeout(resolve, ms))

/**
 * 홈 화면 실행 (Scriptable). 화면을 닫으면 끝난다.
 * 화면은 처음 한 번만 loadHTML 하고, 그다음은 본문만 바꾼다(evaluateJavaScript → __render).
 * 페이지를 새로 불러오지 않으므로 "불러오는 중에 누름 기다리기가 옛 페이지에 붙는" 문제가 없다.
 * @param {object} act app.js homeActions
 */
async function runHome (env, act, dir, section) {
  const state = { section: section === 'weather' || section === 'trip' ? section : 'route', dir, result: null, loading: true, weather: null, last: null }
  const wv = new WebView()
  let ver = 0
  await wv.loadHTML(homeHTML(state, env.settings(), Date.now(), ver))
  let closed = false
  const shown = wv.present(true).then(() => { closed = true; return 'close' })
  const draw = async () => {
    ver++
    const js = `__render(${JSON.stringify(homeBody(state, env.settings(), Date.now()))}, ${ver})`
    await wv.evaluateJavaScript(js).catch(() => null)
  }
  const waitTap = async () => {
    for (let n = 0; n < 30; n++) {
      if (closed) return 'close'
      const a = await Promise.race([shown, wv.evaluateJavaScript(waitJS(ver), true).catch(() => '__retry')])
      if (a !== '__retry') return a
      await pause(200)
      await draw()
    }
    return 'close'
  }
  // 메뉴·확인창을 화면 안 시트로 (app.js 의 메뉴 함수들이 env.ui 를 쓴다)
  const sheet = async sh => {
    state.sheet = sh
    await draw()
    const a = await waitTap()
    state.sheet = null
    if (a === 'close') { closed = true; return { i: -1 } }
    await draw()
    const [k, v] = String(a).split(/:(.*)/s)
    if (k === 'sheet') return { i: Number(v) }
    if (k === 'sheetok') return { i: 0, value: v }
    return { i: -1 }
  }
  env.ui = {
    choose: async (title, options, message) => (await sheet({ title, message, options })).i,
    confirm: async (title, message, okLabel = '확인', destructive = false) => (await sheet({ title, message, options: [okLabel], destructive })).i === 0,
    notice: async (title, message) => { await sheet({ title, message, options: ['확인'], noCancel: true }) },
    ask: async (title, message, current, placeholder) => { const r = await sheet({ kind: 'ask', title, message, current, placeholder }); return r.i === 0 ? r.value : null },
    // 키 입력: 가려진 칸. 값은 바로 Keychain 으로 가고 화면에는 다시 넣지 않는다
    askSecret: async (title, message) => { const r = await sheet({ kind: 'secret', title, message, placeholder: '키 붙여넣기' }); return r.i === 0 ? r.value : null }
  }
  try {
    return await homeLoop()
  } finally {
    delete env.ui
  }

  async function homeLoop () {
    const today = () => (act.today ? act.today() : Promise.resolve(null)).then(t => { state.today = t }, () => null)
    const td = today()
    const wx = act.weather().then(w => { state.weather = w }, e => { state.weather = { ok: false, error: String((e && e.message) || e) } })
    const loadTrip = () => (act.nextTrip ? act.nextTrip() : Promise.resolve(null)).then(t => { state.trip = t }, () => null)
    const tp = loadTrip()
    // 경로 조회는 방향별로 이번 실행 동안만 기억 (90초 안에 방향을 다시 바꾸면 다시 부르지 않음). 저장은 안 함
    const memo = {}
    const loadRoute = async (force = true) => {
      const m = memo[state.dir]
      if (!force && m && Date.now() - m.at < 90000) { state.result = m.result; return }
      state.loading = true
      await draw()
      try { state.result = await act.load(state) } finally { state.loading = false }
      memo[state.dir] = { at: Date.now(), result: state.result }
    }
    const reloadAll = async () => { for (const k of Object.keys(memo)) delete memo[k]; await loadRoute() }
    await loadRoute()
    await wx
    await td
    await tp
    for (;;) {
      if (closed) break
      if (state.view === 'settings') state.info = { ...act.settingsInfo(), today: state.today }
      await draw()
      const a = await waitTap()
      if (a === 'close' || closed) break
      const [name, arg] = String(a).split(':')
      if (name === 'settings') { state.view = 'settings'; state.keyBefore = act.routeKey() } else if (name === 'back') {
        state.view = 'home'
        // 집·회사·키·내 경로가 바뀌었을 때만 다시 조회
        if (act.routeKey() !== state.keyBefore) await reloadAll()
      } else if (name === 'day') {
        // 근무 상태가 바뀌면 시간대·지금 위치 계산이 달라지므로 다시 조회 (설정 화면에서는 돌아갈 때)
        if (await act.day()) { await today(); if (state.view === 'settings') state.keyBefore = null; else await reloadAll() }
      } else if (name === 'work') { if (await act.work(arg)) { await today(); state.keyBefore = null } } else if (name === 'set') await act.place(arg)
      else if (name === 'key') await act.key(arg)
      else if (name === 'tog') act.toggle(arg)
      else if (name === 'docs') act.docs()
      else if (name === 'agenda') { if (await act.agenda()) await loadTrip() } else if (name === 'trip') { if (state.trip && await act.trip(state.trip.key)) await loadTrip() } else if (name === 'tripKakao') act.tripKakao(state.trip)
      else if (name === 'log') { if (await act.log()) await today() } else if (name === 'stats') await act.stats()
      else if (name === 'legacy') await act.legacy()
      else if (name === 'dir') { if (arg !== state.dir) { state.dir = arg; state.result = null; await loadRoute(false) } } else if (name === 'refresh') await Promise.all([loadRoute(), loadTrip()])
      else if (name === 'choice') { if (await act.choice(state, Number(arg))) await reloadAll() } else if (name === 'bus') { const k = act.routeKey(); await act.bus(state, Number(arg)); if (act.routeKey() !== k) await loadRoute() }
      else if (name === 'pickAll') { if (await act.pickAll(state)) await reloadAll() } else if (name === 'unpin') { if (await act.unpin(state)) await reloadAll() } else if (name === 'kakao') await act.kakao(state)
      else if (name === 'notify') state.last = await act.notify(state.dir)
    }
    return { dir: state.dir }
  }
}

module.exports = { settingsBody, homeHTML, homeBody, runHome, esc, waitJS }
