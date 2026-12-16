import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import Members from '../src/pages/admin/Members'
import * as ddc from '../src/lib/ddc'
import * as judging from '../src/lib/judging'
import { statusBadge } from '../src/lib/application'

vi.mock('../src/lib/ddc'); vi.mock('../src/lib/judging')
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'admin' }, access: { admin: true, owner: true } }) }))
beforeEach(() => {
  vi.resetAllMocks()
  ddc.members.mockResolvedValue({ owner: { user: 'admin', name: '管理员' }, organisers: [], judges: [], settingsVersion: 0 })
  ddc.players.mockResolvedValue({ players: [], pagination: { page: 1, total: 0, limit: 20 } })
  ddc.staffPermissions.mockResolvedValue({ items: [], pagination: { page: 1, total: 0, limit: 20 } })
  ddc.staffInvitations.mockResolvedValue({ invitations: [] }); judging.invitations.mockResolvedValue({ invitations: [] })
})
const show = () => render(<MemoryRouter initialEntries={['/admin/members']}><ToastProvider><Members /></ToastProvider></MemoryRouter>)
it('uses the same Chinese unregistered status in the user list and member detail', () => {
  expect(statusBadge('unregistered').label).toBe('未报名')
})
it('shows login users by default, including people who have not applied, while PV/UV lives in its own module', async () => {
  expect(typeof ddc.memberStatistics).toBe('function')
  ddc.memberStatistics.mockResolvedValue({ loggedInUsers: 12, visitors: 108, pageViews: 236, trackingStartedAt: '2030-11-02T00:00:00Z' })
  ddc.loginUsers.mockResolvedValue({ items: [{ user: 'community|new', name: '未报名用户', status: 'unregistered', role: '普通用户', lastSeenAt: '2030-11-02T00:00:00Z' }], pagination: { page: 1, total: 1, limit: 20, hasMore: false } })
  show()
  expect(await screen.findByRole('tab', { name: '登录用户' })).toHaveAttribute('aria-selected', 'true')
  expect(await screen.findByText('未报名用户')).toBeVisible()
  const stats = within(screen.getByRole('region', { name: '登录用户统计' }))
  expect(await stats.findByText('12')).toBeVisible()
  expect(stats.queryByText('108')).toBeNull(); expect(stats.queryByText('236')).toBeNull()
  expect(screen.queryByRole('button', { name: '访问明细' })).toBeNull()
  expect(stats.queryByText('登录后即计入，无需提交报名')).toBeNull()
  expect(stats.queryByText('同一浏览器只计一次')).toBeNull()
  expect(stats.queryByText(/首页访问从/)).toBeNull()
  expect(screen.getByText('未报名', { exact: true })).toBeVisible()
  await userEvent.click(screen.getByRole('tab', { name: '选手' }))
  expect(screen.getByRole('tab', { name: '选手' })).toHaveAttribute('aria-selected', 'true')
})
it('searches and pages through login users and refreshes the numbers', async () => {
  expect(typeof ddc.loginUsers).toBe('function')
  ddc.memberStatistics.mockResolvedValue({ loggedInUsers: 21, visitors: 21, pageViews: 22 })
  ddc.loginUsers.mockResolvedValue({ items: [{ user: 'new', name: '新用户', status: 'unregistered', role: '普通用户' }], pagination: { page: 1, total: 21, limit: 20, hasMore: true } })
  show(); await screen.findByText('新用户')
  await userEvent.click(screen.getByRole('button', { name: '下一页' }))
  await waitFor(() => expect(ddc.loginUsers).toHaveBeenLastCalledWith({ q: '', page: 2, limit: 20 }))
  await userEvent.type(screen.getByRole('searchbox', { name: '搜索登录用户' }), '新用户{Enter}')
  await waitFor(() => expect(ddc.loginUsers).toHaveBeenLastCalledWith({ q: '新用户', page: 1, limit: 20 }))
  await userEvent.click(screen.getByRole('button', { name: '刷新统计' }))
  expect(ddc.memberStatistics).toHaveBeenCalledTimes(2)
})
