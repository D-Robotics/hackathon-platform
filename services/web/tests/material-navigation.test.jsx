import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Materials from '../src/pages/admin/Materials'
import { ToastProvider } from '../src/components/ui'

// Organisers by default; a test switches to 硬件借还 staff by replacing session.access.
const session = vi.hoisted(() => ({ access: null }))
const ORGANISER = { admin: true, staff: false, permissions: { checkin: true, material: true, materialManage: true } }
vi.mock('../src/session', () => ({ useSession: () => session }))

const assets = [
  { id: 'a1', code: 'BOARD-001', modelId: 'm1', state: 'available' },
  { id: 'a2', code: 'BOARD-002', modelId: 'm1', state: 'reserved', holder: 'u1' },
  { id: 'a3', code: 'BOARD-003', modelId: 'm1', state: 'loaned', holder: 'u1' },
  { id: 'a4', code: 'BOARD-004', modelId: 'm1', state: 'maintenance' },
]
const response = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
const list = (items, page = 1) => ({ items, pagination: { total: items.length, limit: 50, page, hasMore: false } })
let assetRequests, delayAssets, scanResult
beforeEach(() => {
  session.access = ORGANISER
  assetRequests = []; delayAssets = null
  window.history.replaceState({}, '', '/')
  vi.stubGlobal('fetch', vi.fn(async path => {
    const url = new URL(path, 'http://localhost')
    if (url.pathname.endsWith('/scan')) return response(scanResult)
    if (url.pathname.endsWith('/people')) return response(list([{ id: 'u1', name: '测试选手' }]))
    if (url.pathname.endsWith('/models')) return response(list([{ id: 'm1', name: 'Robotics' }]))
    if (url.pathname.endsWith('/assets')) {
      // Tab counts are limit=1 reads; only the list requests are recorded.
      if (url.searchParams.get('limit') !== '1') assetRequests.push(url.searchParams)
      if (delayAssets) return delayAssets(url)
      const state = url.searchParams.get('state'), q = url.searchParams.get('q') || ''
      return response(list(assets.filter(a => (!state || state === 'inUse' || a.state === state || (state === 'lending' && ['reserved', 'loaned'].includes(a.state))) && a.code.includes(q)), Number(url.searchParams.get('page'))))
    }
    return response(list([]))
  }))
})
afterEach(() => vi.unstubAllGlobals())
function show(query = '') {
  window.history.replaceState({}, '', '/admin/materials' + query)
  return render(<BrowserRouter><ToastProvider><Materials /></ToastProvider></BrowserRouter>)
}

