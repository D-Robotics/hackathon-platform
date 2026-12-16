import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import Team from '../src/pages/Team'

vi.mock('../src/lib/flow')

const member = (user, name, extra = {}) => ({ user, name, ...extra })
const team = (overrides = {}) => ({
  _id: 't1', name: '青橙小队', description: '做一台桌面分拣机器人', count: 2, owner: 'u1', ownerName: '选手甲',
  isOwner: true, complete: false, candidates: [], recruitment: '机械结构',
  members: [member('u1', '选手甲', { skills: ['算法 / 模型'], role: '推理部署' }), member('u2', '示例选手八', { skills: ['嵌入式'], role: '' })],
  ...overrides,
})
const state = overrides => ({ eligible: true, user: 'u1', maxTeamSize: 4, myTeam: team(overrides), pendingTeams: [], project: null, files: [] })
const empty = { eligible: true, user: 'u1', maxTeamSize: 4, myTeam: null, pendingTeams: [] }
const page = (items, total = items.length) => ({ items, pagination: { total, limit: 20, page: 1, hasMore: false } })
const show = () => render(<MemoryRouter><ToastProvider><Team /></ToastProvider></MemoryRouter>)

beforeEach(() => {
  vi.resetAllMocks()
  flow.state.mockResolvedValue(empty)
  flow.teams.mockResolvedValue(page([]))
  flow.editTeam.mockResolvedValue({})
  flow.createTeam.mockResolvedValue({})
  flow.cancelApplication.mockResolvedValue({})
})
afterEach(() => vi.useRealTimers())

it('renders member skills and division from the API data and a dashed open slot while recruiting', async () => {
  flow.state.mockResolvedValue(state())
  show()
  expect(await screen.findByText('青橙小队')).toBeVisible()
  const cards = [...document.querySelectorAll('.member-card')]
  expect(within(cards[0]).getByText('算法 / 模型')).toBeVisible()
  expect(within(cards[0]).getByText('分工：推理部署')).toBeVisible()
  expect(within(cards[1]).getByText('嵌入式')).toBeVisible()
  expect(cards[1]).not.toHaveTextContent('分工：')
  const slot = document.querySelector('.member-card--open')
  expect(slot).toHaveTextContent('空缺席位（2 / 4）')
  expect(slot).toHaveTextContent('寻觅：机械结构')
})

it('sends recruitment and division for current members only when editing', async () => {
  flow.state.mockResolvedValue(state())
  show()
  await userEvent.click(await screen.findByRole('button', { name: /编辑团队资料/ }))
  // The label also carries the counter text, so match it with a fragment.
  const recruitment = screen.getByLabelText(/招募方向/)
  await userEvent.clear(recruitment)
  await userEvent.type(recruitment, '机械结构与 3D 打印')
  await userEvent.type(screen.getByLabelText('示例选手八 的分工'), '底盘电控')
  await userEvent.click(screen.getByRole('button', { name: '保存', exact: true }))
  await waitFor(() => expect(flow.editTeam).toHaveBeenCalled())
  const [teamId, name, description, extra] = flow.editTeam.mock.calls[0]
  expect([teamId, name, description]).toEqual(['t1', '青橙小队', '做一台桌面分拣机器人'])
  expect(extra.recruitment).toBe('机械结构与 3D 打印')
  // Only current members, and blank roles are omitted.
  expect(extra.memberRoles).toEqual([{ user: 'u1', role: '推理部署' }, { user: 'u2', role: '底盘电控' }])
  // Cancelling reopens the form filled from the saved team, roles included.
  await userEvent.click(await screen.findByRole('button', { name: /编辑团队资料/ }))
  await userEvent.click(screen.getByRole('button', { name: '取消' }))
  await userEvent.click(screen.getByRole('button', { name: /编辑团队资料/ }))
  expect(screen.getByLabelText(/招募方向/)).toHaveValue('机械结构')
  expect(screen.getByLabelText('示例选手八 的分工')).toHaveValue('')
})

it('searches the hall with a debounced query, keeps 仅看可加入 on by default and resets the page', async () => {
  show()
  // The first list load runs on real timers; fake timers start afterwards so
  // findByText's polling cannot deadlock against them.
  await screen.findByText('加入已有团队')
  expect(flow.teams.mock.calls.at(-1)[0]).toMatchObject({ page: 1, q: '', onlyOpen: 'true' })
  vi.useFakeTimers()
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索队名、方向或招募需求' }), { target: { value: '机械' } })
  // The query is debounced: nothing new fires before the 400 ms elapse.
  expect(flow.teams.mock.calls.at(-1)[0].q).toBe('')
  await act(async () => { vi.advanceTimersByTime(400) })
  expect(flow.teams.mock.calls.at(-1)[0]).toMatchObject({ page: 1, q: '机械', onlyOpen: 'true' })
  // Turning the toggle off drops onlyOpen and returns to page one.
  fireEvent.click(screen.getByRole('checkbox', { name: /仅看可加入/ }))
  await act(async () => {})
  expect(flow.teams.mock.calls.at(-1)[0]).toMatchObject({ page: 1, q: '机械' })
  expect(flow.teams.mock.calls.at(-1)[0].onlyOpen).toBeUndefined()
})

