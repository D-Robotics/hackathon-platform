import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { useReferralClaim } from '../src/lib/use-referral-claim'
import { captureReferral, referralCandidates } from '../src/lib/referral-entry'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
beforeEach(() => { vi.resetAllMocks(); sessionStorage.clear(); ddc.referralPending.mockResolvedValue({ referral: null }) })
function Harness() {
  const claim = useReferralClaim('community|qa')
  const [submitted, setSubmitted] = useState(false)
  return <><button onClick={async () => { await claim.settle(); setSubmitted(true) }}>模拟提交</button>{submitted && <p>已提交</p>}</>
}
it('keeps link candidates for backend resolution when the network claim fails without blocking submission', async () => {
  captureReferral('?ref=7KQ2M9RT')
  ddc.claimReferral.mockRejectedValue({ status: 0 })
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: '模拟提交' }))
  expect(await screen.findByText('已提交')).toBeVisible()
  expect(referralCandidates('community|qa')).toEqual(['7KQ2M9RT'])
})
it('allows ordinary signup after an invalid link without asking the applicant to clear a code', async () => {
  captureReferral('?ref=bad-link')
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: '模拟提交' }))
  expect(await screen.findByText('已提交')).toBeVisible()
  expect(referralCandidates('community|qa')).toEqual([])
  expect(screen.queryByRole('textbox', { name: /邀请码/ })).toBeNull()
})
it('allows ordinary signup if the optional pending-source lookup is unavailable', async () => {
  ddc.referralPending.mockRejectedValue({ status: 0 })
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: '模拟提交' }))
  expect(await screen.findByText('已提交')).toBeVisible()
})
it('waits for an in-flight claim before allowing submission and consumes it after success', async () => {
  captureReferral('?ref=7KQ2M9RT')
  let complete
  ddc.claimReferral.mockImplementation(() => new Promise(resolve => { complete = resolve }))
  render(<Harness />)
  await waitFor(() => expect(complete).toBeTypeOf('function'))
  await userEvent.click(screen.getByRole('button', { name: '模拟提交' }))
  expect(screen.queryByText('已提交')).toBeNull()
  complete({ referral: { code: '7KQ2M9RT' } })
  expect(await screen.findByText('已提交')).toBeVisible()
  expect(referralCandidates('community|qa')).toEqual([])
})
