import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import ConsentField from '../src/components/ConsentField'
import RegistrationDetails from '../src/components/RegistrationDetails'
import { FIELD_BY_KEY } from '../src/lib/application'
import Workspace from '../src/components/Workspace'
import * as ddc from '../src/lib/ddc'
import * as flow from '../src/lib/flow'
import MyApplication from '../src/pages/MyApplication'
import Project from '../src/pages/Project'
import Team from '../src/pages/Team'

vi.mock('../src/lib/ddc')
vi.mock('../src/lib/flow')
const sessionState = vi.hoisted(() => ({ me: null }))
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: vi.fn(), refreshUnread: vi.fn(), me: sessionState.me, access: { approved: true, status: 'confirmed' } }) }))

const renderPage = page => render(<MemoryRouter><ToastProvider>{page}</ToastProvider></MemoryRouter>)

beforeEach(() => {
  vi.resetAllMocks()
  sessionState.me = null
  ddc.notifications.mockResolvedValue({ notifications: [], unread: 0, pagination: { page: 1, limit: 20, total: 0, hasMore: false } })
  // Every participant page reads the shared flow state; default to a plain confirmed account.
  flow.state.mockResolvedValue({ eligible: true, myTeam: null, project: null, files: [], window: null })
})

// --- 我的报名: V12 overview grid, workbench cards and the flow timeline ---
const confirmedView = {
  registrationId: 'reg-3b6033', version: 3,
  application: {
    name: '选手甲', attendance: '计划全程参加', skills: ['嵌入式', '算法 / 模型'], status: 'confirmed', stage: null,
    timeline: [{ action: 'submitted', at: '2030-10-12T06:26:00Z' }, { action: 'confirmed', at: '2030-10-16T02:00:00Z' }],
  },
}

it('lays out 我的报名 as the reference overview with workbench modules and a flow timeline', async () => {
  ddc.application.mockResolvedValue(confirmedView)
  flow.state.mockResolvedValue({
    eligible: true,
    myTeam: { _id: 't1', name: '青橙小队', count: 4, isMember: true, isOwner: true, owner: 'u1', ownerName: '选手甲', complete: true, members: [{ user: 'u1', name: '选手甲' }] },
    project: { name: '桌面视觉分拣助手', ddcPublicationStatus: 'draft' },
    files: [], window: { start: '2030-01-01', end: '2031-01-01', serverTime: '2030-10-20' },
  })
  renderPage(<MyApplication />)
  const grid = await screen.findByText('参赛工作台').then(el => el.closest('.overview-grid'))
  expect(grid).not.toBeNull()
  // page head: greeting plus status badge plus the registration review entry
  expect(screen.getByRole('heading', { name: '你好，选手甲' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /查看报名内容/ })).toBeInTheDocument()
  // three V12 workspace cards with module titles and a "go" row
  const cards = within(grid).getAllByRole('link', { name: /我的团队|硬件实验室|我的作品/ }).filter(card => card.classList.contains('workspace-card'))
  expect(cards.map(c => c.querySelector('.module-title h3')?.textContent)).toEqual(['我的团队', '硬件实验室', '我的作品'])
  for (const card of cards) {
    expect(card).toHaveClass('workspace-card')
    expect(card.querySelector('.go')).not.toBeNull()
    expect(within(card).queryByText(/件在借|件待领取/)).toBeNull() // no invented hardware metrics here
  }
  expect(within(cards[0]).getByText('青橙小队')).toBeInTheDocument()
  // submitted application restated from real fields; the ID appears exactly once (progress card head)
  const summary = screen.getByRole('region', { name: '已提交的报名' })
  expect(within(summary).getByText('可以全程参加')).toBeInTheDocument()
  expect(within(summary).getByText('嵌入式 · 算法 / 模型')).toBeInTheDocument()
  expect(within(summary).queryByText('报名编号')).toBeNull()
  expect(screen.getAllByText('REG-3B6033')).toHaveLength(1)
  // right column flow: done rows plus the real next steps
  const progress = screen.getByRole('region', { name: '报名进度' })
  expect(within(progress).getAllByRole('listitem').length).toBeGreaterThanOrEqual(5)
  expect(within(progress).getByText('团队组建')).toBeInTheDocument()
  expect(within(progress).getByText('现场签到')).toBeInTheDocument()
  expect(await within(progress).findByText('当前待办')).toBeInTheDocument()
  expect(within(progress).getByRole('button', { name: '放弃参赛' })).toBeInTheDocument()
})

