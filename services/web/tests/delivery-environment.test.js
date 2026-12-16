import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules(); vi.stubEnv('BASE_URL', '/'); vi.stubEnv('VITE_PUBLIC_PATH', '')
  sessionStorage.clear(); localStorage.clear()
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  sessionStorage.clear(); localStorage.clear()
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules()
})

it('uses root platform links when the delivery homepage assets live under landing', async () => {
  vi.stubEnv('BASE_URL', '/landing/')
  const c = await import('../src/lib/config')
  expect(c.SITE_PATH).toBe('')
  expect(c.NORMAL_APP_PATH).toBe('')
  expect(c.PUBLIC_PATH).toBe('')
})

it('keeps development conference and partner context out of a formal visit', async () => {
  vi.stubEnv('VITE_PUBLIC_PATH', '/dev'); vi.stubEnv('BASE_URL', '/dev/')
  const devConference = await import('../src/lib/conference-return')
  const devReferral = await import('../src/lib/referral-entry')
  devConference.captureConferenceEntry('?channel=h5&source=2&uid=123')
  devReferral.captureReferral('?ref=ABCD2345')
  vi.resetModules(); vi.stubEnv('VITE_PUBLIC_PATH', ''); vi.stubEnv('BASE_URL', '/')
  const formalConference = await import('../src/lib/conference-return')
  const formalReferral = await import('../src/lib/referral-entry')
  expect(formalConference.isConferenceEntry()).toBe(false)
  expect(formalReferral.referralCandidates('community|123')).toEqual([])
})

