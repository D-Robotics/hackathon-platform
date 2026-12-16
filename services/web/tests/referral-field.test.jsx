import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { useReferralClaim } from '../src/lib/use-referral-claim'
import Apply from '../src/pages/Apply'
import { captureReferral, referralCandidates } from '../src/lib/referral-entry'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: vi.fn(), refreshUnread: vi.fn(), me: { id: 'community|1' } }) }))
const partner = { code: '7KQ2M9RT', name: '合作伙伴 A' }
beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear()
  ddc.referralPending.mockResolvedValue({ referral: null })
  ddc.claimReferral.mockResolvedValue({ referral: partner })
})
it('claims a captured link automatically and consumes its browser candidate', async () => {
  captureReferral('?ref=7kq2m9rt')
  renderHook(() => useReferralClaim('community|1'))
  await waitFor(() => expect(referralCandidates('community|1')).toEqual([]))
  expect(ddc.claimReferral).toHaveBeenCalledWith('7KQ2M9RT')
})
it('claims a partner link on form entry without exposing any manual invite controls', async () => {
  captureReferral('?ref=7KQ2M9RT')
  ddc.application.mockResolvedValue({ version: 0, application: { status: 'draft', skills: [] } })
  ddc.guardian.mockResolvedValue(null)
  render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)
  expect(await screen.findByRole('radio', { name: '18 岁以下' })).toBeVisible()
  await waitFor(() => expect(referralCandidates('community|1')).toEqual([]))
  expect(ddc.claimReferral).toHaveBeenCalledWith('7KQ2M9RT')
  expect(screen.queryByRole('textbox', { name: /邀请码/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /验证邀请码|清除邀请码/ })).toBeNull()
})
it('leaves a cross-device server claim in place when this browser has no new link', async () => {
  ddc.referralPending.mockResolvedValue({ referral: partner })
  const { result } = renderHook(() => useReferralClaim('community|1'))
  await result.current.settle()
  expect(ddc.claimReferral).not.toHaveBeenCalled()
  expect(referralCandidates('community|1')).toEqual([])
})
it('does not let an old manual pending claim override a newly captured link', async () => {
  captureReferral('?ref=7KQ2M9RT')
  ddc.referralPending.mockResolvedValue({ referral: { code: 'aaaaaaaaaaaaaaaa', manual: true } })
  renderHook(() => useReferralClaim('community|1'))
  await waitFor(() => expect(referralCandidates('community|1')).toEqual([]))
  expect(ddc.claimReferral).toHaveBeenCalledWith('7KQ2M9RT')
})
it('consumes a link without rebinding a source already fixed by submission', async () => {
  captureReferral('?ref=7KQ2M9RT')
  ddc.referralPending.mockResolvedValue({ referral: partner, locked: true })
  const { result } = renderHook(() => useReferralClaim('community|1'))
  await waitFor(() => expect(result.current.locked).toBe(true))
  expect(referralCandidates('community|1')).toEqual([])
  expect(ddc.claimReferral).not.toHaveBeenCalled()
})
it('tries an earlier captured link when the latest link was disabled', async () => {
  captureReferral('?ref=aaaaaaaaaaaaaaaa'); captureReferral('?ref=7KQ2M9RT')
  ddc.claimReferral.mockRejectedValueOnce({ code: 'REFERRAL_INVALID' }).mockResolvedValueOnce({ referral: { code: 'aaaaaaaaaaaaaaaa' } })
  renderHook(() => useReferralClaim('community|1'))
  await waitFor(() => expect(referralCandidates('community|1')).toEqual([]))
  expect(ddc.claimReferral.mock.calls.map(x => x[0])).toEqual(['7KQ2M9RT', 'aaaaaaaaaaaaaaaa'])
})
it('keeps another account’s pending browser candidate isolated', async () => {
  captureReferral('?ref=7KQ2M9RT')
  const cache = JSON.parse(sessionStorage.getItem('ddc:partner-referral:prod'))
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify({ ...cache, user: 'community|other' }))
  const { result } = renderHook(() => useReferralClaim('community|1'))
  await result.current.settle()
  expect(ddc.claimReferral).not.toHaveBeenCalled()
  expect(referralCandidates('community|other')).toEqual(['7KQ2M9RT'])
})
