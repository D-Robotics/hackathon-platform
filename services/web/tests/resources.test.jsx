import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import Resources from '../src/pages/Resources'
import ResourcesAdmin from '../src/pages/admin/ResourcesAdmin'
import * as api from '../src/lib/resources'
import { downloadCsv } from '../src/lib/csv'
import { resources as exportClaims } from '../src/lib/exports'

vi.mock('../src/lib/resources')
vi.mock('../src/lib/csv', async original => ({ ...(await original()), downloadCsv: vi.fn() }))
vi.mock('../src/session', () => ({ useSession: () => ({ access: {} }) }))
const first = { _id: 'a', title: '代金券', provider: '华秋', category: 'PCB', badges: ['制板'], redeemUrl: 'https://example.org/redeem', enabled: true, sharedCode: 'PCB2030', uniqueUsers: 1, totalOpens: 2 }
const second = { ...first, _id: 'b', title: '算力包', category: '算力', locked: true, sharedCode: 'hidden-code', redeemUrl: 'https://locked.example.org' }
const info = { phone: '13000000001', email: 'participant@example.org' }
const claim = { resourceId: 'a', resourceTitle: '代金券', provider: '华秋', user: 'p1', name: '申同学', ...info, teamName: '一队', firstOpenedAt: '2030-11-27T01:00:00Z', lastOpenedAt: '2030-11-27T02:00:00Z', openCount: 2 }
const show = page => render(<MemoryRouter><ToastProvider>{page}</ToastProvider></MemoryRouter>)
beforeEach(() => {
  vi.resetAllMocks()
  api.listResources.mockResolvedValue({ resources: [first, second], verifyInfo: info })
  api.listAdminResources.mockResolvedValue({ resources: [first] })
  api.listResourceClaims.mockResolvedValue({ claims: [claim], total: 1, page: 1, limit: 20 })
})

it('copies the participant’s verification details, opens the external link and records the visit', async () => {
  const user = userEvent.setup()
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  api.openResource.mockResolvedValue({ opened: true, claim, redeemUrl: first.redeemUrl })
  show(<Resources />)
  for (const [label, value] of [['手机号', info.phone], ['邮箱', info.email]]) {
    await user.click(await screen.findByRole('button', { name: '复制' + label }))
    expect(clipboard).toHaveBeenLastCalledWith(value)
    expect(await screen.findByText('已复制' + label)).toBeVisible()
  }
  const link = screen.getByRole('link', { name: /前往领取/ })
  expect(link).toHaveAttribute('href', first.redeemUrl)
  expect(link).toHaveAttribute('target', '_blank')
  expect(link.relList.contains('noopener')).toBe(true)
  await user.click(link)
  expect(api.openResource).toHaveBeenCalledWith('a')
  expect(await screen.findByText('已前往领取')).toBeVisible()
})

it('filters categories and suppresses both the locked link and the code', async () => {
  const user = userEvent.setup()
  show(<Resources />)
  await user.click(await screen.findByRole('button', { name: '算力' }))
  expect(screen.queryByText('代金券')).toBeNull()
  expect(screen.getByText('签到后可领')).toBeVisible()
  const button = screen.getByRole('button', { name: '现场签到后解锁领取' })
  expect(button).toBeDisabled()
  await user.click(button)
  expect(api.openResource).not.toHaveBeenCalled()
  expect(document.querySelector('a[href*="locked.example.org"]')).toBeNull()
  expect(screen.queryByText('hidden-code')).toBeNull()
  await user.click(screen.getByRole('button', { name: '全部' }))
  expect(screen.getByText('代金券')).toBeVisible()
})

