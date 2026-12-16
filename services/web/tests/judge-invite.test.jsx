import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as judging from '../src/lib/judging'
import AcceptInvite from '../src/pages/judge/AcceptInvite'

vi.mock('../src/lib/judging', async original => ({ ...await original(), previewInvitation: vi.fn(), acceptInvitation: vi.fn() }))
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: vi.fn() }) }))
beforeEach(() => vi.resetAllMocks())
const show = path => {
  const router = createMemoryRouter([{ path: '/judge-invite', element: <AcceptInvite /> }, { path: '/judging', element: <p>初评任务页</p> }], { initialEntries: [path] })
  render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return router
}

it('names the group and the recipient before accepting', async () => {
  judging.previewInvitation.mockResolvedValue({ group: 'C', recipientLabel: '李老师 / C 组评委', expiresAt: '2030-10-30T08:00:00Z' })
  judging.acceptInvitation.mockResolvedValue({ ok: true, group: 'C' })
  show('/judge-invite?token=abc')
  expect(await screen.findByText('C 组')).toBeVisible()
  expect(screen.getByText('李老师 / C 组评委')).toBeVisible()
  expect(judging.previewInvitation).toHaveBeenCalledWith('abc')
  await userEvent.click(screen.getByRole('button', { name: '接受邀请，成为 C 组评委' }))
  expect(await screen.findByText('初评任务页')).toBeVisible()
})

it('offers no button for a used, revoked or expired link', async () => {
  judging.previewInvitation.mockRejectedValue(Object.assign(new Error('邀请无效或已过期'), { code: 'INVITATION_INVALID' }))
  show('/judge-invite?token=old')
  expect(await screen.findByText('这个邀请不能使用')).toBeVisible()
  expect(screen.queryByRole('button', { name: /接受邀请/ })).toBeNull()
})

it('hides the button once accepting finds the link already used, but lets a network failure be retried', async () => {
  judging.previewInvitation.mockResolvedValue({ group: 'A', recipientLabel: '', expiresAt: '2030-10-30T08:00:00Z' })
  judging.acceptInvitation.mockRejectedValueOnce(new Error('网络中断'))
  show('/judge-invite?token=abc')
  await userEvent.click(await screen.findByRole('button', { name: '接受邀请，成为 A 组评委' }))
  expect(await screen.findByText('没有接受成功')).toBeVisible()
  expect(screen.getByRole('button', { name: '接受邀请，成为 A 组评委' })).toBeEnabled()
  judging.acceptInvitation.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'INVITATION_INVALID' }))
  await userEvent.click(screen.getByRole('button', { name: '接受邀请，成为 A 组评委' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /接受邀请/ })).toBeNull())
})
