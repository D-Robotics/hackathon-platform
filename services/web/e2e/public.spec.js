// Public pages without login, the owner's organiser editor and the review tab counts.
// Changes the organiser list (and restores it), so local database only (E2E_LIFECYCLE=1).
import { expect, test } from '@playwright/test'
import { accountId, login, shot } from './helpers'

test.skip(!process.env.E2E_LIFECYCLE, 'set E2E_LIFECYCLE=1 against a database reset by npm run e2e:seed')
test.describe.configure({ mode: 'serial' })

test('anonymous visitors get the public navigation and empty states', async ({ page }) => {
  await page.goto('results')
  await expect(page.getByRole('heading', { name: '结果公示' })).toBeVisible()
  await expect(page.getByText('结果尚未公示')).toBeVisible()
  const nav = page.getByRole('navigation', { name: '主导航' })
  await nav.getByRole('link', { name: '作品展厅' }).click()
  await expect(page.getByRole('heading', { name: '作品展厅' })).toBeVisible()
  await shot(page, 'public-03-gallery-closed')
  await page.getByRole('link', { name: '登录' }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fgallery$/)
})

test('owner adds and removes an organiser; unsaved settings edits survive', async ({ page, browser, request }) => {
  const other = await accountId(request, 'statusRejected')
  await login(page, 'admin')
  await page.goto('admin/settings')
  await expect(page.getByRole('heading', { name: '组织方' })).toBeVisible()
  await page.getByLabel('开放作品展厅').click()
  await expect(page.getByText('1 项修改未保存')).toBeVisible()

  const org = page.locator('section', { has: page.getByRole('heading', { name: '组织方' }) })
  await org.getByLabel('账号 ID').fill(other)
  await org.getByLabel('账号 ID').press('Enter')
  await org.getByLabel('账号 ID').fill(other)
  await org.getByRole('button', { name: '添加' }).click()
  await expect(org.getByText('已在名单中')).toBeVisible()
  await org.getByLabel('账号 ID').fill('')
  await org.getByRole('button', { name: '保存组织者' }).click()
  await expect(page.getByText('组织者名单已保存')).toBeVisible()
  await expect(page.getByText('1 项修改未保存')).toBeVisible()
  await shot(page, 'public-04-organisers')

  const second = await (await browser.newContext()).newPage()
  await login(second, 'statusRejected')
  await expect(second).toHaveURL(/\/app\/admin$/)
  await expect(second.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '报名审核' })).toBeVisible()
  // Organisers see the list but cannot change it.
  await second.goto('admin/settings')
  await expect(second.getByText('只有活动所有者可以修改名单。')).toBeVisible()
  await expect(second.getByRole('button', { name: '保存组织者' })).toHaveCount(0)

  await org.getByRole('button', { name: `移除 ${other}` }).click()
  await org.getByRole('button', { name: '保存组织者' }).click()
  await expect(org.getByText('还没有其他组织者。')).toBeVisible()
  await page.locator('.apply__actions').getByRole('button', { name: '还原' }).click()
  await expect(page.getByText('没有未保存的修改')).toBeVisible()

  await second.goto('admin')
  await expect(second).toHaveURL(/\/app\/me$/)
  await second.context().close()
})

test('review tabs show totals that match the list', async ({ page }) => {
  await login(page, 'admin')
  const tab = name => page.getByRole('tab', { name: new RegExp(`^${name}`) })
  await expect(tab('全部').locator('em')).toHaveText(/\d+/)
  const all = await tab('全部').locator('em').textContent()
  await expect(page.locator('.table-foot')).toContainText(`共 ${all} 条`)
  await tab('已确认').click()
  const confirmed = await tab('已确认').locator('em').textContent()
  await expect(page.locator('.table-foot, .empty').first()).toContainText(confirmed === '0' ? '没有符合条件的报名' : `共 ${confirmed} 条`)
  await page.getByRole('searchbox').fill('no-such-person-zzz')
  await expect(tab('全部').locator('em')).toHaveText('0')
})
