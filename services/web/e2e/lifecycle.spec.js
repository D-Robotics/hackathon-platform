// Full phase-1 flow in the browser: apply with autosave, withdraw and resubmit, review with
// notes, notifications, confirm, check-in, decline, settings, and the VERSION_CONFLICT paths.
// It changes data, so it needs a database reset by `npm run e2e:seed` (E2E_LIFECYCLE=1).
import { expect, test } from '@playwright/test'
import { apiAs, completeForm, login, logout, shot } from './helpers'

test.skip(!process.env.E2E_LIFECYCLE, 'set E2E_LIFECYCLE=1 against a database reset by npm run e2e:seed')
test.describe.configure({ mode: 'serial' })

test('applicant fills the form with autosave, reloads, and submits', async ({ page }) => {
  await login(page, 'applicantA')
  await expect(page.getByRole('heading', { name: '你还没有提交报名' })).toBeVisible()
  await shot(page, '01-me-empty')
  await page.getByRole('link', { name: '开始报名' }).click()

  await expect(page.getByRole('heading', { name: '先认识一下你' })).toBeVisible()
  await page.getByLabel('联系电话').fill('139 0000 0000')
  await page.getByLabel('学校 / 单位').fill('华东某高校 · 研二')
  await page.getByLabel('作品或主页链接').fill('ftp://example')
  await expect(page.getByText('请填写以 http:// 或 https:// 开头的链接')).toBeVisible()
  await page.getByLabel('作品或主页链接').fill('https://github.com/example')
  await expect(page.getByText(/已自动保存/)).toBeVisible()
  await shot(page, '02-apply-step1-saved')

  // The draft lives on the server: a reload brings it back.
  await page.reload()
  await expect(page.getByLabel('学校 / 单位')).toHaveValue('华东某高校 · 研二')
  await page.getByRole('button', { name: '保存并继续' }).click()

  await expect(page.getByRole('heading', { name: '你擅长什么，做过什么？' })).toBeVisible()
  await page.locator('.choice', { hasText: '软件开发' }).click()
  await page.locator('.choice', { hasText: '嵌入式' }).click()
  await page.getByLabel('添加其他技能').fill('ROS 2')
  await page.getByLabel('添加其他技能').press('Enter')
  await page.getByLabel('相关经历').fill('做过两年机器人社团的电控，用 ROS 2 写过一个移动底盘的导航。')
  await page.getByLabel('赛前基础').fill('已有一台可遥控的移动底盘。')
  await page.getByLabel('线下参与').selectOption('计划全程参加')
  await shot(page, '03-apply-step2')
  await page.getByRole('button', { name: '保存并继续' }).click()

  await expect(page.getByRole('heading', { name: '活动中你想做出什么？' })).toBeVisible()
  await page.getByLabel('参赛意向').fill('会听指令整理桌面的移动机械臂。')
  await page.getByLabel('现场新增量').fill('现场完成机械臂抓取与语音指令。')
  await page.getByLabel('开发工具 使用计划').fill('Robotics 跑视觉检测和导航。')
  await page.getByLabel('AI native 使用计划').fill('多模态模型把自然语言拆成动作序列。')
  await page.getByRole('button', { name: '保存并继续' }).click()

  await expect(page.getByRole('heading', { name: '检查一遍，然后提交' })).toBeVisible()
  // A missing field blocks the submit and jumps back to its step.
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByRole('heading', { name: '活动中你想做出什么？' })).toBeVisible()
  await expect(page.getByText('请填写硬件需求')).toBeVisible()
  await page.getByLabel('硬件需求').fill('机械臂一台、深度相机一个。')
  await page.getByRole('button', { name: '保存并继续' }).click()
  // Consent is required too.
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByText('请阅读并同意报名须知')).toBeVisible()
  await page.getByText('我确认以上信息真实').click()
  await shot(page, '04-apply-review')
  await page.getByRole('button', { name: '提交申请' }).click()

  await expect(page).toHaveURL(/\/me$/)
  await expect(page.getByRole('heading', { name: '申请已提交，等待审核' })).toBeVisible()
  await expect(page.locator('.track')).toContainText('提交申请')
  await shot(page, '05-me-submitted')
})

test('applicant withdraws and resubmits', async ({ page }) => {
  await login(page, 'applicantA')
  await page.getByRole('button', { name: '撤回申请' }).click()
  await expect(page.getByRole('dialog', { name: '撤回申请？' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '撤回申请' }).click()
  await expect(page.getByRole('heading', { name: '报名草稿已保存' })).toBeVisible()
  await expect(page.locator('.track')).toContainText('撤回申请')

  await page.getByRole('link', { name: '继续填写' }).click()
  await page.getByRole('button', { name: '确认提交' }).click()
  await page.getByText('我确认以上信息真实').click()
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByRole('heading', { name: '申请已提交，等待审核' })).toBeVisible()
})

