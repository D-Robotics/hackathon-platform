import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { me as fetchMe } from './lib/auth'
import { logout as endSession } from './lib/auth-adapter'
import * as ddc from './lib/ddc'
import { getProfile, getSession, setProfile, subscribe, restoreSession } from './lib/token'

const SessionContext = createContext(null)
// Background refresh of /me and /access, so a revoked or new grant shows up without logging in
// again. Focus and visibility changes refresh straight away.
export const POLL_MS = 45000

// Who is logged in (/api/ddc/me) and what they may do for this event (/access).
export function SessionProvider({ children }) {
  const session = useSyncExternalStore(subscribe, getSession)
  const token = session?.token
  const [loggingOut, setLoggingOut] = useState(false)
  const logout = useCallback(async () => {
    setLoggingOut(true)
    try { return await endSession() } finally { setLoggingOut(false) }
  }, [])
  const [state, setState] = useState(() => {
    const cached = getProfile(token)
    return cached ? { loading: false, ...cached, error: null } : { loading: !!token, me: null, access: null, error: null }
  })

  const sequence = useRef(0)
  const inFlight = useRef(false)
  const last = useRef('')
  // Always fetches: login changes and explicit refresh() calls use it directly.
  const load = useCallback(async () => {
    const request = ++sequence.current
    const currentToken = getSession()?.token
    if (!currentToken) return
    inFlight.current = true
    try {
      const [me, access] = await Promise.all([fetchMe(), ddc.access()])
      if (request === sequence.current && getSession()?.token === currentToken) {
        // An unchanged answer keeps the same objects, so the app does not re-render every poll.
        const key = JSON.stringify([me, access])
        if (key !== last.current) { last.current = key; setProfile(currentToken, me, access); setState({ loading: false, me, access, error: null }) }
        else setState(s => (s.loading || s.error ? { loading: false, me, access, error: null } : s))
      }
    } catch (error) {
      if (request === sequence.current && getSession()?.token === currentToken) { last.current = ''; setProfile(null); setState({ loading: false, me: null, access: null, error }) }
    } finally {
      if (request === sequence.current) inFlight.current = false
    }
  }, [])
  // Background refreshes never pile up behind a slow network, and skip hidden tabs.
  const poll = useCallback(() => { if (!inFlight.current && !document.hidden) load() }, [load])

  useEffect(() => {
    if (!token) { setState({ loading: false, me: null, access: null, error: null }); return }
    // A cached answer for this token draws the page at once; the fetch below confirms it.
    const cached = getProfile(token)
    last.current = cached ? JSON.stringify([cached.me, cached.access]) : ''
    setState(cached ? { loading: false, ...cached, error: null } : s => ({ ...s, me: null, access: null, loading: true }))
    load()
    const timer = setInterval(poll, POLL_MS)
    const onFocus = () => { restoreSession(); poll() }
    window.addEventListener('storage', onFocus); window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onFocus)
    return () => { clearInterval(timer); window.removeEventListener('storage', onFocus); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus) }
  }, [token, load, poll])

  // Unread in-app notifications, shown in the participant navigation.
  const [unread, setUnread] = useState(0)
  const notificationReady = !!state.access && !!token
  const refreshUnread = useCallback(async () => {
    try { setUnread((await ddc.notifications({ unread: true, limit: 1 })).unread) } catch { /* badge only */ }
  }, [])
  useEffect(() => {
    if (!notificationReady) { setUnread(0); return }
    refreshUnread()
    const timer = setInterval(refreshUnread, 60000)
    window.addEventListener('ddc:notifications-changed', refreshUnread)
    return () => { clearInterval(timer); window.removeEventListener('ddc:notifications-changed', refreshUnread) }
  }, [notificationReady, refreshUnread])

  const value = { session, ...state, refresh: load, logout, loggingOut, unread, refreshUnread }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export const useSession = () => useContext(SessionContext)
