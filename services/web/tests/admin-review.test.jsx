import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Applications from '../src/pages/admin/Applications'
import ApplicationDetail from '../src/pages/admin/ApplicationDetail'

vi.mock('../src/lib/ddc')
let access = { admin: true }
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'org' }, access }) }))
const app = (id, extra = {}) => ({ id, user: 'u' + id, status: 'pending', stage: null, version: 1, details: { name: id, skills: [] }, history: [], notes: [], ...extra })
const replaceText = async (input, text) => { await userEvent.clear(input); await userEvent.type(input, text) }
const page = rows => ({ applications: rows, pagination: { page: 1, limit: 20, total: rows.length, hasMore: false } })
function show(path = '/admin/applications/a') {
  const router = createMemoryRouter([{ path: '/admin', element: <Applications /> }, { path: '/admin/applications/:id', element: <ApplicationDetail /> }], { initialEntries: [path] })
  render(<ToastProvider><RouterProvider router={router} /></ToastProvider>)
  return router
}
beforeEach(() => {
  access = { admin: true }
  vi.resetAllMocks()
  ddc.applications.mockResolvedValue(page([app('a')]))
  ddc.applicationDetail.mockImplementation(async id => app(id))
  ddc.applicationNeighbors.mockImplementation(async id => ({ prev: null, next: id === 'a' ? { id: 'b', page: 1 } : null, position: 1, total: 2, page: 1 }))
})

it('keeps accepted applications read-only for review staff except internal notes', async () => {
  access = { admin: false, staff: true, permissions: { review: true } }
  ddc.applicationDetail.mockResolvedValue(app('a', { status: 'accepted' }))
  show()
  expect(await screen.findByRole('button', { name: '保存备注' })).toBeVisible()
  expect(screen.queryByRole('button', { name: '重新审核' })).toBeNull()
  expect(screen.queryByRole('button', { name: '修正来源' })).toBeNull()
  expect(screen.queryByRole('button', { name: '标记放弃参赛' })).toBeNull()
})

it('lists every stage as a tab with one counts request and clears incompatible stage filters', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 7, status: { pending: 4, accepted: 3 }, stage: { initial: 2, interview: 1, waitlist: 1 } })
  const router = show('/admin?status=pending&stage=interview&q=a')
  await screen.findByRole('link', { name: '查看 a' })
  expect(screen.getByRole('combobox', { name: '报名状态' })).toHaveValue('review')
  expect(screen.getAllByRole('tab').map(t => t.textContent.replace(/\d+$/, ''))).toEqual(['全部', '草稿', '待审核', '候补', '已录取', '已确认参赛', '已签到', '未通过', '已放弃'])
  await waitFor(() => expect(screen.getByRole('tab', { name: '待审核3' })).toBeVisible())
  expect(screen.getByRole('tab', { name: '全部7' })).toBeVisible()
  expect(screen.getByRole('tab', { name: '已签到0' })).toBeVisible()
  expect(ddc.applicationCounts).toHaveBeenCalledWith({ q: 'a', stage: 'review' })
  await userEvent.click(screen.getByRole('tab', { name: /^已录取/ }))
  await waitFor(() => expect(ddc.applications).toHaveBeenCalledWith({ status: 'accepted', stage: '', q: 'a', page: 1, limit: 20 }))
  expect(router.state.location.search).not.toContain('stage')
  await userEvent.click(screen.getByRole('tab', { name: /^待审核/ }))
  await waitFor(() => expect(ddc.applications).toHaveBeenCalledWith({ status: 'pending', stage: 'review', q: 'a', page: 1, limit: 20 }))
})

it('combines suggestion and consensus, keeps sort separate and resets on status change', async () => {
  ddc.applicationCounts.mockResolvedValue({total:6,status:{pending:6},stage:{review:6},suggestion:{none:1,accepted:4,waitlist:3,rejected:1},consensus:{single:1,unanimous:1,mixed:3}})
  const router=show('/admin?status=pending&stage=review')
  await screen.findByRole('link',{name:'查看 a'})
  expect(screen.getByRole('button',{name:'提交时间',exact:true})).toHaveAttribute('aria-pressed','true')
  const types=screen.getByRole('group',{name:'按建议类型筛选'}), cases=screen.getByRole('group',{name:'按建议情况筛选'})
  await userEvent.click(await within(types).findByRole('button',{name:'建议录取4'}))
  await userEvent.click(within(cases).getByRole('button',{name:'意见不一致3'}))
  await userEvent.click(screen.getByRole('button',{name:'该建议人数优先'}))
  await waitFor(()=>expect(ddc.applications).toHaveBeenLastCalledWith({status:'pending',stage:'review',q:'',page:1,limit:20,suggestion:'accepted',consensus:'mixed',sort:'votes'}))
  expect(screen.getByRole('button',{name:'该建议人数优先'})).toBeInTheDocument()
  await userEvent.click(screen.getByRole('tab',{name:/^已录取/}))
  await waitFor(()=>expect(ddc.applications).toHaveBeenLastCalledWith({status:'accepted',stage:'',q:'',page:1,limit:20}))
  expect(router.state.location.search).not.toMatch(/suggestion|consensus|sort/)
  await userEvent.click(screen.getByRole('tab',{name:/^待审核/}))
  await userEvent.click(await screen.findByRole('button',{name:'尚无建议1'}))
  expect(screen.getByRole('button',{name:'意见不一致3'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'提交时间',exact:true})).toHaveAttribute('aria-pressed','true')
})
it('offers only acceptance, waitlist and rejection to an administrator', async()=>{
  show();await screen.findByRole('button',{name:'录取',exact:true})
  expect(screen.getByRole('button',{name:'列入候补',exact:true})).toBeVisible()
  expect(screen.getByRole('button',{name:'不通过',exact:true})).toBeVisible()
  expect(screen.queryByRole('button',{name:'进入精筛'})).toBeNull()
})

