import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, RouterProvider, createMemoryRouter, createRoutesFromElements } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import * as judging from '../src/lib/judging'
import { JudgeProject, JudgeTasks } from '../src/pages/judge/Judging'

vi.mock('../src/session', () => ({ useSession: () => ({ session: {token:'judge'} }) }))
vi.mock('../src/lib/flow')
vi.mock('../src/lib/judging', async importOriginal => ({
  ...await importOriginal(),
  list: vi.fn(),
  score: vi.fn(),
}))

const criteria = [
  { name: '可靠性', max: 30 }, { name: '创意与价值', max: 25 }, { name: '系统集成', max: 20 }, { name: 'AI native', max: 15 }, { name: '复现与展示', max: 10 },
]
const assignment = (project, name, booth, extra = {}) => ({
  project, round: 'prelim',
  snapshot: {
    name, punchline: `${name}的简介`, description: '说明', technologies: ['Robotics'], source: '', demo: '', video: '',
    evidence: { priorWork: '提交的赛前基础', onsiteWork: '提交的现场增量', rdkPlan: 'Robotics 跑通', aiNativePlan: '端到端策略' },
    teamName: `${name}队`, members: ['u1'], files: [], revision: 3,
    ...(booth ? { booth } : {}),
    ...extra.snapshot,
  },
  // Real assignments also carry the CURRENT booth at the top level (set after the
  // snapshot froze); extras can change it or clear it with { booth: null }.
  ...(booth ? { booth } : {}),
  ...extra.assignment,
})
const A2 = { code: 'A2', zone: 'A区' }, A10 = { code: 'A10', zone: 'A区' }, B3 = { code: 'B3', zone: 'B区' }
const list = () => [
  assignment('p2', '甲作品', A10),
  assignment('p1', '乙作品', A2),
  assignment('p3', '丙作品', B3),
  assignment('p4', '丁作品', null),
]
const stubLists = (assignments = list(), myScores = []) => {
  judging.list.mockImplementation(async name => (name === 'assignments' ? { items: assignments } : { items: myScores }))
  flow.state.mockResolvedValue({ role: 'judge', judgeGroup: 'A', criteria, rounds: [] })
}
const showTasks = () => render(<MemoryRouter><ToastProvider><JudgeTasks /></ToastProvider></MemoryRouter>)
// The app runs on a data router (App.jsx), whose blocker asks before leaving unsaved scores.
const showProject = id => showProjectOnDataRouter(id)
const showProjectOnDataRouter = id => {
  const router = createMemoryRouter(
    createRoutesFromElements(<Route path="/judging/:projectId" element={<JudgeProject />} />),
    { initialEntries: [`/judging/${id}`] },
  )
  render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return router
}

beforeEach(() => { vi.resetAllMocks() })
afterEach(() => { vi.restoreAllMocks() })

describe('booth ordering helpers', () => {
  it('sorts booths naturally (A2 before A10) and puts missing booths last', () => {
    expect(judging.sortBooth(list()).map(a => a.snapshot.booth?.code || null)).toEqual(['A2', 'A10', 'B3', null])
    expect(judging.boothZones(list())).toEqual(['A区', 'B区'])
  })
})

it('lists actual assigned tasks in booth order with zone filter tabs', async () => {
  stubLists()
  showTasks()
  const rows = await screen.findAllByRole('row')
  expect(within(rows[1]).getByText('乙作品')).toBeVisible() // A2 first
  expect(within(rows[1]).getByText('A2')).toBeVisible()
  expect(within(rows[2]).getByText('甲作品')).toBeVisible() // A10 after A2
  expect(within(rows.at(-1)).getByText('丁作品')).toBeVisible() // no booth last
  expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['全部4', 'A区2', 'B区1', '未安排展位1'])
  await userEvent.click(screen.getByRole('tab', { name: 'B区1' }))
  const filtered = screen.getAllByRole('row')
  expect(filtered).toHaveLength(2)
  expect(within(filtered[1]).getByText('丙作品')).toBeVisible()
})

