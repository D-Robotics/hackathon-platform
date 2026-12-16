import {fireEvent,render,screen,waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {MemoryRouter} from 'react-router'
import {beforeEach,expect,it,vi} from 'vitest'
import Account from '../src/pages/Account'
import {ApiError} from '../src/lib/api'
import * as auth from '../src/lib/auth'
let state
vi.mock('../src/session',()=>({useSession:()=>state}))
vi.mock('../src/lib/auth',async original=>({...await original(),updateDisplayName:vi.fn()}))
beforeEach(()=>{vi.resetAllMocks();state={me:{id:'community|123',name:'默认社区昵称'},access:{status:'confirmed',approved:true},session:{provider:'community'},refresh:vi.fn(async()=>{state.me={...state.me,name:'活动中的小陈'}})}})
const show=()=>render(<MemoryRouter><Account/></MemoryRouter>)
it('shows current activity name and saves a new one then refreshes identity',async()=>{auth.updateDisplayName.mockResolvedValue({id:'community|123',name:'活动中的小陈'});show();fireEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));const input=screen.getByRole('textbox',{name:'活动显示名称'});expect(input).toHaveValue('默认社区昵称');fireEvent.change(input,{target:{value:'  活动中的小陈  '}});await userEvent.click(screen.getByRole('button',{name:'保存名称'}));expect(await screen.findByText('活动显示名称已保存')).toBeVisible();expect(screen.queryByRole('textbox')).not.toBeInTheDocument();expect(state.refresh).toHaveBeenCalledOnce();expect(screen.getByText('community|123')).toBeVisible()})
it('keeps typed name and permits retry when saving fails',async()=>{auth.updateDisplayName.mockRejectedValue(new ApiError({status:0,code:'NETWORK_ERROR',message:'网络不可用'}));show();fireEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));fireEvent.change(screen.getByRole('textbox',{name:'活动显示名称'}),{target:{value:'小陈'}});await userEvent.click(screen.getByRole('button',{name:'保存名称'}));expect(await screen.findByRole('alert')).toHaveTextContent('网络不可用');expect(screen.getByRole('textbox',{name:'活动显示名称'})).toHaveValue('小陈');expect(screen.getByRole('button',{name:'保存名称'})).toBeEnabled()})
it('does not overwrite an unsaved name during background profile refresh',()=>{const view=show();fireEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));fireEvent.change(screen.getByRole('textbox',{name:'活动显示名称'}),{target:{value:'正在输入'}});state.me={...state.me,name:'后台更新的名字'};view.rerender(<MemoryRouter><Account/></MemoryRouter>);expect(screen.getByRole('textbox',{name:'活动显示名称'})).toHaveValue('正在输入')})
it('blocks blank and unchanged names',()=>{show();fireEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));expect(screen.getByRole('button',{name:'保存名称'})).toBeDisabled();fireEvent.change(screen.getByRole('textbox',{name:'活动显示名称'}),{target:{value:'   '}});expect(screen.getByRole('button',{name:'保存名称'})).toBeDisabled()})

it('starts read-only and cancels edits without saving',async()=>{show();expect(screen.queryByRole('textbox')).not.toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));fireEvent.change(screen.getByRole('textbox'),{target:{value:'未保存'}});await userEvent.click(screen.getByRole('button',{name:'取消',exact:true}));expect(screen.queryByRole('textbox')).not.toBeInTheDocument();expect(auth.updateDisplayName).not.toHaveBeenCalled();await userEvent.click(screen.getByRole('button',{name:'编辑活动显示名称'}));expect(screen.getByRole('textbox')).toHaveValue('默认社区昵称')})
