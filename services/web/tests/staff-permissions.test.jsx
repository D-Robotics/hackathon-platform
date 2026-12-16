import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { Topbar, RequirePermission } from '../src/components/Shell'
import StaffPermissions from '../src/pages/admin/StaffPermissions'
import CheckIn from '../src/pages/admin/CheckIn'
import Members from '../src/pages/admin/Members'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import * as judging from '../src/lib/judging'
let access
vi.mock('../src/session', () => ({ useSession: () => ({ session: { token: 'test' }, me: { name: '工作人员' }, access }) }))
vi.mock('../src/lib/ddc')
vi.mock('../src/lib/judging', async original => ({ ...(await original()), invitations: vi.fn(), invite: vi.fn(), revokeInvitation: vi.fn(), removeRole: vi.fn(), assignRole: vi.fn() }))
const tab = name => userEvent.click(screen.getByRole('tab', { name, exact: true }))
const show = children => render(<MemoryRouter initialEntries={[children.type === Members ? '/admin/members?tab=players' : '/']}><ToastProvider>{children}</ToastProvider></MemoryRouter>)
beforeEach(() => { vi.resetAllMocks(); ddc.transferPreview.mockResolvedValue({ needsTransfer: false, blockers: [], registration: null }); access = { admin: false, staff: true, permissions: { checkin: true, material: false } } })
it('shows only assigned staff navigation, with both roles supported', () => {
  const v = render(<MemoryRouter initialEntries={['/admin/materials']}><Topbar /></MemoryRouter>)
  const links = () => within(screen.getByRole('complementary', {name:'后台导航'})).getAllByRole('link').map(a=>a.textContent)
  expect(links()).toEqual(['现场签到'])
  access = { ...access, permissions: { checkin: false, material: true } }; v.rerender(<MemoryRouter initialEntries={['/admin/materials']}><Topbar /></MemoryRouter>)
  expect(links()).toEqual(['硬件实验室'])
  access = { ...access, permissions: { checkin: true, material: true } }; v.rerender(<MemoryRouter initialEntries={['/admin/materials']}><Topbar /></MemoryRouter>)
  expect(links()).toEqual(['现场签到','硬件实验室'])
})
it('does not mount a forbidden page after a direct URL or revoked permission', () => {
  const v = show(<RequirePermission permission="material"><div>PRIVATE MATERIAL</div></RequirePermission>)
  expect(screen.queryByText('PRIVATE MATERIAL')).toBeNull(); expect(screen.getByText('无权访问此模块')).toBeVisible()
  access.permissions.material = true; v.rerender(<MemoryRouter><RequirePermission permission="material"><div>PRIVATE MATERIAL</div></RequirePermission></MemoryRouter>)
  expect(screen.getByText('PRIVATE MATERIAL')).toBeVisible()
  access.permissions.material = false; v.rerender(<MemoryRouter><RequirePermission permission="material"><div>PRIVATE MATERIAL</div></RequirePermission></MemoryRouter>)
  expect(screen.queryByText('PRIVATE MATERIAL')).toBeNull()
})
it('lets an administrator search, combine and revoke staff grants in a dialog using read versions', async () => {
  access.admin = true
  const account = { user: 'demo|staff', name: '独立工作账号', roles: [], version: 0 }
  ddc.staffPermissions.mockResolvedValue({ items: [], pagination: { page: 1, total: 0, limit: 20 } })
  ddc.findStaffAccounts.mockResolvedValue({ items: [account] }); ddc.saveStaffPermissions.mockResolvedValue({ ...account, version: 1 })
  show(<StaffPermissions />)
  await userEvent.type(screen.getByRole('searchbox', { name: '查找工作人员账号' }), 'staff{Enter}')
  await userEvent.click(await screen.findByRole('button', { name: /选择 独立工作账号/ }))
  let editor = screen.getByRole('dialog', { name: '调整权限 · 独立工作账号' })
  await userEvent.click(within(editor).getByRole('checkbox', { name: '签到' })); await userEvent.click(within(editor).getByRole('checkbox', { name: '硬件管理' }))
  await userEvent.click(within(editor).getByRole('button', { name: '保存权限' }))
  await waitFor(() => expect(ddc.saveStaffPermissions).toHaveBeenCalledWith('demo|staff', ['checkin', 'hardwareManager'], 0))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  ddc.findStaffAccounts.mockResolvedValue({ items: [{ ...account, roles: ['checkin', 'hardwareManager'], version: 1 }] })
  // Choosing an account clears the field for the next lookup.
  expect(screen.getByRole('searchbox', { name: '查找工作人员账号' })).toHaveValue('')
  await userEvent.type(screen.getByRole('searchbox', { name: '查找工作人员账号' }), 'staff{Enter}')
  await userEvent.click(await screen.findByRole('button', { name: /选择 独立工作账号/ }))
  editor = screen.getByRole('dialog', { name: '调整权限 · 独立工作账号' })
  expect(within(editor).queryByRole('button', { name: '撤销全部权限' })).toBeNull()
  await userEvent.click(within(editor).getByRole('checkbox', { name: '签到' })); await userEvent.click(within(editor).getByRole('checkbox', { name: '硬件管理' }))
  await userEvent.click(within(editor).getByRole('button', { name: '保存权限' }))
  await waitFor(() => expect(ddc.saveStaffPermissions).toHaveBeenLastCalledWith('demo|staff', [], 1))
})
it('uses the minimal check-in listing instead of the registration review API', async () => {
  ddc.checkInApplications.mockResolvedValue({ applications: [], pagination: { page: 1, limit: 20, total: 0 } })
  show(<CheckIn />)
  await screen.findByText('还没有确认参赛的选手')
  expect(ddc.checkInApplications).toHaveBeenCalled(); expect(ddc.applications).not.toHaveBeenCalled()
})