it('offers the honest 未安排展位 tab when a task has no booth', async () => {
  stubLists([assignment('p4', '丁作品', null)])
  showTasks()
  expect(await screen.findByText('丁作品')).toBeVisible()
  await userEvent.click(screen.getByRole('tab', { name: '未安排展位1' }))
  expect(screen.getAllByRole('row')).toHaveLength(2)
  // With no booth assigned yet, the 展位 column would only repeat 未安排, so it is left out.
  expect(screen.queryByRole('columnheader', { name: '展位' })).toBeNull()
  // The judge's progress sits beside the title as a headline figure with a bar.
  const progress = within(screen.getByRole('group', { name: '评审进度' }))
  expect(progress.getByRole('progressbar', { name: '评审进度' })).toHaveAttribute('aria-valuemax', '1')
  expect(progress.getByText('剩 1', { exact: false })).toBeVisible()
})

it('counts submitted scores alone and shows a legacy recusal as unscored', async () => {
  stubLists(list(), [
    { project: 'p1', round: 'prelim', status: 'recused', scores: [], version: 1 },
    { project: 'p2', round: 'prelim', status: 'submitted', scores: [0, 0, 0, 0, 0], version: 1 },
  ])
  showTasks()
  expect(await screen.findByText('已评 1 · 剩 3')).toBeVisible()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
  expect(within(screen.getByText('乙作品').closest('tr')).getByText('未评')).toBeVisible()
})