it('uses the current activity name on the overview while retaining the submitted name in details', async () => {
  sessionState.me = { name: '活动昵称' }
  ddc.application.mockResolvedValue(confirmedView)
  const page = renderPage(<MyApplication />)
  expect(await screen.findByRole('heading', { name: '你好，活动昵称' })).toBeInTheDocument()
  expect(document.querySelector('.event-ticket__person strong')).toHaveTextContent('活动昵称')
  await userEvent.click(screen.getByRole('button', { name: /查看报名内容/ }))
  expect(within(screen.getByRole('dialog', { name: '我的报名内容' })).getByText('选手甲')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '关闭报名详情' }))
  sessionState.me = { name: '新活动昵称' }
  page.rerender(<MemoryRouter><ToastProvider><MyApplication /></ToastProvider></MemoryRouter>)
  expect(screen.getByRole('heading', { name: '你好，新活动昵称' })).toBeInTheDocument()
  expect(document.querySelector('.event-ticket__person strong')).toHaveTextContent('新活动昵称')
})

it('keeps the submitted summary with its submit time when skills and attendance are empty, without a stray 0', async () => {
  ddc.application.mockResolvedValue({
    registrationId: 'reg-4a7b21', version: 1,
    application: { name: '选手甲', attendance: null, skills: [], status: 'submitted', stage: null, timeline: [{ action: 'submitted', at: '2030-10-12T06:26:00Z' }] },
  })
  renderPage(<MyApplication />)
  const summary = await screen.findByRole('region', { name: '已提交的报名' })
  expect(within(summary).getByText(/10\/12/)).toBeInTheDocument() // the recorded submit time
  expect(within(summary).queryByText('报名编号')).toBeNull()
  expect(summary.querySelector('.registration-summary')).toBeNull()
  // the summary guard is boolean: a falsy attendance||skills must not render a numeric 0,
  // which React would output as a bare text node inside the card
  expect([...summary.childNodes].filter(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()).map(n => n.textContent.trim())).toEqual([])
})

it('renders no submitted summary when only the registration ID is recorded', async () => {
  ddc.application.mockResolvedValue({
    registrationId: 'reg-000001', version: 2,
    application: { name: '选手甲', attendance: null, skills: [], status: 'submitted', stage: null, timeline: [] },
  })
  renderPage(<MyApplication />)
  await screen.findByRole('region', { name: '报名进度' })
  expect(screen.queryByRole('region', { name: '已提交的报名' })).toBeNull()
})

it('keeps the applicant-stage progress card with the legacy fallback text', async () => {
  ddc.application.mockResolvedValue({ registrationId: 'legacy1', version: 0, application: { name: '选手甲', status: 'checkedIn', stage: null, timeline: [] } })
  renderPage(<MyApplication />)
  const progress = await screen.findByRole('region', { name: '报名进度' })
  expect(within(progress).getByText('当前状态')).toBeVisible()
})

// --- 报名内容回看: the V12 side drawer ---
it('renders the registration review as a right-hand drawer with grouped read-only fields', () => {
  renderPage(<RegistrationDetails registrationId="reg-0142" onClose={() => {}} application={{
    name: '选手甲', org: '青橙机器人实验室', email: 'a@example.invalid', phone: '13800000000', skills: ['嵌入式'], attendance: '计划全程参加',
    team: '已有意向伙伴', link: '', experience: '做过视觉机器人', priorWork: '识别模型初版', idea: '桌面分拣', onsiteWork: '现场部署',
    rdkPlan: 'Edge AI', aiNativePlan: 'AI 辅助调试', hardwareNeeds: '机械臂', status: 'confirmed', stage: null,
    timeline: [{ action: 'submitted', at: '2030-10-12T06:26:00Z' }],
  }} />)
  const drawer = screen.getByRole('dialog', { name: '我的报名内容' })
  expect(drawer).toHaveClass('drawer--side')
  expect(within(drawer).getByText(/提交于 10\/12/)).toBeInTheDocument()
  for (const group of ['基本资料', '技能与经历', '开发计划']) expect(within(drawer).getByRole('heading', { name: group })).toBeInTheDocument()
  expect(drawer.querySelectorAll('.read-item').length).toBeGreaterThanOrEqual(14)
  expect(within(drawer).getByRole('button', { name: '关闭报名详情' })).toBeInTheDocument()
})

