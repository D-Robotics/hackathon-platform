import { describe, expect, it, vi } from 'vitest'
import { getSession, getToken, setSession, subscribe } from '../src/lib/token'

describe('token store', () => {
  it('keeps a valid session in sessionStorage and notifies listeners', () => {
    const fn = vi.fn(), off = subscribe(fn)
    setSession({ token: 'abc', expiresAt: new Date(Date.now() + 60000).toISOString() })
    expect(getToken()).toBe('abc')
    expect(JSON.parse(sessionStorage.getItem('platform.session.')).token).toBe('abc')
    expect(fn).toHaveBeenCalledTimes(1)
    off()
    setSession(null)
    expect(sessionStorage.getItem('platform.session.')).toBeNull()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('treats an expired token as logged out', () => {
    setSession({ token: 'old', expiresAt: new Date(Date.now() - 1000).toISOString() })
    expect(getSession()).toBeNull()
    expect(getToken()).toBeNull()
  })
})