describe('scoring page', () => {
  it('compares the frozen registration snapshot with the submitted evidence in one compact fold', async () => {
    stubLists([assignment('p1', '乙作品', A2, { snapshot: { registrationBaseline: [{ user: 'u1', name: '选手甲', registrationId: 'reg-1234', version: 2, priorWork: '报名原话', onsiteWork: '报名计划', rdkPlan: '', aiNativePlan: '' }] } })])
    showProject('p1')
    const fold = await screen.findByText(/对照报名快照/)
    const card = within(screen.getByRole('region', {name:'开发证据'}))
    for (const text of ['AI native 证据','端到端策略','提交的现场增量','Robotics 跑通','提交的赛前基础']) expect(card.getByText(text)).toBeVisible()
    const comparison = within(fold.closest('details'))
    // Closed by default: the fields are in the DOM but not visible until expanded.
    expect(comparison.getByText('报名原话')).not.toBeVisible()
    await userEvent.click(fold)
    expect(comparison.getByText('报名原话')).toBeVisible()
    expect(screen.getByText('作品提交')).toBeVisible()
    expect(comparison.getByText('提交的赛前基础')).toBeVisible()
    expect(screen.getAllByText(/版本 2/).length).toBe(1)
  })

  it('states neutrally when a snapshot was not saved', async () => {
    stubLists()
    showProject('p1')
    expect(await screen.findByText('无报名快照')).toBeVisible()
  })

  it('uses the assignment current booth and never a stale or cleared snapshot booth', async () => {
    // Own `booth` property wins (changed), and `booth: null` means cleared even though
    // the frozen snapshot still carries the old booth.
    stubLists([
      assignment('p1', '乙作品', A2, { assignment: { booth: { code: 'C9', zone: 'C区' } } }),
      assignment('p3', '丙作品', B3, { assignment: { booth: null } }),
    ])
    showTasks()
    const rows = await screen.findAllByRole('row')
    expect(within(rows[1]).getByText('C9')).toBeVisible()
    // C9 already says C区, so the badge shows the code alone.
    expect(within(rows[1]).queryByText('C区')).toBeNull()
    expect(within(rows[2]).getByText('未安排')).toBeVisible()
    expect(within(rows[2]).queryByText('B3')).toBeNull()
    // The cleared task sorts last and the C zone chip exists instead of the stale one.
    expect(screen.getByRole('tab', { name: 'C区1' })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'B区1' })).toBeNull()
    expect(screen.getByRole('tab', { name: '未安排展位1' })).toBeVisible()
  })


  it('accepts manual scores, adds the total up while typing and never saves an implicit value', async () => {
    stubLists([assignment('p1', '乙作品', A2)])
    showProject('p1')
    const input = await screen.findByLabelText('可靠性 分数')
    expect(input).toHaveValue(null) // an empty number input has no value
    expect(screen.queryByRole('slider')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '暂存' }))
    // Nothing valid yet: the draft save is refused instead of storing zeros or mid values.
    expect(judging.score).not.toHaveBeenCalled()
    await userEvent.type(input, '14')
    await userEvent.type(screen.getByLabelText('创意与价值 分数'), '6')
    expect(screen.getByText('20')).toBeVisible()
    expect(screen.getByText(/已填 2 \/ 5 项/)).toBeVisible()
    // 暂存 only stores a complete score: all five criteria need integers.
    await fillScores(12, 10, 8, 5, 4)
    expect(screen.getByText('已填 5/5')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '暂存' }))
    await waitFor(() => expect(judging.score).toHaveBeenCalledWith('p1', 0, [12, 10, 8, 5, 4], '', false))
  })

  it('guards navigation with unsaved edits and only advances after a successful submit', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p3', '丙作品', B3)])
    judging.score.mockResolvedValue({})
    showProject('p1')
    const next = await screen.findByRole('button', { name: /下一件 · B3/ })
    // Dirty: typing a score arms the guard; the page's own dialog asks, and Esc keeps the judge here.
    await userEvent.type(screen.getByLabelText('可靠性 分数'), '20')
    await userEvent.click(next)
    const ask = await screen.findByRole('dialog', { name: '评分还没有提交' })
    expect(within(ask).getByRole('button', { name: '暂存并继续' })).toBeDisabled() // only four criteria are filled
    expect(within(ask).getByRole('button', { name: '放弃修改' })).toBeEnabled()
    fireEvent(ask, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '评分还没有提交' })).toBeNull())
    expect(screen.getByText('乙作品')).toBeVisible()
    // Clean: the guard is not consulted.
    await userEvent.clear(screen.getByLabelText('可靠性 分数'))
    await userEvent.click(next)
    expect(await screen.findByText('丙作品')).toBeVisible()
    // Last in booth order, but 乙作品 is still unscored: 提交并下一件 wraps back to it.
    await fillScores(18, 10, 8, 5, 4)
    await userEvent.click(screen.getByRole('button', { name: '提交并下一件 →' }))
    const dialog = await screen.findByRole('dialog', { name: '提交评分？' })
    expect(within(dialog).getByText(/下一件 乙作品（A2）/)).toBeVisible()
    await userEvent.click(within(dialog).getByRole('button', { name: '提交并前往下一件' }))
    await waitFor(() => expect(judging.score).toHaveBeenCalledWith('p3', 0, [18, 10, 8, 5, 4], '', true))
    expect(await screen.findByText('乙作品')).toBeVisible()
    // A failing submit keeps the judge on the page with the error explained.
    judging.score.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'STATE_CONFLICT' }))
    await fillScores(19, 10, 8, 5, 4)
    await userEvent.click(screen.getByRole('button', { name: '提交并下一件 →' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: '提交评分？' })).getByRole('button', { name: '提交并前往下一件' }))
    expect(await screen.findByText('操作没有完成')).toBeVisible()
    expect(screen.getByText('乙作品')).toBeVisible()
  })

  it('advances past tasks already submitted, and offers 提交评分 when nothing else is left', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p2', '甲作品', A10), assignment('p3', '丙作品', B3)],
      [{ project: 'p2', round: 'prelim', status: 'submitted', scores: [20, 20, 15, 10, 8], version: 1 }, { project: 'p3', round: 'prelim', status: 'submitted', scores: [20, 20, 15, 10, 8], version: 1 }])
    showProject('p1')
    await screen.findByLabelText('可靠性 分数')
    expect(screen.queryByRole('button', { name: '提交并下一件 →' })).toBeNull()
    expect(screen.getByRole('button', { name: '提交评分' })).toBeVisible()
    // 下一件 still browses the booth order, finished tasks included.
    expect(screen.getByRole('button', { name: /下一件 · A10/ })).toBeVisible()
  })

  it('advances to the next task after a successful submit with no extra confirm, on the data router', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p3', '丙作品', B3)])
    judging.score.mockResolvedValue({})
    const router = showProjectOnDataRouter('p1')
    await screen.findByLabelText('可靠性 分数')
    await fillScores(20, 10, 8, 5, 4)
    await userEvent.click(screen.getByRole('button', { name: '提交并下一件 →' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: '提交评分？' })).getByRole('button', { name: '提交并前往下一件' }))
    // The successful submit carries the judge to the next task without asking about leaving.
    expect(await screen.findByText('丙作品')).toBeVisible()
    expect(router.state.location.pathname).toBe('/judging/p3')
    expect(screen.queryByRole('dialog', { name: '评分还没有提交' })).toBeNull()
  })

  it('keeps the judge on the task when the submit fails, still guarded, on the data router', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p3', '丙作品', B3)])
    judging.score.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'STATE_CONFLICT' }))
    const router = showProjectOnDataRouter('p1')
    await screen.findByLabelText('可靠性 分数')
    await fillScores(19, 10, 8, 5, 4)
    await userEvent.click(screen.getByRole('button', { name: '提交并下一件 →' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: '提交评分？' })).getByRole('button', { name: '提交并前往下一件' }))
    expect(await screen.findByText('操作没有完成')).toBeVisible()
    expect(router.state.location.pathname).toBe('/judging/p1')
    // A blocked navigation is still asked about: staying keeps the edits; 暂存并继续 saves a draft and moves on.
    router.navigate('/judging/p3')
    const ask = await screen.findByRole('dialog', { name: '评分还没有提交' })
    fireEvent(ask, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '评分还没有提交' })).toBeNull())
    expect(screen.getByText('乙作品')).toBeVisible()
    expect(screen.getByLabelText('可靠性 分数')).toHaveValue(19)
  })

  it('keeps recused tasks out of the previous/next navigation', async () => {
    stubLists(
      [assignment('p1', '乙作品', A2), assignment('p2', '已回避', { code: 'A5', zone: 'A区' }), assignment('p3', '丙作品', B3)],
      [{ project: 'p2', round: 'prelim', status: 'recused', comment: '同事团队', version: 1 }],
    )
    showProject('p1')
    expect(await screen.findByRole('button', { name: /下一件 · B3/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /下一件 · A5/ })).toBeNull()
  })
})

