import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Overview, { REFRESH_MS } from '../src/pages/admin/Overview'

vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'org' }, access: { admin: true, permissions: {} } }) }))
const show = (path, routes) => render(<MemoryRouter initialEntries={[path]}><ToastProvider><Routes>{routes}</Routes></ToastProvider></MemoryRouter>)
beforeEach(() => vi.resetAllMocks())

it('shows the overview counts with links to the filtered pages', async () => {
  ddc.overview.mockResolvedValue({ applications: { total: 9, pending: 3, interview: 1, waitlist: 0, accepted: 1, confirmed: 4, checkedIn: 2, rejected: 1, cancelled: 0 }, teams: { total: 5, locked: 2, submitted: 1, drafts: 2, unteamed: 3 }, hardware: { pendingRequests: 2, reserved: 1, staleReservations: 0, loaned: 3, maintenance: 0, lost: 1, available: 9 }, judging: { prelim: { status: 'closed', projects: 4 }, final: { status: 'open', projects: 2 }, published: true }, members: { organisers: 2, staff: 3, judges: 8, pendingInvitations: 1 } })
  show('/admin/overview', <Route path="/admin/overview" element={<Overview />} />)
  // Headline strip: totals and two progress bars.
  expect(await screen.findByRole('region', { name: '关键指标' })).toBeVisible()
  expect(screen.getByRole('progressbar', { name: '签到进度' })).toHaveAttribute('aria-valuenow', '2')
  expect(screen.getByRole('progressbar', { name: '作品提交进度' })).toHaveAttribute('aria-valuemax', '5')
  // No separate 待处理 list: what needs someone is highlighted in its own panel.
  expect(screen.queryByRole('region', { name: '待处理' })).toBeNull()
  // Status legend links to each review filter; zeros recede, attention numbers stand out.
  const status = within(screen.getByRole('region', { name: '报名状态' }))
  expect(status.getByRole('link', { name: /^待审核\s*3/ })).toHaveAttribute('href', '/admin/applications?status=pending&stage=review')
  expect(status.getByRole('link', { name: /^待审核\s*3/ })).toHaveClass('is-attention')
  expect(status.getByRole('link', { name: /^已放弃\s*0/ })).toHaveClass('is-zero')
  const hardware = within(screen.getByRole('region', { name: '硬件实验室' }))
  expect(hardware.getByRole('link', { name: /^待审批申请\s*2/ })).toHaveClass('is-attention')
  expect(hardware.queryByRole('link', { name: /^超 6 小时未领取/ })).toBeNull()
  expect(within(screen.getByRole('region', { name: '团队与作品' })).getByRole('link', { name: /^作品已提交\s*1/ })).toHaveAttribute('href', '/admin/teams?work=submitted')
  expect(within(screen.getByRole('region', { name: '评审' })).getByText('已公示')).toBeVisible()
  // Each member figure opens its own tab of 成员与权限.
  const members = within(screen.getByRole('region', { name: '成员与权限' }))
  expect(['组织方', '工作人员', '评委', '待认领邀请'].map(label => members.getByRole('link', { name: new RegExp(`^${label}`) }).getAttribute('href')))
    .toEqual(['/admin/members?tab=organisers', '/admin/members?tab=staff', '/admin/members?tab=judges', '/admin/members?tab=invites'])
})

it('refreshes the overview every minute while the page is visible', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    ddc.overview.mockResolvedValue({ applications: { total: 0, pending: 0, interview: 0, waitlist: 0, accepted: 0, confirmed: 0, checkedIn: 0, rejected: 0, cancelled: 0 }, teams: { total: 0, locked: 0, submitted: 0, drafts: 0, unteamed: 0 }, hardware: { pendingRequests: 0, reserved: 0, staleReservations: 0, loaned: 0, maintenance: 0, lost: 0, available: 0 }, judging: { prelim: { status: 'open', projects: 0 }, final: { status: 'open', projects: 0 }, published: false }, members: { organisers: 1, staff: 0, judges: 0, pendingInvitations: 0 } })
    show('/admin/overview', <Route path="/admin/overview" element={<Overview />} />)
    expect(await screen.findByRole('region', { name: '关键指标' })).toBeVisible()
    expect(ddc.overview).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(ddc.overview).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})
