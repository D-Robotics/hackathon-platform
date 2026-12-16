import { SITE_PATH } from './config'
import { clearReferral } from './referral-entry'
export function createSessionStore({ publicPath = SITE_PATH } = {}) {
  const KEY = 'platform.session.' + publicPath
  const PROFILE = KEY + '.profile'
  const NOTICE = KEY + '.notice'
  const listeners = new Set()
  let current = load()

  function storage() {
    try { return window.sessionStorage } catch { return null }
  }

  function valid(value) {
    return value && typeof value.token === 'string' && value.token.length > 0 && Date.parse(value.expiresAt) > Date.now()
  }

  function load() {
    try {
      const value = JSON.parse(storage()?.getItem(KEY) || 'null')
      return valid(value) ? value : null
    } catch {
      return null
    }
  }

  function getSession() {
    if (current && !valid(current)) clearSession('SESSION_EXPIRED')
    return current
  }

  // A bfcache document can outlive a login or logout in another document in this tab.
  function restoreSession() {
    const next = load()
    if (current?.token !== next?.token) { current = next; for (const fn of listeners) fn(current) }
    return current
  }

  function getToken() {
    return getSession()?.token || null
  }

  function setSession(value) {
    current = valid(value) ? value : null
    try {
      if (current) { storage()?.setItem(KEY, JSON.stringify(current)); storage()?.removeItem(NOTICE) }
      else storage()?.removeItem(KEY)
      if (!current || current.token !== cachedToken()) storage()?.removeItem(PROFILE)
    } catch { /* storage unavailable: keep the token in memory only */ }
    for (const fn of listeners) fn(current)
  }

  // The last /me and /access answer for this token, so a reload draws the right navigation at
  // once instead of flashing the public header; the session refreshes it straight away.
  function cachedToken() {
    try { return JSON.parse(storage()?.getItem(PROFILE) || 'null')?.token } catch { return null }
  }
  function getProfile(token) {
    try {
      const value = JSON.parse(storage()?.getItem(PROFILE) || 'null')
      return value && token && value.token === token ? { me: value.me, access: value.access } : null
    } catch { return null }
  }
  function setProfile(token, me, access) {
    try {
      if (token && me && access) storage()?.setItem(PROFILE, JSON.stringify({ token, me, access }))
      else storage()?.removeItem(PROFILE)
    } catch { /* cache only */ }
  }

  function getSessionNotice() { try { return storage()?.getItem(NOTICE) || '' } catch { return '' } }
  function clearSession(reason) {
    if (reason === 'LOGGED_OUT') clearReferral()
    try { if (reason) storage()?.setItem(NOTICE, reason); else storage()?.removeItem(NOTICE) } catch {}
    setSession(null)
  }

  function subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }
  return { getSession, getToken, setSession, getProfile, setProfile, clearSession, getSessionNotice, subscribe, restoreSession }
}

export const { getSession, getToken, setSession, getProfile, setProfile, clearSession, getSessionNotice, subscribe, restoreSession } = createSessionStore()
