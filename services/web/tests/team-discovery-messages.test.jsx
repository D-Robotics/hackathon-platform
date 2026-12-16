import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import Team from '../src/pages/Team'
import Notifications from '../src/components/Notifications'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import * as ddc from '../src/lib/ddc'
import { ApiError } from '../src/lib/api'
vi.mock('../src/lib/flow');vi.mock('../src/lib/ddc')
const current={_id:'own',name:'自己的队伍',count:1,isOwner:true,owner:'me',ownerName:'我',members:[{user:'me',name:'我'}],candidates:[]}
const base={eligible:true,user:'me',myTeam:current,pendingTeams:[],maxTeamSize:4}
const beta={_id:'beta',name:'机器人导航队',count:2,ownerName:'陈队长',description:'寻找机械结构队友'}
const conversation={id:'chat-1',teamId:'beta',teamName:'机器人导航队',otherUser:{user:'cap',name:'陈队长'},unread:1,readOnly:false}
const message={id:'m1',seq:1,sender:'cap',body:'先聊聊你做过的项目',isMine:false,createdAt:'2030-11-16T12:00:00Z'}
const history=extra=>({conversation,messages:[message],pagination:{hasMore:false},...extra})
beforeEach(()=>{
 vi.resetAllMocks();flow.state.mockResolvedValue(base);flow.teams.mockResolvedValue({items:[beta,current],pagination:{page:1,limit:20,total:2}})
 flow.teamConversations?.mockResolvedValue({items:[conversation],pagination:{page:1,limit:20,total:1},unread:1})
 flow.openTeamConversation?.mockResolvedValue({conversation});flow.conversationMessages?.mockResolvedValue(history())
 flow.sendTeamMessage?.mockResolvedValue({id:'new',seq:2});flow.readTeamConversation?.mockResolvedValue({ok:true});flow.applyToTeam.mockResolvedValue({})
})
const show=(path='/team')=>render(<MemoryRouter initialEntries={[path]}><ToastProvider><Team/></ToastProvider></MemoryRouter>)
it('shows unread and read receipts for sent messages and updates them after the recipient reads',async()=>{
 const sent={...message,id:'sent',seq:2,sender:'me',body:'等待对方阅读的消息',isMine:true,readAt:null}
 const read={...sent,id:'read',seq:1,body:'对方已读的消息',readAt:'2030-11-16T12:01:00Z'}
 flow.conversationMessages.mockResolvedValue(history({messages:[read,sent,{...message,seq:3}]}))
 show('/team?chat=chat-1')
 const unread=await screen.findByText(sent.body),alreadyRead=screen.getByText(read.body)
 expect(unread.closest('article').querySelector('time')).toHaveTextContent('未读')
 expect(alreadyRead.closest('article').querySelector('time')).toHaveTextContent('已读')
 expect(screen.getByText(message.body).closest('article').querySelector('time')).not.toHaveTextContent(/未读|已读/)
 flow.conversationMessages.mockResolvedValue(history({messages:[read,{...sent,readAt:'2030-11-16T12:02:00Z'},{...message,seq:3}]}))
 await act(async()=>fireEvent.focus(window))
 await waitFor(()=>expect(unread.closest('article').querySelector('time')).toHaveTextContent('已读'))
})
it('keeps the hall available after creating a team and requires consent before applying to switch',async()=>{
 show();await screen.findByText('自己的队伍')
 await userEvent.click(screen.getByRole('tab',{name:'组队大厅'}))
 expect(await screen.findByText('机器人导航队')).toBeVisible()
 const row=screen.getByText('机器人导航队').closest('li')
 await userEvent.click(within(row).getByRole('button',{name:'申请加入'}))
 const dialog=screen.getByRole('dialog',{name:'申请加入「机器人导航队」'})
 fireEvent.change(within(dialog).getByLabelText(/申请留言/),{target:{value:'我是做结构的，沟通后想换队'}})
 const submit=within(dialog).getByRole('button',{name:'发送申请'});expect(submit).toBeDisabled()
 await userEvent.click(within(dialog).getByRole('checkbox',{name:/队长通过后/}));await userEvent.click(submit)
 await waitFor(()=>expect(flow.applyToTeam).toHaveBeenCalledWith('beta','我是做结构的，沟通后想换队',{switchFromTeamId:'own',confirmSwitch:true}))
 expect(flow.leaveTeam).not.toHaveBeenCalled()
})
it('lets an already-teamed captain contact another captain and keeps a typed message during refresh',async()=>{
 show();await userEvent.click(await screen.findByRole('tab',{name:'组队大厅'}))
 const row=(await screen.findByText('机器人导航队')).closest('li');await userEvent.click(within(row).getByRole('button',{name:/联系.*队长/}))
 const dialog=await screen.findByRole('dialog',{name:/陈队长/});expect(flow.openTeamConversation).toHaveBeenCalledWith('beta',undefined)
 expect(await within(dialog).findByText(message.body)).toBeVisible();fireEvent.change(within(dialog).getByLabelText('消息内容'),{target:{value:'还在写的消息'}})
 await act(async()=>{fireEvent.focus(window)});expect(within(dialog).getByLabelText('消息内容')).toHaveValue('还在写的消息')
 await userEvent.click(within(dialog).getByRole('button',{name:'发送'}));await waitFor(()=>expect(flow.sendTeamMessage).toHaveBeenCalledWith('chat-1','还在写的消息',{key:expect.stringMatching(/^web-/)}))
})
it('lets the captain start a reply from an existing join application',async()=>{
 flow.state.mockResolvedValue({...base,myTeam:{...current,candidates:[{user:'candidate',name:'李申请者',message:'想聊一下'}]}})
 flow.openTeamConversation?.mockResolvedValue({conversation:{...conversation,teamId:'own',isCaptain:true,otherUser:{user:'candidate',name:'李申请者'}}})
 flow.conversationMessages?.mockResolvedValue(history({conversation:{...conversation,teamId:'own',isCaptain:true,otherUser:{user:'candidate',name:'李申请者'}}}))
 show();const region=await screen.findByRole('region',{name:'入队申请'});await userEvent.click(within(region).getByRole('button',{name:'沟通'}))
 await screen.findByRole('dialog',{name:/李申请者/});expect(flow.openTeamConversation).toHaveBeenCalledWith('own','candidate')
})
it('lets the captain contact an accepted member directly from their member card',async()=>{
 const member={user:'joined-member',name:'林同学'}
 flow.state.mockResolvedValue({...base,myTeam:{...current,count:2,complete:true,members:[...current.members,member]}})
 const joinedConversation={...conversation,teamId:'own',teamName:'自己的队伍',isCaptain:true,otherUser:{user:member.user,name:member.name}}
 flow.openTeamConversation.mockResolvedValue({conversation:joinedConversation})
 flow.conversationMessages.mockResolvedValue(history({conversation:joinedConversation,messages:[]}))
 show();const card=(await screen.findByRole('heading',{name:'林同学'})).closest('article')
 expect(within(screen.getByText('（你）').closest('article')).queryByRole('button',{name:'发消息'})).not.toBeInTheDocument()
 await userEvent.click(within(card).getByRole('button',{name:'发消息'}))
 const dialog=await screen.findByRole('dialog',{name:'与 林同学 沟通'})
 expect(within(dialog).getByLabelText('消息内容')).toBeEnabled()
 expect(flow.openTeamConversation).toHaveBeenCalledWith('own','joined-member')
})
it('lets a member privately contact another teammate while keeping the captain entry',async()=>{
 const member={user:'me',name:'林同学'},another={user:'teammate',name:'王同学'}
 flow.state.mockResolvedValue({...base,myTeam:{...current,isOwner:false,owner:'captain',ownerName:'陈队长',count:3,members:[{user:'captain',name:'陈队长'},member,another]}})
 const peerConversation={...conversation,teamId:'own',teamName:'自己的队伍',kind:'members',otherUser:{user:'teammate',name:'王同学'}}
 flow.openTeamMemberConversation?.mockResolvedValue({conversation:peerConversation})
 flow.conversationMessages.mockResolvedValue(history({conversation:peerConversation,messages:[]}))
 show();const captainCard=(await screen.findByRole('heading',{name:'陈队长'})).closest('article')
 expect(within(captainCard).getByRole('button',{name:'联系队长'})).toBeEnabled()
 expect(within(screen.getByText('（你）').closest('article')).queryByRole('button',{name:'发消息'})).not.toBeInTheDocument()
 const peerCard=screen.getByRole('heading',{name:'王同学'}).closest('article')
 await userEvent.click(within(peerCard).getByRole('button',{name:'发消息'}))
 const dialog=await screen.findByRole('dialog',{name:'与 王同学 沟通'})
 expect(within(dialog).getByLabelText('消息内容')).toBeEnabled()
 expect(flow.openTeamMemberConversation).toHaveBeenCalledWith('own','teammate')
})
it('opens a notification deep link, marks only shown messages read, and loads older history',async()=>{
 flow.conversationMessages?.mockResolvedValueOnce(history({messages:[{...message,seq:3}],pagination:{hasMore:true,nextBeforeSeq:3}})).mockResolvedValue(history())
 show('/team?chat=chat-1');const dialog=await screen.findByRole('dialog',{name:/陈队长/})
 await within(dialog).findByText(message.body);await waitFor(()=>expect(flow.readTeamConversation).toHaveBeenCalledWith('chat-1',3))
 await userEvent.click(within(dialog).getByRole('button',{name:'查看更早消息'}));await waitFor(()=>expect(flow.conversationMessages).toHaveBeenCalledWith('chat-1',{beforeSeq:3,limit:50}))
})
it('keeps an old captain conversation readable without a send form',async()=>{
 flow.conversationMessages?.mockResolvedValue(history({conversation:{...conversation,readOnly:true,readOnlyReason:'队长已变更，请联系现任队长'}}))
 show('/team?chat=chat-1');const dialog=await screen.findByRole('dialog',{name:/陈队长/});expect(await within(dialog).findByText('队长已变更，请联系现任队长')).toBeVisible()
 expect(within(dialog).queryByLabelText('消息内容')).not.toBeInTheDocument();expect(within(dialog).getByRole('button',{name:'联系现任队长'})).toBeVisible()
})
it('links a team message notification to the conversation inside the platform',async()=>{
 ddc.notifications.mockResolvedValue({notifications:[{_id:'n',type:'team.message',title:'组队消息',body:'欢迎沟通',conversationId:'chat-1',read:false,createdAt:'2030-11-16T12:00:00Z'}],unread:1,pagination:{total:1}})
 render(<MemoryRouter><Notifications/></MemoryRouter>);const link=await screen.findByRole('link',{name:'查看对话'});expect(link).toHaveAttribute('href','/team?chat=chat-1');expect(link).not.toHaveAttribute('target')
})
it('catches up every missing page before marking a background burst read',async()=>{
 let release
 const burst=Array.from({length:50},(_,i)=>({...message,id:'m'+(i+12),seq:i+12,body:'消息'+(i+12)}))
 flow.conversationMessages.mockReset().mockResolvedValueOnce(history()).mockResolvedValueOnce(history({messages:burst,pagination:{hasMore:true,nextBeforeSeq:12}})).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve}))
 show('/team?chat=chat-1');await screen.findByText(message.body)
 await waitFor(()=>expect(flow.readTeamConversation).toHaveBeenCalledWith('chat-1',1))
 await act(async()=>fireEvent.focus(window))
 await waitFor(()=>expect(flow.conversationMessages).toHaveBeenCalledWith('chat-1',{beforeSeq:12,limit:50}))
 expect(flow.readTeamConversation).not.toHaveBeenCalledWith('chat-1',61)
 await act(async()=>release(history({messages:Array.from({length:11},(_,i)=>({...message,id:'m'+(i+1),seq:i+1,body:'消息'+(i+1)})),pagination:{hasMore:false}})))
 await screen.findByText('消息2');expect(screen.getByText('消息11')).toBeVisible();await waitFor(()=>expect(flow.readTeamConversation).toHaveBeenCalledWith('chat-1',61))
})
it('keeps the same operation key when retrying an ambiguously failed message',async()=>{
 flow.sendTeamMessage.mockRejectedValueOnce(new ApiError({status:0,code:'NETWORK_ERROR',message:'网络响应中断'})).mockResolvedValue({id:'new',seq:2})
 show('/team?chat=chat-1');const dialog=await screen.findByRole('dialog',{name:/陈队长/})
 fireEvent.change(within(dialog).getByLabelText('消息内容'),{target:{value:'这条消息只发送一次'}})
 await userEvent.click(within(dialog).getByRole('button',{name:'发送'}));await within(dialog).findByText('网络响应中断')
 await userEvent.click(within(dialog).getByRole('button',{name:'发送'}));await waitFor(()=>expect(flow.sendTeamMessage).toHaveBeenCalledTimes(2))
 const [first,retry]=flow.sendTeamMessage.mock.calls;expect(first[2]?.key).toMatch(/^web-/);expect(retry[2]?.key).toBe(first[2].key)
})