it('folds 硬件借还 into 硬件管理 and shows legacy grants as 硬件管理', async () => {
  access.admin = true
  ddc.staffPermissions.mockResolvedValue({ items: [{ user: 'demo|old', name: '旧授权', roles: ['material'], version: 3 }], pagination: { page: 1, total: 1, limit: 20 } })
  ddc.saveStaffPermissions.mockResolvedValue({ user: 'demo|old', roles: ['checkin', 'hardwareManager'], version: 4 })
  show(<StaffPermissions />)
  expect(await screen.findByText('硬件管理')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '调整权限' }))
  const editor = screen.getByRole('dialog', { name: '调整权限 · 旧授权' })
  expect(within(editor).getByRole('checkbox', { name: '硬件管理' })).toBeChecked()
  expect(within(editor).getByRole('checkbox', { name: '硬件借还' })).toBeChecked()
  expect(within(editor).getByRole('checkbox', { name: '硬件借还' })).toBeDisabled()
  await userEvent.click(within(editor).getByRole('checkbox', { name: '签到' }))
  await userEvent.click(within(editor).getByRole('button', { name: '保存权限' }))
  await waitFor(() => expect(ddc.saveStaffPermissions).toHaveBeenCalledWith('demo|old', ['checkin', 'hardwareManager'], 3))
})

const membersData = () => {
  ddc.staffPermissions.mockResolvedValue({ items: [{ user: 'demo|staff-lending', name: '硬 件借还员', email: 'l@example.invalid', roles: ['hardwareOperator'], version: 2 }], pagination: { page: 1, total: 1, limit: 20 } })
  ddc.staffInvitations.mockResolvedValue({ invitations: [{ _id: 'i1', kind: 'staff', email: 'old@example.invalid', roles: ['checkin'], status: 'pending', expiresAt: '2030-10-27T00:00:00Z', createdAt: '2030-10-20T00:00:00Z' }] })
  judging.invitations.mockResolvedValue({ invitations: [{ _id: 'j1', email: 'judge@example.invalid', group: 'B', status: 'pending', expiresAt: '2030-10-27T00:00:00Z', createdAt: '2030-10-19T00:00:00Z' }] })
  ddc.members.mockResolvedValue({ owner: { user: 'demo|admin', name: '活动管理员' }, organisers: [{ user: 'demo|org', name: '王 组织' }], judges: [{ user: 'demo|judge-1', name: 'A 组评委 1', group: 'A' }, { user: 'demo|judge-2', name: 'A 组评委 2', group: 'A', hasTasks: true }], canManageOrganisers: true, settingsVersion: 4 })
  ddc.players.mockResolvedValue({ players: [{ id: 'r1', user: 'demo|p', name: '选 手甲', email: 'p@example.invalid', status: 'confirmed', team: null, createdAt: '2030-10-01T00:00:00Z', version: 3 }], pagination: { page: 1, total: 1, limit: 20, hasMore: false } })
}

