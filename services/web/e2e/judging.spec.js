// Judging end to end: judges and invitations, exclude / restore / assign, judge scoring with
// the API; one of each action goes through the pages. It reuses the workspace accounts, so it runs
// on its own right after a reseed: `npm run e2e:judging` (E2E_JUDGING=1).
import { expect, test } from '@playwright/test'
import { apiAs, flowAct, flowGet, flowUpload, login, logout, shot } from './helpers'

test.skip(!process.env.E2E_JUDGING, 'run npm run e2e:judging (reseeds the local database first)')
test.describe.configure({ mode: 'serial' })

const nav = (page, name) => page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true })
const projects = {}
const judges = Array.from({ length: 8 }, (_, i) => ({ account: 'judge' + (i + 1), user: 'demo|judge-' + (i + 1), group: i < 4 ? 'A' : 'B' }))

async function makeProject(request, lead, team, name) {
  await flowAct(request, lead, 'team.create', { name: team, description: '' })
  const evidence = { priorWork: '已有底盘', onsiteWork: '现场闭环', rdkPlan: 'Robotics', aiNativePlan: '大模型规划' }
  const form = { name, punchline: name + ' 简介', summary: name + ' 简介', description: '说明', track: '具身智能', platforms: ['Robotics'], technologies: ['Robotics'], source: 'https://github.com/example/rdk_model_zoo', video: 'https://media.example.org/a/demo', caseConsent: true, ...evidence }
  const saved = await flowAct(request, lead, 'project.save', { ...form, revision: 0 })
  const cover = await flowUpload(request, lead, saved.project._id, saved.project.ddcRevision, { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNssAAAAASUVORK5CYII=', 'base64') })
  const ready = await flowAct(request, lead, 'project.save', { ...form, coverFileId: cover.id, revision: saved.project.ddcRevision + 1 })
  const submitted = await flowAct(request, lead, 'project.submit', { revision: ready.project.ddcRevision })
  return submitted.project._id
}
async function scoreAs(request, account, projectId, scores) {
  const mine = (await flowGet(request, account, 'scores?limit=200')).items.find(s => s.project === projectId)
  return flowAct(request, account, 'judge.score', { projectId, round: 'prelim', version: mine?.version || 0, scores, comment: '', submit: true })
}

test('setup: two submitted projects and seven judges through the API', async ({ request }) => {
  projects.hand = await makeProject(request, 'flowLead', '灵巧手', '灵巧手 · 桌面整理机械臂')
  projects.dog = await makeProject(request, 'flowCheckLead', '巡检队', '巡检机器狗')
  for (const j of judges.slice(1)) await flowAct(request, 'admin', 'judge.assignRole', { user: j.user, group: j.group })
})

test('public gallery: closed by default, lists submitted projects once opened (no login)', async ({ browser, request }) => {
  const page = await (await browser.newContext()).newPage()
  await page.goto('gallery')
  await expect(page.getByText('展厅暂未开放')).toBeVisible()
  await expect(page.getByRole('link', { name: '登录' })).toBeVisible()
  const admin = await apiAs(request, 'admin')
  const s = await admin.get('/settings')
  await admin.put('/settings', { galleryOpen: true, version: s.version })
  await page.reload()
  await expect(page.locator('.gallery__card')).toHaveCount(2)
  await page.getByRole('button', { name: '查看 巡检机器狗' }).click()
  await expect(page.getByRole('dialog', { name: '巡检机器狗' })).toContainText('巡检队')
  await shot(page, 'public-01-gallery')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  // Internal fields stay out of the public payload.
  const body = await (await request.get('/api/ddc/events/hackathon-demo/gallery')).json()
  expect(body.projects.every(p => !('evidence' in p) && !('ddcRevision' in p) && !('source' in p))).toBeTruthy()
  const now = await admin.get('/settings')
  await admin.put('/settings', { galleryOpen: false, version: now.version })
  await page.context().close()
})

test('organiser authorises a judge, invites and revokes', async ({ page }) => {
  await login(page, 'admin')
  await nav(page, '评审').click()
  await expect(page.getByText('A 组 3 人')).toBeVisible()
  await page.getByLabel('账号 ID').fill('demo|judge-1')
  await page.getByLabel('组别').first().selectOption('A')
  await page.getByRole('button', { name: '授权评委' }).click()
  await expect(page.getByText('A 组 4 人')).toBeVisible()
  await expect(page.getByText('B 组 4 人')).toBeVisible()
  await page.getByLabel('邮箱').fill('invitee@example.invalid')
  await page.getByRole('button', { name: '创建邀请' }).click()
  await expect(page.getByText('发给 invitee@example.invalid 的邀请链接（只显示这一次）')).toBeVisible()
  await expect(page.locator('.alert .mono')).toContainText('/app/judge-invite?token=')
  await shot(page, 'judge-01-judges')
  const row = page.locator('tbody tr', { hasText: 'invitee@example.invalid' })
  await expect(row).toContainText('待认领')
  await row.getByRole('button', { name: '撤销' }).click()
  await expect(row).toContainText('已撤销')
})

test('organiser excludes and restores, then assigns both projects to A + B', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('admin/judging?tab=prelim')
  const dog = page.locator('tbody tr', { hasText: '巡检机器狗' })
  await dog.getByRole('button', { name: '移出评审' }).click()
  await page.getByRole('dialog').getByLabel('原因').fill('核对参赛资格')
  await page.getByRole('dialog').getByRole('button', { name: '移出' }).click()
  await expect(dog).toContainText('已移出')
  await dog.getByRole('button', { name: '恢复参评' }).click()
  await page.getByRole('dialog').getByLabel('原因').fill('资格核对通过')
  await page.getByRole('dialog').getByRole('button', { name: '恢复' }).click()
  await expect(dog).toContainText('未分配')
  for (const name of ['灵巧手 · 桌面整理机械臂', '巡检机器狗']) {
    const row = page.locator('tbody tr', { hasText: name })
    await row.getByRole('button', { name: '分配' }).click()
    const d = page.getByRole('dialog', { name: `分配初评 · ${name}` })
    await expect(d.getByText('A 组（4 人）')).toBeVisible()
    await d.getByRole('button', { name: '分配' }).click()
    await expect(row).toContainText('A + B')
    await expect(row).toContainText('0 / 8')
  }
  await shot(page, 'judge-03-prelim')
})

test('judge saves a draft, submits one project and leaves the other unscored', async ({ page }) => {
  await login(page, 'judge1')
  await expect(page).toHaveURL(/\/app\/judging$/)
  await expect(nav(page, '初评任务')).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.locator('tbody tr', { hasText: '灵巧手' }).getByRole('link', { name: '去评分' }).click()
  await expect(page.getByRole('heading', { name: '灵巧手 · 桌面整理机械臂' })).toBeVisible()
  const inputs = page.locator('.judge-sheet input[type=number]')
  for (const [i, v] of ['31', '20', '15', '12', '8'].entries()) await inputs.nth(i).fill(v)
  await page.getByRole('button', { name: '暂存' }).click()
  await expect(page.getByText('请填写 0–30 的整数')).toBeVisible()
  await inputs.nth(0).fill('28')
  await page.getByLabel('评语').fill('完成度高，演示稳定。')
  await page.getByRole('button', { name: '暂存' }).click()
  await expect(page.locator('.page-head .badge')).toHaveText('已暂存')
  await expect(page.locator('.score-total')).toContainText('83')
  await page.getByRole('button', { name: '提交评分' }).click()
  await page.getByRole('dialog', { name: '提交评分？' }).getByRole('button', { name: '提交评分' }).click()
  await expect(page.locator('.page-head .badge')).toHaveText('已提交')
  await expect(inputs.nth(0)).toBeDisabled()
  await shot(page, 'judge-04-score')

  await nav(page, '初评任务').click()
  await page.locator('tbody tr', { hasText: '巡检机器狗' }).getByRole('link', { name: '去评分' }).click()
  await expect(page.getByRole('button', { name: '回避' })).toHaveCount(0)
  await nav(page, '初评任务').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
})

test('organiser replaces a judge who has not scored and reopens a submitted score', async ({ page }) => {
  await flowAct(page.request, 'admin', 'judge.assignRole', { user: 'demo|status-new', group: 'A' }).catch(async () => {
    // statusNew has no profile until its first login.
    await login(page, 'statusNew'); await logout(page)
    await flowAct(page.request, 'admin', 'judge.assignRole', { user: 'demo|status-new', group: 'A' })
  })
  await login(page, 'admin')
  await page.goto('admin/judging?tab=prelim')
  await page.locator('tbody tr', { hasText: '灵巧手' }).getByRole('button', { name: '评委' }).click()
  const d = page.getByRole('dialog', { name: '初评评委 · 灵巧手 · 桌面整理机械臂' })
  await d.locator('tbody tr', { hasText: 'A 组评委 4' }).getByRole('button', { name: '替换' }).click()
  const r = page.getByRole('dialog', { name: '替换 A 组评委 4' })
  await r.getByLabel('同组（A）替补评委').selectOption('demo|status-new')
  await r.getByLabel('原因').fill('临时有事')
  await r.getByRole('button', { name: '替换' }).click()
  await expect(page.getByText('已替换评委')).toBeVisible()
  // The reviewer list comes back with the change, so the organiser can check it.
  await expect(d.locator('tbody tr', { hasText: '未报名体验账号' })).toBeVisible()
  await d.getByRole('button', { name: '关闭' }).click()

  await page.locator('tbody tr', { hasText: '灵巧手' }).getByRole('button', { name: '评委' }).click()
  const d2 = page.getByRole('dialog', { name: '初评评委 · 灵巧手 · 桌面整理机械臂' })
  await d2.locator('tbody tr', { hasText: 'A 组评委 1' }).getByRole('button', { name: '重开' }).click()
  const o = page.getByRole('dialog', { name: '重开 A 组评委 1 的评分' })
  await o.getByLabel('原因').fill('现场复核后重新评分')
  await o.getByRole('button', { name: '重开' }).click()
  await expect(page.getByText('评分已重开')).toBeVisible()
  await expect(d2.locator('tbody tr', { hasText: 'A 组评委 1' })).toContainText('已暂存')
  await d2.getByRole('button', { name: '关闭' }).click()
})

test('all remaining preliminary scores (API); progress tab and lock', async ({ page, request }) => {
  const a = ['demo|judge-1', 'demo|judge-2', 'demo|judge-3', 'demo|status-new'], b = ['demo|judge-5', 'demo|judge-6', 'demo|judge-7', 'demo|judge-8']
  const accountOf = u => (u === 'demo|status-new' ? 'statusNew' : 'judge' + u.split('-').pop())
  for (const u of [...a, ...b]) await scoreAs(request, accountOf(u), projects.hand, [27, 22, 18, 13, 9])
  for (const u of ['demo|judge-1', 'demo|judge-2', 'demo|judge-3', 'demo|judge-4', ...b]) await scoreAs(request, accountOf(u), projects.dog, [20, 18, 15, 10, 7])

  await login(page, 'admin')
  await page.goto('admin/judging?tab=progress')
  await page.getByLabel('状态').selectOption('submitted')
  await expect(page.getByText('共 16 条')).toBeVisible()
  await shot(page, 'judge-05-progress')
  await page.getByRole('tab', { name: '结果与公示' }).click()
  await expect(page.locator('caption', { hasText: '初评结果' })).toBeVisible()
  await expect(page.locator('tbody tr').first()).toContainText('灵巧手')
  await page.getByRole('button', { name: '锁定初赛' }).click()
  await page.getByRole('dialog', { name: '锁定初赛？' }).getByRole('button', { name: '锁定' }).click()
  await expect(page.locator('.page-head .badge').first()).toContainText('初赛已锁定')
})