it('keeps the compact status filter in sync with the same URL and counts', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 7, status: { pending: 4, accepted: 3 }, stage: { initial: 2, interview: 1, waitlist: 1 } })
  const router = show('/admin?q=a')
  await screen.findByRole('link', { name: '查看 a' })
  const select = screen.getByRole('combobox', { name: '报名状态' })
  await waitFor(() => expect(within(select).getByRole('option', { name: '已录取 3' })).toBeInTheDocument())
  await userEvent.selectOptions(select, 'accepted')
  await waitFor(() => expect(ddc.applications).toHaveBeenCalledWith({ status: 'accepted', stage: '', q: 'a', page: 1, limit: 20 }))
  expect(router.state.location.search).toContain('status=accepted')
})

it('opens the draft category with its own count, keeps search, and disables batch review', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 1, status: { pending: 1, incomplete: 2 }, stage: { initial: 1 } })
  ddc.applications.mockResolvedValue(page([app('草稿甲', { status: 'incomplete' })]))
  const router = show('/admin?q=草稿')
  await userEvent.click(await screen.findByRole('tab', { name: '草稿2' }))
  await waitFor(() => expect(ddc.applications).toHaveBeenCalledWith({ status: 'incomplete', stage: '', q: '草稿', page: 1, limit: 20 }))
  expect(router.state.location.search).toContain('status=incomplete')
  expect(screen.getByRole('combobox', { name: '报名状态' })).toHaveValue('incomplete')
  expect(screen.getByRole('tab', { name: '全部1' })).toBeVisible()
  expect(screen.getByRole('checkbox', { name: '选择 草稿甲' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: '全选本页待审核的报名' })).toBeDisabled()
  expect(screen.queryByRole('region', { name: '批量审核' })).toBeNull()
  expect(screen.getByRole('link', { name: '查看 草稿甲' })).toHaveAttribute('href', '/admin/applications/草稿甲?q=%E8%8D%89%E7%A8%BF&status=incomplete')
  expect(screen.queryByText('创建时间')).toBeNull()
  expect(screen.getByText('最近保存')).toBeVisible()
})

it('shows a draft read-only without review, attribution editing or note actions', async () => {
  ddc.applicationDetail.mockResolvedValue(app('草稿甲', { status: 'incomplete', details: { name: '草稿甲', idea: '已保存的想法' } }))
  show('/admin/applications/a?status=incomplete')
  expect(await screen.findByText('已保存的想法')).toBeVisible()
  expect(screen.getByText('尚未提交')).toBeVisible()
  for (const name of ['录取', '不通过', '进入精筛', '列入候补', '修正来源', '保存备注', '恢复原报名']) {
    expect(screen.queryByRole('button', { name, exact: true })).toBeNull()
  }
  expect(screen.queryByRole('textbox', { name: '添加备注' })).toBeNull()
  expect(screen.queryByRole('button', { name: '审核建议' })).toBeNull()
})

it('jumps from a long application to review suggestions and returns to the reading position without making a decision', async () => {
  show()
  const shortcut = await screen.findByRole('button', { name: '审核建议' })
  const panel = screen.getByRole('region', { name: '审核建议' })
  const scrollIntoView = vi.fn()
  panel.scrollIntoView = scrollIntoView
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 1430 })
  try {
    await userEvent.click(shortcut)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
    expect(panel).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: '返回阅读' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 1430, behavior: 'auto' })
    expect(screen.getByRole('button', { name: '审核建议' })).toBeVisible()
    expect(ddc.review).not.toHaveBeenCalled()
    expect(ddc.setRecommendation).not.toHaveBeenCalled()
  } finally {
    if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY)
    scrollTo.mockRestore()
  }
})

it('decides several pending applications at once, with the reason and notice rules of a single review', async () => {
  ddc.applications.mockResolvedValue(page([app('a'), app('b', { version: 3 }), app('c', { status: 'accepted' })]))
  ddc.applicationCounts.mockResolvedValue({ total: 3, status: {}, stage: {} })
  ddc.reviewBatch.mockResolvedValue({ ok: true, count: 2 })
  show('/admin')
  await screen.findByRole('link', { name: '查看 a' })
  expect(screen.getByRole('checkbox', { name: '选择 c' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox', { name: '全选本页待审核的报名' }))
  const bar = screen.getByRole('region', { name: '批量审核' })
  expect(within(bar).getByText('已选 2 份')).toBeVisible()
  await userEvent.click(within(bar).getByRole('button', { name: '不通过' }))
  const dialog = await screen.findByRole('dialog', { name: '不通过 2 份报名？' })
  const confirm = within(dialog).getByRole('button', { name: '退回（2 份）' })
  expect(confirm).toBeEnabled()
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }))
  expect(confirm).toBeDisabled()
  expect(within(dialog).queryByRole('textbox', { name: '内部理由' })).toBeNull()
  await userEvent.click(within(dialog).getByRole('radio', { name: /退回，允许再次提交/ }))
  await replaceText(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }), '请补充项目链接')
  await userEvent.click(within(dialog).getByRole('button', { name: '退回（2 份）' }))
  await waitFor(() => expect(ddc.reviewBatch).toHaveBeenCalledWith([{ id: 'a', version: 1 }, { id: 'b', version: 3 }], 'rejected', { reason: '', publicMessage: '请补充项目链接', rejectionMode: 'return' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: '批量审核' })).toBeNull())
})

