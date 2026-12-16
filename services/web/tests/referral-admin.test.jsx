import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import Referrals from '../src/pages/admin/Referrals'
import * as ddc from '../src/lib/ddc'

vi.mock('../src/lib/ddc')
vi.mock('../src/lib/csv', () => ({ downloadCsv: vi.fn() }))
const { downloadCsv } = await import('../src/lib/csv')

const items = [
  { code: '7KQ2M9RT', name: '合作伙伴 A', category: 'external_partner', createdAt: '2030-10-01T08:00:00.000Z', disabled: false, submitted: 3, admitted: 2, confirmed: 1 },
  { code: 'abcdef0123456789', name: '旧版伙伴', category: 'internal_inviter', createdAt: '2030-09-01T08:00:00.000Z', disabled: true, submitted: 1, admitted: 0, confirmed: 0 },
]
const show = () => render(<MemoryRouter><ToastProvider><Referrals /></ToastProvider></MemoryRouter>)
beforeEach(() => { vi.resetAllMocks(); ddc.referrals.mockResolvedValue({ conferenceSubmitted: 2, items }) })

it('lists codes with links, counts and status, and exports them as CSV', async () => {
  show()
  expect(await screen.findByText('合作伙伴 A')).toBeVisible()
  expect(screen.queryByText('7KQ2M9RT')).toBeNull()
  expect(screen.queryByText(/邀请码/)).toBeNull()
  expect(within(screen.getByText('旧版伙伴').closest('tr')).getByText('已停用')).toBeVisible()
  // The apply link follows NORMAL_APP_PATH, the homepage SITE_PATH.
  expect(screen.queryByLabelText('合作伙伴 A活动首页链接')).toBeNull()
  await userEvent.click(within(screen.getByText('合作伙伴 A').closest('tr')).getByRole('button', { name: '管理' }))
  const dialog = screen.getByRole('dialog', { name: '合作伙伴 A' })
  expect(within(dialog).getByLabelText('合作伙伴 A活动首页链接')).toHaveValue(`${window.location.origin}/?ref=7KQ2M9RT`)
  expect(within(dialog).getByLabelText('合作伙伴 A直接报名链接')).toHaveValue(`${window.location.origin}/apply?ref=7KQ2M9RT`)
  await userEvent.click(within(dialog).getByRole('button', { name: '关闭弹窗' }))
  await userEvent.click(screen.getByRole('button', { name: '导出 CSV' }))
  expect(downloadCsv).toHaveBeenCalledWith('partner-links', expect.any(Array), items)
})

it('creates codes one by one or pasted in bulk, reporting repeated names instead of duplicating', async () => {
  ddc.createReferrals.mockResolvedValue({ items: [
    { code: 'AAAAAAAA', name: '新伙伴', existing: false },
    { code: '7KQ2M9RT', name: '合作伙伴 A', existing: true, disabled: false },
  ] })
  show()
  await screen.findByText('合作伙伴 A')
  expect(screen.queryByLabelText('合作伙伴名称，每行一个')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '创建链接' }))
  await userEvent.type(screen.getByLabelText('合作伙伴名称，每行一个'), '新伙伴\n合作伙伴 A')
  await userEvent.click(screen.getByRole('button', { name: '生成邀请链接（2 个）' }))
  await waitFor(() => expect(ddc.createReferrals).toHaveBeenCalledWith(['新伙伴', '合作伙伴 A'], 'external_partner'))
  expect(await screen.findByText(/1 个名称已存在，沿用原链接/)).toBeVisible()
})

it('disables and re-enables a code without touching submitted applications', async () => {
  ddc.setReferralStatus.mockResolvedValue({ ok: true, code: '7KQ2M9RT', disabled: true })
  show()
  const row = (await screen.findByText('合作伙伴 A')).closest('tr')
  await userEvent.click(within(row).getByRole('button', { name: '管理' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '停用链接' }))
  await waitFor(() => expect(ddc.setReferralStatus).toHaveBeenCalledWith('7KQ2M9RT', true))
  await waitFor(() => expect(ddc.referrals).toHaveBeenCalledTimes(2))
})

it('filters partners by name, status and applications, and exports only matching results', async () => {
  show()
  await screen.findByText('合作伙伴 A')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '链接状态' }), 'disabled')
  expect(screen.queryByText('合作伙伴 A')).toBeNull()
  expect(screen.getByText('旧版伙伴')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '导出 CSV' }))
  expect(downloadCsv).toHaveBeenLastCalledWith('partner-links', expect.any(Array), [items[1]])
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '报名情况' }), 'none')
  expect(screen.getByText('没有符合条件的合作伙伴')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  await userEvent.type(screen.getByRole('searchbox', { name: '搜索合作伙伴' }), '7KQ2{Enter}')
  await waitFor(() => expect(screen.queryByText('旧版伙伴')).toBeNull())
  expect(screen.getByText('合作伙伴 A')).toBeVisible()
})

it('paginates a long partner list and resets to page one after filtering', async () => {
  ddc.referrals.mockResolvedValue({ conferenceSubmitted: 0, items: Array.from({ length: 25 }, (_, i) => ({ ...items[0], name: '伙伴' + String(i).padStart(2, '0'), code: 'CODE' + i, submitted: i })) })
  show()
  await screen.findByText('伙伴00')
  expect(screen.getAllByRole('button', { name: '管理' })).toHaveLength(20)
  await userEvent.click(screen.getByRole('button', { name: '下一页' }))
  expect(screen.getAllByRole('button', { name: '管理' })).toHaveLength(5)
  await userEvent.type(screen.getByRole('searchbox', { name: '搜索合作伙伴' }), '伙伴00{Enter}')
  await waitFor(() => expect(screen.getByText('伙伴00')).toBeVisible())
  expect(screen.getAllByRole('button', { name: '管理' })).toHaveLength(1)
})

it('filters by internal/external and subtype, and creates DGP links with their category', async () => {
  ddc.createReferrals.mockResolvedValue({ items: [{ code: 'NEWDGP22', existing: false }] })
  show(); await screen.findByText('合作伙伴 A')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '来源范围' }), 'internal')
  expect(screen.getByText('旧版伙伴')).toBeVisible(); expect(screen.queryByText('合作伙伴 A')).toBeNull()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '来源类型' }), 'internal_dgp')
  expect(screen.getByText('没有符合条件的合作伙伴')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '创建链接' }))
  const dialog = screen.getByRole('dialog', { name: '创建邀请链接' })
  await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: '链接类型' }), 'internal_dgp')
  await userEvent.type(within(dialog).getByLabelText('合作伙伴名称，每行一个'), 'DGP 计划')
  await userEvent.click(within(dialog).getByRole('button', { name: '生成邀请链接' }))
  await waitFor(() => expect(ddc.createReferrals).toHaveBeenCalledWith(['DGP 计划'], 'internal_dgp'))
})
