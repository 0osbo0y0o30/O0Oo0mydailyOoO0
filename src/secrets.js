// API 키 보관 (Scriptable Keychain). 키는 이 아이폰의 암호화된 Keychain에만 저장한다.
// 화면에는 "저장됨/없음"만 보이고 값은 절대 표시하지 않는다. 오류 문구는 redact() 를 거친다.
// https://scriptable.app/docs/reference/keychain/

const { redact } = require('./transit/common')

const KEYS = {
  dataGoKr: {
    id: 'mydaily.key.dataGoKr',
    label: '공공데이터포털 인증키',
    use: '서울·경기 버스 실시간 도착 · 공휴일',
    check: v => v.length >= 20 ? null : '공공데이터포털 "일반 인증키(Decoding)"를 그대로 붙여넣어 주세요.'
  }
}

// 예전 버전(0.2)에서 쓰던 키. 지금은 쓰지 않으며 앱에서 지울 수 있다.
const LEGACY_KEYS = { kakao: 'mydaily.key.kakao', seoulSubway: 'mydaily.key.seoulSubway' }

function kc () {
  return typeof Keychain !== 'undefined' ? Keychain : null
}

function get (name) {
  const k = kc()
  const id = KEYS[name] && KEYS[name].id
  if (!k || !id) return null
  try {
    if (!k.contains(id)) return null
    const v = k.get(id)
    return v ? String(v) : null
  } catch (e) {
    return null
  }
}

function has (name) {
  return !!get(name)
}

/** 저장. 앞뒤 공백·줄바꿈 제거. 형식이 의심스러우면 경고 문구를 돌려준다(저장은 함) */
function set (name, value) {
  const v = String(value || '').replace(/\s+/g, '')
  if (!v) throw new Error('비어 있어요')
  kc().set(KEYS[name].id, v)
  return KEYS[name].check(v)
}

function remove (name) {
  const k = kc()
  if (k && k.contains(KEYS[name].id)) k.remove(KEYS[name].id)
}

function removeAll () {
  for (const n of Object.keys(KEYS)) remove(n)
}

function legacyIds () {
  const k = kc()
  return k ? Object.values(LEGACY_KEYS).filter(id => { try { return k.contains(id) } catch (e) { return false } }) : []
}

function removeLegacy () {
  const k = kc()
  for (const id of legacyIds()) k.remove(id)
}

/** 저장된 모든 키 값 (오류 문구에서 지우기용) */
function allValues () {
  const k = kc()
  const legacy = legacyIds().map(id => { try { return k.get(id) } catch (e) { return null } })
  return [...Object.keys(KEYS).map(get), ...legacy].filter(Boolean)
}

/** 오류를 화면에 보여도 되는 문구로 */
function safeMessage (e) {
  return redact(String((e && e.message) || e || '알 수 없는 오류'), allValues()).slice(0, 140)
}

module.exports = { KEYS, LEGACY_KEYS, get, has, set, remove, removeAll, legacyIds, removeLegacy, allValues, safeMessage }
