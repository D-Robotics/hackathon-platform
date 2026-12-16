import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Apply from '../src/pages/Apply'

vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: async () => {}, refreshUnread: async () => {} }) }))

const draft = { registrationId: 'reg-1234', version: 1, application: { ageGroup: '18—30 岁', name: '', status: 'draft', stage: null, skills: [] } }
const show = () => render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)

beforeEach(() => {
  vi.resetAllMocks()
  ddc.guardian.mockResolvedValue(null)
  ddc.application.mockResolvedValue(draft)
  ddc.saveDraft.mockResolvedValue({ version: 2 })
  ddc.submit.mockResolvedValue({ version: 3 })
})

const stepLabels = () => [...document.querySelectorAll('.steps .steps__link')].map(b => b.textContent)

it('shows per-step missing counts derived from the real submit rules', async () => {
  show()
  await screen.findByText('先认识一下你')
  // 组队意向 no longer defaults, so the skills step owes 6: team, skills, experience, link and both experience questions.
  expect(stepLabels()[1]).toContain('待补 6 项')
  expect(stepLabels()[2]).toContain('待补 2 项')
  expect(stepLabels()[3]).toContain('待补 1 项')
  expect(stepLabels()[4]).toContain('待补 1 项')
  await userEvent.type(screen.getByLabelText(/^真实姓名/), '示例选手')
  await userEvent.type(screen.getByLabelText(/^联系电话/), '13800000000')
  await userEvent.type(screen.getByLabelText(/^邮箱/), 'chen@example.com')
  expect(stepLabels()[0]).toContain('填写中')
  await userEvent.click(screen.getAllByRole('button', { name: /保存并继续/ })[0])
  expect(await screen.findByText('你擅长什么，做过什么？')).toBeVisible()
  expect(stepLabels()[0]).toContain('已完成')
  expect(stepLabels()[1]).toContain('填写中')
})

it('jumps to the first step with a missing field and focuses that field on submit', async () => {
  show()
  await screen.findByText('先认识一下你')
  // Jump straight to the final step and try to submit.
  await userEvent.click(screen.getAllByRole('button', { name: /确认提交/ })[0])
  await userEvent.click(await screen.findByRole('checkbox', { name: /我已阅读并同意/ }))
  await userEvent.click(screen.getByRole('button', { name: /提交申请/ }))
  // The first blocking field (真实姓名, step 1) receives both the jump and the focus.
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-field', 'name'))
  expect(screen.getByText('先认识一下你')).toBeVisible()
  expect(await screen.findByText('请填写真实姓名')).toBeVisible()
})

it('requires email and link with their own messages on submit', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.type(screen.getByLabelText(/^真实姓名/), '示例选手')
  await userEvent.type(screen.getByLabelText(/^联系电话/), '13800000000')
  await userEvent.click(screen.getAllByRole('button', { name: /确认提交/ })[0])
  await userEvent.click(await screen.findByRole('checkbox', { name: /我已阅读并同意/ }))
  await userEvent.click(screen.getByRole('button', { name: /提交申请/ }))
  // Email is the first missing field; it gets the focus, and its message names the field.
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-field', 'email'))
  expect(screen.getByText('请填写邮箱')).toBeVisible()
  // Complete everything the link still depends on (email first), then submit again.
  await userEvent.type(screen.getByLabelText(/^邮箱/), 'chen@example.com')
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  await userEvent.click(screen.getByRole('checkbox', { name: '嵌入式' }))
  await userEvent.type(screen.getByLabelText(/^你做过什么项目/), '做过一台巡检小车')
  await userEvent.click(screen.getByRole('radio', { name: '没有用过' }))
  await userEvent.click(screen.getByRole('radio', { name: '没有做过' }))
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await userEvent.click(screen.getAllByRole('button', { name: /确认提交/ })[0])
  await userEvent.click(screen.getByRole('button', { name: /提交申请/ }))
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-field', 'link'))
  expect(screen.getByText('请填写项目或作品链接')).toBeVisible()
})

