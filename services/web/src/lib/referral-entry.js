import { SITE_PATH } from './config'
// Attribution is scoped to this browser tab, and the tab only keeps entries that are
// still waiting to be claimed (`pending`). Once the server confirms a claim it becomes
// the only source: the local entry is acknowledged, so a cache restored from an older
// release can never re-claim a processed code or slip it into a submission.
// The key is namespaced per environment so a capture never transfers between formal and dev.
const KEY = 'ddc:partner-referral:' + (SITE_PATH === '/dev' ? 'dev' : 'prod')
// Legacy links carry 16 hex characters; new codes are 8 characters without 0/O/1/I/L.
// Both accept any input case: hex resolves to its lowercase storage, short codes to uppercase.
export function normalizeReferral(value) {
  if (typeof value !== 'string') return null
  const code = value.trim()
  if (/^[a-f0-9]{16}$/i.test(code)) return code.toLowerCase()
  if (/^[2-9A-HJKMNP-Za-hjkmnp-z]{8}$/.test(code)) return code.toUpperCase()
  return null
}
// The previous release stored a plain array of captured codes. It reads as an anonymous
// entry that no server has confirmed yet, so an invitation caught mid-login survives the
// upgrade. Structured cache written before the `pending` flag existed was already claimed
// whenever it carried an account — only an anonymous entry upgrades to pending.
function read() {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) || 'null')
    if (Array.isArray(value)) return { user: null, links: value.map(normalizeReferral).filter(Boolean).slice(0, 8), pending: true }
    if (!value || typeof value !== 'object' || !Array.isArray(value.links)) return null
    // 旧版本写入的 `manual` 字段原样留在对象里但不再被读取：手填流程已下线。
    return { ...value, pending: value.pending === true || (value.pending === undefined && !value.user) }
  } catch { return null }
}
function write(entry) { try { sessionStorage.setItem(KEY, JSON.stringify(entry)) } catch { /* storage unavailable */ } }
export function captureReferral(search = window.location.search) {
  const values = new URLSearchParams(search).getAll('ref')
  if (!values.length) return
  const code = normalizeReferral(values.length === 1 ? values[0] : null)
  if (!code) {
    // A malformed or ambiguous link must not fail silently: keep an invalid marker for
    // this session without storing anything a submission could send to the backend.
    // Only an entry still awaiting its claim keeps its binding and candidates; a
    // consumed old cache contributes nothing and can never be brought back.
    const entry = read()
    const unclaimed = entry?.pending ? entry : null
    write({ user: unclaimed?.user ?? null, links: unclaimed?.links ?? [], invalid: true, pending: true })
    return
  }
  // A fresh link starts a new attribution: drop any binding an earlier claim made,
  // and with it any invalid marker the working link replaces.
  const previous = read()
  const links = previous && previous.pending && previous.user === null ? previous.links : []
  write({ user: null, links: [code, ...links.filter(v => v !== code)].slice(0, 8), pending: true })
}
// Binds an anonymously captured link to the account about to use the application form.
// `pending` survives the binding: logging in must not turn a not-yet-claimed capture
// into a consumed old cache.
export function scopeReferral(user) {
  const entry = read()
  if (entry && entry.user === null && user) write({ user, links: entry.links, invalid: entry.invalid, pending: entry.pending })
}
// A claim the server confirmed consumes this tab's candidates: the code now lives on
// the server, and nothing may re-claim or re-submit it from a restored cache. Entries
// belonging to another account are left untouched.
export function acknowledgeReferral(user) {
  const entry = read()
  if (!entry || !entry.pending || (entry.user && entry.user !== user)) return
  write({ user: user ?? null, links: [], pending: false })
}
export function clearReferral() { try { sessionStorage.removeItem(KEY) } catch { /* storage unavailable */ } }
// Only pending entries bound to `user` (or still anonymous) are returned: another
// account's tab data is not shared, and an already-claimed source resolves to nothing —
// the backend's current claim is what a submission binds.
export function referralCandidatesFor(user) {
  const entry = read()
  if (!entry || !entry.pending || (entry.user && entry.user !== user)) return { manual: null, links: [] }
  // `manual` 固定返回 null 保持旧形状：手填候选已下线，storage 里的旧值一律忽略。
  return { manual: null, links: entry.links.map(normalizeReferral).filter(Boolean).slice(0, 8) }
}
// Whether a link this session captured failed to parse. The marker follows the same
// visibility rule as the candidates — an unbound session or its own bound account only,
// and only while the entry is still unclaimed.
export function hasInvalidReferralFor(user) {
  const entry = read()
  return !!entry && entry.pending === true && entry.invalid === true && !(entry.user && entry.user !== user)
}
// Submission order: captured links, newest first.
export function referralCandidates(user) {
  return referralCandidatesFor(user).links
}
