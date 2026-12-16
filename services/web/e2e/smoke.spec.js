// Read-mostly checks that are safe on the shared dev environment: logins, page loads,
// filters, CSV export, deep links and response formats. Nothing is submitted or saved.
import { expect, test } from '@playwright/test'
import { eventApi, login, logout, shot } from './helpers'

const applicant = process.env.E2E_APPLICANT || 'applicantA'

test('applicant sees their status, timeline and inbox', async ({ page }) => {
  await login(page, applicant)
  await expect(page).toHaveURL(/\/app\/me$/)
  await expect(page.locator('.status .badge')).toBeVisible()
  await expect(page.getByRole('heading', { name: '报名进度' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '站内通知' })).toBeVisible()
  await shot(page, 'smoke-02-me')
  await page.goto('apply')
  await expect(page.locator('.apply, .stack').first()).toBeVisible()
  await shot(page, 'smoke-03-apply')
  // Organiser pages are not for applicants.
  await page.goto('admin')
  await expect(page).toHaveURL(/\/app\/me$/)
})

test('admin list: filters, paging info and CSV export', async ({ page }) => {
  await login(page, 'admin')
  await expect(page).toHaveURL(/\/app\/admin$/)
  await expect(page.locator('.table-foot, .empty').first()).toBeVisible()
  await shot(page, 'smoke-04-admin-list')
  await page.getByRole('tab', { name: '待审核' }).click()
  await expect(page).toHaveURL(/status=pending/)
  await page.getByLabel('审核阶段').selectOption('interview')
  await expect(page).toHaveURL(/status=pending&stage=interview|stage=interview&status=pending/)
  await page.getByRole('searchbox').fill('no-such-person-zzz')
  await expect(page).toHaveURL(/q=no-such-person-zzz/)
  await expect(page.getByText('没有符合条件的报名')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('searchbox')).toHaveValue('no-such-person-zzz')
  await page.getByRole('tab', { name: '全部' }).click()
  await page.getByRole('searchbox').fill('')
  await page.getByLabel('审核阶段').selectOption('')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 CSV' }).click()])
  const csv = Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8')
  expect(csv.startsWith('﻿"id","name","email"')).toBeTruthy()

  const rows = page.locator('tbody tr')
  if (await rows.count()) {
    await rows.first().getByRole('link', { name: '查看' }).click()
    await expect(page.getByRole('heading', { name: '报名内容' })).toBeVisible()
    await shot(page, 'smoke-05-admin-detail')
    await page.keyboard.press('Escape')
  }
})

test('confirmed participant opens the team and project pages', async ({ page }) => {
  const participant = process.env.E2E_PARTICIPANT || 'statusConfirmed'
  await login(page, participant)
  const nav = page.getByRole('navigation', { name: '主导航' })
  await expect(nav.getByRole('link', { name: '团队', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '参赛工作台' })).toBeVisible()
  await shot(page, 'smoke-09-me-workspace')
  await nav.getByRole('link', { name: '团队', exact: true }).click()
  await expect(page.getByRole('heading', { name: /组队|我的团队/ })).toBeVisible()
  await shot(page, 'smoke-10-team')
  await nav.getByRole('link', { name: '作品', exact: true }).click()
  await expect(page.locator('main')).toContainText(/先组队，再提交作品|作品/)
  await shot(page, 'smoke-11-project')
})

test('confirmed participant opens devices and the personal code', async ({ page }) => {
  await login(page, process.env.E2E_PARTICIPANT || 'statusConfirmed')
  const nav = page.getByRole('navigation', { name: '主导航' })
  await nav.getByRole('link', { name: '硬件实验室', exact: true }).click()
  await expect(page.getByRole('heading', { name: '硬件实验室' })).toBeVisible()
  await page.getByRole('button', { name: '我的个人码' }).click()
  await expect(page.getByRole('dialog', { name: '我的个人码' }).locator('.qr svg')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await shot(page, 'smoke-13-devices')
  await expect(nav.getByRole('link', { name: '打印', exact: true })).toHaveCount(0)
})

test('admin materials page loads', async ({ page }) => {
  await login(page, 'admin')
  const nav = page.getByRole('navigation', { name: '主导航' })
  await nav.getByRole('link', { name: '物料', exact: true }).click()
  for (const tab of ['申请', '设备', '型号', '入场核验', '记录']) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.locator('.table-foot, .empty').first()).toBeVisible()
  }
  await shot(page, 'smoke-15-admin-materials')
  await expect(nav.getByRole('link', { name: '打印', exact: true })).toHaveCount(0)
})

