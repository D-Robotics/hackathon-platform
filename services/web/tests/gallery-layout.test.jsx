import {render,screen,fireEvent,waitFor,act} from '@testing-library/react'
import {createMemoryRouter,RouterProvider} from 'react-router'
import {it,expect,vi} from 'vitest'
import Gallery from '../src/pages/public/Gallery'
import ProjectDetail from '../src/pages/public/ProjectDetail'
import * as ddc from '../src/lib/ddc'
import { useSession } from '../src/session'
vi.mock('../src/session', () => ({ useSession: vi.fn(() => ({ session: null, access: null })) }))
vi.mock('../src/lib/ddc')
vi.mock('../src/components/ProjectReadme',()=>({default:()=> <section>README 测试文档</section>}))
it('opens a linkable detail with the same cover, platforms and README, then preserves filters on return',async()=>{
 const project={_id:'p',name:'巡检机器人',track:'具身智能',teamName:'机械伙伴',platforms:['Robotics','Edge AI'],hasCover:true,summary:'自主巡检',technologies:['ROS 2']}
 ddc.gallery.mockResolvedValue({projects:[project,{_id:'old',name:'旧作品',platforms:[],hasCover:false}],pagination:{page:1,limit:24,total:2}})
 ddc.galleryProject.mockResolvedValue({project})
 const router=createMemoryRouter([{path:'/gallery',element:<Gallery/>},{path:'/gallery/:projectId',element:<ProjectDetail/>}],{initialEntries:['/gallery?q=机器人']});render(<RouterProvider router={router}/>)
 const img=await screen.findByAltText('巡检机器人作品封面');expect(img.getAttribute('src')).toMatch(/gallery\/p\/cover$/)
 expect(screen.getByText('Robotics · Edge AI')).toBeVisible();expect(screen.getByText('尚未设置封面')).toBeVisible()
 fireEvent.click(screen.getByRole('link',{name:'查看 巡检机器人'}));expect(await screen.findByText('README 测试文档')).toBeVisible();expect(screen.getByText('Edge AI')).toBeVisible();expect(router.state.location.pathname).toBe('/gallery/p')
 fireEvent.error(screen.getByAltText('巡检机器人作品封面'));expect(screen.getByText('封面暂时无法加载')).toBeVisible()
 fireEvent.click(screen.getByRole('link',{name:'‹ 返回作品展厅'}));await screen.findByRole('link',{name:'查看 巡检机器人'});expect(router.state.location.search).toBe('?q=机器人')
 fireEvent.change(screen.getByRole('textbox',{name:'搜索作品、团队或技术'}),{target:{value:'ROS'}});fireEvent.submit(screen.getByRole('search'));await waitFor(()=>expect(ddc.gallery).toHaveBeenLastCalledWith(expect.objectContaining({q:'ROS',page:1})))
})
it('shows an inaccessible public project without leaking a prior project',async()=>{ddc.galleryProject.mockRejectedValue(Error('作品未公开'));const router=createMemoryRouter([{path:'/gallery/:projectId',element:<ProjectDetail/>}],{initialEntries:['/gallery/draft']});render(<RouterProvider router={router}/>);expect(await screen.findByText('作品暂不可查看')).toBeVisible();expect(screen.queryByText('README 测试文档')).toBeNull()})

const emptyGallery = { projects: [], pagination: { page: 1, limit: 24, total: 0 } }
const showGallery = () => {
 const router = createMemoryRouter([{ path: '/gallery', element: <Gallery /> }], { initialEntries: ['/gallery'] })
 render(<RouterProvider router={router} />)
 return router
}

it.each([
 ['guest', null, null, false],
 ['community judge', 'community', { judge: true, status: 'confirmed' }, false],
 ['staff', 'community', { staff: true, status: 'confirmed' }, false],
 ['admin', 'community', { admin: true, status: 'checkedIn' }, false],
 ['pending participant', 'community', { status: 'pending' }, false],
 ['confirmed participant', 'community', { status: 'confirmed' }, true],
 ['checked-in participant', 'community', { status: 'checkedIn' }, true],
])('shows the correct submission action for a %s', async (_, provider, access, eligible) => {
 useSession.mockReturnValue({ session: provider && { provider }, access })
 ddc.gallery.mockResolvedValue(emptyGallery)
 showGallery()
 expect(await screen.findByText('暂无公开作品')).toBeVisible()
 const submit = screen.queryByRole('link', { name: '提交作品' })
 if (eligible) expect(submit).toHaveAttribute('href', '/project')
 else expect(submit).toBeNull()
})

it('ignores a retry that finishes after the visitor changes the search', async () => {
 let finishRetry
 ddc.gallery.mockRejectedValueOnce(Error('offline'))
   .mockImplementationOnce(() => new Promise(resolve => { finishRetry = resolve }))
   .mockResolvedValueOnce(emptyGallery)
 const router = showGallery()
 fireEvent.click(await screen.findByRole('button', { name: '重试' }))
 await act(() => router.navigate('/gallery?q=robot'))
 expect(await screen.findByText('没有找到相关作品')).toBeVisible()
 await act(async () => finishRetry({ ...emptyGallery, projects: [{ _id: 'old', name: '过期结果' }] }))
 expect(screen.getByText('没有找到相关作品')).toBeVisible()
 expect(screen.queryByText('过期结果')).toBeNull()
})

