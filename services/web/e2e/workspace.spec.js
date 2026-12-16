// Teams and projects in the browser: create, apply, cancel, accept, edit, project draft,
// attachments, VERSION_CONFLICT, submit and team lock, read-only member view, organiser views,
// reject and dissolve. Changes data: needs a database reset by `npm run e2e:seed` (E2E_LIFECYCLE=1).
import { expect, test } from '@playwright/test'
import { login, logout, shot } from './helpers'

test.skip(!process.env.E2E_LIFECYCLE, 'set E2E_LIFECYCLE=1 against a database reset by npm run e2e:seed')
test.describe.configure({ mode: 'serial' })

const flowApi = '/api/event-flow/events/' + (process.env.VITE_DDC_EVENT_SLUG || 'hackathon-demo')
const nav = (page, name) => page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true })
const pdf = { name: '演示文稿.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') }

test('captain creates a team; another participant applies, withdraws and applies again', async ({ page, browser }) => {
  await login(page, 'flowLead')
  await expect(nav(page, '团队')).toBeVisible()
  await expect(page.getByRole('heading', { name: '参赛工作台' })).toBeVisible()
  await expect(page.locator('.workspace__card').first()).toContainText('还没有团队')
  await nav(page, '团队').click()
  await page.getByLabel('队名').fill('灵巧手')
  await page.getByLabel('团队简介').fill('做一只能听懂指令的桌面机械臂，缺视觉方向队友。')
  await page.getByRole('button', { name: '创建团队' }).click()
  await expect(page.getByRole('heading', { name: '我的团队' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '灵巧手' })).toBeVisible()

  const member = await (await browser.newContext()).newPage()
  await login(member, 'flowMember')
  await member.goto('team')
  const row = member.locator('.inbox li', { hasText: '灵巧手' })
  await row.getByRole('button', { name: '申请加入' }).click()
  const dialog = member.getByRole('dialog', { name: '申请加入「灵巧手」' })
  await expect(dialog.getByRole('button', { name: '发送申请' })).toBeDisabled()
  await dialog.getByLabel('申请留言').fill('我做过两年 YOLO 部署，想负责视觉。')
  await dialog.getByRole('button', { name: '发送申请' }).click()
  await expect(row.getByRole('button', { name: '撤回申请' })).toBeVisible()
  await row.getByRole('button', { name: '撤回申请' }).click()
  await expect(row.getByRole('button', { name: '申请加入' })).toBeVisible()
  await row.getByRole('button', { name: '申请加入' }).click()
  await dialog.getByLabel('申请留言').fill('我做过两年 YOLO 部署，想负责视觉。')
  await dialog.getByRole('button', { name: '发送申请' }).click()
  await expect(row.getByRole('button', { name: '撤回申请' })).toBeVisible()
  await shot(member, 'ws-01-team-list')

  await page.reload()
  const candidates = page.locator('section', { hasText: '入队申请' })
  await expect(candidates).toContainText('想负责视觉')
  await shot(page, 'ws-02-team-candidate')
  await candidates.getByRole('button', { name: '接受' }).click()
  await expect(page.getByText('2 / 4 人')).toBeVisible()
  await expect(page.locator('.member-list')).toContainText('示例选手5')

  await page.getByRole('button', { name: '编辑团队信息' }).click()
  await page.getByLabel('团队简介').fill('桌面机械臂：语音指令 + 视觉抓取。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)
  await expect(page.locator('.prewrap', { hasText: '桌面机械臂：语音指令 + 视觉抓取。' })).toBeVisible()
  await shot(page, 'ws-03-team')

  await member.reload()
  await expect(member.getByRole('heading', { name: '灵巧手' })).toBeVisible()
  await expect(member.getByRole('button', { name: '退出团队' })).toBeVisible()
})

test('captain drafts the project, uploads attachments and handles a stale save', async ({ page, request }) => {
  await login(page, 'flowLead')
  await nav(page, '作品').click()
  await expect(page.getByText('作品提交期开放中')).toBeVisible()
  await expect(page.getByRole('button', { name: '上传附件' })).toBeDisabled()

  await page.getByLabel('作品名称').fill('灵巧手 · 桌面整理机械臂')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('请选择项目分类')).toBeVisible()
  await page.getByLabel('项目分类').selectOption('具身智能')
  await page.getByLabel('一句话简介').fill('听懂一句话，把桌面收拾干净。')
  for (const t of ['Robotics', 'ROS 2', 'YOLO']) { await page.getByLabel('添加技术标签').fill(t); await page.getByLabel('添加技术标签').press('Enter') }
  await page.getByLabel('作品说明').fill('机械臂通过深度相机识别物体，多模态模型把自然语言拆解成抓取序列。')
  await page.getByLabel('代码仓库').fill('ftp://bad')
  await expect(page.getByText('请填写 http:// 或 https:// 开头的链接').first()).toBeVisible()
  await page.getByLabel('代码仓库').fill('https://github.com/example/dexhand')
  await page.getByText('在公开作品展厅中显示代码链接').click()
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText(/已保存 ·/)).toBeVisible()
  await expect(page.getByText('rev 1')).toBeVisible()

  // Wrong file types are refused before uploading.
  await page.locator('input[type=file]').setInputFiles({ name: 'tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') })
  await expect(page.getByText('仅支持 PDF、PNG、JPG、ZIP、TXT 文件')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(pdf)
  await expect(page.locator('.inbox')).toContainText('演示文稿.pdf')
  await expect(page.getByText('rev 2')).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.inbox li', { hasText: '演示文稿.pdf' }).getByRole('button', { name: '下载' }).click()])
  expect(download.suggestedFilename()).toBe('演示文稿.pdf')

  // The same captain saves from another tab; this page's revision is now stale.
  const auth = await tokenHeader(request)
  const s = await (await request.get(`${flowApi}/state`, { headers: { Authorization: auth } })).json()
  const p = s.project
  const r = await request.post(`${flowApi}/actions/project.save`, { headers: { Authorization: auth, 'Idempotency-Key': 'ws-' + Date.now() }, data: { revision: p.ddcRevision, name: p.name, punchline: '另一个标签页改的简介', description: p.description, track: p.track, technologies: p.technologies, source: p.source, demo: '', video: '', sourcePublic: true, priorWork: '', onsiteWork: '', rdkPlan: '', aiNativePlan: '' } })
  expect(r.ok()).toBeTruthy()
  await page.getByLabel('赛前基础').fill('已有机械臂本体和抓取 demo。')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('作品已在其他页面更新')).toBeVisible()
  await shot(page, 'ws-04-project-conflict')
  await page.getByRole('button', { name: '保留我的修改并覆盖' }).click()
  await expect(page.getByText('已用你的内容覆盖')).toBeVisible()
  await expect(page.getByLabel('一句话简介')).toHaveValue('听懂一句话，把桌面收拾干净。')
})