test('admin filters, adds a note, shortlists, accepts and exports', async ({ page, request }) => {
  const b = await apiAs(request, 'applicantB')
  const draft = await b.put('/draft', { ...completeForm, version: 0 })
  await b.post('/submit', { ...completeForm, consent: true, version: draft.version })

  await login(page, 'admin')
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await shot(page, '06-admin-list')

  await page.getByRole('searchbox', { name: '搜索姓名、邮箱或手机号' }).fill('选手甲')
  await expect(page).toHaveURL(/q=%E8%AE%B8%E5%AE%89/)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('tab', { name: '待审核' }).click()
  await expect(page).toHaveURL(/status=pending/)
  await page.getByRole('link', { name: '查看' }).click()

  const drawer = page.getByRole('region', { name: '选手甲' })
  await expect(drawer.getByText('会听指令整理桌面的移动机械臂。')).toBeVisible()
  await drawer.getByLabel('添加备注').fill('电控基础扎实，安排一对一交流。')
  await drawer.getByRole('button', { name: '保存备注' }).click()
  await expect(drawer.locator('.note-item')).toContainText('电控基础扎实')
  await drawer.getByRole('button', { name: '进入精筛' }).click()
  await page.getByRole('dialog', { name: '进入一对一精筛？' }).getByRole('button', { name: '进入精筛' }).click()
  await expect(drawer.locator('.badge')).toHaveText('审核中')
  await shot(page, '07-admin-detail-shortlisted')
  await drawer.getByRole('link', { name: '返回报名列表' }).click()

  await page.getByLabel('审核阶段').selectOption('interview')
  await expect(page).toHaveURL(/stage=interview/)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('link', { name: '查看' }).click()
  await page.getByRole('region', { name: '选手甲' }).getByRole('button', { name: '录取' }).click()
  await page.getByRole('dialog', { name: '录取这份申请？' }).getByRole('button', { name: '录取' }).click()
  await expect(page.getByRole('region', { name: '选手甲' }).locator('.badge')).toHaveText('已录取 · 待确认')
  await page.getByRole('region', { name: '选手甲' }).getByRole('link', { name: '返回报名列表' }).click()

  await page.getByRole('tab', { name: '全部' }).click()
  await page.getByLabel('审核阶段').selectOption('')
  await page.getByRole('searchbox').fill('')
  await expect(page.locator('tbody tr')).toHaveCount(2)
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 CSV' }).click()])
  const csv = await (await download.createReadStream()).toArray().then(chunks => Buffer.concat(chunks).toString('utf8'))
  expect(csv).toContain('选手甲')
  expect(csv).toContain('选手乙')
})

test('a review based on a stale version is refused and the detail page reloads', async ({ page, request }) => {
  await login(page, 'admin')
  await page.getByRole('searchbox').fill('选手乙')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('link', { name: '查看' }).click()
  const drawer = page.getByRole('region', { name: '选手乙' })
  await expect(drawer.locator('.badge')).toHaveText('待审核')

  // Another organiser puts the application on the waitlist meanwhile.
  const admin = await apiAs(request, 'admin')
  const row = (await admin.get('/applications?q=%E5%91%A8%E5%AE%81')).applications[0]
  await admin.post(`/review/${row.id}`, { decision: 'waitlist', version: row.version })

  await drawer.getByRole('button', { name: '进入精筛' }).click()
  await page.getByRole('dialog', { name: '进入一对一精筛？' }).getByRole('button', { name: '进入精筛' }).click()
  await expect(drawer.getByText('这份报名刚被其他管理员或报名者更新')).toBeVisible()
  await expect(drawer.locator('.badge')).toHaveText('候补')
  await shot(page, '08-admin-version-conflict')
  // The refreshed version works.
  await drawer.getByRole('button', { name: '录取' }).click()
  await page.getByRole('dialog', { name: '录取这份申请？' }).getByRole('button', { name: '录取' }).click()
  await expect(drawer.locator('.badge')).toHaveText('已录取 · 待确认')
})