it('reminds the organiser to speak with the applicant before a single admission', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: '录取', exact: true }))
  const dialog = screen.getByRole('dialog', { name: '录取这份申请？' })
  expect(within(dialog).getByText('请先确认已与选手沟通。确认录取后，选手将收到站内通知。')).toBeVisible()
  expect(ddc.review).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(ddc.review).not.toHaveBeenCalled()
})

it('reminds the organiser before batch admission without submitting on opening', async () => {
  ddc.applications.mockResolvedValue(page([app('a'), app('b')]))
  ddc.applicationCounts.mockResolvedValue({ total: 2, status: {}, stage: {} })
  show('/admin')
  await screen.findByRole('link', { name: '查看 a' })
  await userEvent.click(screen.getByRole('checkbox', { name: '全选本页待审核的报名' }))
  await userEvent.click(within(screen.getByRole('region', { name: '批量审核' })).getByRole('button', { name: '录取' }))
  const dialog = screen.getByRole('dialog', { name: '录取 2 份报名？' })
  expect(within(dialog).getByText('请先确认已与选手沟通。确认录取后，选手将收到站内通知。')).toBeVisible()
  expect(ddc.reviewBatch).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(ddc.reviewBatch).not.toHaveBeenCalled()
})

it('lets each reviewer record and withdraw their own recommendation without admitting', async () => {
  access = { admin: false, staff: true, permissions: { review: true } }
  let recommended = false
  ddc.applicationDetail.mockImplementation(async id => app(id, { recommendations: [{ user: 'colleague', name: '审核人乙', at: '2030-11-03T04:00:00Z' }, ...(recommended ? [{ user: 'org', name: '审核人甲', at: '2030-11-03T04:01:00Z' }] : [])] }))
  show()
  expect(await screen.findByText('审核人乙')).toBeVisible()
  expect(screen.queryByRole('button', { name: '录取', exact: true })).toBeNull()
  for (const name of ['进入精筛','列入候补','不通过','发私信']) expect(screen.queryByRole('button', { name, exact:true })).toBeNull()
  expect(screen.getByRole('button', { name: '建议不录取' })).toBeVisible()
  expect(screen.getByRole('button', { name: '建议列入候补' })).toBeVisible()
  ddc.setRecommendation.mockImplementation(async (id, value) => { recommended = value })
  await userEvent.click(screen.getByRole('button', { name: '建议录取' }))
  const dialog = screen.getByRole('dialog', { name: '建议录取' })
  expect(within(dialog).getByRole('textbox', { name: '建议理由' })).not.toBeRequired()
  expect(ddc.setRecommendation).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: '提交建议' }))
  await waitFor(() => expect(ddc.setRecommendation).toHaveBeenCalledWith('a', true, '', 'accepted'))
  expect(await screen.findByText('审核人甲')).toBeVisible()
  expect(ddc.review).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: '撤回建议' }))
  await waitFor(() => expect(ddc.setRecommendation).toHaveBeenCalledWith('a', false))
  await waitFor(() => expect(screen.queryByText('审核人甲')).toBeNull())
  expect(screen.getByText('审核人乙')).toBeVisible()
})

it('shows the organiser the individual reviewers before the final admission', async () => {
  ddc.applicationDetail.mockResolvedValue(app('a', { recommendations: [{ user: 'one', name: '审核人一', at: '2030-11-03T04:00:00Z' }, { user: 'two', name: '审核人二', at: '2030-11-03T04:01:00Z' }] }))
  show()
  expect(await screen.findByText('审核人一')).toBeVisible()
  expect(screen.getByText('审核人二')).toBeVisible()
  expect(screen.getByText('2 人建议录取')).toBeVisible()
  expect(screen.getByRole('button', { name: '录取', exact: true })).toBeVisible()
})

