import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as material from '../src/lib/material'
import Devices from '../src/pages/Devices'

vi.mock('../src/lib/material')

const model = { id: 'm1', name: 'Jetson Orin Nano', category: '计算与开发板', available: 10, requestLimit: 5, quotaUsed: 2, quotaRemaining: 3 }
const listPage = items => ({ items, pagination: { total: items.length, page: 1, limit: 100, hasMore: false } })

beforeEach(() => {
  vi.resetAllMocks()
  material.state.mockResolvedValue({ eligible: true, canApply: true })
  material.CATEGORIES = ['计算与开发板']
  material.list.mockImplementation((name, _params) => {
    if (name === 'models') return Promise.resolve(listPage([model]))
    if (name === 'applications') return Promise.resolve(listPage([]))
    if (name === 'loans') return Promise.resolve(listPage([]))
    return Promise.resolve(listPage([]))
  })
  material.apply.mockResolvedValue({})
})

const show = (search = '') => render(<MemoryRouter initialEntries={[`/devices${search}`]}><ToastProvider><Devices /></ToastProvider></MemoryRouter>)

it('reports the remaining regular quota, not quota minus used twice, on over-quota requests', async () => {
  show()
  await screen.findByText('Jetson Orin Nano')
  // 配额 5 · 已用 2 → 剩余常规配额 3；申请 4 件超出的就是那 3 件的余量。
  expect(screen.getByText(/配额 5 · 已用 2/)).toBeVisible()
  const user = userEvent.setup()
  const quantity = screen.getByRole('spinbutton', { name: 'Jetson Orin Nano 申请数量' })
  await user.clear(quantity)
  await user.type(quantity, '4')
  expect(screen.getByText('超出队伍剩余常规配额 3 件，提交时需补充超额理由')).toBeVisible()
})

it('switches lab sections without losing picked devices and closes the mobile menu', async () => {
  show()
  await screen.findByText('Jetson Orin Nano')
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: '加入申请' }))
  const navigation = screen.getByRole('button', { expanded: false })
  await user.click(navigation)
  expect(navigation).toHaveAttribute('aria-expanded', 'true')
  await user.click(screen.getByRole('tab', { name: /申请与借还/ }))
  expect(navigation).toHaveAttribute('aria-expanded', 'false')
  await user.click(screen.getByRole('tab', { name: /可借硬件/ }))
  expect(screen.getByRole('button', { name: '已加入 · 移出' })).toBeVisible()
  expect(screen.getByRole('region', { name: '待提交的申请' })).toBeVisible()
  expect(material.apply).not.toHaveBeenCalled()
})


it('separates application notes from per-device outcomes', async () => {
  material.requestStatus.mockImplementation(r => r.statusLabel || r.status)
  const list = material.list.getMockImplementation()
  material.list.mockImplementation((name, params) => {
    if (name === 'applications') return Promise.resolve(listPage([{id:'a1',status:'mixedOutcome',statusLabel:'已结束 · 含损坏和丢失',purpose:'双机并行验证',items:[{id:'r1',modelId:'m1',quantity:2,damagedQuantity:1,lostQuantity:1,exceedsQuota:true,excessReason:'并行测试需要',requestLimit:1,quotaUsed:0}]}]))
    if (name === 'loans') return Promise.resolve(listPage([{id:'l1',modelId:'m1',assetCode:'TEST-01',active:false,condition:'damaged',returnNote:'接口损坏，已交维修台',resolution:{state:'available',at:'2030-10-29T06:00:00Z',note:'【模拟场景】更换接口并复检通过'}},{id:'l2',modelId:'m1',assetCode:'TEST-02',active:false,condition:'lost'}]))
    return list(name, params)
  })
  show('?tab=records')
  await screen.findByText('我的申请')
  expect(screen.getByText('设备编号：TEST-01')).not.toBeVisible()
  const notes=screen.getByText('用途与申请说明 · 含超额理由').closest('details')
  expect(notes.open).toBe(false)
  await userEvent.click(within(notes).getByText('用途与申请说明 · 含超额理由'))
  expect(within(notes).getByText('双机并行验证')).toBeVisible()
  expect(within(notes).getByText('并行测试需要')).toBeVisible()
  await userEvent.click(screen.getByRole('tab',{name:/设备借还明细/}))
  expect(screen.getByText('设备编号：TEST-01')).toBeVisible()
  expect(screen.getByText('我的申请')).not.toBeVisible()
  expect(screen.getByText('当次记录：已归还 · 损坏')).toBeVisible()
  expect(screen.getByText('丢失',{exact:true})).toBeVisible()
  expect(screen.getByText('接口损坏，已交维修台').closest('li')).toHaveTextContent('TEST-01')
  expect(screen.getByText('【模拟场景】更换接口并复检通过').closest('li')).toHaveTextContent('TEST-01')
  expect(screen.getByText('后续处理：已复检入库')).toBeVisible()
  expect(screen.getByText('未填写处理说明').closest('li')).toHaveTextContent('TEST-02')
})

it('counts and cancels the remaining pending quantity in a partially approved batch', async () => {
  const list = material.list.getMockImplementation()
  const batch = { id: 'partial', status: 'approved', hasPending: true, items: [
    { id: 'approved', modelId: 'm1', status: 'approved', quantity: 2 },
    { id: 'pending', modelId: 'm2', status: 'pending', quantity: 3 },
  ] }
  material.list.mockImplementation((name, params) => name === 'applications' ? Promise.resolve(listPage([batch])) : list(name, params))
  show('?tab=records')
  await userEvent.click(await screen.findByRole('button', { name: '撤销待审项' }))
  expect(screen.getByText('件待审批')).toHaveTextContent('3 件待审批')
  const dialog = screen.getByRole('dialog', { name: '撤销剩余待审批项？' })
  expect(within(dialog).getByText(/已批准的设备和其他已处理项不受影响/)).toBeVisible()
  await userEvent.click(within(dialog).getByRole('button', { name: '撤销待审项' }))
  expect(material.cancelApplication).toHaveBeenCalledWith('partial')
})


it('allows submitting another application for a model with an active request or loan', async () => {
  const list = material.list.getMockImplementation()
  material.list.mockImplementation((name, params) => {
    if (name === 'applications') {
      return Promise.resolve(listPage([{
        id: 'existing-app', status: 'loaned', purpose: '首轮借用',
        items: [{ id: 'r1', modelId: 'm1', status: 'loaned', quantity: 1, loanedQuantity: 1 }],
      }]))
    }
    return list(name, params)
  })
  show()
  await screen.findByText('Jetson Orin Nano')
  expect(screen.getByText(/已有：/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '加入申请' }))
  await userEvent.click(screen.getByRole('button', { name: /填写用途并提交/ }))
  await userEvent.type(screen.getByRole('textbox', { name: /^用途/ }), '新增第二台并行测试')
  await userEvent.click(screen.getByRole('button', { name: '提交申请' }))
  expect(material.apply).toHaveBeenCalledWith('新增第二台并行测试', [{ modelId: 'm1', quantity: 1, excessReason: '' }])
})
