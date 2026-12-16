import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import Materials from '../src/pages/admin/Materials'

vi.mock('../src/session', () => ({ useSession: () => ({ access: { admin: true, staff: false, permissions: { material: true, materialManage: true } } }) }))

let calls
const response = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const page = items => ({ items, pagination: { total: items.length, page: 1, hasMore: false } })
const old = new Date(Date.now() - 30 * 3600 * 1000).toISOString()
beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    const url = new URL(path, 'http://localhost')
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), body: options.body ? JSON.parse(options.body) : null })
    const end = url.pathname.split('/').pop()
    if (end === 'people') return response(page([{ id: 'a', name: '示例选手3', status: 'confirmed', teamName: '桌面整理臂' }, { id: 'late', name: '未确认', status: 'accepted', teamName: '' }]))
    if (end === 'models') return response(page([{ id: 'm1', name: 'Robotics', available: 1, stock: {} }, { id: 'm2', name: 'USB摄像头', available: 3, stock: {} }]))
    if (end === 'applications') return response(page([{ id: 'app1', user: 'a', name: '示例选手3', teamName: '桌面整理臂', purpose: '机械臂', status: 'pending', createdAt: old, items: [{ id: 'r1', modelId: 'm1', quantity: 3, status: 'pending' }, { id: 'r2', modelId: 'm2', quantity: 2, status: 'pending' }] }, { id: 'app2', user: 'a', name: '李归还', teamName: '桌面整理臂', purpose: '演示', status: 'mixedOutcome', statusLabel: '已结束 · 含损坏和丢失', damagedQuantity: 1, lostQuantity: 2, createdAt: old, items: [{ id: 'r3', modelId: 'm1', quantity: 3, status: 'returned', exceedsQuota: true }] }]))
    if (end === 'assets') return response(page([{ id: 'x1', code: 'B1-0001', modelId: 'm1', state: 'reserved', holder: 'a', version: 1, reservedAt: old, loanedAt: null, note: '' }, { id: 'x2', code: 'B1-0002', modelId: 'm1', state: 'available', holder: null, version: 4, qr: 'DDC:A:x2', note: '' }]))
    if (end === 'scan') {
      const { code } = JSON.parse(options.body)
      if (code === 'B1-0002') return response({ type: 'asset', id: 'x2', code, modelId: 'm1', state: 'available', version: 4 })
      if (code === 'PERSON') return response({ type: 'participant', user: 'a', eligible: true, name: '示例选手3' })
    }
    if (end === 'approve') return response({ status: 'approved' })
    if (end === 'addAssets') return response({ count: 2, assetIds: ['new1', 'new2'] })
    return response(page([]))
  }))
})
afterEach(() => vi.unstubAllGlobals())
const show = path => render(<MemoryRouter initialEntries={[path]}><ToastProvider><Materials /></ToastProvider></MemoryRouter>)