it.each([true, false])('shows individual reviewer opinions on the application list for administrator=%s', async admin => {
  access = { admin, staff: true, permissions: { review: true } }
  ddc.applications.mockResolvedValue(page([
    app('有建议的选手', { recommendations: [
      { user: 'one', name: '审核人甲' },
      { user: 'two', name: '审核人乙', decision: 'accepted' },
      { user: 'three', name: '审核人丙', decision: 'rejected' },
      { user: 'four', name: '审核人丁', decision: 'waitlist' },
      { user: 'reviewer-without-name', name: '', decision: 'rejected' },
    ] }),
    app('尚无建议的选手'),
  ]))
  show('/admin')
  const row = (await screen.findByRole('link', { name: '查看 有建议的选手' })).closest('tr')
  // The third layer marks how many suggestions the row carries.
  expect(within(row).getByText('5 票')).toBeVisible()
  const opinions = within(row).getByRole('list', { name: '审核建议' })
  const groups = within(opinions).getAllByRole('listitem')
  expect(groups.map(group => group.textContent)).toEqual([
    '建议录取审核人甲、审核人乙',
    '建议列入候补审核人丁',
    '建议不录取审核人丙、reviewer-without-name',
  ])
  expect(within(row).queryByText('2 人建议录取')).toBeNull()
  const untouched = screen.getByRole('link', { name: '查看 尚无建议的选手' }).closest('tr')
  expect(within(untouched).queryByRole('list', { name: '审核建议' })).toBeNull()
  expect(ddc.setRecommendation).not.toHaveBeenCalled()
  expect(ddc.review).not.toHaveBeenCalled()
})

it('labels a corrected historical admission as a backfilled recommendation', async () => {
  ddc.applicationDetail.mockResolvedValue(app('a', { history: [{ action: 'accepted', actor: 'one', actorName: '审核人一', at: '2030-11-03T04:00:00Z', participantHidden: true, convertedToRecommendation: { migration: 'corrected-admission-recommendations-20301103' } }] }))
  show()
  expect(await screen.findByText('建议录取（历史补录）')).toBeVisible()
})

it('lets another reviewer express an opinion after a rejection without reopening it', async () => {
  access = { admin: false, staff: true, permissions: { review: true } }
  ddc.applicationDetail.mockResolvedValue(app('a', { status: 'rejected' }))
  show()
  await userEvent.click(await screen.findByRole('button', { name: '建议录取' }))
  await userEvent.click(within(screen.getByRole('dialog', { name: '建议录取' })).getByRole('button', { name: '提交建议' }))
  await waitFor(() => expect(ddc.setRecommendation).toHaveBeenCalledWith('a', true, '', 'accepted'))
  expect(ddc.reopenReview).not.toHaveBeenCalled()
})

it.each([true, false])('lets an administrator=%s submit an optional recommendation reason and see it with the reviewer', async admin => {
  access = { admin, staff: true, permissions: { review: true } }
  let recommendation = null
  ddc.applicationDetail.mockImplementation(async id => app(id, { recommendations: recommendation ? [recommendation] : [] }))
  ddc.setRecommendation.mockImplementation(async (id, recommended, reason) => { recommendation = { user: 'org', name: '审核人甲', at: '2030-11-03T04:00:00Z', reason } })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '建议录取' }))
  const dialog = screen.getByRole('dialog', { name: '建议录取' })
  await userEvent.type(within(dialog).getByRole('textbox', { name: '建议理由' }), '  项目经验完整，参赛想法清楚。  ')
  await userEvent.click(within(dialog).getByRole('button', { name: '提交建议' }))
  expect(await screen.findByText('项目经验完整，参赛想法清楚。')).toBeVisible()
  expect(screen.getByText('审核人甲')).toBeVisible()
  expect(screen.getByText('1 人建议录取')).toBeVisible()
  expect(screen.queryByRole('dialog', { name: '建议录取' })).toBeNull()
  expect(ddc.review).not.toHaveBeenCalled()
})

it('does not save a recommendation when the optional reason dialog is cancelled', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: '建议录取' }))
  const dialog = screen.getByRole('dialog', { name: '建议录取' })
  await userEvent.type(within(dialog).getByRole('textbox', { name: '建议理由' }), '暂未提交')
  await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(ddc.setRecommendation).not.toHaveBeenCalled()
  expect(screen.getByText('0 人已给出建议')).toBeVisible()
})

it('preserves the optional reason when saving fails so the reviewer can retry', async () => {
  ddc.setRecommendation.mockRejectedValueOnce(new Error('保存失败，请重试')).mockResolvedValueOnce({ ok: true })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '建议录取' }))
  const dialog = screen.getByRole('dialog', { name: '建议录取' })
  await userEvent.type(within(dialog).getByRole('textbox', { name: '建议理由' }), '动手经验丰富')
  await userEvent.click(within(dialog).getByRole('button', { name: '提交建议' }))
  expect(await within(dialog).findByRole('alert')).toBeVisible()
  expect(within(dialog).getByRole('textbox', { name: '建议理由' })).toHaveValue('动手经验丰富')
  await userEvent.click(within(dialog).getByRole('button', { name: '提交建议' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '建议录取' })).toBeNull())
})

it('does not offer review staff any batch decisions or row selection', async () => {
  access = { admin: false, staff: true, permissions: { review: true } }
  ddc.applications.mockResolvedValue(page([app('a'), app('b')]))
  ddc.applicationCounts.mockResolvedValue({ total: 2, status: {}, stage: {} })
  show('/admin')
  await screen.findByRole('link', { name: '查看 a' })
  expect(screen.queryByRole('checkbox', { name: '全选本页待审核的报名' })).toBeNull()
  expect(screen.queryByRole('region', { name: '批量审核' })).toBeNull()
})