it('offers every single-choice question as an expanded radio chip group', async () => {
  show()
  await screen.findByText('先认识一下你')
  // The age group is directly selectable on the first step, no 修改年龄段 detour.
  expect(screen.queryByRole('button', { name: '修改年龄段' })).toBeNull()
  const age = screen.getByRole('radio', { name: '18—30 岁' })
  expect(age).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: '30 岁以上' }))
  expect(screen.getByRole('radio', { name: '30 岁以上' })).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: '18—30 岁' }))
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  // The two experience questions replace the old combined one, as required radios.
  expect(screen.queryByRole('radio', { name: /做过 开发工具 实机项目/ })).toBeNull()
  const rdkUsage = screen.getByRole('radio', { name: '基础使用过' })
  await userEvent.click(rdkUsage)
  expect(rdkUsage).toBeChecked()
  // The fourth 开发工具 tier is gone; switching happens within the three current options.
  // Both third tiers read 实际做过项目; the robotics radios follow the 开发工具 ones in the step.
  await userEvent.click(screen.getAllByRole('radio', { name: '实际做过项目' })[0])
  expect(rdkUsage).not.toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: '基础使用过' }))
  await userEvent.click(screen.getAllByRole('radio', { name: '实际做过项目' })[1])
  // 组队意向没有默认选项：三个单选初始都不选中，选择后才选中。
  for (const label of ['寻找队友', '已有意向伙伴', '暂未决定']) expect(screen.getByRole('radio', { name: label })).not.toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: '已有意向伙伴' }))
  expect(screen.getByRole('radio', { name: '已有意向伙伴' })).toBeChecked()
  await userEvent.type(screen.getByLabelText(/^已有意向伙伴：团队信息/), '未定，2人，负责软件')
  await userEvent.click(screen.getByRole('button', { name: /开发计划/ }))
  await userEvent.click(screen.getByRole('radio', { name: '有，准备继续开发已有项目' }))
  await userEvent.type(screen.getByLabelText(/^这次准备做什么项目/), '现有小车，这次继续接入 开发工具 感知')
  expect(screen.queryByLabelText(/^你想在黑客松做什么/)).toBeNull()
  await userEvent.click(screen.getByRole('radio', { name: '暂时没有，想从零开始或现场组队' }))
  expect(screen.queryByLabelText(/^这次准备做什么项目/)).toBeNull()
  expect(screen.getByLabelText(/^你想在黑客松做什么/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: /参赛安排/ }))
  // Attendance keeps its stored enum while showing the friendly label.
  await userEvent.click(screen.getByRole('radio', { name: '可以全程参加' }))
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ schemaVersion: 2, rdkUsage: '跑过示例或做过基础调试', roboticsExperience: '参与完成过机器人项目', attendance: '计划全程参加', teamInfo: '未定，2人，负责软件' }))
  // The final summary repeats the attendance display value, not the stored enum.
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  expect(screen.getByText('可以全程参加')).toBeVisible()
})

it('asks for a reason only when the applicant cannot attend the whole event', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.click(screen.getAllByRole('button', { name: /参赛安排/ })[0])
  // The three options read 可以全程参加、无法全程参加、还需确认时间 in that order.
  const labels = [...document.querySelectorAll('.choices--radio .choice span')].map(s => s.textContent)
  expect(labels).toEqual(['可以全程参加', '无法全程参加', '还需确认时间'])
  expect(screen.queryByLabelText(/^参赛时间说明/)).toBeNull()
  // Selecting 无法全程参加 shows the short explanation box and requires its answer.
  await userEvent.click(screen.getByRole('radio', { name: '无法全程参加' }))
  const reason = screen.getByLabelText(/^参赛时间说明/)
  expect(reason).toHaveAttribute('maxlength', '500')
  await userEvent.click(screen.getAllByRole('button', { name: /确认提交/ })[0])
  expect(stepLabels()[3]).toContain('待补 1 项')
  await userEvent.click(screen.getAllByRole('button', { name: /参赛安排/ })[0])
  // go() 在 requestAnimationFrame 后把焦点移到步骤标题；等它拿到焦点再输入，避免输入被打断。
  await waitFor(() => expect(screen.getByRole('heading', { name: '确认参赛时间' })).toHaveFocus())
  // 离开再回到该步会重新挂载输入框，重新查询后再输入。
  await userEvent.type(screen.getByLabelText(/^参赛时间说明/), '周六上午有考试，预计 活动第二天 13:00 后能到场')
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ attendance: '无法全程参加', attendanceReason: '周六上午有考试，预计 活动第二天 13:00 后能到场' }))
  // Switching back to full attendance hides the reason but keeps the draft text for re-selection.
  await userEvent.click(screen.getAllByRole('button', { name: /参赛安排/ })[0])
  await userEvent.click(screen.getByRole('radio', { name: '可以全程参加' }))
  expect(screen.queryByLabelText(/^参赛时间说明/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ attendance: '计划全程参加' }))
  expect(ddc.saveDraft.mock.calls.at(-1)[0].attendanceReason).toBe('周六上午有考试，预计 活动第二天 13:00 后能到场')
  await userEvent.click(screen.getAllByRole('button', { name: /参赛安排/ })[0])
  await userEvent.click(screen.getByRole('radio', { name: '无法全程参加' }))
  expect(screen.getByLabelText(/^参赛时间说明/)).toHaveValue('周六上午有考试，预计 活动第二天 13:00 后能到场')
})

