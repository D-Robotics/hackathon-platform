import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import * as flow from '../src/lib/flow'
import Project from '../src/pages/Project'
import { ApiError } from '../src/lib/api'

vi.mock('../src/lib/flow')
vi.mock('../src/lib/ddc')

const baseline = [{
  user: 'u1', name: '选手甲', registrationId: 'reg-1234', version: 2, capturedAt: '2030-10-15T06:00:00Z',
  priorWork: '报名时的赛前基础', onsiteWork: '报名时的现场计划', rdkPlan: 'Robotics', aiNativePlan: 'AI 检测',
}, {
  user: 'u2', name: '示例选手八', registrationId: 'reg-5678', version: 1, capturedAt: '2030-10-16T06:00:00Z',
  priorWork: '队友的赛前基础', onsiteWork: '', rdkPlan: '', aiNativePlan: '',
}]
const state = overrides => ({
  eligible: true, user: 'u1',
  myTeam: { _id: 't1', name: '青橙小队', isMember: true, isOwner: true, owner: 'u1', ownerName: '选手甲', members: [], complete: false, booth: { code: 'A-26', zone: 'A区' }, ...overrides },
  project: { _id: 'p1', name: '桌面视觉分拣助手', track: '具身智能', ddcRevision: 2, technologies: [], ddcEvidence: {} },
  files: [], registrationBaseline: baseline, window: { start: '2030-01-01', end: '2031-01-01', serverTime: '2030-10-20' },
})
const show = overrides => {
  flow.state.mockResolvedValue(state(overrides))
  return render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
}
beforeEach(() => {
  vi.resetAllMocks()
  flow.saveProject.mockImplementation(async form => ({ project: { ...state().project, ...form, ddcRevision: 3, ddcEvidence: Object.fromEntries(['priorWork', 'onsiteWork', 'rdkPlan', 'aiNativePlan'].map(k => [k, form[k]])) } }))
  ddc.application.mockResolvedValue({ registrationId: 'reg-1234', application: { name: '选手甲', status: 'confirmed' } })
})

it('shows the booth once in the page head and jumps to the first missing field of a section', async () => {
  show()
  expect(await screen.findByText('我的作品')).toBeVisible()
  expect(screen.getAllByText('A-26').length).toBe(1)
  // 附件要求是至少 1 个；本分区第一个缺失字段现在是必填的代码仓库
  const filesButton = within(screen.getByRole('navigation', { name: '作品内容导航' })).getByRole('button', { name: /链接、附件与授权/ })
  expect(filesButton).toHaveTextContent('1/6')
  await userEvent.click(filesButton)
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-field', 'source'))
})

it('counts section completion from the real submit rules, including an invalid optional link', async () => {
  flow.state.mockResolvedValue({ ...state(), files: [{ _id: 'f1', name: 'a.txt', size: 1024 }, { _id: 'f2', name: 'cover.png', size: 2048 }] })
  render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
  const nav = await screen.findByRole('navigation', { name: '作品内容导航' })
  expect(within(nav).getByRole('button', { name: /基本信息/ })).toHaveTextContent('3/6')
  await userEvent.type(screen.getByLabelText(/^作品简介/), '平台与社区共用的简介')
  await userEvent.type(screen.getByLabelText('添加技术标签'), 'Robotics{Enter}')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Robotics' }))
  await waitFor(() => expect(within(nav).getByRole('button', { name: /基本信息/ })).toHaveTextContent('✓ 完整'))
  const user = userEvent.setup()
  const video = screen.getByLabelText(/^演示视频链接/)
  await user.click(video)
  await user.paste('58 标题 http://media.example.org/a/demo 复制本条信息')
  expect(video).toHaveValue('http://media.example.org/a/demo')
  await userEvent.type(screen.getByLabelText(/^代码仓库/), 'https://github.com/ddc-labs/sortbot')
  expect(screen.queryByRole('checkbox', { name: /公开作品展厅/ })).toBeNull()
  await userEvent.click(screen.getByRole('radio', { name: 'cover.png' }))
  await userEvent.click(screen.getByRole('checkbox', { name: /团队作品展示与宣传授权协议/ }))
  await waitFor(() => expect(within(nav).getByRole('button', { name: /链接、附件与授权/ })).toHaveTextContent('✓ 完整'))
  // ……直到一个可选链接格式错误，分区按真实提交规则回退（5/6）
  await userEvent.type(screen.getByLabelText(/^演示链接/), 'ftp://not-allowed')
  expect(within(nav).getByRole('button', { name: /链接、附件与授权/ })).toHaveTextContent('5/6')
})

it('folds a compact per-member snapshot comparison without repeating the project fields', async () => {
  show()
  const fold = await screen.findByText(/对照报名快照/)
  expect(fold.closest('details')).toHaveClass('baseline-compare')
  // Closed by default: the member fields are in the DOM but not visible until expanded.
  expect(screen.getByText('报名时的赛前基础')).not.toBeVisible()
  await userEvent.click(fold)
  expect(screen.getByText('报名时的赛前基础')).toBeVisible()
  // Version and capture time appear once, for the selected member; the exact ID is shown.
  expect(screen.getAllByText(/版本 2/).length).toBe(1)
  expect(screen.getAllByText('reg-1234').length).toBe(1)
  // Switching members shows the other declaration.
  await userEvent.selectOptions(screen.getByLabelText('选择成员'), 'u2')
  expect(screen.getByText('队友的赛前基础')).toBeVisible()
  for (const node of within(fold.closest('details').querySelector('.baseline-compare__col')).getAllByText('未填写')) expect(node).toBeVisible()
  // The registration drawer entry stays on the page.
  expect(screen.getByRole('button', { name: /查看我的报名内容/ })).toBeVisible()
})