// 提交/暂存 need all five criteria; type the given integer into each score input.
async function fillScores(...values) {
  const names = ['可靠性', '创意与价值', '系统集成', 'AI native', '复现与展示']
  for (const [i, name] of names.entries()) { const input = screen.getByLabelText(`${name} 分数`); await userEvent.clear(input); await userEvent.type(input, String(values[i])) }
}


it('keeps all four submitted evidence fields visible for a legacy assignment without a baseline', async () => {
  stubLists([assignment('legacy', '既有作品', A2, { snapshot: { registrationBaseline: [] } })])
  showProject('legacy')
  const fold = await screen.findByText(/对照报名快照/)
  await userEvent.click(fold)
  expect(screen.getByText('无报名快照')).toBeVisible()
  for (const text of ['提交的赛前基础', '提交的现场增量', 'Robotics 跑通', '端到端策略']) expect(within(fold.closest('details')).getByText(text)).toBeVisible()
})

describe('judge page fixes', () => {
  it('tells a judge with no tasks at all apart from an empty zone, and stacks tasks into cards on a phone', async () => {
    stubLists([])
    const view = showTasks()
    expect(await screen.findByText('还没有分配给你的作品')).toBeVisible()
    view.unmount()
    stubLists()
    showTasks()
    const table = (await screen.findByText('乙作品')).closest('table')
    expect(table).toHaveClass('table--stack')
    expect(within(table).getAllByText('乙作品队')[0].closest('td')).toHaveAttribute('data-label', '团队')
    await userEvent.click(screen.getByRole('tab', { name: /未安排展位/ }))
    expect(within(table.closest('.card')).queryByText('这个分区没有作品')).toBeNull()
  })

  it('reads a submitted sheet as text and a legacy recusal as unscored, with no inputs left', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p3', '丙作品', B3)], [
      { project: 'p1', round: 'prelim', status: 'submitted', scores: [24, 20, 15, 11, 8], comment: '完整度高', version: 2 },
      { project: 'p3', round: 'prelim', status: 'recused', comment: '同事团队', version: 1 },
    ])
    const router = showProject('p1')
    const sheet = (await screen.findByRole('heading', { name: '评分' })).closest('aside')
    expect(within(sheet).queryAllByRole('spinbutton')).toHaveLength(0)
    expect(within(sheet).queryByRole('textbox')).toBeNull()
    expect(within(sheet).getByText('78')).toBeVisible()
    expect([...sheet.querySelectorAll('.score-readout dd')].map(d => d.textContent)).toEqual(['24 / 30', '20 / 25', '15 / 20', '11 / 15', '8 / 10'])
    expect(within(sheet).getByText('完整度高')).toBeVisible()
    await router.navigate('/judging/p3')
    const recused = (await screen.findByText('未评分')).closest('aside')
    expect(screen.queryByRole('button', { name: '回避' })).toBeNull()
    expect(within(recused).queryAllByRole('spinbutton')).toHaveLength(0)
  })

  it('offers 暂存并继续 when leaving complete unsaved scores, saving a draft and moving on', async () => {
    stubLists([assignment('p1', '乙作品', A2), assignment('p3', '丙作品', B3)])
    judging.score.mockResolvedValue({})
    const router = showProject('p1')
    await screen.findByLabelText('可靠性 分数')
    await fillScores(20, 10, 8, 5, 4)
    router.navigate('/judging/p3')
    const ask = await screen.findByRole('dialog', { name: '评分还没有提交' })
    await userEvent.click(within(ask).getByRole('button', { name: '暂存并继续' }))
    await waitFor(() => expect(judging.score).toHaveBeenCalledWith('p1', 0, [20, 10, 8, 5, 4], '', false))
    expect(await screen.findByText('丙作品')).toBeVisible()
  })

  it('wraps a long link between path parts and hides the registration ID from judges', async () => {
    stubLists([assignment('p1', '乙作品', A2, { snapshot: { source: 'https://github.com/example/hobot_sensors', registrationBaseline: [{ user: 'u1', name: '选手甲', registrationId: 'reg-1234', priorWork: '报名时' }] } })])
    showProject('p1')
    const link = await screen.findByRole('link', { name: 'https://github.com/example/hobot_sensors' })
    expect(link).toHaveClass('link-break')
    expect(link.querySelectorAll('wbr').length).toBeGreaterThan(3)
    expect(screen.queryByText('reg-1234')).toBeNull()
  })
})