it('shows the hardware reference above the textarea without pre-filling the answer', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.click(screen.getAllByRole('button', { name: /开发计划/ })[0])
  const textarea = screen.getByLabelText(/^你需要哪些硬件或技术支持/)
  expect(textarea).toHaveValue('')
  expect(textarea).toHaveAttribute('placeholder', '需要的硬件：名称、数量、用途\n自带的硬件：\n需要的技术支持：')
  const reference = document.querySelector('.apply__hardware-ref')
  expect(reference).not.toBeNull()
  expect(reference).toHaveTextContent('现场硬件参考')
  expect(reference).toHaveTextContent('开发板')
  expect(reference).toHaveTextContent('清单内外的硬件、自带设备和技术支持都可以写；没有需求可填“无”，未确定可填“待组队后确认”。')
  await userEvent.type(textarea, '无')
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ hardwareNeeds: '无' }))
})

it('accepts the optional position between org and skills', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.type(screen.getByLabelText(/^公司 \/ 学校/), '青橙大学')
  await userEvent.type(screen.getByLabelText(/^职位 \/ 专业/), '机器人工程')
  // 保存并继续 flushes the draft itself, so position is on the server before the next step.
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  expect(await screen.findByText('你擅长什么，做过什么？')).toBeVisible()
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ org: '青橙大学', position: '机器人工程' }))
})

it('adds custom skills with Enter or the button, on next, and never on blur', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  const input = await screen.findByLabelText('添加其他技能')
  fireEvent.change(input, { target: { value: 'VLA 微调' } })
  // An IME-composition Enter must not commit the half-finished text.
  const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  Object.defineProperty(composing, 'isComposing', { value: true })
  fireEvent(input, composing)
  expect(screen.queryByText('VLA 微调')).not.toBeInTheDocument()
  expect(input).toHaveValue('VLA 微调')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(screen.getByText('VLA 微调')).toBeInTheDocument()
  expect(input).toHaveValue('')
  // Blur alone adds nothing: no arbitrary flush that breaks IME.
  fireEvent.change(input, { target: { value: '未回车技能' } })
  fireEvent.blur(input)
  expect(screen.queryByText('未回车技能')).not.toBeInTheDocument()
  // But 保存并继续 commits the pending text before moving on: both skills are saved.
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  expect(await screen.findByText('活动中你想做出什么？')).toBeVisible()
  await waitFor(() => {
    const saved = ddc.saveDraft.mock.calls.at(-1)?.[0]
    expect(saved?.skills).toEqual(expect.arrayContaining(['VLA 微调', '未回车技能']))
  })
})

it('keeps the autosave flush before moving on and states the 时间待公布 event', async () => {
  show()
  await screen.findByText('先认识一下你')
  await userEvent.type(screen.getByLabelText(/^真实姓名/), '示例选手')
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalled())
  // Event card facts live in the side column of the apply page.
  expect(screen.getByText('时间待公布')).toBeInTheDocument()
  expect(screen.getByText('地点待公布')).toBeInTheDocument()
  // The participant flow reads 报名 → 审核 → 确认.
  expect(screen.getByText('报名 → 审核 → 确认')).toBeInTheDocument()
})

it('keeps saved profile answers when the retired combined experience question is not sent again', async () => {
  ddc.application.mockResolvedValue({ registrationId: 'reg-old', version: 4, application: { schemaVersion: 2, ageGroup: '18—30 岁', name: '老选手', status: 'draft', stage: null, skills: ['嵌入式'], rdkExperience: '做过 开发工具 实机项目' } })
  show()
  await screen.findByText('先认识一下你')
  expect(screen.getByLabelText(/^真实姓名/)).toHaveValue('老选手')
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  await userEvent.click(screen.getByRole('radio', { name: '没有用过' }))
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  // The new client no longer asks the combined question, but its old answer rides along untouched.
  await waitFor(() => {
    const saved = ddc.saveDraft.mock.calls.at(-1)?.[0]
    expect(saved?.rdkExperience).toBe('做过 开发工具 实机项目')
    expect(saved?.rdkUsage).toBe('还没用过')
  })
})

