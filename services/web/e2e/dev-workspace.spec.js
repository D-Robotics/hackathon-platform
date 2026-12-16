// Team and project checks for the shared dev environment, opt-in with E2E_DEV_WRITES=1.
// Default level is fully reversible: a team is created, joined, edited, left and dissolved.
// With E2E_DEV_PROJECT=1 the captain also saves a project draft and uploads a file; a team with a
// project cannot be dissolved, so that team and draft stay on dev (nothing is submitted).
// Accounts: E2E_TEAM_LEAD / E2E_TEAM_MEMBER (default flowCheckLead / flowCheckMember); both must be
// confirmed participants without a team, otherwise every step skips.
import { expect, test } from '@playwright/test'
import { flowState, login, shot } from './helpers'

const lead = process.env.E2E_TEAM_LEAD || 'flowCheckLead'
const member = process.env.E2E_TEAM_MEMBER || 'flowCheckMember'
const withProject = !!process.env.E2E_DEV_PROJECT
const teamName = '开发环境验收队 ' + new Date().toISOString().slice(5, 19).replace('T', ' ')
const pdf = { name: '开发验收.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') }

test.skip(!process.env.E2E_DEV_WRITES, 'set E2E_DEV_WRITES=1 to change data on the dev environment')
test.describe.configure({ mode: 'serial' })

test('preconditions: both accounts are confirmed and have no team', async ({ request }) => {
  for (const account of [lead, member]) {
    const s = await flowState(request, account)
    test.skip(s.status !== 200, `${account}: /state answered ${s.status} ${s.body.code || ''}`)
    test.skip(!s.body.eligible || s.body.role !== 'participant', `${account} is not a confirmed participant (role ${s.body.role}, eligible ${s.body.eligible})`)
    test.skip(!!s.body.myTeam, `${account} already has team ${s.body.myTeam?.name}`)
  }
})

test('captain creates a team, member applies, captain accepts and edits', async ({ page, browser, request }) => {
  test.skip(!!(await flowState(request, lead)).body.myTeam || !!(await flowState(request, member)).body.myTeam, 'an account already has a team')
  await login(page, lead)
  await page.goto('team')
  await page.getByLabel('队名').fill(teamName)
  await page.getByLabel('团队简介').fill('开发环境验收用的临时团队。')
  await page.getByRole('button', { name: '创建团队' }).click()
  await expect(page.getByRole('heading', { name: teamName })).toBeVisible()

  const other = await (await browser.newContext()).newPage()
  await login(other, member)
  await other.goto('team')
  const row = other.locator('.inbox li', { hasText: teamName })
  await row.getByRole('button', { name: '申请加入' }).click()
  await other.getByRole('dialog').getByLabel('申请留言').fill('开发环境验收：申请加入。')
  await other.getByRole('dialog').getByRole('button', { name: '发送申请' }).click()
  await expect(row.getByRole('button', { name: '撤回申请' })).toBeVisible()
  await shot(other, 'devws-01-team-list')

  await page.reload()
  await page.locator('section', { hasText: '入队申请' }).getByRole('button', { name: '接受' }).click()
  await expect(page.getByText('2 / 4 人')).toBeVisible()
  await page.getByRole('button', { name: '编辑团队信息' }).click()
  await page.getByLabel('团队简介').fill('开发环境验收：团队简介已修改。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.locator('.prewrap', { hasText: '团队简介已修改' })).toBeVisible()
  await shot(page, 'devws-02-team')
})

test('captain saves a project draft and uploads a file (E2E_DEV_PROJECT=1)', async ({ page, request }) => {
  test.skip(!withProject, 'set E2E_DEV_PROJECT=1 to leave a draft project on dev')
  const s = (await flowState(request, lead)).body
  test.skip(s.myTeam?.name !== teamName || !!s.project, 'the test team is missing or already has a project')
  await login(page, lead)
  await page.goto('project')
  await expect(page.getByText('作品提交期开放中')).toBeVisible()
  await page.getByLabel('作品名称').fill('开发环境验收作品')
  await page.getByLabel('项目分类').selectOption('智能硬件')
  await page.getByLabel('一句话简介').fill('开发环境验收：草稿保存与附件上传。')
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(page.getByText('rev 1')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(pdf)
  await expect(page.locator('.inbox')).toContainText('开发验收.pdf')
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.inbox li', { hasText: '开发验收.pdf' }).getByRole('button', { name: '下载' }).click()])
  expect(download.suggestedFilename()).toBe('开发验收.pdf')
  await shot(page, 'devws-03-project-draft')
})

test('member leaves and the captain dissolves the team (default level only)', async ({ page, browser, request }) => {
  test.skip(withProject, 'with E2E_DEV_PROJECT=1 the team keeps its draft and stays')
  test.skip((await flowState(request, lead)).body.myTeam?.name !== teamName, 'the test team is missing')
  const other = await (await browser.newContext()).newPage()
  await login(other, member)
  await other.goto('team')
  await other.getByRole('button', { name: '退出团队' }).click()
  await other.getByRole('dialog', { name: '退出团队？' }).getByRole('button', { name: '退出团队' }).click()
  await expect(other.getByRole('heading', { name: '组队' })).toBeVisible()

  await login(page, lead)
  await page.goto('team')
  await page.getByRole('button', { name: '解散团队' }).click()
  await page.getByRole('dialog', { name: '解散团队？' }).getByRole('button', { name: '解散团队' }).click()
  await expect(page.getByRole('heading', { name: '组队' })).toBeVisible()
  expect((await flowState(request, lead)).body.myTeam).toBeNull()
  expect((await flowState(request, member)).body.myTeam).toBeNull()
})
