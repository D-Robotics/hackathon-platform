import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { JoinGroupDialog } from '../src/components/JoinGroup'
import { ToastProvider } from '../src/components/ui'
import { GROUP_LINK } from '../src/lib/group'

it('shows the community group with a generated QR', () => {
 render(<ToastProvider><JoinGroupDialog open onClose={() => {}} /></ToastProvider>)
 const dialog = screen.getByRole('dialog', {name:'黑客松话题群'})
 expect(within(dialog).getByRole('img', {name:'活动黑客松话题群二维码'})).toBeVisible()
 const groupLink = within(dialog).getByRole('link', {name:/打开群链接/})
 expect(groupLink).toHaveAttribute('href',GROUP_LINK)
 expect(groupLink).toHaveAttribute('target','_blank')
 expect(within(dialog).getByRole('button',{name:'复制群链接'})).toBeVisible()
})
it('keeps the modal optional and closable without following or joining', async () => {
 const onClose = vi.fn()
 const view = render(<ToastProvider><JoinGroupDialog open={false} onClose={onClose} /></ToastProvider>)
 expect(screen.queryByRole('dialog')).toBeNull()
 view.rerender(<ToastProvider><JoinGroupDialog open onClose={onClose} /></ToastProvider>)
 await userEvent.click(screen.getByRole('button',{name:'关闭弹窗'}))
 expect(onClose).toHaveBeenCalledTimes(1)
})
