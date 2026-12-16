import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
import Account from '../src/pages/Account'
import { Home, RequireAuth } from '../src/components/Shell'
let state
vi.mock('../src/session', () => ({ useSession: () => state }))
beforeEach(() => { ddc.registrationWindow.mockResolvedValue({ galleryOpen: true }); state = { session: { provider: 'community', token: 'token' }, me: { id: 'community|12345', name: '社区用户' }, access: { status: 'unregistered' }, unread: 0 } })
function show(path='/account') { render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/" element={<Home />} /><Route element={<RequireAuth account />}><Route path="/account" element={<Account />} /></Route></Routes></MemoryRouter>) }
it('shows a stable platform ID and project browsing without an application', async () => { show(); expect(screen.getByText('community|12345')).toBeVisible(); expect(await screen.findByRole('link', { name: '查看项目' })).toHaveAttribute('href', '/gallery'); expect(screen.getAllByRole('link', {name: '开始报名'}).at(-1)).toHaveAttribute('href','/apply'); expect(screen.queryByRole('heading', { name: '我的工作台' })).toBeNull() })
it.each([{staff:true,permissions:{checkin:true}}, {judge:true}, {admin:true}])('allows unregistered role holder %j into their account', grants => { state.access={...state.access,...grants}; show('/'); expect(screen.getByRole('heading',{name:'个人中心'})).toBeVisible(); expect(screen.getByRole('heading',{name:'我的工作台'})).toBeVisible(); expect(screen.queryByRole('heading',{name:'我的报名'})).toBeNull(); expect(screen.queryByRole('link',{name:'开始报名'})).toBeNull() })
it('shows both work entries for a staff member who is also a judge',()=>{ state.access={staff:true,judge:true,permissions:{checkin:true}};show();expect(screen.getAllByRole('link',{name:'现场签到'}).length).toBeGreaterThan(0);expect(within(screen.getByRole('main')).getByRole('link',{name:'评审任务'})).toBeVisible() })

it('offers the application review shortcut in the account of review-only staff', () => {
 state.access={staff:true,permissions:{review:true}};show()
 expect(within(screen.getByRole('main')).getByRole('link',{name:'报名审核'})).toHaveAttribute('href','/admin/applications')
 expect(within(screen.getByRole('main')).queryByRole('link',{name:'现场签到'})).toBeNull()
})

it('offers participant shortcuts with confirmed-only hardware access', () => {
 state.access={status:'confirmed',approved:true};show();
 for(const [name,path] of [['查看我的报名','/me'],['团队管理','/team'],['硬件实验室','/devices'],['我的作品','/project']]){
 const links=screen.getAllByRole('link',{name});expect(links.some(link=>link.getAttribute('href')===path&&link.classList.contains('btn'))).toBe(true)
 }
 expect(document.querySelector('.account-layout')).toHaveClass('following-columns')
})

it('keeps public layout independent of the browser URL while router navigation settles', async () => {
 const { PublicLayout }=await import('../src/components/Shell')
 const previous=window.location.pathname+window.location.search
 window.history.replaceState({},'', '/apply')
 try {
  render(<MemoryRouter initialEntries={['/gallery']}><Routes><Route element={<PublicLayout />}><Route path="/gallery" element={<div>公开展厅内容</div>} /></Route></Routes></MemoryRouter>)
  expect(screen.getByText('公开展厅内容')).toBeVisible()
 } finally { window.history.replaceState({},'',previous) }
})
