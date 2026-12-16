import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider, MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { ProjectPreview } from '../src/pages/Project'
import Applications from '../src/pages/admin/Applications'
import ApplicationDetail from '../src/pages/admin/ApplicationDetail'
import * as ddc from '../src/lib/ddc'
import * as flow from '../src/lib/flow'
vi.mock('../src/lib/ddc')
vi.mock('../src/lib/flow')
vi.mock('../src/session', () => ({ useSession: () => ({ access: { admin:true }, me: {id:'admin'} }) }))
beforeEach(()=>vi.resetAllMocks())
it('previews only public project fields and updates as the editor changes',()=>{
 const form={name:'桌面机器人',punchline:'视觉抓取',summary:'公开摘要',technologies:['开发工具'],priorWork:'内部基线',onsiteWork:'内部证据',source:'私有仓库',sourcePublic:false}
 const view=render(<MemoryRouter><ProjectPreview form={form} teamName="光合" /></MemoryRouter>)
 const preview=screen.getByRole('complementary',{name:'作品展示预览'})
 expect(within(preview).getByText('公开摘要')).toBeVisible()
 expect(preview).not.toHaveTextContent('内部基线'); expect(preview).not.toHaveTextContent('内部证据'); expect(preview).not.toHaveTextContent('私有仓库')
 view.rerender(<MemoryRouter><ProjectPreview form={{...form,summary:'更新摘要'}} teamName="光合" /></MemoryRouter>)
 expect(within(preview).getByText('更新摘要')).toBeVisible()
 expect(flow.saveProject).not.toHaveBeenCalled()
})
it('reviews the selected application using the freshly loaded detail version',async()=>{
 const row={id:'a',user:'demo|a',version:1,status:'pending',details:{name:'选手丙',skills:['视觉']},notes:[],history:[]}
 ddc.applications.mockResolvedValue({applications:[row],pagination:{page:1,total:1,hasMore:false}})
 ddc.applicationCounts.mockResolvedValue({total:1,status:{pending:1},stage:{initial:1}})
 ddc.applicationDetail.mockResolvedValue({...row,version:5,details:{...row.details,priorWork:'已有模型',onsiteWork:'完成抓取'}})
 ddc.applicationNeighbors.mockResolvedValue({prev:null,next:null,position:1,total:1,page:1})
 ddc.review.mockResolvedValue({ok:true})
 const router=createMemoryRouter([{path:'/admin/applications',element:<Applications/>},{path:'/admin/applications/:id',element:<ApplicationDetail/>}],{initialEntries:['/admin/applications']})
 render(<ToastProvider><RouterProvider router={router}/></ToastProvider>)
 await userEvent.click(await screen.findByRole('link',{name:'查看 选手丙'}))
 expect(await screen.findByText('已有模型')).toBeVisible()
 await userEvent.click(screen.getByRole('button',{name:'录取',exact:true}))
 const dialog=await screen.findByRole('dialog',{name:'录取这份申请？'})
 await userEvent.click(within(dialog).getByRole('button',{name:'录取',exact:true}))
 await waitFor(()=>expect(ddc.review).toHaveBeenCalledWith('a','accepted',5,{reason:'',publicMessage:expect.stringContaining('你好，选手丙')}))
})