it('includes application review staff under organisers with their own responsibility', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  const base = await ddc.members()
  ddc.members.mockResolvedValue({ ...base, reviewStaff: [{ user: 'demo|review', name: '报名审核同事', roles: ['applicationReviewer'], version: 3 }] })
  show(<Members />)
  await tab('组织方')
  const row = (await screen.findByText('报名审核同事')).closest('tr')
  expect(within(row).getByText('报名审核')).toBeVisible()
  expect(within(row).getByRole('button', { name: '删除' })).toBeEnabled()
  await userEvent.click(within(row).getByRole('button', { name: '调整权限' }))
  const editor = screen.getByRole('dialog', { name: '调整权限 · 报名审核同事' })
  expect(within(editor).getByRole('checkbox', { name: '报名审核' })).toBeChecked()
  await userEvent.click(within(editor).getByRole('checkbox', { name: '签到' }))
  await userEvent.click(within(editor).getByRole('button', { name: '保存权限' }))
  await waitFor(() => expect(ddc.saveStaffPermissions).toHaveBeenCalledWith('demo|review', ['applicationReviewer', 'checkin'], 3))
})

it('refreshes the staff tab after review permission is revoked from the organiser editor', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  const base = await ddc.members(), person = { user: 'demo|review', name: '转任签到同事', roles: ['applicationReviewer', 'checkin'], version: 3 }
  let reviewing = true
  ddc.members.mockImplementation(async () => ({ ...base, reviewStaff: reviewing ? [person] : [] }))
  ddc.staffPermissions.mockImplementation(async () => ({ items: reviewing ? [] : [{ ...person, roles: ['checkin'], version: 4 }], pagination: { page: 1, total: reviewing ? 0 : 1, limit: 20 } }))
  ddc.saveStaffPermissions.mockImplementation(async () => { reviewing = false; return { roles: ['checkin'], version: 4 } })
  show(<Members />)
  await tab('组织方')
  const row = (await screen.findByText('转任签到同事')).closest('tr')
  await userEvent.click(within(row).getByRole('button', { name: '调整权限' }))
  const editor = screen.getByRole('dialog')
  await userEvent.click(within(editor).getByRole('checkbox', { name: '报名审核' }))
  await userEvent.click(within(editor).getByRole('button', { name: '保存权限' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await tab('工作人员')
  expect(await within(screen.getByRole('region', { name: '工作人员' })).findByText('转任签到同事')).toBeVisible()
})

it('lets the owner delete an active worker directly from organisers without clearing permissions first', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  const base = await ddc.members()
  ddc.members.mockResolvedValue({ ...base, reviewStaff: [{ user: 'demo|review', name: '转任审核同事', roles: ['applicationReviewer', 'checkin', 'hardwareManager'], version: 3, registrationId: 'reg-review', registrationStatus: 'cancelled' }] })
  ddc.removeStaff.mockResolvedValue({ removed: true })
  show(<Members />); await tab('组织方')
  const row = (await screen.findByText('转任审核同事')).closest('tr')
  expect(within(row).getByRole('link', { name: '查看报名' })).toHaveAttribute('href', '/admin/applications/reg-review')
  await userEvent.click(within(row).getByRole('button', { name: '删除', exact: true }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByRole('textbox', { name: '通知内容' }), '工作分工已调整，请联系组织方。')
  await userEvent.click(within(dialog).getByRole('button', { name: '删除', exact: true }))
  await waitFor(() => expect(ddc.removeStaff).toHaveBeenCalledWith('demo|review', 3, { publicMessage: '工作分工已调整，请联系组织方。' }))
  expect(ddc.saveStaffPermissions).not.toHaveBeenCalled()
  expect(await screen.findByRole('link', { name: '查看原报名', exact: true })).toHaveAttribute('href', '/admin/applications/reg-review')
})

it('offers one invitation entry from organisers and judges without a duplicate judge button', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  show(<Members />); await tab('组织方')
  expect(screen.getAllByRole('button', { name: '发出邀请', exact: true })).toHaveLength(1)
  await tab('评委')
  expect(screen.queryByRole('button', { name: '邀请评委', exact: true })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '发出邀请', exact: true }))
  expect(within(screen.getByRole('dialog')).getByRole('tab', { name: '评委' })).toBeVisible()
})

