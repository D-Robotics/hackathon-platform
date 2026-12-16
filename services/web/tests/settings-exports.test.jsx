import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import * as exports from '../src/lib/exports'
import Settings from '../src/pages/admin/Settings'

vi.mock('../src/lib/ddc')
vi.mock('../src/lib/exports')
beforeEach(() => {
  vi.resetAllMocks()
  ddc.settings.mockResolvedValue({ published: true, galleryOpen: false, version: 1, serverTime: '2030-10-20T10:00:00Z' })
})
const show = () => render(<ToastProvider><RouterProvider router={createMemoryRouter([{ path: '/', element: <Settings /> }])} /></ToastProvider>)
const exportOf = (section, title) => within(section.getByText(title, { selector: 'b' }).closest('.row')).getByRole('button', { name: '导出 CSV' })

it('offers every organiser export from 活动设置', async () => {
  show()
  const section = within(await screen.findByRole('region', { name: '数据导出' }))
  const titles = ['报名表', '签到名单', '团队与作品', '未组队选手', '成员与权限', '初赛结果', '硬件借还记录', '硬件操作记录', '参赛资源领取记录']
  for (const title of titles) expect(section.getByText(title)).toBeVisible()
  expect(section.getAllByRole('button', { name: '导出 CSV' })).toHaveLength(titles.length)
  await userEvent.click(exportOf(section, '报名表'))
  expect(exports.applications).toHaveBeenCalledTimes(1)
  for (const [title, fn] of [['未组队选手', exports.unteamed], ['成员与权限', exports.members], ['硬件操作记录', exports.operations], ['参赛资源领取记录', exports.resources]]) {
    await userEvent.click(exportOf(section, title))
    expect(fn).toHaveBeenCalledTimes(1)
  }
})

it('says so instead of downloading when a round has no results yet', async () => {
  exports.results.mockResolvedValue(0)
  show()
  const section = within(await screen.findByRole('region', { name: '数据导出' }))
  await userEvent.click(exportOf(section, '初赛结果'))
  expect(exports.results).toHaveBeenCalledWith('prelim')
  expect(await screen.findByText('暂无初赛结果')).toBeVisible()
})

it('names the export that failed', async () => {
  exports.loans.mockRejectedValue(new Error('网络中断'))
  show()
  const section = within(await screen.findByRole('region', { name: '数据导出' }))
  await userEvent.click(exportOf(section, '硬件借还记录'))
  expect(await screen.findByText('硬件借还记录导出失败')).toBeVisible()
})
