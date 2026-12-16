import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Settings from '../src/pages/admin/Settings'

vi.mock('../src/lib/ddc')
vi.mock('../src/lib/exports')
const initial = { published: true, galleryOpen: false, version: 1, serverTime: '2030-10-21T06:00:00Z' }
beforeEach(() => { vi.resetAllMocks(); ddc.settings.mockResolvedValue(initial); ddc.saveSettings.mockResolvedValue({ version: 2 }) })
const show = () => {
  const router = createMemoryRouter([
    { path: '/settings', element: <><Link to="/next">总览</Link><Settings /></> },
    { path: '/next', element: <p>已离开设置</p> },
  ], { initialEntries: ['/settings'] })
  render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return router
}
const edit = async () => userEvent.click(await screen.findByRole('checkbox', { name: /开放作品展厅/ }))
const leave = async () => { await userEvent.click(screen.getByRole('link', { name: '总览' })); return within(await screen.findByRole('dialog', { name: '设置尚未保存' })) }

it('guards navigation and browser unload, then saves before continuing', async () => {
  const router = show()
  await edit()
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
  const dialog = await leave()
  expect(router.state.location.pathname).toBe('/settings')
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  expect(await screen.findByText('已离开设置')).toBeVisible()
  expect(ddc.saveSettings).toHaveBeenCalledWith({ galleryOpen: true }, 1)
})

it('lets Esc keep editing, and discards only when explicitly chosen', async () => {
  show(); await edit()
  await leave()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('checkbox', { name: /开放作品展厅/ })).toBeChecked()
  const dialog = await leave()
  await userEvent.click(dialog.getByRole('button', { name: '放弃修改' }))
  expect(await screen.findByText('已离开设置')).toBeVisible()
  expect(ddc.saveSettings).not.toHaveBeenCalled()
})

it('keeps the draft and destination after a failed save, and allows retry', async () => {
  const router = show(); await edit()
  ddc.saveSettings.mockRejectedValueOnce(new Error('网络中断'))
  let dialog = await leave()
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  expect(await dialog.findByText('保存失败')).toBeVisible()
  expect(router.state.location.pathname).toBe('/settings')
  expect(screen.getByRole('checkbox', { name: /开放作品展厅/ })).toBeChecked()
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  expect(await screen.findByText('已离开设置')).toBeVisible()
})

it('preserves edits on a version conflict, merges untouched settings and freezes inputs during saving', async () => {
  show(); await edit()
  ddc.settings.mockResolvedValueOnce({ ...initial, published: false, version: 4 })
  ddc.saveSettings.mockRejectedValueOnce(Object.assign(new Error('冲突'), { code: 'VERSION_CONFLICT' }))
  await userEvent.click(screen.getByRole('button', { name: '保存设置' }))
  expect(await screen.findByText(/设置已被其他管理员修改/)).toBeVisible()
  expect(screen.getByRole('checkbox', { name: /开放作品展厅/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /^发布活动/ })).not.toBeChecked()
  let resolve
  ddc.saveSettings.mockImplementationOnce(() => new Promise(r => { resolve = r }))
  await userEvent.click(screen.getByRole('button', { name: '保存设置' }))
  expect(screen.getByRole('checkbox', { name: /开放作品展厅/ })).toBeDisabled()
  await act(async () => resolve({ version: 5 }))
  await waitFor(() => expect(screen.getByText('没有未保存的修改')).toBeVisible())
  expect(ddc.saveSettings).toHaveBeenLastCalledWith({ galleryOpen: true }, 4)
  await userEvent.click(screen.getByRole('link', { name: '总览' }))
  expect(await screen.findByText('已离开设置')).toBeVisible()
})

it('does not save invalid periods when leaving', async () => {
  show(); await screen.findByRole('button', { name: '保存设置' })
  fireEvent.change(within(screen.getByRole('region', { name: '报名期' })).getByLabelText('开始时间'), { target: { value: '2030-12-20T10:00' } })
  const dialog = await leave()
  expect(dialog.getByRole('button', { name: '保存并继续' })).toBeDisabled()
  expect(ddc.saveSettings).not.toHaveBeenCalled()
})

it('can continue if a conflict refresh shows the intended changes already saved elsewhere', async () => {
  show(); await edit()
  ddc.settings.mockResolvedValueOnce({ ...initial, galleryOpen: true, version: 4 })
  ddc.saveSettings.mockRejectedValueOnce(Object.assign(new Error('冲突'), { code: 'VERSION_CONFLICT' }))
  const dialog = await leave()
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  await dialog.findByText('保存失败')
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  expect(await screen.findByText('已离开设置')).toBeVisible()
  expect(ddc.saveSettings).toHaveBeenCalledTimes(1)
})

it('asks before switching 发布活动 off, and switching it back on needs no question', async () => {
  show()
  const box = await screen.findByRole('checkbox', { name: /^发布活动/ })
  await userEvent.click(box)
  let dialog = within(await screen.findByRole('dialog', { name: '关闭发布活动？' }))
  await userEvent.click(dialog.getByRole('button', { name: '取消' }))
  expect(box).toBeChecked()
  await userEvent.click(box)
  dialog = within(await screen.findByRole('dialog', { name: '关闭发布活动？' }))
  await userEvent.click(dialog.getByRole('button', { name: '关闭发布' }))
  expect(box).not.toBeChecked()
  expect(ddc.saveSettings).not.toHaveBeenCalled()
  await userEvent.click(box)
  expect(box).toBeChecked()
  expect(screen.queryByRole('dialog', { name: '关闭发布活动？' })).toBeNull()
})
