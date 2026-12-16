import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { Topbar, RequirePermission } from '../src/components/Shell'
import { normalRoles, navigationLinks, staffHome, STAFF_ROLES } from '../src/lib/permissions'

let access
vi.mock('../src/session', () => ({ useSession: () => ({ me: { id: 'reviewer', name: '审核工作人员' }, session: { token: 'qa' }, access }) }))
vi.mock('../src/lib/ddc', () => ({ registrationWindow: vi.fn().mockResolvedValue({ galleryOpen: false }) }))
beforeEach(() => { access = { admin: false, staff: true, judge: false, permissions: { review: true, checkin: false, material: false } } })
it('offers registration reviewers both application review and aggregate traffic without member administration', () => {
  expect(STAFF_ROLES.applicationReviewer).toBe('报名审核')
  expect(normalRoles(['applicationReviewer'])).toEqual(['applicationReviewer'])
  expect(staffHome(access)).toBe('/admin/applications')
  render(<MemoryRouter initialEntries={['/admin/applications']}><Topbar /><RequirePermission permission="review"><span>报名审核内容</span></RequirePermission></MemoryRouter>)
  expect(within(screen.getByRole('complementary', { name: '后台导航' })).getAllByRole('link').map(a => a.textContent)).toEqual(['访问统计', '报名审核'])
  expect(screen.getByText('报名审核内容')).toBeVisible()
})
it('keeps both workspace and own judging entry for a staff member who is also a judge', () => {
  access = { ...access, judge: true }
  expect(navigationLinks(access, true)).toEqual([['/admin/applications', '管理工作台'], ['/judging', '评审任务'], ['/gallery', '项目展示']])
  render(<MemoryRouter initialEntries={['/admin/applications']}><Topbar /></MemoryRouter>)
  const nav = within(screen.getByRole('navigation', { name: '黑客松系统' }))
  expect(nav.getByRole('link', { name: '管理工作台' })).toHaveAttribute('href', '/admin/applications')
  expect(nav.getByRole('link', { name: '评审任务' })).toHaveAttribute('href', '/judging')
})
it('removes the statistics entry and blocks the page when review permission is absent', () => {
  access = { ...access, permissions: { review: false, checkin: true } }
  render(<MemoryRouter initialEntries={['/admin/traffic']}><Topbar /><RequirePermission permission="review"><span>访问趋势内容</span></RequirePermission></MemoryRouter>)
  expect(within(screen.getByRole('complementary', { name: '后台导航' })).queryByRole('link', { name: '访问统计' })).toBeNull()
  expect(screen.queryByText('访问趋势内容')).toBeNull()
  expect(screen.getByText('无权访问此模块')).toBeVisible()
})
