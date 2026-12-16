import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { Pager } from '../src/pages/admin/useApplications'
import Applications from '../src/pages/admin/Applications'
import * as ddc from '../src/lib/ddc'

vi.mock('../src/lib/ddc')
const session = vi.hoisted(() => ({ me: { id: 'reviewer-a' }, access: { admin: false, staff: true, permissions: { review: true } } }))
vi.mock('../src/session', () => ({ useSession: () => session }))
const row = (id, recommendations = [], extra = {}) => ({ id, user: 'participant-' + id, status: 'pending', version: 1, details: { name: id, skills: [] }, history: [], notes: [], recommendations, ...extra })
const list = (rows, p = 1, total = rows.length) => ({ applications: rows, pagination: { page: p, limit: 20, total, hasMore: p * 20 < total } })
beforeEach(() => {
  vi.resetAllMocks()
  session.me = { id: 'reviewer-a' }
  ddc.applicationCounts.mockResolvedValue(null)
  ddc.applications.mockResolvedValue(list([]))
})
function show(path = '/admin/applications') {
  const router = createMemoryRouter([{ path: '/admin/applications', element: <Applications /> }], { initialEntries: [path] })
  const view = render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return { router, ...view }
}
const applicant = name => screen.getByRole('link', { name: '查看 ' + name }).closest('tr')

it('filters my reviewed and unreviewed applications from the toolbar without adding row markers', async () => {
  const mine = row('甲', [{ user: 'reviewer-a', name: '邀请备注甲', decision: 'accepted' }]), other = row('乙')
  ddc.applications.mockImplementation(async f => list(f.myReview === 'reviewed' ? [mine] : f.myReview === 'unreviewed' ? [other] : [mine, other]))
  const { router } = show(); await screen.findByRole('link', { name: '查看 甲' })
  const filter = screen.getByRole('group', { name: '我的审核' })
  expect(within(filter).getByRole('button', { name: '全部', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(within(filter).getByRole('button', { name: '我已审核' }))
  await waitFor(() => expect(screen.queryByRole('link', { name: '查看 乙' })).toBeNull())
  expect(router.state.location.search).toContain('myReview=reviewed')
  expect(within(applicant('甲')).getByText('邀请备注甲')).toBeVisible()
  expect(screen.queryByRole('status', { name: '我的审核状态' })).toBeNull()
  await userEvent.click(within(filter).getByRole('button', { name: '我未审核' }))
  await screen.findByRole('link', { name: '查看 乙' })
  expect(screen.queryByRole('link', { name: '查看 甲' })).toBeNull()
  await userEvent.click(within(filter).getByRole('button', { name: '全部', exact: true }))
  await screen.findByRole('link', { name: '查看 甲' })
  expect(router.state.location.search).not.toContain('myReview')
})

it('resets to page one on personal filter changes and keeps all filters for list, counts and detail links', async () => {
  ddc.applications.mockImplementation(async f => list([row(f.myReview === 'unreviewed' ? '未审' : '已审')], f.page, 240))
  const { router } = show('/admin/applications?status=pending&stage=review&suggestion=accepted&sort=votes&q=robot&myReview=reviewed&page=3')
  await screen.findByRole('link', { name: '查看 已审' })
  await userEvent.click(within(screen.getByRole('group', { name: '我的审核' })).getByRole('button', { name: '我未审核' }))
  const link = await screen.findByRole('link', { name: '查看 未审' })
  expect(router.state.location.search).not.toContain('page=3')
  expect(link.getAttribute('href')).toContain('myReview=unreviewed')
  await waitFor(() => expect(ddc.applications).toHaveBeenLastCalledWith(expect.objectContaining({myReview:'unreviewed',page:1,suggestion:'accepted',sort:'votes',q:'robot'})))
  await waitFor(() => expect(ddc.applicationCounts).toHaveBeenLastCalledWith(expect.objectContaining({myReview:'unreviewed',q:'robot'})))
  await userEvent.click(screen.getByRole('tab', { name: '已录取' }))
  await waitFor(() => expect(ddc.applications).toHaveBeenLastCalledWith(expect.objectContaining({myReview:'unreviewed',status:'accepted',page:1})))
})

it('keeps filters while clicking a page or jumping by keyboard and returns to the list top', async () => {
  ddc.applications.mockImplementation(async filters => list([row('第' + filters.page + '页')], filters.page, 240))
  const { router } = show('/admin/applications?status=pending&stage=review&suggestion=accepted&sort=votes&q=robot&myReview=unreviewed')
  await screen.findByRole('link', { name: '查看 第1页' })
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
  await userEvent.click(screen.getByRole('button', { name: '第 3 页', exact: true }))
  await screen.findByRole('link', { name: '查看 第3页' })
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }))
  expect(router.state.location.search).toContain('page=3')
  expect(router.state.location.search).toContain('suggestion=accepted')
  expect(router.state.location.search).toContain('sort=votes')
  expect(router.state.location.search).toContain('q=robot')
  expect(router.state.location.search).toContain('myReview=unreviewed')
  await userEvent.type(screen.getByRole('spinbutton', { name: '跳转到页码' }), '9{Enter}')
  await screen.findByRole('link', { name: '查看 第9页' })
  expect(router.state.location.search).toContain('page=9')
  await waitFor(() => expect(ddc.applications).toHaveBeenLastCalledWith(expect.objectContaining({ page: 9, q: 'robot', suggestion: 'accepted', sort: 'votes' })))
})

it('rejects empty, zero, fractional and out-of-range page inputs and blocks loading clicks', async () => {
  const onPage = vi.fn(), p = { page: 5, total: 1000, limit: 20, hasMore: true }
  const view = render(<Pager direct pagination={p} onPage={onPage} />)
  const input = screen.getByRole('spinbutton', { name: '跳转到页码' }), jump = screen.getByRole('button', { name: '跳转', exact: true })
  expect(jump).toBeDisabled()
  for (const value of ['0', '1.5', '51']) { await userEvent.clear(input); await userEvent.type(input, value); expect(jump).toBeDisabled() }
  await userEvent.clear(input); await userEvent.type(input, '50'); await userEvent.click(jump); expect(onPage).toHaveBeenLastCalledWith(50)
  view.rerender(<Pager direct pagination={p} onPage={onPage} loading />)
  expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled()
  expect(input).toBeDisabled()
})

it('shows first and last pages without rendering hundreds of page buttons', async () => {
  const onPage = vi.fn()
  render(<Pager direct pagination={{ page: 500, total: 20000, limit: 20, hasMore: true }} onPage={onPage} />)
  expect(screen.getByRole('button', { name: '第 1 页', exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: '第 1000 页', exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: '第 500 页', exact: true })).toHaveAttribute('aria-current', 'page')
  expect(screen.getAllByRole('button').length).toBeLessThan(12)
  await userEvent.click(screen.getByRole('button', { name: '第 1000 页', exact: true })); expect(onPage).toHaveBeenCalledWith(1000)
})