test('applicant reads notifications and confirms', async ({ page }) => {
  await login(page, 'applicantA')
  await expect(page.getByRole('heading', { name: '恭喜，你已被录取。' })).toBeVisible()
  const inbox = page.locator('.inbox')
  await expect(inbox.locator('li')).toHaveCount(2)
  await expect(page.locator('.nav-count')).toHaveText('2')
  await expect(inbox).toContainText('报名已录取，请确认参赛')
  await shot(page, '09-me-accepted')
  await inbox.locator('li').first().getByRole('button', { name: '标为已读' }).click()
  await expect(page.getByText('1 条未读')).toBeVisible()
  await expect(page.locator('.nav-count')).toHaveText('1')

  await page.getByRole('button', { name: '确认参赛' }).click()
  await page.getByRole('dialog', { name: '确认参赛？' }).getByRole('button', { name: '确认参赛' }).click()
  await expect(page.getByRole('heading', { name: '你已确认参赛' })).toBeVisible()
  await expect(page.locator('.track')).toContainText('确认参赛')
})

test('admin checks the participant in after verifying identity', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('link', { name: '现场签到' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: '签到' }).click()
  const dialog = page.getByRole('dialog', { name: '核验身份并签到' })
  await expect(dialog.getByRole('button', { name: '完成签到' })).toBeDisabled()
  await dialog.getByText('我已现场核验本人有效证件').click()
  await shot(page, '10-checkin-dialog')
  await dialog.getByRole('button', { name: '完成签到' }).click()
  await expect(page.getByText('没有待签到的选手')).toBeVisible()
  await page.getByRole('tab', { name: '已签到' }).click()
  await expect(page.locator('tbody tr')).toContainText('选手甲')
  await shot(page, '11-checkin-done')
  await logout(page)

  await login(page, 'applicantA')
  await expect(page.getByRole('heading', { name: '已签到，欢迎来到现场' })).toBeVisible()
  await expect(page.locator('.inbox')).toContainText('签到成功')
  await shot(page, '12-me-checked-in')
})

test('accepted applicant declines', async ({ page }) => {
  await login(page, 'applicantB')
  await page.getByRole('button', { name: '无法参加' }).click()
  await page.getByRole('dialog', { name: '放弃参赛资格？' }).getByRole('button', { name: '确认放弃' }).click()
  await expect(page.getByRole('heading', { name: '你已放弃参赛' })).toBeVisible()
})

test('two tabs editing one draft: the stale tab pauses autosave and can keep its edits', async ({ browser }) => {
  const first = await (await browser.newContext()).newPage()
  const second = await (await browser.newContext()).newPage()
  for (const page of [first, second]) {
    await login(page, 'statusNew')
    await page.goto('apply')
    await expect(page.getByLabel('学校 / 单位')).toBeVisible()
  }
  await first.getByLabel('学校 / 单位').fill('第一个标签页')
  await expect(first.getByText(/已自动保存/)).toBeVisible()
  await second.getByLabel('学校 / 单位').fill('第二个标签页')
  await expect(second.getByText('报名表已在其他页面更新')).toBeVisible()
  await shot(second, '13-apply-draft-conflict')
  await second.getByRole('button', { name: '保留我的修改并覆盖' }).click()
  await expect(second.getByText(/已自动保存/)).toBeVisible()
  await first.reload()
  await expect(first.getByLabel('学校 / 单位')).toHaveValue('第二个标签页')
})

test('admin edits event settings; a stale save is refused', async ({ page, request }) => {
  await login(page, 'admin')
  await page.getByRole('link', { name: '活动设置' }).click()
  await expect(page.getByText(/报名开放中/)).toBeVisible()
  await shot(page, '14-settings')

  await page.getByLabel('开放作品展厅').check()
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect(page.getByText('活动设置已保存')).toBeVisible()
  await expect(page.getByText('version 1')).toBeVisible()

  // End before start is caught before saving.
  const end = page.locator('section', { hasText: '报名期' }).getByLabel('结束时间')
  await end.fill('2020-01-01T00:00')
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect(page.getByText('结束时间须晚于开始时间')).toBeVisible()
  await page.getByRole('button', { name: '还原' }).click()

  const admin = await apiAs(request, 'admin')
  await admin.put('/settings', { version: 1, galleryOpen: false })
  await page.getByLabel('发布活动').uncheck()
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect(page.getByText('设置刚被其他管理员修改')).toBeVisible()
  await expect(page.getByLabel('发布活动')).toBeChecked()
  await expect(page.getByText('version 2')).toBeVisible()
})

test('logout revokes the token', async ({ page }) => {
  await login(page, 'applicantA')
  const token = await page.evaluate(prefix => JSON.parse(sessionStorage.getItem('platform.session.' + prefix)).token, process.env.DDC_PUBLIC_PATH || '')
  await logout(page)
  const res = await page.request.get('/api/ddc/me', { headers: { Authorization: `Bearer ${token}` } })
  expect(res.status()).toBe(401)
  expect((await res.json()).code).toBe('TOKEN_REVOKED')
  await page.goto('me')
  await expect(page).toHaveURL(/\/login\?next=%2Fme/)
})
