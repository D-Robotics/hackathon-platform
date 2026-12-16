import {render,screen} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {MemoryRouter} from 'react-router'
import {beforeEach,expect,it,vi} from 'vitest'
import * as ddc from '../src/lib/ddc'
import Guardians from '../src/pages/admin/Guardians'
vi.mock('../src/lib/ddc')
vi.mock('../src/session',()=>({useSession:()=>({access:{admin:true}})}))
beforeEach(()=>{vi.resetAllMocks();ddc.guardians.mockResolvedValue({items:[{id:'x1',user:'demo|minor',name:'未成年选手',registrationId:'reg-1',applicationStatus:'accepted',ageGroup:'未满 14 岁',phone:'13800000001',status:'pending',version:1}],total:1,limit:50,page:1});ddc.decideGuardian.mockResolvedValue({status:'confirmed'})})
it('requires recorded guardian identity and both confirmations before staff confirms',async()=>{render(<MemoryRouter><Guardians /></MemoryRouter>);await userEvent.click(await screen.findByRole('button',{name:'记录确认结果'}));const confirm=screen.getByRole('button',{name:'确认同意'});expect(confirm).toBeDisabled();for(const name of ['对方确认是选手的父母或其他监护人','同意选手参加本次活动','同意报名所需个人信息的处理'])await userEvent.click(screen.getByRole('checkbox',{name}));expect(confirm).toBeEnabled();await userEvent.click(confirm);expect(ddc.decideGuardian).toHaveBeenCalledWith('x1',expect.objectContaining({version:1,status:'confirmed',guardianIdentityConfirmed:true,participationConfirmed:true,informationConfirmed:true}))})

it('groups guardian confirmation under application review and links the named admitted applicant',async()=>{
 render(<MemoryRouter initialEntries={['/admin/applications/guardians']}><Guardians /></MemoryRouter>)
 expect(await screen.findByRole('link',{name:'未成年选手'})).toHaveAttribute('href','/admin/applications/reg-1')
 expect(screen.getByRole('navigation',{name:'报名审核子项目'})).toBeVisible()
 expect(screen.getByRole('link',{name:'报名资料'})).toHaveAttribute('href','/admin/applications')
 expect(screen.getByRole('link',{name:'监护人确认'})).toHaveAttribute('aria-current','page')
 expect(screen.getByText(/已录取/)).toBeVisible()
})