describe('judge page polish', () => {
  it('shows a booth zone only when the code does not already carry it', async () => {
    const { zoneInCode } = await import('../src/components/Booth')
    expect(zoneInCode('A区', 'A-02')).toBe(true)
    expect(zoneInCode('A区', 'A10')).toBe(true)
    expect(zoneInCode('A区', '26')).toBe(false)
    expect(zoneInCode('', 'A-02')).toBe(false)
    stubLists([assignment('p1', '乙作品', { code: 'A-02', zone: 'A区' }), assignment('p5', '戊作品', { code: '26', zone: '东区' })])
    showTasks()
    const rows = await screen.findAllByRole('row')
    expect(within(rows[1]).queryByText('东区')).toBeVisible()
    expect(within(rows[2]).queryByText('A区')).toBeNull()
  })

  it('marks a draft total in the list and a locked draft on the sheet', async () => {
    stubLists([assignment('p1', '乙作品', A2)], [{ project: 'p1', round: 'prelim', status: 'draft', scores: [20, 10, 8, 5, 4], comment: '', version: 1 }])
    const view = showTasks()
    expect(await screen.findByText('草稿', { exact: false, selector: 'small' })).toBeVisible()
    view.unmount()
    flow.state.mockResolvedValue({ role: 'judge', judgeGroup: 'A', criteria, rounds: [{ round: 'prelim', status: 'closed' }] })
    showProject('p1')
    expect(await screen.findByText('草稿，未提交')).toBeVisible()
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0)
  })

  it('previews an attached image in the page and leaves empty links out', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:cover'); URL.revokeObjectURL = vi.fn()
    flow.fileBlob.mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    stubLists([assignment('p1', '乙作品', A2, { snapshot: { files: [{ _id: 'f1', name: '封面.png', size: 2048 }, { _id: 'f2', name: '说明.pdf', size: 1024 }], source: '', demo: '', video: '' } })])
    showProject('p1')
    await screen.findByText('封面.png')
    expect(screen.getAllByRole('button', { name: '预览' })).toHaveLength(1)
    expect(screen.queryByText('演示链接')).toBeNull()
    expect(screen.getByRole('heading', { name: '附件' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: '预览' }))
    expect(await screen.findByRole('img', { name: '封面.png' })).toHaveAttribute('src', 'blob:cover')
    expect(flow.fileBlob).toHaveBeenCalledWith('f1', '封面.png')
  })
})