it('says neutrally when no snapshot was saved, without inventing a reason', async () => {
  flow.state.mockResolvedValue({ ...state({ complete: true }), project: { ...state().project, ddcPublicationStatus: 'published' }, registrationBaseline: [] })
  render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
  // The fold still opens and states the missing snapshot neutrally; the submitted
  // evidence stays visible next to it.
  expect(await screen.findByText('无报名快照')).toBeVisible()
  await userEvent.click(screen.getByText(/对照报名快照/))
  expect(screen.getByText('作品提交')).toBeVisible()
  expect(screen.queryByText(/提交于报名基线|上线之前|旧作品/)).toBeNull()
})

it('renders the baseline comparison in the read-only view too, with the submitted evidence', async () => {
  flow.state.mockResolvedValue({ ...state({ isOwner: false }), project: { ...state().project, ddcJudgingLocked: true } })
  render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
  await userEvent.click(await screen.findByText(/对照报名快照/))
  expect(screen.getByText('报名时的赛前基础')).toBeVisible()
  expect(screen.getByText('作品提交')).toBeVisible()
})

it('warns that the first submit permanently locks the team', async () => {
  const ready = state()
  ready.project = { ...ready.project, punchline: '完整简介', summary: '完整摘要', platforms: ['Robotics'], description: '完整说明', technologies: ['开发工具'], video:'https://media.example.org/a/demo', source: 'https://github.com/ddc-labs/sortbot', sourcePublic: true, coverFileId: 'f2', ddcCaseConsent: true, ddcEvidence: { priorWork: '赛前基础', onsiteWork: '现场开发', rdkPlan: '板卡部署', aiNativePlan: '模型调试' } }
  ready.files = [{ _id: 'f1', name: 'evidence.txt', size: 100 }, { _id: 'f2', name: 'cover.png', size: 2048 }]
  flow.state.mockResolvedValue(ready)
  render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: /提交作品/ }))
  const dialog = await screen.findByRole('dialog', { name: '提交作品？' })
  expect(dialog).toHaveTextContent('永久锁定')
  expect(dialog).toHaveTextContent('不能再加入或退出')
  expect(dialog).toHaveTextContent('团队作品展示与宣传授权协议')
})


it('shows one required introduction and preserves the old text in a disclosure', async () => {
  const s=state();s.project={...s.project,summary:'现在的简介',punchline:'原来的短介绍',description:'原来的详细说明'}
  flow.state.mockResolvedValue(s)
  render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
  expect(await screen.findByLabelText(/^作品简介/)).toHaveAttribute('maxlength','200')
  expect(screen.queryByLabelText(/^一句话简介/)).toBeNull()
  expect(screen.queryByLabelText(/^作品摘要/)).toBeNull()
  expect(screen.queryByLabelText(/^补充说明/)).toBeNull(); expect(screen.getByText('原来的详细说明').closest('details')).not.toBeNull()
  await userEvent.click(screen.getByText('查看原一句话简介'))
  expect(screen.getAllByText('原来的短介绍').some(el => el.closest('details'))).toBe(true)
})

it('checks GitHub on leaving the field and ignores stale success after editing', async () => {
  let finish
  flow.checkGithub.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockRejectedValueOnce(new ApiError({status:400,code:'GITHUB_REPOSITORY_NOT_PUBLIC',message:'仓库不存在或不是公开仓库'})).mockResolvedValueOnce({ valid: true })
  show()
  const source = await screen.findByLabelText(/^代码仓库/)
  await userEvent.type(source, 'https://github.com/test/one'); await userEvent.tab()
  expect(flow.checkGithub).toHaveBeenCalledWith('https://github.com/test/one')
  await userEvent.clear(source); await userEvent.type(source, 'https://github.com/test/two'); finish({ valid: true })
  expect(screen.queryByText(/已通过：公开仓库/)).toBeNull()
  await userEvent.tab(); expect(await screen.findByText(/仓库不存在或不是公开仓库/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '重新校验' })); expect(await screen.findByText(/已通过：公开仓库/)).toBeVisible()
})

it('reads the saved GitHub README as Markdown instead of asking for a duplicate description', async () => {
 const s=state();s.project={...s.project,source:'https://github.com/example/robot'}
 flow.state.mockResolvedValue(s)
 flow.projectReadme.mockResolvedValue({markdown:'# 机器人说明\n\n**运行步骤**\n\n- 安装依赖\n- 启动程序',path:'README.md',ref:'main',rawBaseUrl:'https://raw.githubusercontent.com/example/robot/main/',htmlBaseUrl:'https://github.com/example/robot/blob/main/'})
 render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
 expect(await screen.findByRole('heading',{name:'机器人说明'})).toBeVisible()
 expect(flow.projectReadme).toHaveBeenCalledWith('p1',undefined)
 expect(screen.getByText('运行步骤').tagName).toBe('STRONG')
 expect(screen.queryByLabelText(/^补充说明/)).toBeNull()
})