it('highlights the closest robotics tier for a stored fourth-tier answer and keeps it untouched', async () => {
  ddc.application.mockResolvedValue({ registrationId: 'reg-fourth', version: 3, application: { schemaVersion: 2, ageGroup: '18—30 岁', name: '老选手', status: 'draft', stage: null, skills: ['嵌入式'], roboticsExperience: '独立完成或主导过机器人项目' } })
  show()
  await screen.findByText('先认识一下你')
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  // 三档以新标题展示，不再出现第四个选项；已存的第四档高亮在 实际做过项目 上。
  expect(screen.getByRole('radio', { name: '没有做过' })).not.toBeChecked()
  expect(screen.getByRole('radio', { name: '基础实践过' })).not.toBeChecked()
  expect(screen.getAllByRole('radio', { name: '实际做过项目' })[1]).toBeChecked()
  expect(screen.queryByRole('radio', { name: '独立完成或主导过机器人项目' })).toBeNull()
  // 只编辑其他字段并自动保存：原枚举原样随草稿发出，不被改写成第三档。
  await userEvent.type(screen.getByLabelText(/^你做过什么项目/), '做过一台巡检小车')
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ experience: '做过一台巡检小车', roboticsExperience: '独立完成或主导过机器人项目' }))
  // 本人主动切换后，才保存对应的新枚举值。
  await userEvent.click(screen.getAllByRole('button', { name: /技能与经历/ })[0])
  await userEvent.click(screen.getByRole('radio', { name: '基础实践过' }))
  await userEvent.click(screen.getByRole('button', { name: /保存并继续/ }))
  await waitFor(() => expect(ddc.saveDraft.mock.calls.at(-1)[0]).toMatchObject({ roboticsExperience: '做过组装、调试或课程实验' }))
})


it('lets a returned applicant edit the same form after the ordinary deadline', async () => {
  ddc.application.mockResolvedValue({ ...draft, returnRequest: { message: '请补充你的项目分工。' },
    registrationWindow: { open: false, start: '2030-01-01', end: '2030-01-02', serverTime: '2030-11-05' },
    application: { ...draft.application, status: 'rejected', name: '退回选手' } })
  show()
  expect(await screen.findByText('请补充你的项目分工。')).toBeVisible()
  expect(screen.queryByText('报名已截止')).toBeNull()
  const name = screen.getByLabelText(/^真实姓名/)
  expect(name).toHaveValue('退回选手')
  await userEvent.clear(name)
  await userEvent.type(name, '补充选手')
  await userEvent.click(screen.getAllByRole('button', { name: /保存并继续/ })[0])
  await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ name: '补充选手' }), 1, expect.any(String)))
  await userEvent.click(screen.getAllByRole('button', { name: /确认提交/ })[0])
  expect(await screen.findByRole('button', { name: /重新提交审核/ })).toBeVisible()
})

it('still blocks first-time drafts after the registration deadline', async () => {
  ddc.application.mockResolvedValue({ ...draft, registrationWindow: { open: false, start: '2030-01-01', end: '2030-01-02', serverTime: '2030-11-05' } })
  show()
  expect(await screen.findByText('报名已截止')).toBeVisible()
  expect(screen.queryByLabelText(/^真实姓名/)).toBeNull()
})

it('can resolve a version conflict while supplementing a returned application', async () => {
  const returned = { ...draft, application: { ...draft.application, status: 'rejected', name: '原姓名' }, returnRequest: { message: '请补充资料' } }
  ddc.application.mockResolvedValueOnce(returned).mockResolvedValue({ ...returned, version: 3 })
  ddc.saveDraft.mockRejectedValueOnce(Object.assign(new Error('其他页面已修改'), { code: 'VERSION_CONFLICT' })).mockResolvedValue({ version: 4 })
  show()
  const name = await screen.findByLabelText(/^真实姓名/)
  await userEvent.clear(name)
  await userEvent.type(name, '更新姓名')
  await userEvent.click(screen.getAllByRole('button', { name: /保存并继续/ })[0])
  await userEvent.click(await screen.findByRole('button', { name: '保留我的修改并覆盖' }))
  await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ name: '更新姓名' }), 3, expect.any(String)))
})


it('does not expose the form when directly visiting apply after final rejection', async () => {
  ddc.application.mockResolvedValue({ ...draft, returnRequest: { message: '本次报名未通过。' }, application: { ...draft.application, status: 'rejected', rejectionMode: 'final', canResubmit: false } })
  show()
  expect(await screen.findByRole('heading', { name: '报名审核未通过' })).toBeVisible()
  expect(screen.queryByRole('textbox', { name: /^真实姓名/ })).toBeNull()
  expect(screen.getByRole('link', { name: '查看我的报名' })).toHaveAttribute('href', '/me')
  expect(ddc.saveDraft).not.toHaveBeenCalled()
})