it('opens on scoring, switches material views, applies presets and advances keyboard focus', async () => {
  stubLists()
  showProject('p1')
  const scoreTab = await screen.findByRole('button', { name: /现场打分/ })
  expect(scoreTab).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: /作品资料/ }))
  expect(document.querySelector('.judge-layout')).toHaveAttribute('data-section', 'materials')
  await userEvent.click(scoreTab)
  const preset = screen.getByRole('button', { name: '优秀 26' }), input = screen.getByLabelText('可靠性 分数')
  await userEvent.click(preset)
  expect(input).toHaveValue(26)
  expect(preset).toHaveAttribute('aria-pressed', 'true')
  await userEvent.clear(input)
  await userEvent.type(input, '23{Enter}')
  expect(screen.getByLabelText('创意与价值 分数')).toHaveFocus()
  expect(preset).toHaveAttribute('aria-pressed', 'false')
})

it('links to the first pending booth and filters submitted rows while keeping drafts', async () => {
  stubLists(list(), [{ round:'prelim', project:'p1', status:'submitted', scores:[1,2,3,4,5] }, { round:'prelim', project:'p2', status:'draft', scores:[1,2,3,4,5] }])
  showTasks()
  expect(await screen.findByRole('link', {name:'继续评分 · A10 →'})).toHaveAttribute('href','/judging/p2')
  expect(screen.getByRole('link',{name:'查看草稿'})).toHaveAttribute('href','/judging/p2')
  await userEvent.click(screen.getByRole('checkbox',{name:/只看未评/}))
  expect(screen.queryByText('乙作品')).toBeNull()
  expect(screen.getByText('甲作品')).toBeVisible()
})

it('opens the authenticated snapshot cover and releases its URL when leaving the project', async () => {
  const file = { _id: 'cover', name: '机器人.png', size: 1024 }
  stubLists([assignment('p1', '乙作品', A2, { snapshot: { coverFileId: file._id, files: [file] } }), assignment('p2', '甲作品', A10)])
  URL.createObjectURL = vi.fn().mockReturnValueOnce('blob:thumbnail').mockReturnValueOnce('blob:preview')
  URL.revokeObjectURL = vi.fn()
  flow.fileBlob.mockResolvedValue(new Blob(['image']))
  showProject('p1')
  const cover = await screen.findByRole('button', { name: '查看作品封面' })
  expect(within(cover).getByRole('img')).toHaveAttribute('src', 'blob:thumbnail')
  expect(flow.fileBlob).toHaveBeenCalledWith(file._id, file.name)
  await userEvent.click(cover)
  const dialog = await screen.findByRole('dialog', { name: file.name })
  expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:preview')
  await userEvent.keyboard('{Escape}')
  await userEvent.click(screen.getByRole('button', { name: /^下一件/ }))
  expect(screen.queryByRole('button', { name: '查看作品封面' })).toBeNull()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail')
})