it('filters transferred registrations so revoked workers remain easy to find', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  show(<Members />); await tab('选手')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '报名类型' }), 'active')
  await waitFor(() => expect(ddc.players).toHaveBeenLastCalledWith({ q: '', page: 1, limit: 20, transfer: 'active' }))
})

it('distinguishes an empty transfer filter from an event without registrations', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  ddc.players.mockResolvedValue({ players: [], pagination: { page: 1, total: 0, limit: 20 } })
  show(<Members />); await tab('选手')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '报名类型' }), 'active')
  expect(await screen.findByText('没有符合条件的报名。')).toBeVisible()
  expect(screen.queryByText('还没有选手报名。')).toBeNull()
})

it('keeps accepted and expired invitations in the list with accepting account details', async () => {
  access = { admin: true, owner: true, permissions: {} }; membersData()
  ddc.staffInvitations.mockResolvedValue({ invitations: [
    { _id: 'accepted', kind: 'staff', recipientLabel: '审核邀请', roles: ['applicationReviewer'], status: 'accepted', acceptedBy: 'review-user', acceptedName: '实际审核人', acceptedAt: '2030-11-02T08:00:00Z', createdAt: '2030-11-01T08:00:00Z' },
    { _id: 'expired', kind: 'staff', recipientLabel: '过期邀请', roles: ['checkin'], status: 'expired', createdAt: '2030-10-01T08:00:00Z' },
  ] })
  show(<Members />); await tab('邀请')
  const row = (await screen.findByText('审核邀请')).closest('tr')
  expect(within(row).getByText('已接受')).toBeVisible()
  expect(within(row).getByText('实际审核人')).toBeVisible()
  expect(within(row).queryByRole('button', { name: '撤销' })).toBeNull()
  expect(screen.getByText('过期邀请')).toBeVisible()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '邀请状态' }), 'accepted')
  expect(screen.queryByText('过期邀请')).toBeNull()
  expect(screen.queryByText('judge@example.invalid')).toBeNull()
})