it('creates a card and changes its URL and publishing state', async () => {
  const user = userEvent.setup()
  show(<ResourcesAdmin />)
  await user.click(await screen.findByRole('button', { name: '新建资源' }))
  let dialog = within(screen.getByRole('dialog'))
  for (const [label, value] of [['合作方', '测试方'], ['资源名称', '测试券'], ['领取链接', first.redeemUrl]]) {
    await user.type(dialog.getByLabelText(label, { exact: true }), value)
  }
  await user.click(dialog.getByRole('button', { name: '保存' }))
  await waitFor(() => expect(api.createResource).toHaveBeenCalledWith(expect.objectContaining({ provider: '测试方', title: '测试券', redeemUrl: first.redeemUrl })))
  await user.click(screen.getByRole('button', { name: '编辑' }))
  dialog = within(screen.getByRole('dialog'))
  const url = dialog.getByLabelText('领取链接', { exact: true })
  await user.clear(url)
  await user.type(url, 'https://example.org/updated')
  await user.click(dialog.getByRole('button', { name: '保存' }))
  await waitFor(() => expect(api.updateResource).toHaveBeenCalledWith('a', expect.objectContaining({ redeemUrl: 'https://example.org/updated' })))
  api.listAdminResources.mockResolvedValue({ resources: [{ ...first, enabled: false }] })
  await user.click(screen.getByRole('button', { name: '下架' }))
  expect(api.updateResource).toHaveBeenCalledWith('a', { enabled: false })
  await user.click(await screen.findByRole('button', { name: '上架', exact: true }))
  expect(api.updateResource).toHaveBeenCalledWith('a', { enabled: true })
})

it('shows claim details and exports one resource or all resources', async () => {
  const user = userEvent.setup()
  show(<ResourcesAdmin />)
  await user.click(await screen.findByRole('button', { name: '导出领取记录 CSV' }))
  expect(api.listResourceClaims).toHaveBeenCalledWith({ resourceId: undefined, page: 1, limit: 100 })
  await user.click(screen.getByRole('button', { name: '领取明细' }))
  const dialog = within(screen.getByRole('dialog'))
  for (const value of [claim.name, claim.phone, claim.email, claim.teamName]) expect(await dialog.findByText(value)).toBeVisible()
  await user.click(dialog.getByRole('button', { name: /导出.*CSV/ }))
  expect(api.listResourceClaims).toHaveBeenCalledWith({ resourceId: 'a', page: 1, limit: 100 })
  expect(downloadCsv).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: '删除' })).toBeNull()
})

it('exports every claims page and maps the requested CSV columns', async () => {
  const later = { ...claim, user: 'p2', name: '李同学' }
  api.listResourceClaims.mockResolvedValueOnce({ claims: [claim], total: 2 }).mockResolvedValueOnce({ claims: [later], total: 2 })
  expect(await exportClaims('a')).toBe(2)
  expect(api.listResourceClaims).toHaveBeenLastCalledWith({ resourceId: 'a', page: 2, limit: 100 })
  const [name, columns, rows] = downloadCsv.mock.calls[0]
  expect(name).toBe('ddc-resources-claims')
  expect(columns.map(([title]) => title)).toEqual(['资源名称', '合作方', '姓名', '手机号', '邮箱', '团队', '首次领取时间', '最近访问时间', '访问次数'])
  expect(rows).toEqual([claim, later])
  expect(columns.slice(0, 6).map(([, get]) => get(later))).toEqual(['代金券', '华秋', '李同学', info.phone, info.email, '一队'])
})

it('sends an authenticated JSON open request once per click', async () => {
  const { setSession, clearSession } = await import('../src/lib/token')
  const { openResource } = await vi.importActual('../src/lib/resources')
  setSession({ token: 'test-resource', expiresAt: new Date(Date.now() + 60000).toISOString(), provider: 'community' })
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ opened: true, claim })))
  vi.stubGlobal('fetch', fetch)
  try {
    expect(await openResource('card')).toEqual({ opened: true, claim })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toMatch(/\/api\/ddc\/events\/[^/]+\/resources\/card\/open$/)
    expect(options).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer test-resource', 'Content-Type': 'application/json' }, body: '{}' })
  } finally {
    clearSession()
    vi.unstubAllGlobals()
  }
})
