import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import Traffic from '../src/pages/admin/Traffic'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'

vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'reviewer' }, access: { staff: true, permissions: { review: true } } }) }))
const report = {
  pageViews: 6, visitors: 3, range: { from: '2025-01-02', to: '2025-01-05' }, updatedAt: '2025-01-05T04:00:00Z', retentionDays: 180,
  daily: [{ date: '2025-01-02', pageViews: 3, visitors: 2 }, { date: '2025-01-03', pageViews: 2, visitors: 2 }, { date: '2025-01-04', pageViews: 1, visitors: 1 }, { date: '2025-01-05', pageViews: 0, visitors: 0 }],
  pages: [{ path: '/', title: '活动首页', pageViews: 1, visitors: 1 }, { path: '/apply', title: '报名填写', pageViews: 1, visitors: 1 }],
}
const show = () => render(<MemoryRouter initialEntries={['/admin/traffic']}><ToastProvider><Traffic /></ToastProvider></MemoryRouter>)
beforeEach(() => { vi.resetAllMocks(); ddc.trafficStatistics.mockResolvedValue(report) })

it('shows site totals, two daily lines, keyboard-readable day values and page detail for a reviewer', async () => {
  show()
  const totals = within(await screen.findByRole('region', { name: '访问总量' }))
  expect(totals.getByText('6')).toBeVisible(); expect(totals.getByText('3')).toBeVisible()
  expect(screen.getByRole('img', { name: '每日 PV 与 UV 趋势' })).toBeVisible()
  expect(screen.getByRole('row', { name: /报名填写.*1.*1/ })).toBeVisible()
  const day = screen.getByRole('slider', { name: '选择统计日期' })
  day.focus(); await userEvent.keyboard('{ArrowLeft}')
  expect(screen.getByLabelText('当日访问')).toHaveTextContent('2025/01/04')
  expect(screen.getByLabelText('当日访问')).toHaveTextContent('PV 1')
  expect(screen.getByLabelText('当日访问')).toHaveTextContent('UV 1')
  await userEvent.click(screen.getByText('每日数据', { exact: true }))
  expect(within(screen.getByRole('table', { name: '每日访问数据' })).getByRole('row', { name: /2025\/01\/02.*3.*2/ })).toBeVisible()
  expect(ddc.loginUsers).not.toHaveBeenCalled()
})

it('queries 7/30-day ranges and applies custom dates only after explicit query', async () => {
  show(); await screen.findByRole('region', { name: '访问总量' })
  expect(ddc.trafficStatistics).toHaveBeenLastCalledWith({ from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  const first = ddc.trafficStatistics.mock.calls.at(-1)[0]
  expect((Date.parse(first.to) - Date.parse(first.from)) / 86400000).toBe(6)
  await userEvent.selectOptions(screen.getByLabelText('统计时间'), 'month')
  await waitFor(() => expect((Date.parse(ddc.trafficStatistics.mock.calls.at(-1)[0].to) - Date.parse(ddc.trafficStatistics.mock.calls.at(-1)[0].from)) / 86400000).toBe(29))
  await userEvent.selectOptions(screen.getByLabelText('统计时间'), 'all')
  await waitFor(() => expect(ddc.trafficStatistics).toHaveBeenLastCalledWith({}))
  const count = ddc.trafficStatistics.mock.calls.length
  await userEvent.selectOptions(screen.getByLabelText('统计时间'), 'custom')
  await userEvent.clear(screen.getByLabelText('开始日期'))
  await userEvent.type(screen.getByLabelText('开始日期'), '2025-01-02')
  await userEvent.clear(screen.getByLabelText('结束日期'))
  await userEvent.type(screen.getByLabelText('结束日期'), '2025-01-05')
  expect(ddc.trafficStatistics).toHaveBeenCalledTimes(count)
  await userEvent.click(screen.getByRole('button', { name: '查询', exact: true }))
  await waitFor(() => expect(ddc.trafficStatistics).toHaveBeenLastCalledWith({ from: '2025-01-02', to: '2025-01-05' }))
})

it('recovers from a failed request and renders zero visits without invalid chart coordinates', async () => {
  ddc.trafficStatistics.mockRejectedValueOnce(Error('temporary'))
  show()
  expect(await screen.findByText('无法加载访问统计')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '重试', exact: true }))
  await screen.findByRole('region', { name: '访问总量' })
  ddc.trafficStatistics.mockResolvedValue({ ...report, pageViews: 0, visitors: 0, pages: [], daily: [{ date: '2025-01-05', pageViews: 0, visitors: 0 }] })
  await userEvent.click(screen.getByRole('button', { name: '刷新统计' }))
  expect(await screen.findByText('所选日期暂无访问记录')).toBeVisible()
  const chart = screen.getByRole('img', { name: '每日 PV 与 UV 趋势' })
  expect(chart.innerHTML).not.toMatch(/NaN|Infinity/)
  const day = screen.getByRole('slider', { name: '选择统计日期' })
  day.focus(); await userEvent.keyboard('{ArrowLeft}{ArrowRight}{Home}{End}')
  expect(screen.getByLabelText('当日访问')).toHaveTextContent('PV 0')
})