it('keeps each reviewers three-way opinion independent and counts each choice accurately', async () => {
  access = { admin:false, staff:true, permissions:{review:true} }
  let mine=null
  const peer={user:'peer',name:'审核人乙',decision:'accepted',at:'2030-11-03T04:00:00Z'}
  ddc.applicationDetail.mockImplementation(async id=>app(id,{recommendations:[peer,...(mine?[mine]:[])]}))
  ddc.setRecommendation.mockImplementation(async (id,recommended,reason,decision)=>{mine=recommended?{user:'org',name:'审核人甲',decision,reason,at:'2030-11-03T04:01:00Z'}:null})
  show()
  for (const [label,decision] of [['建议不录取','rejected'],['建议列入候补','waitlist']]) {
    await userEvent.click(await screen.findByRole('button',{name:label,exact:true}))
    const dialog=screen.getByRole('dialog',{name:label})
    await userEvent.type(within(dialog).getByRole('textbox',{name:'建议理由'}),'供管理员参考')
    await userEvent.click(within(dialog).getByRole('button',{name:'提交建议'}))
    await waitFor(()=>expect(ddc.setRecommendation).toHaveBeenCalledWith('a',true,'供管理员参考',decision))
    expect(await screen.findByText('供管理员参考')).toBeVisible()
    expect(screen.getByText('1 人建议录取')).toBeVisible()
    expect(screen.getByText('1 人'+label)).toBeVisible()
    expect(screen.getByText('2 人已给出建议')).toBeVisible()
  }
  expect(screen.queryByText('1 人建议不录取')).toBeNull()
  await userEvent.click(screen.getByRole('button',{name:'撤回建议'}))
  await waitFor(()=>expect(screen.queryByText('审核人甲')).toBeNull())
  expect(screen.getByText('审核人乙')).toBeVisible()
  expect(ddc.review).not.toHaveBeenCalled()
})

it('saves edited and new notes before continuing', async () => {
  ddc.applicationDetail.mockImplementation(async id => app(id, { notes: id === 'a' ? [{ id: 'n1', text: '旧备注', by: 'org' }] : [] }))
  const router = show()
  await userEvent.click(await screen.findByRole('button', { name: '修改' }))
  await userEvent.clear(screen.getByRole('textbox', { name: '修改备注' }))
  await userEvent.type(screen.getByRole('textbox', { name: '修改备注' }), '改好')
  await userEvent.type(screen.getByRole('textbox', { name: '添加备注' }), '新备注')
  await userEvent.click(screen.getByRole('link', { name: '下一份 ›' }))
  expect(router.state.location.pathname).toBe('/admin/applications/a')
  await userEvent.click(screen.getByRole('button', { name: '保存并继续' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin/applications/b'))
  expect(ddc.editNote).toHaveBeenCalledWith('a', 'n1', '改好')
  expect(ddc.addNote).toHaveBeenCalledWith('a', '新备注')
  expect(await screen.findByRole('textbox', { name: '添加备注' })).toHaveValue('')
})

it('keeps the draft after a failed save and allows discarding', async () => {
  ddc.addNote.mockRejectedValue(new Error('网络中断'))
  const router = show()
  await userEvent.type(await screen.findByRole('textbox', { name: '添加备注' }), '不能丢')
  await userEvent.click(screen.getByRole('link', { name: '下一份 ›' }))
  await userEvent.click(screen.getByRole('button', { name: '保存并继续' }))
  expect(await screen.findByText('保存失败')).toBeVisible()
  expect(router.state.location.pathname).toBe('/admin/applications/a')
  expect(screen.getByRole('textbox', { name: '添加备注' })).toHaveValue('不能丢')
  await userEvent.click(screen.getByRole('button', { name: '放弃修改' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin/applications/b'))
})

it('guards browser back and allows returning to edit with Escape', async () => {
  const router = show('/admin')
  await act(() => router.navigate('/admin/applications/a'))
  await userEvent.type(await screen.findByRole('textbox', { name: '添加备注' }), '草稿')
  await act(() => router.navigate(-1))
  const dialog = await screen.findByRole('dialog', { name: '备注尚未保存' })
  act(() => dialog.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true })))
  expect(router.state.location.pathname).toBe('/admin/applications/a')
  expect(screen.getByRole('textbox', { name: '添加备注' })).toHaveValue('草稿')
  await act(() => router.navigate(-1))
  await userEvent.click(screen.getByRole('button', { name: '放弃修改' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin'))
})

it.each([['列入候补', '列入候补？', 'waitlist']])('requires both reasons for %s and submits them separately', async (label, title, decision) => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: label }))
  const dialog = screen.getByRole('dialog', { name: title })
  expect(within(dialog).getByRole('button', { name: label })).toBeEnabled()
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }))
  expect(within(dialog).getByRole('button', { name: label })).toBeDisabled()
  await replaceText(within(dialog).getByRole('textbox', { name: '内部理由' }), '内部判断')
  expect(within(dialog).getByRole('textbox', { name: '内部理由' })).toBeRequired()
  expect(within(dialog).getByRole('textbox', { name: '给选手的通知说明' })).toBeRequired()
  await replaceText(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }), '   ')
  expect(within(dialog).getByRole('button', { name: label })).toBeDisabled()
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }))
  await replaceText(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }), '感谢报名')
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '内部理由' }))
  expect(within(dialog).getByRole('button', { name: label })).toBeDisabled()
  await replaceText(within(dialog).getByRole('textbox', { name: '内部理由' }), '内部判断')
  await userEvent.click(within(dialog).getByRole('button', { name: label }))
  await waitFor(() => expect(ddc.review).toHaveBeenCalledWith('a', decision, 1, { reason: '内部判断', publicMessage: '感谢报名' }))
})

