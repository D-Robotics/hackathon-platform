import { SITE_PATH } from './config'
// The key is namespaced per environment so a captured journey never transfers between formal and dev.
const KEY = 'ddc:conference-entry:' + (SITE_PATH === '/dev' ? 'dev' : 'prod')
const RETURN_BASE = 'https://example.com/event'
// The conference announces itself through channel=pc|h5 in any case; any other value
// is an ordinary visit that must not disturb a journey this session already captured.
function conferenceChannel(value) {
  const channel = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return channel === 'pc' || channel === 'h5' ? channel : undefined
}
// Absent, blank, or literal null/undefined parameters all mean "the vendor sent nothing";
// anything else keeps its text and is validated by the caller.
function optionalValue(value) {
  if (value == null) return undefined
  const trimmed = value.trim()
  return trimmed && !/^(null|undefined)$/i.test(trimmed) ? trimmed : undefined
}
function validEntry(entry) {
  if (!entry || typeof entry !== 'object') return false
  // The previous release stored plain {source, uid} pairs that always carry a full
  // identity; entries with a channel may legitimately leave both parameters empty.
  if (entry.channel === undefined) return /^[1-5]$/.test(entry.source) && typeof entry.uid === 'string' && /^\d+$/.test(entry.uid)
  return conferenceChannel(entry.channel) !== undefined
    && (entry.source === undefined || /^[1-5]$/.test(entry.source))
    && (entry.uid === undefined || (typeof entry.uid === 'string' && /^\d+$/.test(entry.uid)))
}
function readEntry() {
  try { const entry = JSON.parse(sessionStorage.getItem(KEY) || 'null'); return validEntry(entry) ? entry : null } catch { return null }
}
function forgetEntry() { sessionStorage.removeItem(KEY) }
function storeEntry(query, channel) {
  const sources = query.getAll('source')
  const uids = query.getAll('uid')
  if (sources.length > 1 || uids.length > 1) return forgetEntry() // Ambiguous vendor links never keep a stale context.
  const source = optionalValue(sources[0])
  const uid = optionalValue(uids[0])
  if ((source !== undefined && !/^[1-5]$/.test(source)) || (uid !== undefined && !/^\d+$/.test(uid))) return forgetEntry()
  sessionStorage.setItem(KEY, JSON.stringify({ channel, ...(source !== undefined ? { source } : {}), ...(uid !== undefined ? { uid } : {}) }))
}
// Stores the entry when the URL carries a conference channel and returns whether it
// does — even for ambiguous links or unavailable storage — so callers can scrub the
// tracking arguments from the address bar either way.
export function captureConferenceEntry(search = window.location.search) {
  const query = new URLSearchParams(search)
  const channels = query.getAll('channel')
  const channel = channels.length === 1 ? conferenceChannel(channels[0]) : undefined
  const conference = !!channel || channels.some(value => conferenceChannel(value))
  try {
    if (channel) storeEntry(query, channel)
    else if (conference) forgetEntry() // A broken conference link clears the journey; pages without the channel keep it.
  } catch { /* Storage may be unavailable in private browsing. */ }
  return conference
}
export function isConferenceEntry() { return !!readEntry() }
export function conferenceUidFor(id) { const entry = readEntry(); return entry && entry.uid !== undefined && id === 'community|' + entry.uid ? entry.uid : undefined }
export function conferenceReturnUrl(id) {
  const entry = readEntry()
  if (!entry) return null
  if (entry.uid !== undefined && id !== 'community|' + entry.uid) return null
  const params = new URLSearchParams()
  if (entry.source !== undefined) params.set('source', entry.source)
  if (entry.uid !== undefined) params.set('uid', entry.uid)
  const query = params.toString()
  // Identified returns keep the historic byte format; anonymous journeys land on the
  // conference page itself without inventing source or uid values.
  if (entry.uid !== undefined) return RETURN_BASE + '?' + query
  return RETURN_BASE + '/' + (query ? '?' + query : '')
}