// --- 报名内容回看 (schemaVersion 2): the drawer follows the shared STEPS and keeps retired answers ---
it('shows a version 2 application in the shared step order with its stored branch and legacy answers', () => {
  renderPage(<RegistrationDetails registrationId="reg-0142" onClose={() => {}} application={{
    schemaVersion: 2, ageGroup: '18—30 岁', name: '选手甲', position: '机器人工程', org: '青橙机器人实验室', email: 'a@example.invalid', phone: '13800000000',
    skills: ['嵌入式'], link: '主页 https://example.com/u', rdkUsage: '用开发工具做过项目', roboticsExperience: '独立完成或主导过机器人项目',
    team: '已有意向伙伴', teamInfo: '青橙小队，3 人', projectBasis: '已有项目或半成品', projectPlan: '继续完善视觉分拣', hardwareNeeds: '机械臂',
    attendance: '需根据正式日程确认', source: '朋友介绍', truthConsent: true, dataConsent: true, publicityConsent: true,
    rdkExperience: '做过 开发工具 实机项目', status: 'submitted', stage: null,
    timeline: [{ action: 'submitted', at: '2030-10-12T06:26:00Z' }],
  }} />)
  const drawer = screen.getByRole('dialog', { name: '我的报名内容' })
  // All five current steps show, including the previously missing teamInfo / projectPlan answers.
  for (const group of ['基本资料', '技能与经历', '开发计划', '参赛安排', '确认提交']) expect(within(drawer).getByRole('heading', { name: group })).toBeInTheDocument()
  expect(within(drawer).getByText('青橙小队，3 人')).toBeInTheDocument()
  expect(within(drawer).getByText('继续完善视觉分拣')).toBeInTheDocument()
  expect(within(drawer).getByText('机器人工程')).toBeInTheDocument()
  // The branch not taken stays hidden; attendance and consent use their display values.
  expect(within(drawer).queryByText('你想在黑客松做什么？')).toBeNull()
  expect(within(drawer).getByText('还需确认时间')).toBeInTheDocument()
  expect(within(drawer).getAllByText('已确认').length).toBe(3)
  // 机器人经验旧第四档按现行三档标题展示为 实际做过项目（与 开发工具 第三档同文案），原枚举不上屏。
  expect(within(drawer).getAllByText('实际做过项目').length).toBe(2)
  expect(within(drawer).queryByText('独立完成或主导过机器人项目')).toBeNull()
  // 旧记录继续显示原三项确认（原表单），不出现虚假的新政策未确认行，也不追要当时不存在的参赛时间说明。
  expect(within(drawer).queryByText('个人信息保护协议与团队作品授权协议')).toBeNull()
  expect(within(drawer).queryByText('参赛时间说明')).toBeNull()
  expect(within(drawer).queryByText(/个人信息保护协议与团队作品授权协议确认于/)).toBeNull()
  // The retired combined question keeps its answer under its own heading.
  expect(within(drawer).getByRole('heading', { name: '旧版报名内容' })).toBeInTheDocument()
  expect(within(drawer).getByText('开发工具 / 机器人开发经验（原表单）')).toBeInTheDocument()
  expect(within(drawer).getByText('做过 开发工具 实机项目')).toBeInTheDocument()
})