it('requires a reason to reopen an accepted application', async () => {
  ddc.applicationDetail.mockResolvedValue(app('a', { status: 'accepted' }))
  show()
  await userEvent.click(await screen.findByRole('button', { name: '重新审核' }))
  const dialog = screen.getByRole('dialog', { name: '重新审核这份申请？' })
  expect(within(dialog).getByRole('button', { name: '重新审核' })).toBeEnabled()
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '内部理由' }))
  expect(within(dialog).getByRole('button', { name: '重新审核' })).toBeDisabled()
  await replaceText(within(dialog).getByRole('textbox', { name: '内部理由' }), '误操作纠正')
  await userEvent.click(within(dialog).getByRole('button', { name: '重新审核' }))
  await waitFor(() => expect(ddc.reopenReview).toHaveBeenCalledWith('a', 1, { reason: '误操作纠正', publicMessage: '' }))
})

it('does not offer reopening after confirmation', async () => {
  ddc.applicationDetail.mockResolvedValue(app('a', { status: 'confirmed' }))
  show()
  await screen.findByRole('heading', { name: 'a' })
  expect(screen.queryByRole('button', { name: '重新审核' })).toBeNull()
})

it('keeps navigation when a decision moves the next application from page 2 to page 1', async () => {
  let decided = false
  ddc.applicationDetail.mockImplementation(async id => app(id, { version: decided ? 2 : 1, status: decided && id === 'a' ? 'accepted' : 'pending' }))
  ddc.review.mockImplementation(async () => { decided = true })
  ddc.applicationNeighbors.mockImplementation(async id => ({ prev: { id: 'prev', page: 1 }, next: id === 'a' ? { id: 'b', page: decided ? 1 : 2 } : { id: 'c', page: 2 }, position: decided ? null : 20, total: decided ? 21 : 22, page: 1 }))
  const router = show('/admin/applications/a?status=pending')
  expect(await screen.findByRole('link', { name: '下一份 ›' })).toHaveAttribute('href', '/admin/applications/b?status=pending&page=2')
  await userEvent.click(screen.getByRole('button', { name: '录取' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '录取' }))
  await waitFor(() => expect(screen.getByRole('link', { name: '下一份 ›' })).toHaveAttribute('href', '/admin/applications/b?status=pending'))
  await userEvent.click(screen.getByRole('link', { name: '下一份 ›' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin/applications/b'))
  expect(await screen.findByRole('link', { name: '下一份 ›' })).toHaveAttribute('href', '/admin/applications/c?status=pending&page=2')
})

it('marks an accepted or confirmed applicant who did not come as withdrawn, with a reason', async () => {
  ddc.applicationDetail.mockImplementation(async id => app(id, { status: 'confirmed', version: 4 }))
  ddc.cancelParticipation.mockResolvedValue({ ok: true, status: 'cancelled', version: 5 })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '标记放弃参赛' }))
  const dialog = await screen.findByRole('dialog', { name: '标记为放弃参赛？' })
  const confirm = within(dialog).getByRole('button', { name: '标记放弃参赛' })
  expect(confirm).toBeEnabled()
  await userEvent.clear(within(dialog).getByRole('textbox', { name: '内部理由' }))
  expect(confirm).toBeDisabled()
  await replaceText(within(dialog).getByRole('textbox', { name: '内部理由' }), '开赛未到场')
  await userEvent.click(confirm)
  await waitFor(() => expect(ddc.cancelParticipation).toHaveBeenCalledWith('a', 4, { reason: '开赛未到场', publicMessage: '' }))
  expect(screen.queryByRole('button', { name: '重新审核' })).toBeNull()
})


it('opens full application from the applicant name in one click and retains list filters', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 1, status: {}, stage: {} })
  const router = show('/admin?status=pending&q=a')
  const link = await screen.findByRole('link', { name: '查看 a' })
  expect(link).toHaveTextContent('a')
  expect(link).toHaveAttribute('href', '/admin/applications/a?status=pending&q=a')
  await userEvent.click(link)
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin/applications/a'))
  expect(router.state.location.search).toBe('?status=pending&q=a')
})

it('opens full application from row content without intercepting checkbox selection', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 1, status: {}, stage: {} })
  const router = show('/admin?q=a')
  const link = await screen.findByRole('link', { name: '查看 a' })
  await userEvent.click(screen.getByRole('checkbox', { name: '选择 a' }))
  expect(router.state.location.pathname).toBe('/admin')
  expect(router.state.location.pathname).toBe('/admin')
  await userEvent.click(link.closest('tr').querySelector('td[data-label="技能方向"]'))
  await waitFor(() => expect(router.state.location.pathname).toBe('/admin/applications/a'))
})