it('defaults all pending devices to 暂留, lets organisers approve a subset with segmented buttons and stepper without requiring a reason', async () => {
  show('/admin/materials')
  await userEvent.click(await screen.findByRole('button', { name: '查看 示例选手3 的申请' }))
  const dialog = await screen.findByRole('complementary', { name: '设备申请 · 示例选手3' })
  const x5Group = within(dialog).getByRole('group', { name: 'Robotics 处理方式' })
  const camGroup = within(dialog).getByRole('group', { name: 'USB摄像头 处理方式' })
  expect(within(x5Group).getByRole('button', { name: '暂留' })).toHaveAttribute('aria-pressed', 'true')
  expect(within(camGroup).getByRole('button', { name: '暂留' })).toHaveAttribute('aria-pressed', 'true')
  expect(within(dialog).getByRole('button', { name: '请先选择本轮要处理的设备' })).toBeDisabled()
  await userEvent.click(within(x5Group).getByRole('button', { name: '批准' }))
  expect(within(dialog).getByRole('spinbutton', { name: 'Robotics 批准数量' })).toHaveValue(1)
  await userEvent.click(within(dialog).getByRole('button', { name: '批准已选（1 项）' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/approve'))?.body).toEqual({ batchId: 'app1', items: [{ requestId: 'r1', quantity: 1 }, { requestId: 'r2', quantity: 0 }], reason: '' }))
})

it('searches applications and narrows all of them by outcome, in one row of tabs', async () => {
  show('/admin/materials?status=all')
  await screen.findByText('机械臂')
  expect(screen.queryByRole('combobox', { name: '申请状态' })).toBeNull()
  expect(within(screen.getByRole('tablist', { name: '申请筛选' })).getAllByRole('tab').map(t => t.textContent.replace(/\d+$/, ''))).toEqual(['全部', '待审批', '进行中', '已结束', '未批准或已撤销'])
  await userEvent.click(screen.getByRole('tab', { name: /^进行中/ }))
  await userEvent.type(screen.getByPlaceholderText('搜索申请人、团队或设备'), '桌面')
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/applications') && c.query.status === 'active' && c.query.q === '桌面')).toBe(true))
})

it('shows the holder team and reservation time without an overdue badge', async () => {
  show('/admin/materials?tab=lending')
  const row = (await screen.findByText('B1-0001')).closest('tr')
  expect(within(row).getByText('桌面整理臂')).toBeVisible()
  expect(within(row).getByText(/预留于/)).toBeVisible()
  expect(within(row).queryByText('超 6 小时未领取')).toBeNull()
})

it('searches the operations log by person or device, and narrows it by kind', async () => {
  show('/admin/materials?tab=operations')
  await userEvent.type(await screen.findByPlaceholderText('搜索人员或设备编号'), 'B1-0001')
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/operations') && c.query.q === 'B1-0001')).toBe(true))
  await userEvent.click(screen.getByRole('tab', { name: '预留与借还' }))
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/operations') && c.query.kind === 'lending')).toBe(true))
})

it('marks an idle device as lost straight from the stock list, with a note', async () => {
  show('/admin/materials?tab=assets')
  const row = (await screen.findByText('B1-0002')).closest('tr')
  await userEvent.click(within(row).getByRole('button', { name: '标记状态' }))
  const dialog = await screen.findByRole('dialog', { name: '标记 B1-0002' })
  await userEvent.click(within(dialog).getByRole('radio', { name: '丢失' }))
  const confirm = within(dialog).getByRole('button', { name: '标记为丢失' })
  expect(confirm).toBeDisabled()
  await userEvent.type(within(dialog).getByRole('textbox'), '盘点时未找到')
  await userEvent.click(confirm)
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/markAsset'))?.body).toEqual({ assetId: 'x2', version: 4, state: 'lost', note: '盘点时未找到' }))
})

it('narrows the people to reserve for by name or team, and re-reads them when the dialog opens', async () => {
  show('/admin/materials?tab=assets')
  const row = (await screen.findByText('B1-0002')).closest('tr')
  const before = calls.filter(c => c.path.endsWith('/people')).length
  await userEvent.click(within(row).getByRole('button', { name: '预留' }))
  const dialog = await screen.findByRole('dialog', { name: '预留 B1-0002' })
  await waitFor(() => expect(calls.filter(c => c.path.endsWith('/people')).length).toBeGreaterThan(before))
  expect(within(dialog).getAllByRole('option').map(o => o.textContent)).toEqual(['请选择', '示例选手3 · 桌面整理臂'])
  await userEvent.type(within(dialog).getByRole('searchbox', { name: '筛选领取人' }), '没有这个人')
  expect(within(dialog).getAllByRole('option').map(o => o.textContent)).toEqual(['请选择'])
})

it('lists the first two devices of a request and sums up the rest', async () => {
  const { itemsSummary } = await import('../src/pages/admin/Materials')
  const dir = { model: id => ({ m1: 'Robotics', m2: 'USB摄像头', m3: '备份盘', m4: '舵机' }[id]) }
  expect(itemsSummary([{ modelId: 'm1', quantity: 2 }], dir)).toBe('Robotics × 2')
  expect(itemsSummary([{ modelId: 'm1', quantity: 2 }, { modelId: 'm2', quantity: 1 }], dir)).toBe('Robotics × 2、USB摄像头 × 1')
  expect(itemsSummary([{ modelId: 'm1', quantity: 2 }, { modelId: 'm2', quantity: 1 }, { modelId: 'm3', quantity: 3 }, { modelId: 'm4' }], dir)).toBe('Robotics × 2、USB摄像头 × 1 等 4 种 · 共 7 件')
})

it('keeps one short stage in the status column and counts damaged and lost devices beside 超额', async () => {
  show('/admin/materials')
  const row = (await screen.findByRole('button', { name: '查看 李归还 的申请' })).closest('tr')
  expect(within(row).getByText('已结束')).toHaveClass('badge')
  expect(within(row).queryByText(/含损坏/)).toBeNull()
  const flags = row.querySelector('.cell-flag')
  expect([...flags.querySelectorAll('.badge')].map(b => b.textContent)).toEqual(['超额', '损坏 1', '丢失 2'])
  expect(within(flags).getByText('丢失 2')).toHaveClass('badge--rejected')
})


it('refreshes model inventory after a single asset is restored', async () => {
  const previous = fetch.getMockImplementation()
  let restored = false
  fetch.mockImplementation(async (path, options = {}) => {
    const end = new URL(path, 'http://localhost').pathname.split('/').pop()
    if (end === 'restore') { restored = true; return response({ ok: true }) }
    if (end === 'models') return response(page([{ id: 'm1', name: 'Robotics', available: restored ? 2 : 1, stock: {} }]))
    if (end === 'assets') return response(page([{ id: 'x1', code: 'B1-0001', modelId: 'm1', state: restored ? 'available' : 'maintenance', version: 1 }]))
    return previous(path, options)
  })
  show('/admin/materials?tab=assets')
  await userEvent.click(await screen.findByRole('button', { name: '复检入库' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByRole('textbox'), '维修完成并通过复检')
  await userEvent.click(within(dialog).getByRole('button', { name: '复检入库' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await userEvent.click(screen.getByRole('tab', { name: '型号配额' }))
  expect(await screen.findByText('2 可借')).toBeVisible()
})


it('receives quantity only and opens the newly added labels for reprinting', async () => {
  function Probe() { const location = useLocation(); return <div data-testid="target">{JSON.stringify({ path: location.pathname, search: location.search, state: location.state })}</div> }
  render(<MemoryRouter initialEntries={['/admin/materials?tab=models']}><ToastProvider><Routes><Route path="/admin/materials" element={<Materials />} /><Route path="/admin/materials/labels" element={<Probe />} /></Routes></ToastProvider></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: '编辑 Robotics' }))
  const model = screen.getByRole('dialog', { name: '型号 · Robotics' })
  await userEvent.click(within(model).getByRole('button', { name: '入库' }))
  const dialog = screen.getByRole('dialog', { name: '入库 · Robotics' })
  expect(within(dialog).queryByLabelText('编号前缀')).toBeNull()
  await userEvent.clear(within(dialog).getByLabelText(/^数量/))
  await userEvent.type(within(dialog).getByLabelText(/^数量/), '2')
  await userEvent.click(within(dialog).getByRole('button', { name: '入库并查看标签' }))
  await waitFor(() => expect(screen.getByTestId('target')).toHaveTextContent('"addedAssetIds":["new1","new2"]'))
  const request = calls.find(x => x.path.endsWith('/addAssets'))
  expect(request.body).toEqual({modelId:'m1',prefix:'ASSET-M1',quantity:2})
})

it('edits team quota without exposing the obsolete display capacity and preserves its stored value', async () => {
  const previous = fetch.getMockImplementation()
  fetch.mockImplementation(async (path, options = {}) => {
    const end = new URL(path, 'http://localhost').pathname.split('/').pop()
    if (end === 'models') return response(page([{ id: 'm1', name: 'Robotics', title: 'Robotics', available: 1, stock: {}, category: '计算与开发板', displayCapacity: 37, requestLimit: 1, version: 2 }]))
    return previous(path, options)
  })
  show('/admin/materials?tab=models')
  await screen.findByRole('button', { name: '编辑 Robotics' })
  expect(screen.queryByText(/对外展示/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '编辑 Robotics' }))
  const dialog = screen.getByRole('dialog', { name: '型号 · Robotics' })
  expect(within(dialog).queryByLabelText(/对外展示容量/)).toBeNull()
  const quota = within(dialog).getByLabelText(/队伍常规配额/)
  await userEvent.clear(quota)
  await userEvent.type(quota, '2')
  await userEvent.click(within(dialog).getByRole('button', { name: '保存' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/updateModel'))?.body).toMatchObject({ modelId: 'm1', displayCapacity: 37, requestLimit: 2 }))
})

it('lets organisers approve one item, reject another, and adjust quantity with the stepper', async () => {
  show('/admin/materials?status=pending')
  await userEvent.click(await screen.findByRole('button', { name: '查看 示例选手3 的申请' }))
  const dialog = await screen.findByRole('complementary', { name: '设备申请 · 示例选手3' })
  await userEvent.click(within(dialog).getByRole('button', { name: '全选可借' }))
  const x5Group = within(dialog).getByRole('group', { name: 'Robotics 处理方式' })
  await userEvent.click(within(x5Group).getByRole('button', { name: '拒绝' }))
  await userEvent.click(within(dialog).getByRole('button', { name: '减少 USB摄像头 批准数量' }))
  expect(within(dialog).getByRole('spinbutton', { name: 'USB摄像头 批准数量' })).toHaveValue(1)
  await userEvent.click(within(dialog).getByRole('button', { name: '提交本轮（批 1 · 拒 1）' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/approve'))?.body).toEqual({
    batchId: 'app1',
    items: [{ requestId: 'r1', quantity: 0, action: 'reject' }, { requestId: 'r2', quantity: 1 }],
    reason: '',
  }))
})

it('allows rejecting the whole pending application without entering a reason', async () => {
  show('/admin/materials?status=pending')
  await userEvent.click(await screen.findByRole('button', { name: '查看 示例选手3 的申请' }))
  const dialog = await screen.findByRole('complementary', { name: '设备申请 · 示例选手3' })
  await userEvent.click(within(dialog).getByRole('button', { name: '拒绝整单' }))
  const confirm = within(dialog).getByRole('button', { name: '确认拒绝整单' })
  expect(confirm).toBeEnabled()
  await userEvent.click(confirm)
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/reject'))?.body).toEqual({ batchId: 'app1', reason: '' }))
})

it('defaults pending review to oldest-first and lets organisers toggle submission sort order', async () => {
  show('/admin/materials?status=pending')
  const sortBtn = await screen.findByRole('button', { name: '切换提交时间排序' })
  expect(sortBtn).toHaveTextContent('先提交优先')
  await userEvent.click(sortBtn)
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/applications') && c.query.status === 'pending' && c.query.sort === 'newest')).toBe(true))
  await userEvent.click(screen.getByRole('button', { name: '切换提交时间排序' }))
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/applications') && c.query.status === 'pending' && c.query.sort === 'oldest')).toBe(true))
})

it('resolves a typed same-model code without Enter and enables checkout', async () => {
  show('/admin/materials?tab=lending')
  await userEvent.click(await screen.findByRole('button', { name: '借出' }))
  const dialog = within(screen.getByRole('dialog'))
  const code = dialog.getByRole('textbox', { name: /设备码/ })
  await userEvent.type(code, 'B1-0002')
  expect(await dialog.findByText('已匹配同型号设备 B1-0002')).toBeVisible()
  await userEvent.type(code, '{Enter}')
  await userEvent.type(dialog.getByRole('textbox', { name: /选手个人码/ }), 'PERSON{Enter}')
  await userEvent.click(dialog.getByRole('checkbox'))
  expect(dialog.getByRole('button', { name: '确认借出' })).toBeEnabled()
  expect(calls.filter(c => c.path.endsWith('/scan') && c.body.code === 'B1-0002')).toHaveLength(1)
})


it('fills reserved asset code in one tap via label-free button in CheckoutDialog', async () => {
  show('/admin/materials?tab=lending')
  await userEvent.click(await screen.findByRole('button', { name: '借出' }))
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.click(dialog.getByRole('button', { name: /无标签免扫/ }))
  expect(await dialog.findByText(/已填入预留编号/)).toBeVisible()
  await userEvent.type(dialog.getByRole('textbox', { name: /选手个人码/ }), 'PERSON{Enter}')
  await userEvent.click(dialog.getByRole('checkbox'))
  expect(dialog.getByRole('button', { name: '确认借出' })).toBeEnabled()
})
