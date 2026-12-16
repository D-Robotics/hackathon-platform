import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POLL_MS, SessionProvider, useSession } from '../src/session'
import { setSession, clearSession } from '../src/lib/token'
import * as auth from '../src/lib/auth'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/auth'); vi.mock('../src/lib/ddc')
const login = token => setSession({ token, expiresAt: new Date(Date.now() + 3600000).toISOString() })
function Status() { const { access, me } = useSession(); return <div>{me?.name}:{access?.staff ? access.staffRoles.join(',') : 'none'}</div> }
beforeEach(() => { clearSession(); vi.resetAllMocks(); auth.me.mockResolvedValue({ name: 'staff' }); ddc.notifications.mockResolvedValue({ unread: 0 }) })
afterEach(() => { clearSession() })
it('refreshes an already open staff session after a grant is revoked without logging in again', async () => {
  ddc.access.mockResolvedValue({ staff: true, staffRoles: ['checkin'] }); login('same-token')
  render(<SessionProvider><Status /></SessionProvider>); await screen.findByText('staff:checkin')
  ddc.access.mockResolvedValue({ staff: false, staffRoles: [] })
  act(() => window.dispatchEvent(new Event('focus')))
  await screen.findByText('staff:none')
})
it('discards a previous account response that arrives after switching login', async () => {
  let old
  auth.me.mockImplementationOnce(() => new Promise(resolve => { old = resolve })).mockResolvedValue({ name: 'new-user' })
  ddc.access.mockResolvedValue({ staff: false, staffRoles: [] }); login('old-token')
  render(<SessionProvider><Status /></SessionProvider>); await waitFor(() => expect(auth.me).toHaveBeenCalled())
  act(() => login('new-token')); await screen.findByText('new-user:none')
  await act(async () => old({ name: 'old-staff' }))
  expect(screen.getByText('new-user:none')).toBeVisible(); expect(screen.queryByText(/old-staff/)).toBeNull()
})
it('polls every 45 seconds and never starts a poll while one is still pending', async () => {
  vi.useFakeTimers()
  try {
    ddc.access.mockResolvedValue({ staff: false, staffRoles: [] }); login('poll-token')
    render(<SessionProvider><Status /></SessionProvider>)
    await act(async () => {})
    expect(auth.me).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(POLL_MS - 1000) })
    expect(auth.me).toHaveBeenCalledTimes(1)
    let finish
    auth.me.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(auth.me).toHaveBeenCalledTimes(2)
    // A slow answer: further ticks and focus events wait for it instead of stacking requests.
    await act(async () => { vi.advanceTimersByTime(POLL_MS * 3); window.dispatchEvent(new Event('focus')) })
    expect(auth.me).toHaveBeenCalledTimes(2)
    await act(async () => finish({ name: 'staff' }))
    await act(async () => { vi.advanceTimersByTime(POLL_MS) })
    expect(auth.me).toHaveBeenCalledTimes(3)
  } finally { vi.useRealTimers() }
})
