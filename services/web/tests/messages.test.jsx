import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import Notifications from '../src/components/Notifications'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
let rows
beforeEach(() => { vi.resetAllMocks(); rows=[{_id:'1',title:'录取通知',body:'请确认参赛，完成后可以组队。',read:false,createdAt:'2030-10-28T10:00:00Z'},{_id:'2',title:'申请已提交',body:'组织方正在审核。',read:true,createdAt:'2030-10-27T10:00:00Z'}]; ddc.notifications.mockImplementation(async()=>({notifications:rows,unread:rows.filter(n=>!n.read).length,pagination:{hasMore:false}}));ddc.readNotification.mockImplementation(async id=>{rows=rows.map(n=>n._id===id?{...n,read:true}:n)}) })
it('shows full messages, filters unread and persists read state',async()=>{const changed=vi.fn();render(<Notifications onChange={changed}/>);expect(await screen.findByText('请确认参赛，完成后可以组队。')).toBeVisible();await userEvent.click(screen.getByRole('button',{name:'未读',exact:true}));expect(screen.queryByText('申请已提交')).toBeNull();await userEvent.click(screen.getByRole('button',{name:'标为已读',exact:true}));expect(await screen.findByText('暂无未读消息')).toBeVisible();expect(ddc.readNotification).toHaveBeenCalledWith('1');expect(changed).toHaveBeenCalledOnce();await userEvent.click(screen.getByRole('button',{name:'全部',exact:true}));expect(screen.getByText('录取通知')).toBeVisible()})
it('keeps the message unread and reports a failed write',async()=>{ddc.readNotification.mockRejectedValue(new Error('network'));render(<Notifications/>);await screen.findByText('录取通知');await userEvent.click(screen.getByRole('button',{name:'标为已读',exact:true}));await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());expect(screen.getByText('1 条未读')).toBeVisible()})
it('refreshes the current message list when the unread count changes', async () => {
 const view=render(<Notifications refreshKey={1}/>);await screen.findByText('录取通知')
 rows=[{_id:'3',title:'活动工作权限已移除',body:'请联系服务台',read:false,createdAt:'2030-11-02T08:00:00Z'},...rows]
 view.rerender(<Notifications refreshKey={2}/>);expect(await screen.findByText('活动工作权限已移除')).toBeVisible()
})
it('opens the full private message and marks it read without offering replies', async () => {
 rows=[{_id:'dm-1',type:'message.direct',title:'组织方私信',body:'请补充你的项目演示链接。',senderName:'审核同事',read:false,createdAt:'2030-11-02T08:00:00Z'}]
 render(<Notifications/>);await screen.findByText('组织方私信')
 await userEvent.click(screen.getByRole('button',{name:'查看私信',exact:true}))
 const dialog=screen.getByRole('dialog')
 expect(dialog).toHaveTextContent('请补充你的项目演示链接。')
 await waitFor(()=>expect(ddc.readNotification).toHaveBeenCalledWith('dm-1'))
 expect(screen.queryByRole('button',{name:'回复'})).toBeNull()
})
it('does not confuse an inbox refresh failure with a failed read receipt', async () => {
 rows=[{_id:'dm-1',type:'message.direct',title:'组织方私信',body:'已读私信全文',senderName:'审核同事',read:true,createdAt:'2030-11-02T08:00:00Z'}]
 const view=render(<Notifications refreshKey={1}/>);await screen.findByText('组织方私信')
 ddc.notifications.mockRejectedValueOnce(new Error('读取失败'))
 view.rerender(<Notifications refreshKey={2}/>);await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible())
 await userEvent.click(screen.getByRole('button',{name:'查看私信'}))
 expect(within(screen.getByRole('dialog')).queryByText('已读状态未更新')).toBeNull()
 expect(ddc.readNotification).not.toHaveBeenCalled()
})
