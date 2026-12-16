import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import * as judging from '../src/lib/judging'
import JudgingAdmin from '../src/pages/admin/JudgingAdmin'

vi.mock('../src/session', () => ({ useSession: () => ({ me: { name: '组织者' }, access: { admin: true } }) }))
vi.mock('../src/lib/flow')
vi.mock('../src/lib/judging', async original => ({ ...await original(), list: vi.fn(), tasks: vi.fn(), publication: vi.fn(), publish: vi.fn() }))
let failEndpoint
beforeEach(() => {
  vi.resetAllMocks(); failEndpoint = null
  flow.state.mockResolvedValue({ rounds: [{round:'prelim', status:'closed'}] })
  flow.projects.mockResolvedValue({ items: [] }); flow.teams.mockResolvedValue({ items: [] })
  judging.tasks.mockResolvedValue({ items: [], pages: 1, workload: [] })
  judging.publication.mockImplementation(async () => { if (failEndpoint === 'publication') throw new Error('网络中断'); return { published: false, version: 0 } })
  judging.list.mockImplementation(async name => {
    if (name === failEndpoint) throw new Error('网络中断')
    return { items: name === 'results/prelim' ? [{ project: 'p1', name: '可恢复结果', rank: 1, total: 88, complete: true, groups: [] }] : [] }
  })
})
const show = (tab = 'results') => {
  const router = createMemoryRouter([
    { path: '/admin/judging', element: <><Link to="/next">离开评审</Link><JudgingAdmin /></> },
    { path: '/next', element: <p>已离开评审</p> },
  ], { initialEntries: [`/admin/judging?tab=${tab}`] })
  const view = render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return { router, ...view }
}
it.each(['results/prelim', 'publication'])('recovers a failed %s request from 结果与公示', async endpoint => {
  failEndpoint = endpoint; show('results')
  expect(await screen.findByText('无法加载结果与公示')).toBeVisible()
  expect(screen.queryByText('加载中…')).toBeNull()
  failEndpoint = null
  await userEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByRole('table', { name: /初赛结果/ })).toHaveTextContent('可恢复结果')
  expect(screen.queryByText('无法加载结果与公示')).toBeNull()
})

it('loads and updates the saved publication fields', async () => {
  judging.publication.mockResolvedValue({ published: true, round: 'prelim', version: 3, publicFields: { showRank: false, showScore: true } })
  show()
  const rank = await screen.findByLabelText('公开显示名次')
  expect(rank).not.toBeChecked()
  const score = screen.getByLabelText('公开显示总分')
  expect(score).toBeChecked()
  await userEvent.click(rank)
  await userEvent.click(score)
  await userEvent.click(screen.getByRole('button', { name: '更新公示设置' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '公示' }))
  await waitFor(() => expect(judging.publish).toHaveBeenCalledWith('prelim', true, 3, { showRank: true, showScore: false }))
})
