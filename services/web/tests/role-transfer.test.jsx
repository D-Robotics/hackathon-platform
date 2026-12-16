import { beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router'
import StaffPermissions from '../src/pages/admin/StaffPermissions'
import Members from '../src/pages/admin/Members'
import Account from '../src/pages/Account'
import MyApplication from '../src/pages/MyApplication'
import ApplicationDetail from '../src/pages/admin/ApplicationDetail'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import * as judging from '../src/lib/judging'
const state = { access: {}, me: { id: 'applicant', name: '已报名账号' } }
vi.mock('../src/session', () => ({ useSession: () => ({ ...state, session: { token: 'test' }, refresh: vi.fn(), refreshUnread: vi.fn() }) }))
vi.mock('../src/lib/ddc', async original => ({ ...Object.fromEntries(Object.entries(await original()).map(([k, v]) => [k, typeof v === 'function' ? vi.fn() : v])), transferPreview: vi.fn(), restoreParticipation: vi.fn() }))
vi.mock('../src/lib/judging')
vi.mock('../src/components/Notifications', () => ({ default: () => <div>通知</div> }))
const candidate = { user: 'applicant', name: '已报名账号', roles: [], version: 0 }
const preview = { needsTransfer: true, blockers: [], registration: { id: 'reg-1', status: 'confirmed', version: 3 } }
const confirmation = { confirm: true, registrationId: 'reg-1', version: 3 }
const show = (child, path = '/') => render(<MemoryRouter initialEntries={[path]}><ToastProvider>{child}</ToastProvider></MemoryRouter>)
beforeEach(() => {
  vi.resetAllMocks(); state.access = { admin: true }
  ddc.transferPreview.mockResolvedValue(preview)
  ddc.applicationNeighbors.mockResolvedValue({ total: 1, position: 1, previous: null, next: null })
  ddc.staffPermissions.mockResolvedValue({ items: [], pagination: { page: 1, total: 0, limit: 20 } })
  ddc.findStaffAccounts.mockResolvedValue({ items: [candidate] })
  ddc.members.mockResolvedValue({ owner: { user: 'admin' }, organisers: [], judges: [] })
  ddc.memberStatistics.mockResolvedValue({ loggedInUsers: 3, visitors: 2, pageViews: 4 })
  ddc.players.mockResolvedValue({ players: [], pagination: { page: 1, total: 0, limit: 20 } })
})
const chooseStaff = async () => {
  await userEvent.type(screen.getByRole('searchbox', { name: '查找工作人员账号' }), 'applicant{Enter}')
  await userEvent.click(await screen.findByRole('button', { name: /选择 已报名账号/ }))
  await userEvent.click(screen.getByRole('checkbox', { name: '报名审核' }))
}
it('requires explicit transfer consent before assigning an applicant to staff', async () => {
  ddc.saveStaffPermissions.mockResolvedValue({ roles: ['applicationReviewer'], version: 1 })
  show(<StaffPermissions />); await chooseStaff()
  const button = screen.getByRole('button', { name: '保存权限' })
  expect(button).toBeDisabled()
  await userEvent.click(await screen.findByRole('checkbox', { name: '确认退出参赛并转任工作身份' }))
  await userEvent.click(button)
  await waitFor(() => expect(ddc.saveStaffPermissions).toHaveBeenCalledWith('applicant', ['applicationReviewer'], 0, confirmation))
})
it('shows outstanding team/equipment obligations and prevents assignment', async () => {
  ddc.transferPreview.mockResolvedValue({ ...preview, blockers: ['请先退出或解散所在队伍，再转任工作身份', '请先归还借用的设备，再转任工作身份'] })
  show(<StaffPermissions />); await chooseStaff()
  expect(await screen.findByText('请先归还借用的设备，再转任工作身份')).toBeVisible()
  expect(screen.getByRole('button', { name: '保存权限' })).toBeDisabled()
  expect(ddc.saveStaffPermissions).not.toHaveBeenCalled()
})
it('requires the same transfer confirmation when assigning a judge', async () => {
  judging.assignRole.mockResolvedValue({ user: 'applicant', group: 'A' })
  show(<Members />, '/admin/members?tab=judges')
  await userEvent.type(await screen.findByRole('searchbox', { name: '查找评委账号' }), 'applicant{Enter}')
  await userEvent.click(await screen.findByRole('button', { name: /选择 已报名账号/ }))
  const dialog = screen.getByRole('dialog', { name: '设为评委 · 已报名账号' })
  expect(within(dialog).getByRole('button', { name: '设为评委' })).toBeDisabled()
  await userEvent.click(await within(dialog).findByRole('checkbox', { name: '确认退出参赛并转任工作身份' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '设为评委' }))
  await waitFor(() => expect(judging.assignRole).toHaveBeenCalledWith('applicant', 'A', confirmation))
})
it('keeps the original application readable for staff and judges without participant actions', async () => {
  state.access = { staff: true, judge: true, hasRegistration: true, status: 'cancelled', permissions: { review: true } }
  const v = show(<Account />)
  expect(screen.getByRole('link', { name: '查看报名记录' })).toHaveAttribute('href', '/me')
  v.unmount()
  ddc.application.mockResolvedValue({ registrationId: 'reg-1', version: 4, readOnly: true, roleTransfer: { active: true, kind: 'staff', previousStatus: 'confirmed' }, application: { name: '原报名姓名', status: 'cancelled', experience: '原报名里的项目经历', timeline: [] } })
  show(<MyApplication />)
  expect(await screen.findByRole('heading', { name: '报名记录' })).toBeVisible()
  expect(screen.getByText('已退出参赛')).toBeVisible()
  for (const name of ['继续填写', '确认参赛', '放弃参赛', '申请设备']) expect(screen.queryByRole('button', { name })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '查看报名内容' }))
  expect(await screen.findByText('原报名里的项目经历')).toBeVisible()
})
it('offers explicit restoration only after work roles are revoked', async () => {
  state.access = { admin: true }
  const app = { id: 'reg-1', user: 'applicant', status: 'cancelled', version: 4, details: { name: '已报名账号' }, history: [], notes: [], roleTransfer: { active: true, kind: 'judge', previousStatus: 'confirmed' }, canRestoreParticipation: false }
  ddc.applicationDetail.mockResolvedValue(app)
  const router = createMemoryRouter([{ path: '/admin/applications/:id', element: <ToastProvider><ApplicationDetail /></ToastProvider> }], { initialEntries: ['/admin/applications/reg-1'] })
  render(<RouterProvider router={router} />)
  expect(await screen.findByRole('button', { name: '恢复原报名' })).toBeDisabled()
})

it('names an administrator transfer correctly when viewing the preserved registration', async () => {
 state.access={admin:true,hasRegistration:true,status:'cancelled'}
 ddc.application.mockResolvedValue({registrationId:'reg-1',version:4,readOnly:true,roleTransfer:{active:true,kind:'admin',previousStatus:'pending'},application:{name:'管理员原报名',status:'cancelled',timeline:[]}})
 show(<MyApplication />)
 expect(await screen.findByText('转任管理员后已退出参赛，原报名内容已保留。')).toBeVisible()
})