// --- 报名内容回看（r49 历史政策）：标签与确认时间只写个人信息保护政策，不记成双协议 ---
it('shows the r49 confirmation as the privacy policy only, with its own time and the attendance reason', () => {
  renderPage(<RegistrationDetails registrationId="reg-0143" onClose={() => {}} application={{
    schemaVersion: 2, ageGroup: '18—30 岁', name: '示例选手八', email: 'lin@example.invalid', phone: '13800000001',
    skills: ['软件开发'], link: '主页 https://example.com/lin', rdkUsage: '用开发工具做过项目', roboticsExperience: '参与完成过机器人项目',
    team: '寻找队友', projectBasis: '暂无项目（从零开发或现场组队）', idea: '现场组队做视觉项目', hardwareNeeds: '无',
    attendance: '无法全程参加', attendanceReason: '周日晚有航班，预计 活动最后一天 18:00 前需离场', source: '朋友介绍',
    privacyConsent: true, privacyConsentVersion: '2030-11-02-r49', privacyConsentAt: '2030-11-02T10:00:00Z',
    status: 'submitted', stage: null, timeline: [{ action: 'submitted', at: '2030-11-02T10:00:00Z' }],
  }} />)
  const drawer = screen.getByRole('dialog', { name: '我的报名内容' })
  expect(within(drawer).getByText('个人信息保护政策')).toBeInTheDocument()
  expect(within(drawer).getByText('已确认')).toBeInTheDocument()
  expect(within(drawer).queryByText('真实性与报名审核确认（原表单）')).toBeNull()
  expect(within(drawer).queryByText('个人信息保护协议与团队作品授权协议')).toBeNull()
  expect(within(drawer).getByText(/个人信息保护政策确认于/)).toBeInTheDocument()
  expect(within(drawer).queryByText(/个人信息保护协议与团队作品授权协议确认于/)).toBeNull()
  // 长说明按完整阅读宽度显示，并保留原文。
  const wide = drawer.querySelector('.read-item--wide')
  expect(wide).not.toBeNull()
  expect(wide).toHaveTextContent('周日晚有航班，预计 活动最后一天 18:00 前需离场')
})

// --- 报名内容回看（r50 双协议）：现行版本的确认写全两个协议名 ---
it('labels the current r50 confirmation with both agreement names', () => {
  renderPage(<RegistrationDetails registrationId="reg-0144" onClose={() => {}} application={{
    schemaVersion: 2, ageGroup: '18—30 岁', name: '示例选手八', email: 'lin@example.invalid', phone: '13800000001',
    skills: ['软件开发'], link: '主页 https://example.com/lin', rdkUsage: '用开发工具做过项目', roboticsExperience: '参与完成过机器人项目',
    team: '寻找队友', projectBasis: '暂无项目（从零开发或现场组队）', idea: '现场组队做视觉项目', hardwareNeeds: '无',
    attendance: '无法全程参加', attendanceReason: '周日晚有航班，预计 活动最后一天 18:00 前需离场', source: '朋友介绍',
    privacyConsent: true, privacyConsentVersion: 'legacy-r50', privacyConsentAt: '2030-11-02T12:00:00Z',
    status: 'submitted', stage: null, timeline: [{ action: 'submitted', at: '2030-11-02T12:00:00Z' }],
  }} />)
  const drawer = screen.getByRole('dialog', { name: '我的报名内容' })
  expect(within(drawer).getByText('个人信息保护协议与团队作品授权协议')).toBeInTheDocument()
  expect(within(drawer).getByText('已确认')).toBeInTheDocument()
  expect(within(drawer).getByText(/个人信息保护协议与团队作品授权协议确认于/)).toBeInTheDocument()
})

