import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import Notifications from '../src/components/Notifications'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
it('opens team messages inside the current environment instead of an external link',async()=>{
 ddc.notifications.mockResolvedValue({notifications:[{_id:'n',type:'team.accepted',title:'你已加入团队「联调队」',body:'可以查看团队成员。',read:false,createdAt:new Date().toISOString()}],unread:1,pagination:{hasMore:false}})
 render(<MemoryRouter basename="/dev" initialEntries={['/dev/account']}><Notifications/></MemoryRouter>)
 expect(await screen.findByRole('link',{name:'查看团队'})).toHaveAttribute('href','/dev/team')
 expect(screen.queryByRole('link',{name:/打开群链接/})).toBeNull()
})
