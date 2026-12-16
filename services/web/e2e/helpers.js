import { expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'

export const shotDir = process.env.E2E_SCREENSHOTS || 'test-results/screens'
mkdirSync(shotDir, { recursive: true })
export const shot = (page, name) => page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: true })

const slug = process.env.VITE_DDC_EVENT_SLUG || 'hackathon-demo'
export const eventApi = `/api/ddc/events/${slug}`
let n = 0
export const key = () => `e2e-${Date.now()}-${++n}-${Math.random().toString(36).slice(2, 8)}`

// Use valid provider-issued sessions supplied by the isolated test runner.
export function fixtureSession(account) {
  const session = JSON.parse(process.env.E2E_SESSIONS || '{}')[account]
  if (!session?.token || !(Date.parse(session.expiresAt) > Date.now())) throw Error('Missing E2E session for ' + account)
  return session
}

export async function login(page, account) {
  await page.goto('login')
  await page.evaluate(session => sessionStorage.setItem('platform.session.' + session.publicPath, JSON.stringify(session)),
    { ...fixtureSession(account), publicPath: process.env.DDC_PUBLIC_PATH || '' })
  await page.goto('./')
}

export async function logout(page) {
  await page.getByRole('button', { name: '退出' }).click()
  await expect.poll(() => page.evaluate(prefix => sessionStorage.getItem('platform.session.' + prefix), process.env.DDC_PUBLIC_PATH || '')).toBeNull()
}

// Read the team/project state of an account (GET /api/event-flow/.../state).
export async function flowState(request, account) {
  const token = fixtureSession(account).token
  const res = await request.get(`/api/event-flow/events/${slug}/state`, { headers: { Authorization: `Bearer ${token}` } })
  return { status: res.status(), body: await res.json() }
}

// Event-flow commands and uploads as an account, for setting up judging data quickly.
export async function flowAct(request, account, command, data) {
  const token = fixtureSession(account).token
  const res = await request.post(`/api/event-flow/events/${slug}/actions/${command}`, { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key() }, data })
  const body = await res.json()
  if (!res.ok()) throw Object.assign(new Error(`${account} ${command}: ${res.status()} ${body.code || ''} ${body.error || ''}`), { body })
  return body
}
export async function flowGet(request, account, path) {
  const token = fixtureSession(account).token
  const res = await request.get(`/api/event-flow/events/${slug}/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  return res.json()
}
export async function flowUpload(request, account, projectId, revision, file) {
  const token = fixtureSession(account).token
  const res = await request.post(`/api/event-flow/events/${slug}/files`, { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key() }, multipart: { projectId, revision: String(revision), file } })
  if (!res.ok()) throw new Error(`upload: ${res.status()} ${await res.text()}`)
  return res.json()
}

export async function apiAs(request, account) {
  const token = fixtureSession(account).token
  const headers = { Authorization: `Bearer ${token}` }
  const call = async (method, path, data) => {
    const res = await request.fetch(`${eventApi}${path}`, { method, data, headers: { ...headers, ...(method === 'GET' ? {} : { 'Idempotency-Key': key() }) } })
    const body = await res.json()
    if (!res.ok()) throw Object.assign(new Error(`${method} ${path}: ${res.status()} ${body.code}`), { status: res.status(), body })
    return body
  }
  return { get: path => call('GET', path), post: (path, data = {}) => call('POST', path, data), put: (path, data = {}) => call('PUT', path, data) }
}

export const completeForm = {
  name: '选手乙', phone: '+86 139 0000 0001', org: '示例城市 · 硬件工程师', skills: ['机械结构'], experience: '做过三年消费电子结构设计。',
  priorWork: '已完成底盘 CAD。', idea: '桌面级分拣机械臂。', onsiteWork: '现场完成视觉抓取闭环。', rdkPlan: 'Robotics 运行视觉模型。',
  aiNativePlan: '用多模态模型理解分拣指令。', hardwareNeeds: '舵机 6 个、深度相机 1 个。', team: '已有意向伙伴', attendance: '计划全程参加', link: '',
}

// The user id behind a fixture session (what organiser and judge lists hold).
export async function accountId(request, account) {
  const token = fixtureSession(account).token
  return (await (await request.get('/api/ddc/me', { headers: { Authorization: `Bearer ${token}` } })).json()).id
}
