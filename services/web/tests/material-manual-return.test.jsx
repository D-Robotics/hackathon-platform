import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import Materials from '../src/pages/admin/Materials'

// 借还员 only: the lending desk, no stock management.
vi.mock('../src/session', () => ({ useSession: () => ({ access: { admin: false, staff: true, permissions: { material: true, materialManage: false } } }) }))

let calls, failCode
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const page = items => ({ items, pagination: { total: items.length, page: 1, hasMore: false } })
const at = new Date(Date.now() - 3600 * 1000).toISOString()
const assets = () => [
  { id: 'l1', code: 'B1-0001', modelId: 'm1', state: 'loaned', holder: 'a', version: 2, loanedAt: at, note: '' },
  { id: 'l2', code: 'CAM-0001', modelId: 'm2', state: 'loaned', holder: 'b', version: 5, loanedAt: at, note: '' },
  { id: 'r1', code: 'B1-0003', modelId: 'm1', state: 'reserved', holder: 'a', version: 1, reservedAt: at, note: '' },
]
beforeEach(() => {
  calls = []
  failCode = null
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    const url = new URL(path, 'http://localhost')
    const body = options.body ? JSON.parse(options.body) : null
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), body })
    const end = url.pathname.split('/').pop()
    if (end === 'people') return response(page([{ id: 'a', name: '示例选手3', status: 'confirmed', teamName: '桌面整理臂' }, { id: 'b', name: '李同队', status: 'confirmed', teamName: '桌面整理臂' }]))
    if (end === 'models') return response(page([{ id: 'm1', name: 'Robotics', stock: {} }, { id: 'm2', name: 'USB摄像头', stock: {} }]))
    if (end === 'assets') return response(page(assets()))
    if (end === 'return') {
      if (failCode && body.assetId === failCode) return response({ error: '设备已被其他操作处理', code: 'CONFLICT' }, 409)
      return response({ assetId: body.assetId, status: 'available' })
    }
    return response(page([]))
  }))
})
afterEach(() => vi.unstubAllGlobals())
const show = path => render(<MemoryRouter initialEntries={[path]}><ToastProvider><Materials /></ToastProvider></MemoryRouter>)

it('searches the lending desk by name with teammates included', async () => {
  show('/admin/materials')
  await userEvent.type(await screen.findByPlaceholderText('搜索姓名、队名或设备编号'), '示例选手3')
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/assets') && c.query.q === '示例选手3' && c.query.team === '1')).toBe(true))
})

it('ticks every loaned device on the page and registers them without any code', async () => {
  show('/admin/materials?tab=lending&q=桌面')
  await screen.findByText('B1-0001')
  // Reserved rows cannot be ticked.
  expect(within(screen.getByText('B1-0003').closest('tr')).queryByRole('checkbox')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '全选待归还（2）' }))
  await userEvent.click(screen.getByRole('button', { name: '登记归还（2 件）' }))
  const dialog = await screen.findByRole('dialog', { name: '登记归还 · 2 件' })
  const confirm = within(dialog).getByRole('button', { name: '确认归还 2 件' })
  expect(confirm).toBeDisabled()
  // A damaged device needs a note.
  await userEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'CAM-0001 归还结果' })).getByRole('radio', { name: '损坏（送修）' }))
  await userEvent.click(within(dialog).getByRole('checkbox', { name: '已当面完成以上设备和附件的归还验收' }))
  expect(confirm).toBeDisabled()
  await userEvent.type(within(dialog).getByRole('textbox', { name: 'CAM-0001 归还说明' }), '外壳裂开')
  await userEvent.click(confirm)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '登记归还 · 2 件' })).toBeNull())
  const returns = calls.filter(c => c.path.endsWith('/return')).map(c => c.body)
  expect(returns).toEqual([
    { assetId: 'l1', version: 2, condition: 'normal', note: '', accessoriesChecked: true },
    { assetId: 'l2', version: 5, condition: 'damaged', note: '外壳裂开', accessoriesChecked: true },
  ])
  expect(returns.some(b => 'participantCode' in b)).toBe(false)
})

it('keeps a failed device on screen while the rest are returned', async () => {
  failCode = 'l2'
  show('/admin/materials?tab=lending&q=桌面')
  await screen.findByText('B1-0001')
  await userEvent.click(within(screen.getByText('B1-0001').closest('tr')).getByRole('checkbox'))
  await userEvent.click(within(screen.getByText('CAM-0001').closest('tr')).getByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: '登记归还（2 件）' }))
  const dialog = await screen.findByRole('dialog', { name: '登记归还 · 2 件' })
  await userEvent.click(within(dialog).getByRole('checkbox', { name: '已当面完成以上设备和附件的归还验收' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '确认归还 2 件' }))
  expect(await within(dialog).findByText('1 件未登记成功')).toBeVisible()
  expect(within(dialog).getByText('已归还')).toBeVisible()
  expect(within(dialog).getByRole('button', { name: '重试剩余 1 件' })).toBeEnabled()
})
