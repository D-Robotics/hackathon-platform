import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import { ApiError } from '../src/lib/api'
import Team from '../src/pages/Team'
import * as flow from '../src/lib/flow'
vi.mock('../src/lib/flow')
const empty={eligible:true,user:'cap',myTeam:null,pendingTeams:[]}
const team={_id:'t',name:'完整队名',ownerName:'队长',count:2,description:'这份完整介绍应可独立阅读。',recruitment:'机械结构与视觉算法',complete:false}
const page=items=>({items,pagination:{page:1,limit:20,total:items.length}})
const fail=()=>new ApiError({status:503,code:'SERVICE_UNAVAILABLE',message:'网络暂时不可用'})
const show=()=>render(<MemoryRouter><ToastProvider><Team/></ToastProvider></MemoryRouter>)
beforeEach(()=>{vi.resetAllMocks();flow.state.mockResolvedValue(empty);flow.teams.mockResolvedValue(page([team]))})
afterEach(()=>vi.useRealTimers())
async function breakRefresh(){flow.state.mockRejectedValue(fail());await act(async()=>window.dispatchEvent(new Event('focus')));await screen.findByText('团队信息暂未更新')}
it('preserves every creation field through a failed refresh and successful retry',async()=>{
 show();await userEvent.click(await screen.findByRole('button',{name:'创建团队',exact:true}))
 await userEvent.type(screen.getByLabelText(/^队名/),'正在填写的队名')
 await userEvent.type(screen.getByLabelText(/^招募方向/),'嵌入式')
 await userEvent.type(screen.getByLabelText(/^团队简介/),'尚未保存的介绍')
 await breakRefresh()
 expect(screen.getByLabelText(/^队名/)).toHaveValue('正在填写的队名')
 flow.state.mockResolvedValue(empty)
 await userEvent.click(screen.getByRole('button',{name:'重试'}))
 await waitFor(()=>expect(screen.queryByText('团队信息暂未更新')).toBeNull())
 expect(screen.getByLabelText(/^队名/)).toHaveValue('正在填写的队名')
 expect(screen.getByLabelText(/^招募方向/)).toHaveValue('嵌入式')
 expect(screen.getByLabelText(/^团队简介/)).toHaveValue('尚未保存的介绍')
 expect(flow.createTeam).not.toHaveBeenCalled()
})
it('preserves the application message when a background refresh fails',async()=>{
 show();await userEvent.click(await screen.findByRole('button',{name:'申请加入',exact:true}))
 await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^申请留言/),'我负责视觉推理。')
 await breakRefresh()
 expect(within(screen.getByRole('dialog')).getByLabelText(/^申请留言/)).toHaveValue('我负责视觉推理。')
})
it('preserves captain edits through a failed refresh',async()=>{
 flow.state.mockResolvedValue({...empty,myTeam:{...team,isOwner:true,owner:'cap',members:[{user:'cap',name:'队长'}],candidates:[]}})
 show();await userEvent.click(await screen.findByRole('button',{name:/编辑团队资料/}))
 fireEvent.change(screen.getByLabelText(/^团队简介/),{target:{value:'尚未保存的队长修改'}})
 await breakRefresh()
 expect(screen.getByLabelText(/^团队简介/)).toHaveValue('尚未保存的队长修改')
})
it.each([{count:4},{complete:true},{permanentLocked:true},{eligible:false}])('keeps full details available without allowing an invalid application: %o',async flags=>{
 const {eligible,...locked}=flags;flow.state.mockResolvedValue({...empty,...(eligible===false?{eligible:false}:{})});flow.teams.mockResolvedValue(page([{...team,...locked}]))
 show();await userEvent.click(await screen.findByRole('button',{name:'查看队伍详情：完整队名'}))
 const dialog=screen.getByRole('dialog',{name:'完整队名'})
 expect(within(dialog).getByText(team.description)).toBeVisible()
 expect(within(dialog).getByText(team.recruitment)).toBeVisible()
 expect(within(dialog).queryByRole('button',{name:'申请加入'})).toBeNull()
 expect(flow.applyToTeam).not.toHaveBeenCalled()
})
it('opens the application from a readable team detail',async()=>{
 show();await userEvent.click(await screen.findByRole('button',{name:'查看队伍详情：完整队名'}))
 await userEvent.click(within(screen.getByRole('dialog',{name:'完整队名'})).getByRole('button',{name:'申请加入'}))
 expect(screen.getByRole('dialog',{name:'申请加入「完整队名」'})).toBeVisible()
})
it('offers details and withdrawal for a pinned application',async()=>{
 flow.state.mockResolvedValue({...empty,pendingTeams:[{...team,applied:true}]});flow.cancelApplication.mockResolvedValue({})
 show();const pinned=await screen.findByRole('region',{name:'我发出的入队申请'}),withdraw=within(pinned).getByRole('button',{name:'撤回申请'})
 expect(withdraw.closest('li')).toHaveClass('team-list-row')
 await userEvent.click(within(pinned).getByRole('button',{name:'查看队伍详情：完整队名'}))
 expect(within(screen.getByRole('dialog')).getByText(team.description)).toBeVisible()
 await userEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'撤回申请'}))
 await waitFor(()=>expect(flow.cancelApplication).toHaveBeenCalledExactlyOnceWith('t'))
})