// --- 团队成员卡片: real team name in the title, avatar cards, one-column layout ---
it('renders the team page with the real team name, member cards and two entry cards below', async () => {
  flow.state.mockResolvedValue({
    eligible: true, user: 'u1',
    myTeam: {
      _id: 't1', name: '青橙小队', count: 2, owner: 'u1', ownerName: '选手甲', isOwner: true, complete: false, candidates: [],
      members: [{ user: 'u1', name: '选手甲' }, { user: 'u2', name: '示例选手八' }],
    },
    project: null, files: [], window: { closedForJudging: true },
  })
  renderPage(<Team />)
  // the title is the team itself; the aria-label keeps the page role recognisable
  const title = await screen.findByRole('heading', { name: '我的团队' })
  expect(title).toHaveTextContent('青橙小队')
  const layout = document.querySelector('.team-layout-v2')
  expect(getComputedStyle(layout).gridTemplateColumns.split(' ').length).toBe(1) // one column, no right panel
  const cards = [...layout.querySelectorAll('.member-card')]
  // V13 adds the dashed 空缺席位 card next to the members while the team recruits.
  expect(cards.length).toBe(3)
  const slot = cards.find(card => card.classList.contains('member-card--open'))
  expect(slot).toHaveTextContent('空缺席位')
  expect(slot.querySelector('.member-avatar')).toBeNull()
  for (const card of cards.filter(card => card !== slot)) {
    expect(card.querySelector('.member-avatar')?.textContent).toHaveLength(1)
    expect(card.querySelector('.member-role')?.textContent).toMatch(/队长|队员/)
    // no invented participation status: the API exposes none
    expect(card).not.toHaveTextContent('已确认参赛')
  }
  // "you" comes from state.user, not from being the captain
  const mine = cards.find(card => card.textContent.includes('（你）'))
  expect(mine).toHaveClass('is-me')
  expect(within(mine).getByText('当前登录账号')).toBeInTheDocument()
  const other = cards.find(card => card !== mine)
  expect(other).not.toHaveClass('is-me')
  // two equal cards follow the member grid: project entry plus hardware entry
  const side = layout.querySelector('.team-side')
  expect(within(side).getByText('团队作品')).toBeInTheDocument()
  expect(within(side).getByText('硬件使用')).toBeInTheDocument()
  expect(within(side).getByRole('link', { name: /查看申请与借还/ })).toHaveAttribute('href', '/devices?tab=records')
  expect(within(side).getByText('还没有作品草稿')).toBeInTheDocument()
})

// --- 作品编辑: numbered form sections and the save indicator ---
it('structures the project editor as V12 numbered sections with an outline and save indicator', async () => {
  flow.state.mockResolvedValue({
    eligible: true,
    myTeam: { _id: 't1', name: '青橙小队', isMember: true, isOwner: true, owner: 'u1', ownerName: '选手甲', members: [], complete: false },
    project: { _id: 'p1', name: '桌面视觉分拣助手', track: '具身智能', ddcRevision: 2, technologies: [], ddcEvidence: {} },
    files: [], window: { start: '2030-01-01', end: '2031-01-01', serverTime: '2030-10-20' },
  })
  renderPage(<Project />)
  expect(await screen.findByRole('heading', { name: '我的作品' })).toBeInTheDocument()
  const main = document.querySelector('.project-layout')
  for (const [num, title] of [['01', '基本信息'], ['02', '开发证据'], ['03', '链接、附件与授权']]) {
    const section = within(main).getByRole('heading', { name: title }).closest('.form-section')
    expect(section.querySelector('.form-title span')?.textContent).toBe(num)
  }
  const evidenceSection = within(main).getByRole('heading', { name: '开发证据' }).closest('.form-section')
  expect(within(evidenceSection.querySelector('.evidence-grid')).getAllByText(/^(赛前基础|现场新增量|开发工具使用情况|AI native 证据)$/).length).toBe(4)
  // V13: the outline carries live completion counts from the real submit rules —
  // with only name+track filled and no attachments it is 3/6, 0/4 and 1/6 (the optional description,
  // and demo stay valid;
  // the GitHub source, cover, first file and display consent are required for submission).
  const outline = within(main).getByRole('navigation', { name: '作品内容导航' })
  expect(within(outline).getAllByRole('button').map(b => b.textContent)).toEqual(['01 基本信息3/6', '02 开发证据0/4', '03 链接、附件与授权1/6'])
  expect(document.querySelector('.save-indicator')).not.toBeNull()
  // attachments keep their real upload control
  expect(screen.getByLabelText('选择附件')).toBeInTheDocument()
})