it('opens the complete application from the list without a preview pane, preserving filters', async () => {
  ddc.applicationCounts.mockResolvedValue({ total: 1, status: {}, stage: {} })
  const router = show('/admin?status=pending&stage=initial&q=a')
  const link = await screen.findByRole('link', { name: '查看 a' })
  expect(screen.queryByRole('button', { name: /预览/ })).toBeNull()
  expect(document.querySelector('.review-preview')).toBeNull()
  await userEvent.click(within(link.closest('tr')).getByText('待审核'))
  expect(router.state.location.pathname).toBe('/admin/applications/a')
  expect(router.state.location.search).toBe('?status=pending&stage=initial&q=a')
})


it('keeps the public explanation required after prefilling the return draft', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: '不通过', exact: true }))
  const dialog = screen.getByRole('dialog', { name: '确认不通过？' })
  const confirm = within(dialog).getByRole('button', { name: '退回', exact: true })
  expect(confirm).toBeEnabled()
  expect(within(dialog).queryByRole('textbox', { name: '内部理由' })).toBeNull()
  const request = within(dialog).getByRole('textbox', { name: '给选手的通知说明' })
  expect(request).toBeRequired()
  await replaceText(request, '   ')
  expect(confirm).toBeDisabled()
  await replaceText(request, '请补充你在项目中的具体分工。')
  await userEvent.click(confirm)
  await waitFor(() => expect(ddc.review).toHaveBeenCalledWith('a', 'rejected', 1, { reason: '', publicMessage: '请补充你在项目中的具体分工。', rejectionMode: 'return' }))
})


it('sends final rejection only after choosing the non-resubmittable option', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: '不通过', exact: true }))
  const dialog = screen.getByRole('dialog', { name: '确认不通过？' })
  await userEvent.click(within(dialog).getByRole('radio', { name: /直接不通过，不允许再次提交/ }))
  await replaceText(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }), '本次报名未通过。')
  await userEvent.click(within(dialog).getByRole('button', { name: '直接不通过', exact: true }))
  await waitFor(() => expect(ddc.review).toHaveBeenCalledWith('a', 'rejected', 1, { reason: '', publicMessage: '本次报名未通过。', rejectionMode: 'final' }))
})

it('keeps administrator reopening available after final rejection', async () => {
  ddc.applicationDetail.mockResolvedValue(app('a', { status: 'rejected', rejectionMode: 'final', canResubmit: false }))
  show()
  await userEvent.click(await screen.findByRole('button', { name: '重新审核', exact: true }))
  const dialog = screen.getByRole('dialog', { name: '重新审核这份申请？' })
  await replaceText(within(dialog).getByRole('textbox', { name: '内部理由' }), '重新评估项目资料')
  await userEvent.click(within(dialog).getByRole('button', { name: '重新审核', exact: true }))
  await waitFor(() => expect(ddc.reopenReview).toHaveBeenCalledWith('a', 1, { reason: '重新评估项目资料', publicMessage: '' }))
})


it('applies final rejection to a batch with the same explicit policy', async () => {
  ddc.applications.mockResolvedValue(page([app('a'), app('b')]))
  ddc.applicationCounts.mockResolvedValue({ total: 2, status: {}, stage: {} })
  show('/admin')
  await userEvent.click(await screen.findByRole('checkbox', { name: '全选本页待审核的报名' }))
  await userEvent.click(within(screen.getByRole('region', { name: '批量审核' })).getByRole('button', { name: '不通过' }))
  const dialog = screen.getByRole('dialog', { name: '不通过 2 份报名？' })
  await userEvent.click(within(dialog).getByRole('radio', { name: /直接不通过，不允许再次提交/ }))
  await replaceText(within(dialog).getByRole('textbox', { name: '给选手的通知说明' }), '本次报名未通过。')
  await userEvent.click(within(dialog).getByRole('button', { name: '直接不通过（2 份）' }))
  await waitFor(() => expect(ddc.reviewBatch).toHaveBeenCalledWith([{ id: 'a', version: 1 }, { id: 'b', version: 1 }], 'rejected', { reason: '', publicMessage: '本次报名未通过。', rejectionMode: 'final' }))
})

it('prefills the applicant greeting, defaults to return, and keeps separate edited drafts for both rejection modes', async () => {
 ddc.applicationDetail.mockResolvedValue(app('a', {details:{name:'示例选手6',skills:[]}}))
 show()
 await userEvent.click(await screen.findByRole('button',{name:'不通过',exact:true}))
 const dialog=screen.getByRole('dialog',{name:'确认不通过？'}), notice=within(dialog).getByRole('textbox',{name:'给选手的通知说明'})
 expect(within(dialog).getByRole('radio',{name:/退回，允许再次提交/})).toBeChecked()
 expect(notice.value).toMatch(/^你好，示例选手6：/)
 expect(notice.value).toContain('重新提交')
 expect(within(dialog).getByRole('button',{name:'退回',exact:true})).toBeEnabled()
 await userEvent.clear(notice);await userEvent.type(notice,'你好，示例选手6：请补充演示视频。')
 await userEvent.click(within(dialog).getByRole('radio',{name:/直接不通过，不允许再次提交/}))
 expect(notice.value).toMatch(/^你好，示例选手6：/)
 expect(notice.value).toContain('未通过审核')
 expect(notice.value).not.toContain('修改后可重新提交')
 await userEvent.click(within(dialog).getByRole('radio',{name:/退回，允许再次提交/}))
 expect(notice).toHaveValue('你好，示例选手6：请补充演示视频。')
 expect(ddc.review).not.toHaveBeenCalled()
})

