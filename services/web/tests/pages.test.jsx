import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { ApiError } from '../src/lib/api'
import * as ddc from '../src/lib/ddc'
import Apply from '../src/pages/Apply'
import MyApplication from '../src/pages/MyApplication'

vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: vi.fn(), refreshUnread: vi.fn() }) }))

const view = (application = {}, version = 0, registrationId = null) => ({
  registrationId, version,
  application: { ageGroup: '18—30 岁', name: '选手甲', email: 'a@example.invalid', phone: '', org: '', link: '', skills: [], team: '寻找队友', attendance: '', experience: '', priorWork: '', idea: '', onsiteWork: '', rdkPlan: '', aiNativePlan: '', hardwareNeeds: '', status: 'draft', stage: null, timeline: [], ...application },
})
const conflict = () => new ApiError({ status: 409, code: 'VERSION_CONFLICT', message: '报名版本已变化，请刷新' })
const renderPage = page => render(<MemoryRouter><ToastProvider>{page}</ToastProvider></MemoryRouter>)

describe('Apply autosave', () => {
  beforeEach(() => { vi.resetAllMocks(); ddc.guardian.mockResolvedValue(null) })

  it('saves after typing with the read version, then chains the returned version', async () => {
    ddc.application.mockResolvedValue(view({}, 0))
    ddc.saveDraft.mockImplementation(async (form, version) => view(form, version + 1, 'r1'))
    renderPage(<Apply />)
    const org = await screen.findByLabelText(/^公司 \/ 学校/)
    await userEvent.type(org, '华东')
    await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalledTimes(1), { timeout: 3000 })
    const [form, version, key] = ddc.saveDraft.mock.calls[0]
    expect(form.org).toBe('华东')
    expect(form).not.toHaveProperty('status')
    expect(version).toBe(0)
    expect(key).toMatch(/^[a-zA-Z0-9_-]{12,100}$/)
    expect(await screen.findByText(/已自动保存/)).toBeInTheDocument()

    await userEvent.type(org, '高校')
    await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(ddc.saveDraft.mock.calls[1][1]).toBe(1)
    expect(ddc.saveDraft.mock.calls[1][2]).not.toBe(key)
  })

  it('pauses on VERSION_CONFLICT and can overwrite with the latest version', async () => {
    ddc.application.mockResolvedValueOnce(view({}, 2, 'r1')).mockResolvedValueOnce(view({ org: '别处' }, 5, 'r1'))
    ddc.saveDraft.mockRejectedValueOnce(conflict()).mockImplementation(async (form, version) => view(form, version + 1, 'r1'))
    renderPage(<Apply />)
    await userEvent.type(await screen.findByLabelText(/^公司 \/ 学校/), '我的')
    expect(await screen.findByText('报名表已在其他页面更新', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText('自动保存已暂停')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '保留我的修改并覆盖' }))
    await waitFor(() => expect(ddc.saveDraft).toHaveBeenCalledTimes(2))
    expect(ddc.saveDraft.mock.calls[1][0].org).toBe('我的')
    expect(ddc.saveDraft.mock.calls[1][1]).toBe(5)
    expect(await screen.findByText(/已自动保存/)).toBeInTheDocument()
  })

  it('shows a submitted application as read-only', async () => {
    ddc.application.mockResolvedValue(view({ status: 'submitted' }, 3, 'r1'))
    renderPage(<Apply />)
    expect(await screen.findByRole('heading', { name: '你的申请已提交' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/^公司 \/ 学校/)).toBeNull()
  })
})

describe('My application', () => {
  it('shows current state when a seeded registration has no recorded timeline', async () => {
    ddc.application.mockResolvedValue(view({ status: 'checkedIn', timeline: [] }, 0, 'legacy1'))
    renderPage(<MyApplication />)
    const progress = await screen.findByRole('region', { name: '报名进度' })
    expect(within(progress).getByText('当前状态')).toBeVisible()
    expect(within(progress).getByText('已签到')).toBeVisible()
    expect(within(progress).queryByText('提交申请')).toBeNull()
  })

  beforeEach(() => {
    vi.resetAllMocks()
    ddc.notifications.mockResolvedValue({ notifications: [{ _id: 'n1', title: '报名已录取，请确认参赛', body: '报名已录取，请确认参赛', read: false, createdAt: '2030-11-01T06:00:00Z' }], unread: 1, pagination: { page: 1, limit: 20, total: 1, hasMore: false } })
  })

  it('confirms an acceptance with the current version', async () => {
    ddc.application.mockResolvedValue(view({ status: 'accepted', timeline: [{ action: 'submitted', at: '2030-10-31T00:00:00Z' }, { action: 'accepted', at: '2030-11-01T00:00:00Z' }] }, 4, 'r1'))
    ddc.confirm.mockResolvedValue(view({ status: 'confirmed' }, 5, 'r1'))
    renderPage(<MyApplication />)
    expect(await screen.findByRole('heading', { name: '恭喜，你已被录取。' })).toBeInTheDocument()
    expect(await screen.findByText('报名已录取，请确认参赛')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /确认参赛/ }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认参赛' }))
    expect(ddc.confirm).toHaveBeenCalledWith(4)
    expect(await screen.findByRole('heading', { name: '你好，选手甲' })).toBeInTheDocument()
  })

  it('explains ACTIVE_OBLIGATIONS when declining is refused', async () => {
    ddc.application.mockResolvedValue(view({ status: 'confirmed' }, 6, 'r1'))
    ddc.decline.mockRejectedValue(new ApiError({ status: 409, code: 'ACTIVE_OBLIGATIONS', message: '请先退出团队' }))
    renderPage(<MyApplication />)
    await userEvent.click(await screen.findByRole('button', { name: '放弃参赛' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认放弃' }))
    expect(await screen.findByText(/请先退出团队/)).toBeInTheDocument()
    expect(ddc.decline).toHaveBeenCalledWith(6)
  })

  it('marks a notification read', async () => {
    ddc.application.mockResolvedValue(view({ status: 'submitted' }, 1, 'r1'))
    ddc.readNotification.mockResolvedValue({ ok: true })
    renderPage(<MyApplication />)
    await userEvent.click(await screen.findByRole('button', { name: '标为已读' }))
    expect(ddc.readNotification).toHaveBeenCalledWith('n1')
  })
})