// --- 申请与借还: the metric strip counts real units, never applications ---
it('counts the records metrics per device item rather than per application', async () => {
  const { default: Devices } = await import('../src/pages/Devices')
  const response = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
  vi.stubGlobal('fetch', vi.fn(async path => {
    if (path.endsWith('/state')) return response({ eligible: true, canApply: true })
    if (path.includes('/models')) return response({ items: [], pagination: {} })
    if (path.includes('/applications')) return response({
      items: [
        { id: 'b1', status: 'pending', items: [{ id: 'r1', modelId: 'm1', status: 'pending', quantity: 3 }] },
        { id: 'b2', status: 'partiallyLoaned', items: [{ id: 'r2', modelId: 'm1', status: 'approved', quantity: 2, reservedQuantity: 1, loanedQuantity: 1 }] },
      ], pagination: {},
    })
    if (path.includes('/loans')) return response({ items: [{ id: 'l1', modelId: 'm1', active: true }], pagination: {} })
    return response({ items: [], pagination: {} })
  }))
  window.history.replaceState({}, '', '/devices?tab=records')
  const view = render(<MemoryRouter initialEntries={['/devices?tab=records']}><ToastProvider><Devices /></ToastProvider></MemoryRouter>)
  await screen.findAllByText(/件在借/)
  const metrics = document.querySelector('.record-metrics')
  expect(metrics).toBeTruthy()
  // 1 loaned asset, 1 reserved (awaiting pickup) unit, 3 + 0 pending units — never "1 件" for a 3-item batch
  expect(metrics).toHaveTextContent('1 件在借')
  expect(metrics).toHaveTextContent('1 件待领取')
  expect(metrics).toHaveTextContent('3 件待审批')
  view.unmount()
  vi.unstubAllGlobals()
})

// --- 个人码: global identity entry only, never the credential in text ---
it('shows the personal code identity modal with uses and no credential text', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ badge: { code: 'DDC:U:SECRETVALUE', serverTime: new Date().toISOString(), expiresAt: new Date(Date.now() + 30000).toISOString() } }), { headers: { 'Content-Type': 'application/json' } })))
  ddc.ownPersonalCode.mockResolvedValue({ code: 'DDC:U:SECRETVALUE', serverTime: new Date().toISOString(), expiresAt: new Date(Date.now() + 30000).toISOString() })
  const { PersonalCodeButton } = await import('../src/components/codes')
  renderPage(<PersonalCodeButton />)
  await userEvent.click(screen.getByRole('button', { name: /个人码/ }))
  const dialog = screen.getByRole('dialog', { name: '我的个人码' })
  expect(dialog).toHaveClass('dialog--identity')
  expect([...dialog.querySelectorAll('.pass-use-list li')].map(li => li.textContent)).toEqual(['现场签到', '设备领取', '设备归还', '入场核验'])
  expect(within(dialog).getByRole('img', { name: '个人码二维码' })).toBeInTheDocument()
  expect(dialog).not.toHaveTextContent('SECRETVALUE')
  expect(dialog).not.toHaveTextContent('DDC:U:')
})


it('shows the returned request and an edit link without exposing private review notes', async () => {
  ddc.application.mockResolvedValue({ ...confirmedView,
    returnRequest: { message: '请补充项目分工及演示链接。' },
    application: { ...confirmedView.application, status: 'rejected', timeline: [
      { action: 'submitted', at: '2030-11-01T06:00:00Z' },
      { action: 'rejected', at: '2030-11-02T06:00:00Z' },
    ] } })
  renderPage(<MyApplication />)
  expect(await screen.findByText('请补充项目分工及演示链接。')).toBeVisible()
  expect(screen.getByRole('link', { name: /修改资料/ })).toHaveAttribute('href', '/apply')
  expect(screen.getByText('未通过')).toBeVisible()
  expect(screen.getByText('审核未通过')).toBeVisible()
  expect(screen.queryByRole('link', { name: /硬件实验室/ })).toBeNull()
})


