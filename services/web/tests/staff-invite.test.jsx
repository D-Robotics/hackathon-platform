import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import AcceptStaffInvite from '../src/pages/AcceptStaffInvite'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc', async original => ({ ...await original(), previewStaffInvitation: vi.fn(), acceptStaffInvite: vi.fn(), transferPreview: vi.fn() }))
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'user' }, refresh: vi.fn() }) }))
const show = () => render(<ToastProvider><RouterProvider router={createMemoryRouter([{ path: '/staff-invite', element: <AcceptStaffInvite /> }, { path: '/', element: <p>我的工作台</p> }], { initialEntries: ['/staff-invite?token=staff-token'] })} /></ToastProvider>)
beforeEach(() => { vi.resetAllMocks(); ddc.transferPreview.mockResolvedValue({ needsTransfer: false, blockers: [] }); ddc.previewStaffInvitation.mockResolvedValue({ kind: 'staff', roles: ['applicationReviewer'], recipientLabel: '审核同事', expiresAt: '2030-12-01T00:00:00Z' }) })
it('previews the role and recipient before an account can accept a staff invitation', async () => {
  ddc.acceptStaffInvite.mockResolvedValue({ roles: ['applicationReviewer'] }); show()
  expect(await screen.findByText('审核同事')).toBeVisible()
  expect(screen.getByRole('heading', { name: '接受组织方邀请' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '接受邀请', exact: true }))
  expect(await screen.findByText('我的工作台')).toBeVisible()
  expect(ddc.acceptStaffInvite).toHaveBeenCalledWith('staff-token')
})
it('never offers acceptance when a previously used invitation is opened again', async () => {
  ddc.previewStaffInvitation.mockRejectedValue(Object.assign(new Error('邀请已使用'), { code: 'INVITATION_INVALID' })); show()
  expect(await screen.findByText('这个邀请不能使用')).toBeVisible()
  expect(screen.queryByRole('button', { name: '接受邀请', exact: true })).toBeNull()
  expect(ddc.acceptStaffInvite).not.toHaveBeenCalled()
})
it('removes the acceptance button if another account consumed the invitation after preview', async () => {
  ddc.acceptStaffInvite.mockRejectedValue(Object.assign(new Error('已被接受'), { code: 'INVITATION_INVALID' })); show()
  await userEvent.click(await screen.findByRole('button', { name: '接受邀请', exact: true }))
  await waitFor(() => expect(screen.queryByRole('button', { name: '接受邀请', exact: true })).toBeNull())
})
