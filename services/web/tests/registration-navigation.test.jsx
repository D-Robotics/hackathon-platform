import {render,screen,waitFor} from '@testing-library/react'
import {MemoryRouter} from 'react-router'
import {afterEach,expect,it,vi} from 'vitest'
import {Topbar} from '../src/components/Shell'
import * as ddc from '../src/lib/ddc'
let current={session:null,me:null,access:null,logout:vi.fn()}
vi.mock('../src/session',()=>({useSession:()=>current}))
afterEach(()=>vi.restoreAllMocks())
it('keeps login available but hides registration when closed',async()=>{vi.spyOn(ddc,'registrationWindow').mockResolvedValue({open:false,entryVisible:false});render(<MemoryRouter><Topbar/></MemoryRouter>);await waitFor(()=>expect(ddc.registrationWindow).toHaveBeenCalled());expect(screen.getByRole('link',{name:'注册 / 登录'})).toBeVisible();expect(screen.queryByRole('link',{name:'立即报名'})).toBeNull()})
it('shows registration when open',async()=>{vi.spyOn(ddc,'registrationWindow').mockResolvedValue({open:true,entryVisible:true});render(<MemoryRouter><Topbar/></MemoryRouter>);expect(await screen.findByRole('link',{name:'立即报名'})).toBeVisible()})
it('keeps judge navigation available when registration is closed',async()=>{current={session:{token:'valid'},me:{name:'评委'},access:{judge:true},logout:vi.fn()};vi.spyOn(ddc,'registrationWindow').mockResolvedValue({open:false,entryVisible:false});render(<MemoryRouter><Topbar/></MemoryRouter>);expect(screen.getByRole('link',{name:'评审任务'})).toHaveAttribute('href','/judging');expect(screen.queryByRole('link',{name:'立即报名'})).toBeNull();await waitFor(()=>expect(ddc.registrationWindow).toHaveBeenCalled());current={session:null,me:null,access:null,logout:vi.fn()}})

it('shows application entry before opening while login remains available',async()=>{vi.spyOn(ddc,'registrationWindow').mockResolvedValue({open:false,entryVisible:true});render(<MemoryRouter><Topbar/></MemoryRouter>);expect(await screen.findByRole('link',{name:'立即报名'})).toBeVisible();expect(screen.getByRole('link',{name:'注册 / 登录'})).toBeVisible()})