test('admin teams and projects pages load', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '团队与作品' }).click()
  await expect(page.getByRole('heading', { name: '团队与作品' })).toBeVisible()
  await expect(page.locator('.table-foot, .empty').first()).toBeVisible()
  const rows = page.locator('tbody tr')
  if (await rows.count()) {
    await rows.first().getByRole('link', { name: /^查看/ }).click()
    await expect(page.getByRole('heading', { name: '成员' })).toBeVisible()
  }
  await shot(page, 'smoke-12-admin-team')
})

test('judge task list and admin judging tabs load (nothing is saved)', async ({ page }) => {
  // Dev judge accounts may or may not hold the judge role on the event; either page is fine.
  await login(page, process.env.E2E_JUDGE || 'judge1')
  await page.goto('judging')
  await expect(page.locator('main')).toContainText(/初评任务|你还不是本活动的评委/)
  await expect(page.getByText('无法加载评审任务')).toHaveCount(0)
  await shot(page, 'smoke-17-judge-tasks')
  await logout(page)

  await login(page, 'admin')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '评审', exact: true }).click()
  await expect(page.getByRole('heading', { name: '评审管理' })).toBeVisible()
  await expect(page.locator('.page-head .badge').first()).toBeVisible()
  const expected = { 初赛评委: /评委/, 初赛评分详情: /评审组|还没有已提交的作品/, 结果与公示: '初赛' }
  for (const [tab, text] of Object.entries(expected)) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.locator('.card--flush')).toContainText(text)
  }
  await expect(page.getByText('无法加载评审数据')).toHaveCount(0)
  await shot(page, 'smoke-18-admin-judging')
})

test('admin check-in and settings pages load (nothing is saved)', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('link', { name: '现场签到' }).click()
  await expect(page.getByRole('heading', { name: '现场签到' })).toBeVisible()
  await shot(page, 'smoke-06-check-in')
  await page.getByRole('link', { name: '活动设置' }).click()
  await expect(page.getByText(/服务器时间/)).toBeVisible()
  await expect(page.getByRole('button', { name: '保存设置' })).toBeDisabled()
  await shot(page, 'smoke-07-settings')
  // Deep link reload is served by nginx's /app/ fallback.
  await page.reload()
  await expect(page.getByRole('heading', { name: '活动设置' })).toBeVisible()
  await logout(page)
  await page.goto('admin/settings')
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fsettings/)
})

test('public gallery and results open without login', async ({ page }) => {
  await page.goto('gallery')
  await expect(page.getByRole('heading', { name: '作品展厅' })).toBeVisible()
  await expect(page.locator('.gallery__card, .empty').first()).toBeVisible()
  await shot(page, 'smoke-19-gallery')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '结果公示' }).click()
  await expect(page.locator('main h1')).toHaveText(/结果公示|初评结果/)
  await expect(page.locator('tbody tr, .empty').first()).toBeVisible()
  await shot(page, 'smoke-20-results')
  await expect(page.getByRole('link', { name: '登录' })).toBeVisible()
})

test('phone layout has no horizontal scroll', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage()
  await page.goto('login')
  await expect(page.getByRole('heading', { name: '登录' })).toBeVisible()
  await login(page, applicant)
  await expect(page.getByRole('heading', { name: '报名进度' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await shot(page, 'smoke-08-me-phone')
  await page.goto('gallery')
  await expect(page.getByRole('heading', { name: '作品展厅' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
})

test('nginx and API contracts the app relies on', async ({ request }) => {
  const index = await request.get('admin/does-not-exist')
  expect(index.status()).toBe(200)
  expect(index.headers()['cache-control']).toBe('no-cache')
  const asset = (await index.text()).match(/\/app\/assets\/[^"]+\.js/)[0]
  expect((await request.get(asset)).headers()['cache-control']).toContain('immutable')
  const anon = await request.get(`${eventApi}/application`)
  expect(anon.status()).toBe(401)
  expect(await anon.json()).toMatchObject({ code: 'UNAUTHENTICATED', error: expect.any(String) })
})
