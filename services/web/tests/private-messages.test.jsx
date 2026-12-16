import { beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PrivateMessageDialog from '../src/components/PrivateMessageDialog'
import { ToastProvider } from '../src/components/ui'
import { ApiError } from '../src/lib/api'
import * as ddc from '../src/lib/ddc'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router'
import { MemberTable } from '../src/pages/admin/memberParts'
import MemberDetail from '../src/pages/admin/MemberDetail'
import ApplicationDetail from '../src/pages/admin/ApplicationDetail'
vi.mock('../src/lib/ddc')
let rows, access
vi.mock('../src/session', () => ({ useSession: () => ({ access, me: { id: 'reviewer' } }) }))
beforeEach(() => {
 vi.resetAllMocks(); rows = []; access = { admin: true, staff: true, permissions: { review: true } }
 ddc.privateMessages.mockImplementation(async () => ({ messages: rows, pagination: { page: 1, total: rows.length, limit: 20, hasMore: false } }))
 ddc.sendPrivateMessage.mockImplementation(async (user, body) => { rows = [{ _id: 'dm-1', body, senderName: '审核同事', read: false, createdAt: '2030-11-02T08:00:00Z' }, ...rows]; return { id: 'dm-1' } })
})
it('opens messaging from member details with one dialog and returns to the member afterwards', async () => {
 render(<MemoryRouter><ToastProvider><MemberTable head={[]} rows={[{ user: 'player', name: '报名选手' }]} cells={() => []} /></ToastProvider></MemoryRouter>)
 await userEvent.click(screen.getByRole('button', { name: '报名选手', exact: true }))
 await userEvent.click(screen.getByRole('button', { name: '发私信', exact: true }))
 expect(screen.getAllByRole('dialog')).toHaveLength(1)
 expect(screen.getByRole('dialog', { name: '私信 · 报名选手' })).toBeVisible()
 await userEvent.click(screen.getByRole('button', { name: '关闭弹窗' }))
 expect(screen.getByRole('dialog', { name: '报名选手', exact: true })).toBeVisible()
})
it('hides messaging from application reviewers without administrator permission', () => {
 access = { staff: true, permissions: { review: true } }
 render(<MemoryRouter><MemberDetail person={{ user: 'player', name: '报名选手' }} onClose={vi.fn()} onMessage={vi.fn()} /></MemoryRouter>)
 expect(screen.queryByRole('button', { name: '发私信' })).toBeNull()
 expect(screen.getByRole('button', { name: '关闭', exact: true })).toBeVisible()
})
it('opens messaging directly from an application without changing its review decision', async () => {
 ddc.applicationDetail.mockResolvedValue({ id: 'reg-1', user: 'player', status: 'pending', version: 0, details: { name: '报名选手' }, notes: [], history: [] })
 ddc.applicationNeighbors.mockResolvedValue({ total: 1, position: 1, prev: null, next: null, page: 1 })
 render(<RouterProvider router={createMemoryRouter([{ path: '/admin/applications/:id', element: <ToastProvider><ApplicationDetail /></ToastProvider> }], { initialEntries: ['/admin/applications/reg-1'] })} />)
 await userEvent.click(await screen.findByRole('button', { name: '发私信', exact: true }))
 expect(screen.getByRole('dialog', { name: '私信 · 报名选手' })).toBeVisible()
 expect(ddc.review).not.toHaveBeenCalled()
})
const show = () => render(<ToastProvider><PrivateMessageDialog user="player" name="报名选手" onClose={vi.fn()} /></ToastProvider>)
it('sends one text field and shows the recipient history and read receipt', async () => {
 show()
 const field = screen.getByRole('textbox', { name: /消息内容/ }), send = screen.getByRole('button', { name: '发送私信', exact: true })
 expect(field).toHaveAttribute('maxlength', '2000'); expect(send).toBeDisabled()
 await userEvent.type(field, '请补充 Demo 链接。')
 await userEvent.click(send)
 await waitFor(() => expect(field).toHaveValue(''))
 const history = within(screen.getByRole('region', { name: '发送记录' }))
 expect(await history.findByText('请补充 Demo 链接。')).toBeVisible()
 expect(history.getByText('未读', { exact: true })).toBeVisible()
 expect(ddc.sendPrivateMessage).toHaveBeenCalledWith('player', '请补充 Demo 链接。', expect.stringMatching(/^web-/))
 rows = rows.map(r => ({ ...r, read: true, readAt: '2030-11-02T08:05:00Z' }))
 await userEvent.click(history.getByRole('button', { name: '刷新发送记录' }))
 expect(await history.findByText('已读', { exact: true })).toBeVisible()
 expect(history.getByText(/已读于/)).toBeVisible()
})
it('preserves the body and operation key after a failed send so a retry cannot duplicate it', async () => {
 ddc.sendPrivateMessage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR', message: '网络连接失败' }))
 show(); const field = screen.getByRole('textbox', { name: /消息内容/ })
 await userEvent.type(field, '请确认现场安排。')
 await userEvent.click(screen.getByRole('button', { name: '发送私信' }))
 expect(await screen.findByText('网络连接失败')).toBeVisible(); expect(field).toHaveValue('请确认现场安排。')
 const first = ddc.sendPrivateMessage.mock.calls[0]
 await userEvent.click(screen.getByRole('button', { name: '发送私信' }))
 await waitFor(() => expect(field).toHaveValue(''))
 expect(ddc.sendPrivateMessage.mock.calls[1]).toEqual(first)
})
it('does not report a successful send as failed when reading the refreshed history fails', async () => {
 ddc.privateMessages.mockRejectedValue(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: '记录读取失败' }))
 show(); const field = screen.getByRole('textbox', { name: /消息内容/ })
 await userEvent.type(field, '消息仍应发送成功。')
 await userEvent.click(screen.getByRole('button', { name: '发送私信' }))
 await waitFor(() => expect(field).toHaveValue(''))
 expect(screen.getByText('私信已发送')).toBeVisible()
 expect(ddc.sendPrivateMessage).toHaveBeenCalledOnce()
})