test('captain submits; the team locks; members see a read-only project', async ({ page, browser }) => {
  await login(page, 'flowLead')
  await page.goto('project')
  await page.getByRole('button', { name: '提交作品' }).click()
  await expect(page.getByText('还有内容没有完成')).toBeVisible()
  await expect(page.getByText('请填写现场新增量')).toBeVisible()
  await page.getByLabel('现场新增量').fill('现场完成语音指令到抓取的闭环。')
  await page.getByLabel('开发工具使用情况').fill('Robotics 运行检测模型和运动规划。')
  await page.getByLabel('AI native 证据').fill('大模型负责任务分解，替换掉规则状态机。')
  await page.getByRole('button', { name: '提交作品' }).click()
  await page.getByRole('dialog', { name: '提交作品？' }).getByRole('button', { name: '提交作品' }).click()
  await expect(page.locator('.page-head .badge').first()).toHaveText('已提交')
  await expect(page.getByText('已提交，修改后保存即更新')).toBeVisible()
  await shot(page, 'ws-05-project-submitted')
  await page.goto('team')
  await expect(page.locator('.badge', { hasText: '已锁定' })).toBeVisible()
  await expect(page.getByRole('button', { name: '编辑团队信息' })).toHaveCount(0)

  const member = await (await browser.newContext()).newPage()
  await login(member, 'flowMember')
  await expect(member.locator('.workspace__card').nth(1)).toContainText('已提交')
  await member.goto('project')
  await expect(member.getByText('作品由队长 选手丙 编辑和提交')).toBeVisible()
  await expect(member.getByText('听懂一句话，把桌面收拾干净。')).toBeVisible()
  await expect(member.getByRole('button', { name: '保存草稿' })).toHaveCount(0)
  await expect(member.locator('.inbox')).toContainText('演示文稿.pdf')
  await shot(member, 'ws-06-project-member')
  await member.goto('team')
  await expect(member.getByRole('button', { name: '退出团队' })).toHaveCount(0)
})

test('organiser sees teams and projects; captain rejects an applicant and dissolves', async ({ page, browser }) => {
  await login(page, 'admin')
  await nav(page, '团队与作品').click()
  await expect(page.locator('tbody tr', { hasText: '灵巧手' })).toContainText('2 / 4')
  // One row per team, with its project; the row opens the team page with the project.
  const row = page.locator('tbody tr', { hasText: '灵巧手' })
  await expect(row).toContainText('灵巧手 · 桌面整理机械臂')
  await expect(row).toContainText('已提交')
  await row.getByRole('link', { name: '查看 灵巧手' }).click()
  const detail = page.getByRole('region', { name: '灵巧手' })
  await expect(detail.locator('.member-list')).toContainText('示例选手5')
  await expect(detail).toContainText('大模型负责任务分解')
  await shot(page, 'ws-07-admin-team')
  const [download] = await Promise.all([page.waitForEvent('download'), detail.getByRole('button', { name: '下载' }).click()])
  expect(download.suggestedFilename()).toBe('演示文稿.pdf')
  await detail.getByRole('link', { name: '返回团队列表' }).click()
  await logout(page)

  await login(page, 'flowCheckLead')
  await page.goto('team')
  await page.getByLabel('队名').fill('验收队')
  await page.getByRole('button', { name: '创建团队' }).click()
  await expect(page.getByRole('heading', { name: '验收队' })).toBeVisible()
  const other = await (await browser.newContext()).newPage()
  await login(other, 'flowCheckMember')
  await other.goto('team')
  await other.locator('.inbox li', { hasText: '验收队' }).getByRole('button', { name: '申请加入' }).click()
  await other.getByRole('dialog').getByLabel('申请留言').fill('想加入')
  await other.getByRole('dialog').getByRole('button', { name: '发送申请' }).click()
  await expect(other.locator('.inbox li', { hasText: '验收队' }).getByRole('button', { name: '撤回申请' })).toBeVisible()
  await page.reload()
  await page.locator('section', { hasText: '入队申请' }).getByRole('button', { name: '拒绝' }).click()
  await expect(page.getByText('其他选手申请加入后会出现在这里。')).toBeVisible()
  await page.getByRole('button', { name: '解散团队' }).click()
  await page.getByRole('dialog', { name: '解散团队？' }).getByRole('button', { name: '解散团队' }).click()
  await expect(page.getByRole('heading', { name: '组队' })).toBeVisible()
})

// A second login for the same captain, as another tab would have.
let cached
async function tokenHeader(request) {
  if (!cached) cached = 'Bearer ' + (await import('./helpers.js')).fixtureSession('flowLead').token
  return cached
}