it('orders the members page and invites staff, judges and organisers by recipient label', async () => {
  access = { admin: true, owner: true, staff: false, permissions: {} }
  membersData()
  ddc.inviteStaff.mockResolvedValue({ id: 'i2', token: 'a'.repeat(64), recipientLabel: '张同学 / 硬件借还', roles: ['hardwareOperator'] })
  judging.invite.mockResolvedValue({ id: 'j2', token: 'b'.repeat(64), recipientLabel: '李老师 / C 组评委', group: 'C' })
  show(<Members />)
  await tab('选手')
  expect(await screen.findByText('选手甲')).toBeVisible()
  // The tab names the section; no repeated 选手 heading, but the region is still labelled.
  expect(screen.queryByRole('heading', { name: '选手' })).toBeNull(); expect(screen.getByRole('region', { name: '选手' })).toBeVisible()
  await tab('邀请')
  expect(screen.getByText('old@example.invalid')).toBeVisible(); expect(screen.getByText('judge@example.invalid')).toBeVisible()
  await tab('工作人员'); expect(screen.getByText('硬件借还员')).toBeVisible(); await tab('邀请')
  await tab('邀请')
  await userEvent.click(screen.getByRole('button', { name: '发出邀请' }))
  let dialog = screen.getByRole('dialog', { name: '发出邀请' })
  expect(within(dialog).getAllByRole('tab').map(t => t.textContent)).toEqual(['工作人员', '评委', '组织者'])
  await userEvent.type(within(dialog).getByLabelText('姓名或备注'), '张同学 / 硬件借还')
  await userEvent.click(within(dialog).getByRole('checkbox', { name: '硬件借还' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '创建邀请' }))
  await waitFor(() => expect(ddc.inviteStaff).toHaveBeenCalledWith('张同学 / 硬件借还', ['hardwareOperator']))
  expect(await within(dialog).findByText(/staff-invite\?token=a{64}/)).toBeVisible()
  // Copying says whether it worked: the link is shown only this once.
  const writeText = vi.fn().mockResolvedValue()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await userEvent.click(within(dialog).getByRole('button', { name: '复制链接' }))
  expect(await within(dialog).findByText('已复制')).toBeVisible()
  expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/staff-invite\?token=a{64}$/))
  writeText.mockRejectedValue(new Error('denied'))
  await userEvent.click(within(dialog).getByRole('button', { name: '复制链接' }))
  expect(await within(dialog).findByText('复制失败，请手动选中链接复制')).toBeVisible()
  await userEvent.click(within(dialog).getByRole('button', { name: '关闭' }))
  await tab('邀请')
  await userEvent.click(screen.getByRole('button', { name: '发出邀请' }))
  dialog = screen.getByRole('dialog', { name: '发出邀请' })
  await userEvent.click(within(dialog).getByRole('tab', { name: '评委' }))
  await userEvent.type(within(dialog).getByLabelText('姓名或备注'), '李老师 / C 组评委')
  await userEvent.click(within(dialog).getByRole('radio', { name: 'C 组' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '创建邀请' }))
  await waitFor(() => expect(judging.invite).toHaveBeenCalledWith('李老师 / C 组评委', 'C'))
  expect(await within(dialog).findByText(/judge-invite\?token=b{64}/)).toBeVisible()
})

it('leaves out deletion organisers cannot do, and lets the owner delete with read versions', async () => {
  access = { admin: true, owner: false, staff: false, permissions: {} }
  membersData()
  const view = show(<Members />)
  expect(await screen.findByText('选手甲')).toBeVisible()
  await tab('评委')
  const enabled = () => screen.getAllByRole('button', { name: '删除' }).filter(b => !b.disabled)
  expect(enabled().map(b => b.closest('tr').textContent)).toEqual([expect.stringContaining('A 组评委 1')])
  await tab('组织方')
  expect(within(screen.getByText('王组织').closest('tr')).queryByRole('button', { name: '删除' })).toBeNull()
  await tab('选手')
  expect(within(screen.getByText('选手甲').closest('tr')).queryByRole('button', { name: '删除' })).toBeNull()
  await tab('邀请')
  await userEvent.click(screen.getByRole('button', { name: '发出邀请' }))
  expect(within(screen.getByRole('dialog', { name: '发出邀请' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['工作人员', '评委'])
  view.unmount()
  access = { ...access, owner: true }
  ddc.deletePlayer.mockResolvedValue({ deleted: true }); ddc.saveOrganisers.mockResolvedValue({}); ddc.removeStaff.mockResolvedValue({}); judging.removeRole.mockResolvedValue({})
  show(<Members />)
  expect(await screen.findByText('选手甲')).toBeVisible()
  await tab('工作人员'); expect(await screen.findByText('硬件借还员')).toBeVisible(); await tab('选手')
  expect(screen.getAllByRole('button', { name: '删除' }).filter(b => !b.disabled)).toHaveLength(1)
  const row = name => screen.getByText(name).closest('tr')
  await userEvent.click(within(row('选手甲')).getByRole('button', { name: '删除' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }))
  await waitFor(() => expect(ddc.deletePlayer).toHaveBeenCalledWith('r1', 3))
  await tab('组织方')
  await userEvent.click(within(row('王组织')).getByRole('button', { name: '删除' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }))
  await waitFor(() => expect(ddc.saveOrganisers).toHaveBeenCalledWith([], 4))
  await tab('评委')
  await userEvent.click(within(row('A 组评委 1')).getByRole('button', { name: '删除' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }))
  await waitFor(() => expect(judging.removeRole).toHaveBeenCalledWith('demo|judge-1'))
  await tab('工作人员')
  await userEvent.click(within(row('硬件借还员')).getByRole('button', { name: '删除' }))
  await userEvent.type(within(screen.getByRole('dialog')).getByRole('textbox', { name: '通知内容' }), '现场分工调整，请联系服务台。')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }))
  await waitFor(() => expect(ddc.removeStaff).toHaveBeenCalledWith('demo|staff-lending', 2, { publicMessage: '现场分工调整，请联系服务台。' }))
})

