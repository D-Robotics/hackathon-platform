// Device checks for the shared dev environment, opt-in with E2E_DEV_WRITES=1.
// The API cannot delete, so every run leaves history rows:
// - default: the participant requests an existing device model (if one has stock) and withdraws
//   it — only withdrawn records remain;
// - E2E_DEV_FULL=1: the organiser also creates a "开发环境验收设备" model with one asset, which goes
//   request → approve → check-out → return. These stay on dev.
// Participant: E2E_TEAM_LEAD (default flowCheckLead), must be a confirmed participant.
import { expect, test } from '@playwright/test'
import { flowState, login, shot } from './helpers'

const who = process.env.E2E_TEAM_LEAD || 'flowCheckLead'
const full = !!process.env.E2E_DEV_FULL
const stamp = new Date().toISOString().slice(5, 19).replace('T', ' ')
let personal

test.skip(!process.env.E2E_DEV_WRITES, 'set E2E_DEV_WRITES=1 to change data on the dev environment')
test.describe.configure({ mode: 'serial' })

async function personalCode(page) {
  const issued = page.waitForResponse(r => r.ok() && /\/material\/events\/[^/]+\/state$/.test(r.url()))
  await page.getByRole('button', { name: '我的个人码' }).click()
  const dialog = page.getByRole('dialog', { name: '我的个人码' })
  await expect(dialog.locator('.qr svg')).toBeVisible()
  await expect(dialog.locator('.personal-code')).toHaveCount(0)
  const code = (await (await issued).json()).badge.code
  await dialog.getByRole('button', { name: '关闭' }).click()
  return code
}

test('precondition: the participant is confirmed', async ({ request }) => {
  const s = await flowState(request, who)
  test.skip(s.status !== 200 || !s.body.eligible || s.body.role !== 'participant', `${who} is not a confirmed participant`)
})

test('device: request an existing model and withdraw it', async ({ page }) => {
  await login(page, who)
  await page.goto('devices')
  await expect(page.getByRole('heading', { name: '可申请的设备' })).toBeVisible()
  personal = await personalCode(page)
  expect(personal).toMatch(/^DDC:U:/)
  const card = page.locator('.model-card').filter({ has: page.getByRole('button', { name: '申请', exact: true }) }).filter({ hasNotText: '暂无余量' }).first()
  test.skip(await card.count() === 0, 'no device model with stock on dev (use E2E_DEV_FULL=1 to create one)')
  const name = (await card.locator('b').first().textContent()).trim()
  await card.getByRole('button', { name: '申请', exact: true }).click()
  const row = page.locator('.inbox li', { hasText: name }).filter({ hasText: '待审批' })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: '撤销' }).click()
  await page.getByRole('dialog', { name: '撤销申请？' }).getByRole('button', { name: '撤销申请' }).click()
  await expect(page.locator('.inbox li', { hasText: name }).filter({ hasText: '已撤销' }).first()).toBeVisible()
  await shot(page, 'devmat-02-devices')
})

test('full: organiser model and asset, approve, check-out, return (E2E_DEV_FULL=1)', async ({ page, browser }) => {
  test.skip(!full, 'set E2E_DEV_FULL=1 to create a permanent model and asset on dev')
  const model = `开发环境验收设备 ${stamp}`
  await login(page, 'admin')
  await page.goto('admin/materials?tab=models')
  await page.getByLabel('型号名称').fill(model)
  await page.getByLabel('附件').fill('无')
  await page.getByRole('button', { name: '创建型号' }).click()
  const row = page.locator('tbody tr', { hasText: model })
  await row.getByRole('button', { name: '入库' }).click()
  await page.getByRole('dialog').getByLabel('编号前缀').fill('DEVCHK')
  await page.getByRole('dialog').getByLabel('数量').fill('1')
  await page.getByRole('dialog').getByRole('button', { name: '生成设备编号' }).click()
  await expect(row.locator('td').nth(2)).toHaveText('1')

  const p = await (await browser.newContext()).newPage()
  await login(p, who)
  await p.goto('devices')
  await p.locator('.model-card', { hasText: model }).getByRole('button', { name: '申请', exact: true }).click()
  await expect(p.locator('.model-card', { hasText: model })).toContainText('待审批')

  await page.goto('admin/materials')
  await page.locator('tbody tr', { hasText: model }).filter({ hasText: '待审批' }).getByRole('button', { name: '批准' }).click()
  await page.goto('admin/materials?tab=assets')
  const asset = page.locator('tbody tr', { hasText: model }).filter({ hasText: '已预留' })
  const code = (await asset.locator('td').first().textContent()).trim()
  await asset.getByRole('button', { name: '借出' }).click()
  const d = page.getByRole('dialog', { name: `借出 ${code}` })
  await d.getByLabel('设备码').fill(code)
  personal = await personalCode(p)
  await d.getByLabel('选手个人码').fill(personal)
  await d.getByLabel('选手个人码').press('Enter')
  await expect(d.getByText('与预留领取人一致，请核对本人。')).toBeVisible()
  await d.getByText('已当面核对设备和附件').click()
  await d.getByRole('button', { name: '确认借出' }).click()
  const loaned = page.locator('tbody tr', { hasText: code })
  await expect(loaned).toContainText('已借出')
  await loaned.getByRole('button', { name: '归还' }).click()
  await page.getByRole('dialog', { name: `归还 ${code}` }).getByText('已完成归还验收').click()
  await page.getByRole('dialog', { name: `归还 ${code}` }).getByRole('button', { name: '登记归还' }).click()
  await expect(loaned).toContainText('可借')
  await shot(page, 'devmat-03-assets')
})