it('prefills the required waitlist explanation and internal reason and the personalized admission notice',async()=>{
 show();await userEvent.click(await screen.findByRole('button',{name:'列入候补',exact:true}))
 let dialog=screen.getByRole('dialog',{name:'列入候补？'})
 expect(within(dialog).getByRole('textbox',{name:'内部理由'}).value).not.toBe('')
 expect(within(dialog).getByRole('textbox',{name:'给选手的通知说明'}).value).toMatch(/^你好，a：/)
 await userEvent.click(within(dialog).getByRole('button',{name:'取消'}))
 await userEvent.click(screen.getByRole('button',{name:'录取',exact:true}));dialog=screen.getByRole('dialog',{name:'录取这份申请？'})
 expect(within(dialog).getByRole('textbox',{name:'给选手的通知说明'}).value).toContain('你好，a：')
 expect(within(dialog).getByRole('textbox',{name:'给选手的通知说明'}).value).toContain('确认参赛')
})

it('sends the batch name template for individual rendering rather than using one applicant name for everyone',async()=>{
 ddc.applications.mockResolvedValue(page([app('甲'),app('乙')]))
 ddc.applicationCounts.mockResolvedValue({total:2,status:{},stage:{}})
 show('/admin');await userEvent.click(await screen.findByRole('checkbox',{name:'全选本页待审核的报名'}))
 await userEvent.click(within(screen.getByRole('region',{name:'批量审核'})).getByRole('button',{name:'不通过'}))
 const dialog=screen.getByRole('dialog',{name:'不通过 2 份报名？'})
 const message=within(dialog).getByRole('textbox',{name:'给选手的通知说明'}).value
 expect(message).toMatch(/^你好，\{姓名\}：/)
 await userEvent.click(within(dialog).getByRole('button',{name:'退回（2 份）'}))
 await waitFor(()=>expect(ddc.reviewBatch).toHaveBeenCalledWith([{id:'甲',version:1},{id:'乙',version:1}],'rejected',{reason:'',publicMessage:message,rejectionMode:'return',personalizeNames:true}))
})

it('requires guardian consent before offering final admission',async()=>{
 ddc.applicationDetail.mockResolvedValue(app('a',{guardianAdmission:{required:true,blocked:true,status:'pending',reason:'监护人尚未确认。'}}))
 show()
 expect(await screen.findByRole('button',{name:'录取',exact:true})).toBeDisabled()
 expect(screen.getByRole('link',{name:'去确认'})).toHaveAttribute('href','/admin/applications/guardians?q=ua')
 expect(ddc.review).not.toHaveBeenCalled()
})
it('blocks admission when the legacy application has no known age',async()=>{
 ddc.applicationDetail.mockResolvedValue(app('a',{guardianAdmission:{required:false,blocked:true,status:'ageMissing',reason:'年龄段未填写，请先补充报名资料。'}}))
 show()
 expect(await screen.findByRole('button',{name:'录取',exact:true})).toBeDisabled()
 expect(screen.getAllByText('年龄段未填写，请先补充报名资料。')[0]).toBeVisible()
})
it('blocks batch admission when one selected applicant still needs guardian confirmation',async()=>{
 ddc.applications.mockResolvedValue(page([app('a',{guardianAdmission:{required:true,blocked:true,status:'pending',reason:'监护人尚未确认。'}})]))
 show('/admin')
 await userEvent.click(await screen.findByRole('checkbox',{name:'选择 a'}))
 expect(screen.getByRole('button',{name:'录取',exact:true})).toBeDisabled()
 expect(ddc.reviewBatch).not.toHaveBeenCalled()
})


it('opens and exits mobile selection explicitly, clearing picks without deciding', async () => {
  ddc.applications.mockResolvedValue(page([app('a'), app('b')]))
  show('/admin')
  await screen.findByRole('link', { name: '查看 a' })
  const list = screen.getByRole('link', { name: '查看 a' }).closest('.application-list')
  expect(list).toHaveAttribute('data-mobile-selection', 'false')
  await userEvent.click(screen.getByRole('button', { name: '批量选择', exact: true }))
  expect(list).toHaveAttribute('data-mobile-selection', 'true')
  await userEvent.click(screen.getByRole('checkbox', { name: '选择 a' }))
  expect(screen.getByRole('region', { name: '批量审核' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '退出批量选择' }))
  expect(list).toHaveAttribute('data-mobile-selection', 'false')
  expect(screen.getByRole('checkbox', { name: '选择 a' })).not.toBeChecked()
  expect(screen.queryByRole('region', { name: '批量审核' })).toBeNull()
  expect(ddc.reviewBatch).not.toHaveBeenCalled()
})

it('leaves mobile selection when the review filter changes', async () => {
  show('/admin')
  await screen.findByRole('link', { name: '查看 a' })
  await userEvent.click(screen.getByRole('button', { name: '批量选择', exact: true }))
  await userEvent.click(screen.getByRole('checkbox', { name: '选择 a' }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '报名状态' }), 'accepted')
  await waitFor(() => expect(screen.getByRole('link', { name: '查看 a' }).closest('.application-list')).toHaveAttribute('data-mobile-selection', 'false'))
  expect(screen.queryByRole('region', { name: '批量审核' })).toBeNull()
})
