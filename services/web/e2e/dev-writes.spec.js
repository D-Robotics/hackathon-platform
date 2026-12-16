// Write checks for the shared dev environment, opt-in with E2E_DEV_WRITES=1.
// Each step first checks the account is in the expected state and skips otherwise, so a
// second run does nothing instead of failing halfway. What it changes on dev:
// - E2E_FRESH (default applicantB): draft → submitted → accepted → confirmed → checked in (cannot be undone)
// - E2E_PENDING (default applicantA): withdrawn and resubmitted, then a stale review is refused and
//   the stage ends at interview (still pending)
// - event settings: galleryOpen is toggled and restored to its original value
import { expect, test } from '@playwright/test'
import { submitErrors, formFrom } from '../src/lib/application.js'
import { apiAs, login, logout, shot } from './helpers'

// The search box applies after a pause; wait for the URL so the old result list is not used.
async function search(page, text) {
  await page.getByRole('searchbox').fill(text)
  await expect(page).toHaveURL(new RegExp('q=' + encodeURIComponent(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await expect(page.locator('tbody tr')).toHaveCount(1)
}

const fresh = process.env.E2E_FRESH || 'applicantB'
const pending = process.env.E2E_PENDING || 'applicantA'

test.skip(!process.env.E2E_DEV_WRITES, 'set E2E_DEV_WRITES=1 to change data on the dev environment')
test.describe.configure({ mode: 'serial' })

const state = async (request, account) => (await apiAs(request, account)).get('/application')

test('fresh applicant: two tabs on one draft, then fill and submit', async ({ browser, request }) => {
  const before = await state(request, fresh)
  test.skip(before.application.status !== 'draft', `${fresh} is ${before.application.status}, expected draft`)

  const first = await (await browser.newContext()).newPage()
  const second = await (await browser.newContext()).newPage()
  for (const page of [first, second]) { await login(page, fresh); await page.goto('apply'); await expect(page.getByLabel('学校 / 单位')).toBeVisible() }
  await first.getByLabel('学校 / 单位').fill('开发环境验收 · 标签页一')
  await expect(first.getByText(/已自动保存/)).toBeVisible()
  await second.getByLabel('学校 / 单位').fill('开发环境验收 · 标签页二')
  await expect(second.getByText('报名表已在其他页面更新')).toBeVisible()
  await shot(second, 'dev-01-draft-conflict')
  await second.getByRole('button', { name: '保留我的修改并覆盖' }).click()
  await expect(second.getByText(/已自动保存/)).toBeVisible()
  await first.close()

  const page = second
  await page.reload()
  await expect(page.getByLabel('学校 / 单位')).toHaveValue('开发环境验收 · 标签页二')
  await page.getByLabel('联系电话').fill('+86 139 0000 2030')
  await page.getByRole('button', { name: '保存并继续' }).click()
  const skills = page.locator('.choice', { hasText: '嵌入式' })
  if (!(await skills.locator('input').isChecked())) await skills.click()
  await page.getByLabel('相关经历').fill('开发环境验收：电控与嵌入式开发经验。')
  await page.getByLabel('赛前基础').fill('开发环境验收：已有移动底盘。')
  await page.getByLabel('线下参与').selectOption('计划全程参加')
  await page.getByRole('button', { name: '保存并继续' }).click()
  for (const [label, text] of [['参赛意向', '桌面整理机械臂'], ['现场新增量', '现场完成抓取闭环'], ['开发工具 使用计划', 'Robotics 运行视觉'], ['AI native 使用计划', '多模态模型拆解指令'], ['硬件需求', '机械臂与深度相机']]) {
    await page.getByLabel(label).fill(`开发环境验收：${text}。`)
  }
  await page.getByRole('button', { name: '保存并继续' }).click()
  await page.getByText('我确认以上信息真实').click()
  await shot(page, 'dev-02-apply-review')
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page).toHaveURL(/\/me$/)
  await expect(page.getByRole('heading', { name: '申请已提交，等待审核' })).toBeVisible()
  await shot(page, 'dev-03-me-submitted')
})

test('pending applicant withdraws and resubmits', async ({ page, request }) => {
  const before = await state(request, pending)
  test.skip(before.application.status !== 'submitted' || !!before.application.stage, `${pending} is ${before.application.status}/${before.application.stage}, expected submitted without stage`)
  // Resubmitting needs a complete form; never leave the account withdrawn.
  const missing = Object.keys(submitErrors(formFrom(before.application), true))
  test.skip(missing.length > 0, `${pending} form is incomplete (${missing.join(', ')}); not withdrawing`)

  await login(page, pending)
  await page.getByRole('button', { name: '撤回申请' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '撤回申请' }).click()
  await expect(page.getByRole('heading', { name: '报名草稿已保存' })).toBeVisible()
  await page.getByRole('link', { name: '继续填写' }).click()
  await page.getByRole('button', { name: '确认提交' }).click()
  await page.getByText('我确认以上信息真实').click()
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.getByRole('heading', { name: '申请已提交，等待审核' })).toBeVisible()
  await expect(page.locator('.track')).toContainText('撤回申请')
})

test('admin: stale review is refused, then note, shortlist and accept the fresh applicant', async ({ page, request }) => {
  const admin = await apiAs(request, 'admin')
  const pendingView = await state(request, pending), freshView = await state(request, fresh)

  await login(page, 'admin')
  // Version conflict on the pending applicant: another organiser waitlists it meanwhile.
  if (pendingView.application.status === 'submitted' && !pendingView.application.stage) {
    await search(page, pendingView.application.email)
    await page.getByRole('link', { name: '查看' }).click()
    const drawer = page.getByRole('region', { name: pendingView.application.name })
    const row = (await admin.get(`/applications?q=${encodeURIComponent(pendingView.application.email)}`)).applications[0]
    await admin.post(`/review/${row.id}`, { decision: 'waitlist', version: row.version })
    await drawer.getByRole('button', { name: '进入精筛' }).click()
    await page.getByRole('dialog', { name: '进入一对一精筛？' }).getByRole('button', { name: '进入精筛' }).click()
    await expect(drawer.getByText('这份报名刚被其他管理员或报名者更新')).toBeVisible()
    await expect(drawer.locator('.badge')).toHaveText('候补')
    await shot(page, 'dev-04-review-conflict')
    await drawer.getByRole('button', { name: '进入精筛' }).click()
    await page.getByRole('dialog', { name: '进入一对一精筛？' }).getByRole('button', { name: '进入精筛' }).click()
    await expect(drawer.locator('.badge')).toHaveText('审核中')
    await drawer.getByRole('link', { name: '返回报名列表' }).click()
  }

  test.skip(freshView.application.status !== 'submitted', `${fresh} is ${freshView.application.status}, expected submitted`)
  await search(page, freshView.application.email)
  await page.getByRole('link', { name: '查看' }).click()
  const drawer = page.getByRole('region', { name: freshView.application.name })
  await drawer.getByLabel('添加备注').fill('开发环境验收：备注写入测试。')
  await drawer.getByRole('button', { name: '保存备注' }).click()
  await expect(drawer.locator('.note-item').last()).toContainText('开发环境验收')
  await drawer.getByRole('button', { name: '进入精筛' }).click()
  await page.getByRole('dialog', { name: '进入一对一精筛？' }).getByRole('button', { name: '进入精筛' }).click()
  await expect(drawer.locator('.badge')).toHaveText('审核中')
  await drawer.getByRole('button', { name: '录取' }).click()
  await page.getByRole('dialog', { name: '录取这份申请？' }).getByRole('button', { name: '录取' }).click()
  await expect(drawer.locator('.badge')).toHaveText('已录取 · 待确认')
  await shot(page, 'dev-05-admin-accepted')
  await drawer.getByRole('link', { name: '返回报名列表' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 CSV' }).click()])
  expect(Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8')).toContain(freshView.application.email)
})

test('fresh applicant reads notifications and confirms', async ({ page, request }) => {
  const before = await state(request, fresh)
  test.skip(before.application.status !== 'accepted', `${fresh} is ${before.application.status}, expected accepted`)
  await login(page, fresh)
  await expect(page.getByRole('heading', { name: '恭喜，你已被录取。' })).toBeVisible()
  const unread = page.locator('.inbox li.is-unread')
  await expect(unread.first()).toBeVisible()
  const count = await unread.count()
  await unread.first().getByRole('button', { name: '标为已读' }).click()
  await expect(page.locator('.inbox li.is-unread')).toHaveCount(count - 1)
  await shot(page, 'dev-06-me-accepted')
  await page.getByRole('button', { name: '确认参赛' }).click()
  await page.getByRole('dialog', { name: '确认参赛？' }).getByRole('button', { name: '确认参赛' }).click()
  await expect(page.getByRole('heading', { name: '你已确认参赛' })).toBeVisible()
})

test('admin checks the fresh applicant in', async ({ page, request }) => {
  const before = await state(request, fresh)
  test.skip(before.application.status !== 'confirmed', `${fresh} is ${before.application.status}, expected confirmed`)
  await login(page, 'admin')
  await page.getByRole('link', { name: '现场签到' }).click()
  await expect(page.getByRole('heading', { name: '现场签到' })).toBeVisible()
  await search(page, before.application.email)
  await page.getByRole('button', { name: '签到' }).click()
  const dialog = page.getByRole('dialog', { name: '核验身份并签到' })
  await dialog.getByText('我已现场核验本人有效证件').click()
  await dialog.getByRole('button', { name: '完成签到' }).click()
  await expect(page.getByText('没有找到这位选手')).toBeVisible()
  await page.getByRole('tab', { name: '已签到' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await shot(page, 'dev-07-checked-in')
  await logout(page)
  await login(page, fresh)
  await expect(page.getByRole('heading', { name: '已签到，欢迎来到现场' })).toBeVisible()
})

test('admin toggles galleryOpen and restores it', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('link', { name: '活动设置' }).click()
  const box = page.getByLabel('开放作品展厅')
  const original = await box.isChecked()
  for (const value of [!original, original]) {
    await box.setChecked(value)
    await page.getByRole('button', { name: '保存设置' }).click()
    await expect(page.getByText('活动设置已保存')).toBeVisible()
    await expect(box).toBeChecked({ checked: value })
    await expect(page.getByText('没有未保存的修改')).toBeVisible()
  }
  await shot(page, 'dev-08-settings')
})
