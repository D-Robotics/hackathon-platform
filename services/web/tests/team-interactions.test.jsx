import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Team from '../src/pages/Team'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
vi.mock('../src/lib/flow')
const empty={eligible:true,user:'cap',myTeam:null,pendingTeams:[]}
const listing=items=>({items,pagination:{page:1,limit:20,total:items.length}})
const joined={...empty,myTeam:{_id:'t',name:'联调队',count:2,isOwner:true,owner:'cap',ownerName:'队长',complete:false,members:[{user:'cap',name:'队长'},{user:'member',name:'队员'}],candidates:[]}}
const show=()=>render(<MemoryRouter><ToastProvider><Team/></ToastProvider></MemoryRouter>)
beforeEach(()=>{vi.resetAllMocks();flow.state.mockResolvedValue(empty);flow.teams.mockResolvedValue(listing([]));flow.lockTeam.mockResolvedValue({})})
afterEach(()=>vi.useRealTimers())
it('refreshes the visible hall automatically and preserves a creation draft',async()=>{
 vi.useFakeTimers()
 await act(async()=>{show()})
 fireEvent.click(screen.getByRole('button',{name:'创建团队',exact:true}))
 fireEvent.change(screen.getByLabelText(/^队名/),{target:{value:'还在填写的队伍'}})
 flow.teams.mockResolvedValue(listing([{_id:'new',name:'新创建的队伍',count:1,ownerName:'新队长'}]))
 const calls=flow.teams.mock.calls.length
 await act(async()=>{vi.advanceTimersByTime(5000)})
 expect(flow.teams.mock.calls.length).toBeGreaterThan(calls)
 expect(screen.getByText('新创建的队伍')).toBeVisible()
 expect(screen.getByLabelText(/^队名/)).toHaveValue('还在填写的队伍')
})
it('offers manual refresh without losing filters',async()=>{
 show();await screen.findByText('加入已有团队')
 flow.teams.mockResolvedValue(listing([{_id:'new',name:'刷新后的队伍',count:1,ownerName:'队长'}]))
 await userEvent.click(screen.getByRole('button',{name:'刷新队伍'}))
 expect(await screen.findByText('刷新后的队伍')).toBeVisible()
 expect(flow.teams.mock.calls.at(-1)[0]).toMatchObject({page:1,onlyOpen:'true'})
})
it('puts pending requests before the roster and project cards',async()=>{
 flow.state.mockResolvedValue({...joined,myTeam:{...joined.myTeam,candidates:[{user:'candidate',name:'申请者',message:'希望加入'}]}})
 show();const requests=await screen.findByRole('region',{name:'入队申请'})
 const roster=screen.getByRole('heading',{name:'团队成员（2 / 4）'})
 expect(requests.compareDocumentPosition(roster)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
 const actions=within(requests).getByRole('button',{name:'接受'}).parentElement
 expect(actions).toHaveClass('team-candidate-actions')
 expect(within(actions).getByRole('button',{name:'拒绝'})).toBeVisible()
})
it('asks before locking, cancel makes no write, confirm makes one write',async()=>{
 flow.state.mockResolvedValue(joined);show()
 await userEvent.click(await screen.findByRole('button',{name:'锁定团队',exact:true}))
 let dialog=screen.getByRole('dialog',{name:'锁定团队？'})
 expect(dialog).toHaveTextContent('暂时不能加入和退出团队')
 expect(flow.lockTeam).not.toHaveBeenCalled()
 await userEvent.click(within(dialog).getByRole('button',{name:'取消'}))
 expect(flow.lockTeam).not.toHaveBeenCalled()
 await userEvent.click(screen.getByRole('button',{name:'锁定团队',exact:true}))
 dialog=screen.getByRole('dialog',{name:'锁定团队？'})
 await userEvent.click(within(dialog).getByRole('button',{name:'确认锁定'}))
 await waitFor(()=>expect(flow.lockTeam).toHaveBeenCalledExactlyOnceWith('t',true))
})
it('explains unlocking and refuses any unlock entry for permanent locks',async()=>{
 flow.state.mockResolvedValue({...joined,myTeam:{...joined.myTeam,complete:true}});show()
 await userEvent.click(await screen.findByRole('button',{name:'解锁团队',exact:true}))
 const dialog=screen.getByRole('dialog',{name:'解锁团队？'})
 expect(dialog).toHaveTextContent('永久锁定无法解除')
 await userEvent.click(within(dialog).getByRole('button',{name:'确认解锁'}))
 await waitFor(()=>expect(flow.lockTeam).toHaveBeenCalledExactlyOnceWith('t',false))
})