it('adds organisers and judges from account search and regroups judges in a dialog', async () => {
  access = { admin: true, owner: true, staff: false, permissions: {} }
  membersData()
  ddc.findStaffAccounts.mockResolvedValue({ items: [{ user: 'demo|new', name: '新 账号', email: 'n@example.invalid', roles: [], version: 0 }] })
  ddc.saveOrganisers.mockResolvedValue({}); judging.assignRole.mockResolvedValue({})
  show(<Members />)
  expect(await screen.findByText('选手甲')).toBeVisible()
  const searchIn = async label => {
    const box = screen.getByRole('searchbox', { name: label })
    // Every tab's search sits in the members toolbar, right of the tabs, like 搜索选手.
    expect(box.closest('.toolbar')).toContainElement(screen.getByRole('tablist', { name: '成员分类' }))
    expect(box).toHaveAttribute('placeholder', '平台 User ID 或姓名')
    await userEvent.type(box, 'new{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: '选择 新账号' }))
  }
  await tab('组织方')
  await searchIn('查找组织者账号')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '设为组织者' }))
  await waitFor(() => expect(ddc.saveOrganisers).toHaveBeenCalledWith(['demo|org', 'demo|new'], 4))
  await tab('评委')
  await searchIn('查找评委账号')
  let dialog = screen.getByRole('dialog', { name: '设为评委 · 新账号' })
  expect(within(dialog).queryByRole('combobox')).toBeNull()
  await userEvent.click(within(dialog).getByRole('radio', { name: 'C 组' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '设为评委' }))
  await waitFor(() => expect(judging.assignRole).toHaveBeenCalledWith('demo|new', 'C'))
  await userEvent.click(within(screen.getByText('A 组评委 1').closest('tr')).getByRole('button', { name: '调整组别' }))
  dialog = screen.getByRole('dialog', { name: '调整组别 · A 组评委 1' })
  expect(within(dialog).getByRole('button', { name: '保存' })).toBeDisabled()
  await userEvent.click(within(dialog).getByRole('radio', { name: 'B 组' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '保存' }))
  await waitFor(() => expect(judging.assignRole).toHaveBeenLastCalledWith('demo|judge-1', 'B'))
})

it('hides organiser adding from organisers who are not the owner', async () => {
  access = { admin: true, owner: false, staff: false, permissions: {} }
  membersData()
  show(<Members />)
  expect(await screen.findByText('选手甲')).toBeVisible()
  expect(screen.queryByRole('searchbox', { name: '查找组织者账号' })).toBeNull()
  await tab('评委')
  expect(screen.getByRole('searchbox', { name: '查找评委账号' })).toBeVisible()
  expect(screen.getAllByRole('button', { name: '调整组别' }).map(b => b.disabled)).toEqual([false, true])
})


