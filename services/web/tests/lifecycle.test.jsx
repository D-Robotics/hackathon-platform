import {render,screen} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {afterEach,expect,it,vi} from 'vitest'
import AccountSecurity from '../src/pages/admin/AccountSecurity'
import {clearSession} from '../src/lib/token'
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}})
afterEach(()=>{clearSession();vi.restoreAllMocks();vi.unstubAllGlobals()})
it('requires a reason before account disable and sends the read version',async()=>{vi.stubGlobal('fetch',vi.fn(async(url,opts)=>opts.method==='POST'?json({user:'demo|x',disabled:true,version:2}):json({user:'demo|x',disabled:false,version:1})));render(<AccountSecurity user="demo|x"/>);await userEvent.click(await screen.findByRole('button',{name:'停用账号'}));const buttons=screen.getAllByRole('button',{name:'停用账号'});expect(buttons.at(-1)).toBeDisabled();await userEvent.type(screen.getByRole('textbox'), '测试停用');await userEvent.click(buttons.at(-1));await screen.findByText('停用账号成功');const write=fetch.mock.calls.find(([,o])=>o.method==='POST');expect(JSON.parse(write[1].body)).toEqual({user:'demo|x',action:'disable',reason:'测试停用',version:1})})