it('shows only the newest hall response when a slower request resolves late', async () => {
  const pageOf = (n, items) => ({ items, pagination: { total: 25, limit: 20, page: n, hasMore: n === 1 } })
  flow.teams.mockImplementation(params => params.page === 1
    ? new Promise(resolve => setTimeout(() => resolve(pageOf(1, [{ _id: 't1', name: '第一页的队', count: 1, ownerName: '选手乙' }])), 100))
    : Promise.resolve(pageOf(2, [{ _id: 't2', name: '第二页的队', count: 1, ownerName: '示例选手9' }])))
  show()
  await screen.findByText('第一页的队')
  await userEvent.click(screen.getByRole('button', { name: '下一页' }))
  // The late page-1 response loses to the newer page-2 request.
  await screen.findByText('第二页的队')
  await waitFor(() => expect(screen.queryByText('第一页的队')).toBeNull())
})

it('pins my own pending applications with withdraw even when they are off the current page', async () => {
  flow.state.mockResolvedValue({ ...empty, pendingTeams: [{ _id: 't9', name: '已在别处申请的队', count: 2, ownerName: '选手甲', applied: true }] })
  flow.teams.mockResolvedValue(page([{ _id: 't2', name: '大厅里的队', count: 1, ownerName: '选手乙', description: '', applied: false }]))
  show()
  const pinned = await screen.findByRole('region', { name: '我发出的入队申请' })
  expect(within(pinned).getByText('已在别处申请的队')).toBeVisible()
  await userEvent.click(within(pinned).getByRole('button', { name: '撤回申请' }))
  await waitFor(() => expect(flow.cancelApplication).toHaveBeenCalledWith('t9'))
  // The pinned team would not appear in the hall list again (the pinned card is an
  // .inbox too, so the check is scoped to the hall region).
  const hall = screen.getByRole('region', { name: /加入已有团队/ }).closest('section')
  expect(within(hall).queryByText('已在别处申请的队')).toBeNull()
  expect(within(hall).getByText('大厅里的队')).toBeVisible()
})

it('opens creation from the page header before the hall list', async () => {
  show()
  await screen.findByText('加入已有团队')
  // Collapsed by default, and the hall list is the primary (first) column.
  expect(screen.queryByLabelText(/^队名/)).toBeNull()
  const list = screen.getByRole('region', { name: /加入已有团队/ }).closest('section')
  const create = screen.getByRole('button', { name: /创建团队/ })
  expect(create.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: /创建团队/ }))
  await userEvent.type(screen.getByLabelText(/^队名/), '新队伍')
  await userEvent.type(screen.getByLabelText(/招募方向/), '前端可视化')
  await userEvent.click(screen.getByRole('button', { name: '创建团队', exact: true }))
  await waitFor(() => expect(flow.createTeam).toHaveBeenCalledWith('新队伍', '', '前端可视化'))
})

it('hides every membership mutation and the edit entry once the team is permanently locked', async () => {
  flow.state.mockResolvedValue(state({ permanentLocked: true, complete: true, candidates: [{ user: 'u9', name: '周末', message: '想加入', skills: ['机械结构'], org: '同济大学' }] }))
  show()
  expect(await screen.findByText('团队已永久锁定')).toBeVisible()
  expect(screen.getByText(/2 \/ 4 人 · 已永久锁定/)).toBeVisible()
  for (const label of ['编辑团队资料', '解锁团队', '解散团队', '接受', '拒绝']) expect(screen.queryByRole('button', { name: label })).toBeNull()
  // The locked copy no longer suggests unlocking as a way out.
  expect(screen.queryByText(/需要调整时先解锁/)).toBeNull()
})

it('shows candidate skills and organisation next to the message', async () => {
  flow.state.mockResolvedValue(state({ candidates: [{ user: 'u9', name: '周末', message: '带了灵巧手 CAD', skills: ['机械结构', '嵌入式'], org: '同济大学' }] }))
  show()
  const card = (await screen.findByText('带了灵巧手 CAD')).closest('li')
  expect(within(card).getByText('同济大学')).toBeVisible()
  expect(within(card).getByText('机械结构')).toBeVisible()
  expect(within(card).getByText('嵌入式')).toBeVisible()
})

it('keeps a read-only 查看作品 CTA and neutral copy when judging has locked the project', async () => {
  flow.state.mockResolvedValue({ ...state(), project: { name: '分拣机器人', ddcPublicationStatus: 'draft', ddcJudgingLocked: true }, window: { closedForJudging: true } })
  show()
  // The captain's project card routes to a read-only view, never to editing.
  const cta = await screen.findByRole('link', { name: /查看作品/ })
  expect(cta).toHaveAttribute('href', '/project')
  expect(screen.queryByRole('link', { name: /继续编辑作品/ })).toBeNull()
})

it('shows only the lock, without claiming a deadline, when the submission window is unpublished', async () => {
  flow.state.mockResolvedValue({ ...state({ permanentLocked: true, complete: true }), project: { name: '分拣机器人', ddcPublicationStatus: 'published' }, window: null })
  show()
  expect(await screen.findByText('团队已永久锁定')).toBeVisible()
  expect(screen.queryByText(/作品当前不可修改/)).toBeNull()
  expect(screen.queryByText(/提交期已结束/)).toBeNull()
})

it('opens captain transfer on demand and cancels without changing the team', async () => {
  flow.state.mockResolvedValue(state())
  show()
  await screen.findByText('青橙小队')
  expect(screen.queryByRole('combobox', { name: '移交给' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '移交队长', exact: true }))
  const dialog = screen.getByRole('dialog', { name: '移交队长' })
  expect(within(dialog).getByRole('button', { name: '下一步' })).toBeDisabled()
  await userEvent.selectOptions(within(dialog).getByRole('combobox'), 'u2')
  await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(flow.transferCaptain).not.toHaveBeenCalled()
  expect(screen.queryByRole('combobox', { name: '移交给' })).not.toBeInTheDocument()
})
