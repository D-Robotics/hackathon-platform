import {render,screen} from '@testing-library/react'
import {MemoryRouter} from 'react-router'
import {afterEach,expect,it,vi} from 'vitest'
import Apply from '../src/pages/Apply'
import * as ddc from '../src/lib/ddc'
afterEach(()=>vi.restoreAllMocks())
it('shows the opening date and no form while registration is closed',async()=>{
 vi.spyOn(ddc,'application').mockResolvedValue({version:0,application:{status:'draft'},registrationWindow:{open:false,start:'2030-11-01T16:00:00.000Z',end:'2030-11-30T15:59:59.000Z',serverTime:'2030-10-29T12:00:00.000Z'}})
 render(<MemoryRouter><Apply/></MemoryRouter>)
 expect(await screen.findByText('报名尚未开放')).toBeVisible()
 expect(screen.getByText('报名时间：11/2 00:00 至 11/30 23:59（北京时间）')).toBeVisible()
 expect(screen.queryByRole('button',{name:/提交报名/})).toBeNull()
})
