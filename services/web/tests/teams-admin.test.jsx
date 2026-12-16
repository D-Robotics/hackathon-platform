import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import * as flow from '../src/lib/flow'
import TeamsProjects, { TeamBadge } from '../src/pages/admin/TeamsProjects'

vi.mock('../src/lib/flow')
const team = (name, extra) => ({ _id: name, name, description: '', ownerName: '队长', count: 2, candidates: [], complete: false, permanentLocked: false, ...extra })
beforeEach(() => {
  vi.resetAllMocks()
  // Each team row brings its own project summary (withProject), whatever page the projects are on.
  flow.teams.mockResolvedValue({ items: [team('甲队', { project: { _id: 'p1', name: '第一页作品', ddcPublicationStatus: 'draft' } }), team('乙队', { complete: true, project: null }), team('丙队', { complete: true, permanentLocked: true, project: { _id: 'p2', name: '第二页作品', ddcPublicationStatus: 'published' } })], pagination: { page: 1, limit: 20, total: 3 } })
  flow.unteamed.mockImplementation(async ({ limit }) => ({ items: limit === 1 ? [] : [{ user: 'u1', application: 'reg-u1', name: '赵未组', org: '测试大学', phone: '13800000007', email: 'u1@example.invalid', status: 'confirmed', appliedTo: ['乙队'] }], pagination: { page: 1, limit, total: 1 } }))
})
const show = (path = '/admin/teams') => render(<MemoryRouter initialEntries={[path]}><TeamsProjects /></MemoryRouter>)

it('tells a manual lock from a permanent one', () => {
  const { rerender } = render(<TeamBadge team={team('x')} />)
  expect(screen.getByText('招募中')).toBeVisible()
  rerender(<TeamBadge team={team('x', { complete: true })} />)
  expect(screen.getByText('手动锁定')).toBeVisible()
  rerender(<TeamBadge team={team('x', { complete: true, permanentLocked: true })} />)
  expect(screen.getByText('已提交锁定')).toBeVisible()
})

it('shows each team\'s project from the one teams read, searches people too and filters by either lock', async () => {
  show()
  expect(await screen.findByText('第二页作品')).toBeVisible()
  expect(flow.teams).toHaveBeenCalledWith(expect.objectContaining({ withProject: 'true' }))
  expect(flow.projects).not.toHaveBeenCalled()
  expect(screen.getByText('第一页作品')).toBeVisible()
  expect(screen.getByPlaceholderText('搜索队名、成员、学校/单位或招募方向')).toBeVisible()
  const stages = within(screen.getByRole('combobox', { name: '团队状态' })).getAllByRole('option').map(o => o.textContent)
  expect(stages).toEqual(['全部团队', '招募中', '全部已锁定', '手动锁定', '已提交锁定'])
  expect(screen.getByRole('tab', { name: /未组队选手/ })).toHaveTextContent('1')
})

it('shows the locked filter when entering from the overview and can clear it', async () => {
  show('/admin/teams?stage=locked')
  await screen.findByText('第二页作品')
  const select = screen.getByRole('combobox', { name: '团队状态' })
  expect(select).toHaveValue('locked')
  expect(within(select).getByRole('option', { name: '全部已锁定' }).selected).toBe(true)
  expect(flow.teams).toHaveBeenLastCalledWith(expect.objectContaining({ stage: 'locked' }))
  await userEvent.selectOptions(select, '')
  expect(select).toHaveValue('')
  expect(flow.teams).toHaveBeenLastCalledWith(expect.objectContaining({ stage: '' }))
})

it('lists confirmed participants without a team, with phone numbers and pending applications', async () => {
  show()
  await screen.findByText('第一页作品')
  await userEvent.click(screen.getByRole('tab', { name: /未组队选手/ }))
  expect(await screen.findByText('赵未组')).toBeVisible()
  expect(screen.getByText('13800000007')).toBeVisible()
  expect(screen.queryByText('u1@example.invalid')).toBeNull()
  expect(screen.getByText('已申请 乙队')).toBeVisible()
  expect(screen.getByRole('link', { name: '查看 赵未组 的报名' })).toHaveAttribute('href', '/admin/applications/reg-u1')
  expect(flow.unteamed).toHaveBeenLastCalledWith({ page: 1, limit: 20 })
})

 it('filters and displays gallery review states', async () => {
  flow.teams.mockResolvedValue({ items: [team('待审核队', { project: { name: '甲作品', ddcPublicationStatus: 'published' } }), team('已公开队', { project: { name: '乙作品', ddcPublicationStatus: 'published', ddcGalleryApproved: true, ddcGalleryHasUnapprovedChanges: true } })], pagination: { page: 1, limit: 20, total: 2 } })
  show()
  expect(await screen.findByText('有更新待确认')).toBeVisible()
  expect(screen.getByText('已公开')).toBeVisible()
  expect(screen.getByText('待确认公开', { selector: 'span' })).toBeVisible()
  const select = screen.getByRole('combobox', { name: '作品状态' })
  await userEvent.selectOptions(select, 'pendingGallery')
  expect(flow.teams).toHaveBeenLastCalledWith(expect.objectContaining({ work: 'pendingGallery' }))
  await userEvent.selectOptions(select, 'galleryApproved')
  expect(flow.teams).toHaveBeenLastCalledWith(expect.objectContaining({ work: 'galleryApproved' }))
 })
