import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { BoothBadge } from '../src/components/Booth'
import * as flow from '../src/lib/flow'
import TeamDetail from '../src/pages/admin/TeamDetail'

vi.mock('../src/lib/flow')

const team = (overrides = {}) => ({
  _id: 't1', name: '青橙小队', description: '简介', complete: false, count: 2, owner: 'u1', ownerName: '选手甲',
  members: [{ user: 'u1', name: '选手甲', role: '推理部署' }, { user: 'u2', name: '示例选手八' }], candidates: [],
  recruitment: '机械结构', booth: { code: 'a-26', zone: 'A区' }, ...overrides,
})
const project = { _id: 'p1', name: '作品', ddcRevision: 1, ddcEvidence: {} }
const stub = (t = team(), p = project) => {
  flow.teams.mockResolvedValue({ items: [t], pagination: { total: 1 } })
  flow.projects.mockResolvedValue({ items: p ? [p] : [], pagination: { total: p ? 1 : 0 } })
  flow.projectFiles.mockResolvedValue({ items: [], pagination: { total: 0 } })
}
// A data router, as in the app: the team page guards unsaved edits with useBlocker.
const show = () => render(
  <ToastProvider>
    <RouterProvider router={createMemoryRouter([{ path: '/admin/teams/:id', element: <TeamDetail /> }], { initialEntries: ['/admin/teams/t1'] })} />
  </ToastProvider>,
)

beforeEach(() => {
  vi.resetAllMocks()
  flow.setBooth.mockResolvedValue({})
  flow.editTeam.mockResolvedValue({})
})

it('renders the booth code with its zone and nothing at all without a booth', () => {
  const { container, rerender } = render(<BoothBadge booth={{ code: 'A-26', zone: 'A区 26号' }} />)
  expect(container.firstChild).toHaveTextContent('A-26')
  expect(container.firstChild).toHaveTextContent('A区 26号')
  rerender(<BoothBadge booth={null} />)
  expect(container.firstChild).toBeNull()
  rerender(<BoothBadge booth={{ code: '', zone: 'A区' }} />)
  expect(container.firstChild).toBeNull()
})

it('edits the booth through team.setBooth, uppercasing the code and clearing when empty', async () => {
  stub()
  show()
  const code = await screen.findByLabelText('展位编号')
  expect(code).toHaveValue('a-26')
  await userEvent.clear(code)
  await userEvent.type(code, 'b-07')
  await userEvent.type(screen.getByLabelText('展位分区'), '西区')
  await userEvent.click(screen.getByRole('button', { name: '保存展位' }))
  await waitFor(() => expect(flow.setBooth).toHaveBeenCalledWith('t1', 'B-07', 'A区西区'))
  // Clearing the code clears the booth entirely.
  await userEvent.clear(screen.getByLabelText('展位编号'))
  await userEvent.clear(screen.getByLabelText('展位分区'))
  await userEvent.click(screen.getByRole('button', { name: '保存展位' }))
  await waitFor(() => expect(flow.setBooth).toHaveBeenLastCalledWith('t1', '', ''))
})

it('keeps the booth editor available after a permanent lock but removes unlock and mutations', async () => {
  stub(team({ permanentLocked: true, complete: true }), { ...project, ddcPublicationStatus: 'published' })
  show()
  expect(await screen.findByText('团队已永久锁定')).toBeVisible()
  // Unlock, transfer and accepting stay visible but greyed, each with its reason for screen readers.
  for (const name of ['解锁团队', '移交队长']) { expect(screen.getByRole('button', { name })).toBeDisabled(); expect(screen.getByRole('button', { name })).toHaveAccessibleDescription('作品提交后团队已永久锁定') }
  for (const b of within(screen.getByRole('region', { name: '青橙小队' }).parentElement).queryAllByRole('button', { name: '接受' })) expect(b).toBeDisabled()
  // Logistics stay editable.
  expect(screen.getByLabelText('展位编号')).toBeEnabled()
  // Division shows next to each member.
  expect(screen.getByText('推理部署')).toBeVisible()
})
