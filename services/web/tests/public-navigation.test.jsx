import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { Topbar, AdminHome, RequireConfirmed } from '../src/components/Shell'
import { navigationLinks } from '../src/lib/permissions'
import { SITE_PATH } from '../src/lib/config'
import * as ddc from '../src/lib/ddc'
let state
vi.mock('../src/session', () => ({ useSession: () => state }))
beforeEach(() => { vi.spyOn(ddc, 'registrationWindow').mockResolvedValue({open:true,entryVisible:true}); state = { session: null, me: null, access: null, logout: vi.fn(), unread: 0 } })
const show = () => render(<MemoryRouter><Topbar /></MemoryRouter>)
it('gives visitors home, project display and registration without participant modules', async () => {
  show()
  const nav = within(screen.getByRole('navigation', { name: '黑客松系统' }))
  expect(nav.queryByRole('link', { name: '首页' })).toBeNull()
  expect(nav.queryByRole('link', { name: '项目展示' })).toBeNull()
  expect(await screen.findByRole('link', { name: '立即报名', exact: true })).toHaveAttribute('href', '/apply')
  expect(nav.queryByRole('link', { name: '开始报名' })).toBeNull()
  expect(screen.queryByText('未登录')).toBeNull()
  expect(nav.queryByRole('link', { name: '硬件实验室' })).toBeNull()
  expect(nav.queryByRole('link', { name: '团队管理' })).toBeNull()
})
it.each(['unregistered', 'incomplete', 'pending', 'rejected', 'cancelled'])('keeps participant modules hidden for %s', status => {
  const links = navigationLinks({ status, approved: false }, true)
  expect(links.some(([path]) => path === '/me')).toBe(!['unregistered', 'incomplete'].includes(status))
  expect(links).toContainEqual(['/gallery', '项目展示'])
  expect(links.some(([path]) => ['/team', '/devices', '/resources', '/project'].includes(path))).toBe(false)
})
it('adds participant modules only when the backend grants access', () => {
  expect(navigationLinks({ status: 'accepted', approved: true }, true)).toEqual([
    ['/me', '我的报名'], ['/team', '团队管理'], ['/project', '我的作品'], ['/gallery', '项目展示'],
  ])
})
it.each(['confirmed', 'checkedIn'])('shows hardware after participation confirmation: %s', status => {
  expect(navigationLinks({ status, approved: true }, true).slice(2, 5)).toEqual([
    ['/devices', '硬件实验室'], ['/resources', '参赛资源'], ['/project', '我的作品'],
  ])
})
it('shows the signed-in name and registration status without exposing the form after submission', () => {
  state = { ...state, session: { token: 'real' }, me: { name: '社区选手' }, access: { status: 'pending', approved: false } }
  show()
  expect(screen.getByLabelText('账号菜单：社区选手')).toBeVisible()
  expect(screen.queryByText('已登录')).toBeNull()
  const nav = within(screen.getByRole('navigation'))
  expect(nav.getByRole('link', { name: '我的报名' })).toBeVisible()
  expect(nav.queryByRole('link', { name: '开始报名' })).toBeNull()
})
it('returns to the site after logout', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  state = { ...state, session: { token: 'real' }, me: { name: '社区选手' }, access: { status: 'pending', approved: false }, logout: vi.fn().mockResolvedValue() }
  show()
  document.querySelector('details').open = true
  screen.getByRole('button', { name: '退出登录' }).click()
  await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(SITE_PATH + '/'))
  expect(state.logout).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})
it('leaves the 已登录 label out of the staff workspace', () => {
  state = { ...state, session: { token: 'real' }, me: { name: '组织者' }, access: { admin: true } }
  show()
  expect(screen.getByLabelText('账号菜单：组织者')).toBeVisible()
  expect(screen.queryByText('已登录')).toBeNull()
})

it('gives an unregistered account the same 我的报名 destination as the homepage', async () => {
 state={...state,session:{token:'real'},me:{name:'游客'},access:{status:'unregistered'}};show();
 const nav=within(screen.getByRole('navigation',{name:'黑客松系统'}));expect(await nav.findByRole('link',{name:'我的报名'})).toHaveAttribute('href','/apply');
 document.querySelector('details').open=true;expect(screen.getByRole('link',{name:'进入个人中心'})).toHaveAttribute('href','/account')
})

it('redirects the legacy admin index and preserves filters', async () => {
 state = { ...state, access: {admin:true} }
 function Destination() { const loc=useLocation();return <p>{loc.pathname+loc.search}</p> }
 render(<MemoryRouter initialEntries={['/admin?status=pending&page=2']}><Routes><Route path="/admin" element={<AdminHome />} /><Route path="/admin/applications" element={<Destination />} /></Routes></MemoryRouter>)
 expect(await screen.findByText('/admin/applications?status=pending&page=2')).toBeVisible()
})


it.each([['accepted', false], ['confirmed', true], ['checkedIn', true]])('guards the hardware route for %s', async (status, allowed) => {
 state={...state,access:{status,approved:true}}
 render(<MemoryRouter initialEntries={['/devices']}><Routes><Route element={<RequireConfirmed />}><Route path="/devices" element={<p>硬件内容</p>} /></Route><Route path="/me" element={<p>报名进度</p>} /></Routes></MemoryRouter>)
 expect(await screen.findByText(allowed ? '硬件内容' : '报名进度')).toBeVisible()
})