it('orders the six sections and handles old reservation and entry links', async () => {
  const view = show('?tab=reservations')
  expect(within(screen.getByRole('tablist', { name: '硬件实验室' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['申请', '借还', '预留', '型号配额', '库存', '记录'])
  expect(await screen.findByText('BOARD-002')).toBeVisible()
  expect(screen.getByRole('tab', { name: '预留', exact: true })).toHaveAttribute('aria-selected', 'true')
  view.unmount()
  show('?tab=entry')
  expect(await screen.findByText('还没有设备申请。')).toBeVisible()
  expect(screen.getByRole('tab', { name: /^全部/ })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tab', { name: '申请', exact: true })).toHaveAttribute('aria-selected', 'true')
})

it('limits lending to pickup and return and clears paging when its filter changes', async () => {
  show('?tab=lending&page=2')
  expect(await screen.findByText('BOARD-002')).toBeVisible()
  expect(screen.queryByText('BOARD-001')).toBeNull()
  expect(screen.getByRole('button', { name: '借出', exact: true })).toBeVisible()
  await userEvent.click(screen.getByRole('tab', { name: /^待归还/ }))
  expect(await screen.findByText('BOARD-003')).toBeVisible()
  expect(screen.queryByText('BOARD-002')).toBeNull()
  expect(screen.getByRole('button', { name: '归还', exact: true })).toBeVisible()
  const pagedRequest = assetRequests.filter(p => p.has('page')).at(-1)
  expect(pagedRequest.get('state')).toBe('loaned')
  expect(pagedRequest.get('page')).toBe('1')
})

it('keeps reserve and restore in inventory and opens the selected asset in lending', async () => {
  show('?tab=assets')
  const reserved = (await screen.findByText('BOARD-002')).closest('tr')
  expect(within(screen.getByText('BOARD-001').closest('tr')).getByRole('button', { name: '预留', exact: true })).toBeVisible()
  expect(within(screen.getByText('BOARD-004').closest('tr')).getByRole('button', { name: '复检入库' })).toBeVisible()
  expect(screen.queryByRole('button', { name: '借出', exact: true })).toBeNull()
  await userEvent.click(within(reserved).getByRole('button', { name: '办理借还' }))
  expect(await screen.findByRole('button', { name: '借出', exact: true })).toBeVisible()
  expect(screen.getByRole('searchbox')).toHaveValue('BOARD-002')
  expect(screen.queryByText('BOARD-003')).toBeNull()
  await userEvent.click(screen.getByRole('tab', { name: '库存', exact: true }))
  expect(await screen.findByText('BOARD-001')).toBeVisible()
  // 库存 opens on 在册, leaving retired devices out until 全部 or 已退役 is picked.
  expect(within(screen.getByRole('tablist', { name: '设备状态' })).getByRole('tab', { name: /^在册/ })).toHaveAttribute('aria-selected', 'true')
  expect(assetRequests.at(-1).get('state')).toBe('inUse')
  expect(screen.getByRole('searchbox')).toHaveValue('')
})

it('submits search without losing the filter and follows browser history changes', async () => {
  show('?tab=assets&state=loaned&page=3')
  await screen.findByText('BOARD-003')
  await userEvent.type(screen.getByRole('searchbox'), 'BOARD-003{Enter}')
  await waitFor(() => expect(assetRequests.at(-1).get('q')).toBe('BOARD-003'))
  expect(assetRequests.at(-1).get('state')).toBe('loaned')
  expect(assetRequests.at(-1).get('page')).toBe('1')
  act(() => {
    window.history.pushState({}, '', '?tab=assets&state=available&q=BOARD-001')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(await screen.findByText('BOARD-001')).toBeVisible()
  expect(screen.getByRole('searchbox')).toHaveValue('BOARD-001')
  expect(screen.getByRole('tab', { name: /^可借/ })).toHaveAttribute('aria-selected', 'true')
})

it('discards late responses from the previous lending filter', async () => {
  let finishReserved
  delayAssets = url => url.searchParams.get('state') === 'reserved'
    ? new Promise(resolve => { finishReserved = () => resolve(response(list([assets[1]]))) })
    : response(list([assets[2]]))
  show('?tab=lending&state=reserved')
  await userEvent.click(await screen.findByRole('tab', { name: '待归还' }))
  expect(await screen.findByText('BOARD-003')).toBeVisible()
  await act(async () => { finishReserved() })
  expect(screen.queryByText('BOARD-002')).toBeNull()
  expect(screen.getByText('BOARD-003')).toBeVisible()
})

it('gives lending staff only the lending desk, without release', async () => {
  session.access = { admin: false, staff: true, permissions: { checkin: false, material: true, materialManage: false } }
  show('?tab=models')
  expect(within(screen.getByRole('tablist', { name: '硬件实验室' })).getAllByRole('tab').map(t => t.textContent)).toEqual(['借还'])
  expect(screen.getByRole('tab', { name: '借还', exact: true })).toHaveAttribute('aria-selected', 'true')
  expect(await screen.findByText('BOARD-002')).toBeVisible()
  expect(screen.getByRole('button', { name: '借出' })).toBeVisible()
  for (const b of screen.queryAllByRole('button', { name: '释放' })) { expect(b).toBeDisabled(); expect(b).toHaveAccessibleDescription('仅硬件管理员可释放预留') }
})

it('runs the lending desk through one 扫码办理 section, without a separate scan box or instructions', async () => {
  show('?tab=lending')
  expect(await screen.findByText('BOARD-002')).toBeVisible()
  expect(screen.getByRole('region', { name: '扫码办理' })).toBeVisible()
  expect(screen.getAllByRole('heading', { name: '扫码办理' })).toHaveLength(1)
  expect(screen.getByLabelText(/^选手个人码/)).toBeVisible()
  expect(screen.getByLabelText(/^设备码/)).toBeVisible()
  expect(screen.queryByText(/逐件扫描|先扫一次|整单一次提交/)).toBeNull()
})

it('puts 全部 first in lending and stock, and lending 全部 asks for reserved and loaned together', async () => {
  show('?tab=lending')
  await screen.findByText('BOARD-002')
  expect(screen.getAllByRole('tab', { name: /^(全部|待领取|待归还)/ }).map(t => t.textContent.replace(/\d+$/, ''))).toEqual(['全部', '待领取', '待归还'])
  await userEvent.click(screen.getByRole('tab', { name: /^全部/ }))
  await waitFor(() => expect(assetRequests.at(-1).get('state')).toBe('lending'))
  await userEvent.click(screen.getByRole('tab', { name: '库存', exact: true }))
  await screen.findByText('BOARD-001')
  expect(screen.queryByRole('combobox', { name: '设备状态' })).toBeNull()
  expect(screen.getByRole('tablist', { name: '设备状态' }).textContent.replace(/\d+/g, '')).toBe('全部在册可借已预留已借出维修中丢失已退役')
})

it('preserves the reserved URL filter in counts, pagination and search', async () => {
  delayAssets = url => response({ items: [assets[1]], pagination: { total: 55, limit: 50, page: Number(url.searchParams.get('page')) || 1, hasMore: false } })
  show('?tab=lending&state=reserved&page=2')
  expect(await screen.findByText('BOARD-002')).toBeVisible()
  expect(screen.queryByRole('tab', { name: /^超 6 小时未领取/ })).toBeNull()
  expect(screen.getByRole('tab', { name: /^待领取/ })).toHaveAttribute('aria-selected', 'true')
  expect(assetRequests.at(-1).get('state')).toBe('reserved'); expect(assetRequests.at(-1).get('page')).toBe('2')
  await userEvent.type(screen.getByRole('searchbox'), 'BOARD{Enter}')
  await waitFor(() => expect(assetRequests.at(-1).get('q')).toBe('BOARD'))
  expect(assetRequests.at(-1).get('page')).toBe('1'); expect(assetRequests.at(-1).get('state')).toBe('reserved')
})

it('finds models by search and category, with the tab counts following', async () => {
  const view = show('?tab=models&q=robotics')
  expect(await screen.findByRole('button', { name: '编辑 Robotics' })).toBeVisible()
  expect(screen.getByRole('tab', { name: /^全部/ })).toHaveTextContent('全部1')
  view.unmount()
  show('?tab=models&q=s100&category=' + encodeURIComponent('计算与开发板'))
  expect(await screen.findByText('没有符合条件的型号。')).toBeVisible()
  expect(screen.getByLabelText('设备分类')).toHaveValue('计算与开发板')
})