it('makes final rejection read-only without suggesting editing or resubmission', async () => {
  ddc.application.mockResolvedValue({ ...confirmedView, returnRequest: { message: '本次项目不符合活动方向。' }, application: { ...confirmedView.application, status: 'rejected', rejectionMode: 'final', canResubmit: false, timeline: [{ action: 'submitted', at: '2030-11-05T01:00:00Z' }, { action: 'rejected', rejectionMode: 'final', at: '2030-11-05T02:00:00Z' }] } })
  renderPage(<MyApplication />)
  expect(await screen.findByRole('heading', { name: '报名审核未通过' })).toBeVisible()
  expect(screen.getByText('本次项目不符合活动方向。')).toBeVisible()
  expect(screen.queryByRole('link', { name: /修改资料/ })).toBeNull()
  expect(screen.queryByText('修改报名资料')).toBeNull()
  expect(screen.queryByText('修改报名资料后，重新提交审核。')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /查看报名内容/ }))
  expect(screen.getByRole('dialog', { name: '我的报名内容' })).toBeVisible()
})

it('opens the formal participant group only after a successful attendance confirmation and refreshes its notice', async () => {
 ddc.application.mockResolvedValue({...confirmedView, version:7, application:{...confirmedView.application,status:'accepted'}})
 ddc.confirmedGroup?.mockResolvedValue({title:'黑客松正式选手通知群',description:'后续重要通知和参赛对接将在活动群内进行，请扫码加入。',link:'https://example.com/participants'})
 ddc.confirm.mockImplementation(async()=>{ddc.notifications.mockResolvedValue({notifications:[{_id:'confirmed-notice',type:'application.confirmed',title:'参赛已确认，请加入正式选手通知群',body:'后续重要通知和参赛对接将在活动群内进行。',read:false}],unread:1,pagination:{total:1}});return confirmedView})
 renderPage(<MyApplication />)
 expect(await screen.findByRole('button',{name:/确认参赛/})).toBeVisible()
 expect(screen.queryByRole('button',{name:'加入正式选手通知群'})).toBeNull()
 await userEvent.click(screen.getByRole('button',{name:/确认参赛/}))
 await userEvent.click(within(screen.getByRole('dialog',{name:'确认参赛？'})).getByRole('button',{name:'确认参赛',exact:true}))
 const group=await screen.findByRole('dialog',{name:'加入正式选手通知群'})
 expect(await within(group).findByRole('img',{name:'黑客松正式选手通知群二维码'})).toBeVisible()
 expect(within(group).getByRole('link',{name:/打开群链接/})).toHaveAttribute('href',expect.stringContaining('example.com/participants'))
 expect(await screen.findByRole('heading',{name:'参赛已确认，请加入正式选手通知群'})).toBeVisible()
 await userEvent.click(within(group).getByRole('button',{name:'关闭弹窗'}))
 await userEvent.click(within(screen.getByRole('region',{name:'站内通知'})).getByRole('button',{name:'加入正式选手通知群'}))
 expect(await screen.findByRole('dialog',{name:'加入正式选手通知群'})).toBeVisible()
 expect(ddc.confirm).toHaveBeenCalledWith(7)
})

it('does not open the formal group when attendance confirmation fails', async () => {
 ddc.application.mockResolvedValue({...confirmedView,application:{...confirmedView.application,status:'accepted'}})
 ddc.confirm.mockRejectedValue(new Error('网络异常'))
 renderPage(<MyApplication />)
 await userEvent.click(await screen.findByRole('button',{name:/确认参赛/}))
 await userEvent.click(within(screen.getByRole('dialog',{name:'确认参赛？'})).getByRole('button',{name:'确认参赛',exact:true}))
 expect(await within(screen.getByRole('dialog',{name:'确认参赛？'})).findByText('出现了意外错误，请刷新页面后重试')).toBeVisible()
 expect(screen.queryByRole('dialog',{name:'加入正式选手通知群'})).toBeNull()
})

it('blocks a previously admitted minor from confirming attendance until guardian consent is recorded',async()=>{
 ddc.application.mockResolvedValue({...confirmedView,guardianAdmission:{blocked:true,required:true,status:'pending'},application:{...confirmedView.application,status:'accepted',ageGroup:'18 岁以下'}})
 ddc.guardian.mockResolvedValue({status:'pending'})
 renderPage(<MyApplication />)
 expect(await screen.findByRole('button',{name:/确认参赛/})).toBeDisabled()
 expect(screen.getByText('请联系组织方完成监护人确认后，再确认参赛。')).toBeVisible()
 expect(ddc.confirm).not.toHaveBeenCalled()
})
