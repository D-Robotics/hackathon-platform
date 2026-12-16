import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import Account from '../src/pages/Account'
import { ProjectPreview } from '../src/pages/Project'
import ProjectGuide from '../src/pages/public/ProjectGuide'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
vi.mock('../src/lib/flow')
vi.mock('../src/session', () => ({ useSession: () => ({ session: {provider: 'qa'}, me: {id: 'qa', name: 'QA'}, access: {status: 'confirmed', approved: true}, unread: 0 }) }))
beforeEach(() => {
 vi.resetAllMocks()
 ddc.registrationWindow.mockResolvedValue({ galleryOpen: false })
 ddc.notifications.mockResolvedValue({notifications:[], unread:0, pagination:{page:1,total:0}})
})
const show = () => render(<MemoryRouter><Account /><ProjectPreview form={{name:'测试项目', technologies:[]}} /><ProjectGuide /></MemoryRouter>)
it('hides every gallery shortcut while closed, including the guide and project preview', async () => {
 show(); await waitFor(() => expect(ddc.registrationWindow).toHaveBeenCalled())
 for(const name of ['查看项目', /查看作品展厅/, '浏览作品展厅']) expect(screen.queryByRole('link', {name})).toBeNull()
 expect(screen.queryByRole('heading',{name:'项目展示'})).toBeNull()
})
it('restores all shortcuts on opening and removes them again on closing', async () => {
 show()
 ddc.registrationWindow.mockResolvedValue({ galleryOpen: true })
 await act(async () => window.dispatchEvent(new Event('ddc:settings-updated')))
 for(const name of ['查看项目', /查看作品展厅/, '浏览作品展厅']) expect(await screen.findByRole('link',{name})).toHaveAttribute('href','/gallery')
 ddc.registrationWindow.mockResolvedValue({ galleryOpen: false })
 await act(async () => window.dispatchEvent(new Event('ddc:settings-updated')))
 expect(screen.queryByRole('link',{name:'查看项目'})).toBeNull()
 expect(screen.queryByRole('link',{name:/查看作品展厅/})).toBeNull()
 expect(screen.queryByRole('link',{name:'浏览作品展厅'})).toBeNull()
})
it('does not expose shortcuts while availability is unknown or failed', async () => {
 ddc.registrationWindow.mockRejectedValue(new Error('offline'))
 show(); await waitFor(() => expect(ddc.registrationWindow).toHaveBeenCalled())
 expect(document.querySelector('a[href="/gallery"]')).toBeNull()
})

it('guards direct gallery and detail URLs without rendering gallery links when closed', async () => {
 const {default: GalleryGate} = await import('../src/components/GalleryGate')
 render(<MemoryRouter initialEntries={['/gallery/a']}><Routes><Route element={<GalleryGate />}><Route path="/gallery/:id" element={<a href="/gallery">返回展厅</a>} /></Route></Routes></MemoryRouter>)
 expect(await screen.findByText('展厅暂未开放')).toBeVisible()
 expect(screen.getByText(/作品展厅开放后/)).toBeVisible()
 expect(screen.queryByRole('link',{name:'返回展厅'})).toBeNull()
 expect(screen.getByRole('link',{name:'返回活动首页'})).toHaveAttribute('href','/')
 ddc.registrationWindow.mockResolvedValue({galleryOpen:true})
 await act(async () => window.dispatchEvent(new Event('ddc:settings-updated')))
 expect(await screen.findByRole('link',{name:'返回展厅'})).toBeVisible()
 ddc.registrationWindow.mockResolvedValue({galleryOpen:false})
 await act(async () => window.dispatchEvent(new Event('ddc:settings-updated')))
 expect(screen.queryByRole('link',{name:'返回展厅'})).toBeNull()
})

it('keeps the gallery private on an availability error and retries immediately', async () => {
 const { default: GalleryGate } = await import('../src/components/GalleryGate')
 ddc.registrationWindow.mockRejectedValueOnce(Error('offline')).mockResolvedValue({ galleryOpen: true })
 render(<MemoryRouter initialEntries={['/gallery']}><Routes><Route element={<GalleryGate />}>
  <Route path="/gallery" element={<p>公开作品列表</p>} />
 </Route></Routes></MemoryRouter>)
 expect(await screen.findByText('展厅状态加载失败')).toBeVisible()
 expect(screen.queryByText('展厅暂未开放')).toBeNull()
 expect(screen.queryByText('公开作品列表')).toBeNull()
 fireEvent.click(screen.getByRole('button', { name: '重试' }))
 expect(await screen.findByText('公开作品列表')).toBeVisible()
 expect(ddc.registrationWindow).toHaveBeenCalledTimes(2)
})
