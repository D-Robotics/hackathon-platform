export const TRACKED_PAGES = ['/', '/apply', '/me', '/team', '/devices', '/project', '/gallery', '/results', '/account']
const id = () => crypto.randomUUID().replaceAll('-', '')
export function trackPageView({ publicPath = '', eventSlug, path }) {
 if (!TRACKED_PAGES.includes(path)) return
 const key = 'ddc:visitor:' + publicPath
 let visitorId = id()
 try {
  const stored = localStorage.getItem(key)
  if (/^[a-f0-9]{32}$/.test(stored)) visitorId = stored
  else localStorage.setItem(key, visitorId)
 } catch { /* Private browsing can disable storage. */ }
 fetch(publicPath + '/api/ddc/events/' + encodeURIComponent(eventSlug) + '/page-views', {
  method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ visitorId, viewId: id(), path }),
 }).catch(() => {})
}
export function initHomeAnalytics(options) {
 const track = () => trackPageView({ ...options, path: '/' })
 const restore = event => { if (event.persisted) track() }
 track()
 window.addEventListener('pageshow', restore)
 return () => window.removeEventListener('pageshow', restore)
}