it('invites a prelim judge through the shared invitation entry and retains invitation history', async () => {
  access = { admin: true, owner: false, staff: false, permissions: {} }
  membersData()
  judging.invite.mockResolvedValue({ id: 'j9', token: 'c'.repeat(64), recipientLabel: '王老师', group: 'B' })
  show(<Members />)
  await tab('评委')
  await userEvent.click(screen.getByRole('button', { name: '发出邀请' }))
  const dialog = within(screen.getByRole('dialog', { name: '发出邀请' }))
  await userEvent.click(dialog.getByRole('tab', { name: '评委', exact: true }))
  await userEvent.type(dialog.getByLabelText('姓名或备注'), '王老师')
  await userEvent.click(dialog.getByRole('radio', { name: 'B 组' }))
  await userEvent.click(dialog.getByRole('button', { name: '创建邀请' }))
  await waitFor(() => expect(judging.invite).toHaveBeenCalledWith('王老师', 'B'))
  expect(await dialog.findByText(/judge-invite\?token=c{64}/)).toBeVisible()
  // The 邀请 list reloads with the new link.
  await waitFor(() => expect(judging.invitations.mock.calls.length).toBeGreaterThan(1))
})

it('explains disabled member actions for permissions, tasks', async () => {
  access = { admin: true, owner: false, permissions: {} }; membersData(); show(<Members />)
  await screen.findByText('选手甲')
  const buttons = name => within(screen.getByText(name).closest('tr'))
  // Owner-only deletion is left out for other admins, with no greyed 删除 or note on the page.
  expect(buttons('选手甲').queryByRole('button', { name: '删除' })).toBeNull()
  expect(screen.queryByText(/仅活动所有者/)).toBeNull()
  // The category tabs sit in the members card's toolbar, like the other admin pages.
  expect(screen.getByRole('tablist', { name: '成员分类' }).closest('.toolbar').parentElement).toHaveClass('card', 'card--flush')
  await tab('组织方')
  expect(buttons('王组织').queryByRole('button', { name: '删除' })).toBeNull()
  expect(screen.queryByText(/仅活动所有者/)).toBeNull()
  await tab('评委')
  expect(buttons('demo|judge-2').getByRole('button', { name: '调整组别' })).toHaveAccessibleDescription('已有初赛评审任务')
  // No reason is printed under a greyed button; each stays the button's description and tooltip.
  for (const [row, text] of [['demo|judge-2', '已有初赛评审任务']]) for (const el of buttons(row).getAllByText(text)) expect(el).toHaveClass('sr-only')
  expect([...document.querySelectorAll('.disabled-action > span')].every(el => el.classList.contains('sr-only'))).toBe(true)
})

it('opens player information and preserves search across details and categories', async () => {
 access = {admin:true,owner:true};membersData()
 ddc.applicationDetail.mockResolvedValue({user:'demo|player',status:'confirmed',details:{name:'选手甲',phone:'13800000000',experience:'机器人开发'}})
 show(<Members />);await screen.findByText('选手甲')
 await tab('选手')
 // The search sits in the members toolbar beside the tabs; Enter applies it at once.
 expect(screen.getByRole('searchbox',{name:'搜索选手'}).closest('.toolbar')).toContainElement(screen.getByRole('tablist',{name:'成员分类'}))
 expect(screen.getByRole('searchbox',{name:'搜索选手'})).toHaveAttribute('placeholder','姓名或账号 ID')
 expect(screen.queryByRole('heading',{name:'选手'})).toBeNull()
 await userEvent.type(screen.getByRole('searchbox',{name:'搜索选手'}),'选手甲{Enter}')
 await userEvent.click(screen.getByRole('button',{name:'选手甲',exact:true}))
 const dialog=within(screen.getByRole('dialog'))
 expect(await dialog.findByText('13800000000')).toBeVisible();expect(dialog.getByText('机器人开发')).toBeVisible()
 expect(dialog.getByRole('button',{name:'复制 User ID'})).toBeEnabled()
 await userEvent.click(dialog.getByRole('button',{name:'取消'}))
 await tab('组织方');await tab('选手')
 expect(screen.getByRole('searchbox',{name:'搜索选手'})).toHaveValue('选手甲')
 expect(ddc.players).toHaveBeenLastCalledWith({q:'选手甲',page:1,limit:20})
})
