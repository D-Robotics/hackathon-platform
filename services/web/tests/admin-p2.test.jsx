import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { Modal } from '../src/components/ui'
import { summary } from '../src/pages/admin/Materials'

function Editor({ save = async () => true, busy = false }) {
  const [open, setOpen] = useState(false), [text, setText] = useState('')
  return <><button onClick={() => setOpen(true)}>编辑</button>{open && <Modal title="型号" busy={busy} dirty={!!text} onSave={save} onClose={() => setOpen(false)}><input aria-label="名称" value={text} onChange={e => setText(e.target.value)} /></Modal>}</>
}
it('focuses the first field, wraps keyboard focus, and restores the opener', async () => {
  render(<Editor />)
  const opener = screen.getByRole('button', { name: '编辑' })
  await userEvent.click(opener)
  expect(screen.getByRole('textbox')).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: '关闭弹窗' })).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: '关闭', exact: true })).toHaveFocus()
  await userEvent.tab(); expect(screen.getByRole('button', { name: '关闭弹窗' })).toHaveFocus()
  await userEvent.tab(); expect(screen.getByRole('textbox')).toHaveFocus()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: false, cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull(); await waitFor(() => expect(opener).toHaveFocus())
})
it('keeps dirty edits on Escape and failed save, and discards only after choosing it', async () => {
  const save = vi.fn().mockResolvedValue(false)
  render(<Editor save={save} />)
  await userEvent.click(screen.getByRole('button', { name: '编辑' }))
  await userEvent.type(screen.getByRole('textbox'), '新名称')
  fireEvent(screen.getByRole('dialog', { name: '型号' }), new Event('cancel', { cancelable: true }))
  let leave = within(screen.getByRole('dialog', { name: '修改尚未保存' }))
  await userEvent.click(leave.getByRole('button', { name: '保存并继续' }))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(screen.getByRole('textbox')).toHaveValue('新名称')
  await userEvent.click(screen.getByRole('button', { name: '关闭' }))
  leave = within(screen.getByRole('dialog', { name: '修改尚未保存' }))
  await userEvent.click(leave.getByRole('button', { name: '放弃修改' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})
it('ignores backdrop and Escape while a write is in progress', async () => {
  render(<Editor busy />)
  await userEvent.click(screen.getByRole('button', { name: '编辑' }))
  const dialog = screen.getByRole('dialog')
  fireEvent(dialog, new Event('cancel', { cancelable: true })); fireEvent.click(dialog, { clientX: -10, clientY: -10 })
  expect(dialog).toBeVisible(); expect(screen.getByRole('button', { name: '关闭' })).toBeDisabled()
})
it('names devices by code in the hardware log', () => {
  const dir = { model: () => 'Edge AI', person: id => id }
  const assetId = '6ad74b5730219527ead2fe12'
  expect(summary({ command: 'release', data: { assetId, note: '未领取' }, refs: { assets: { [assetId]: 'KIT-01' } } }, dir)).toBe('设备 KIT-01 · 未领取')
  expect(summary({ command: 'checkoutBatch', data: { items: [{ assetId }] }, refs: { assets: { [assetId]: 'KIT-01' } } }, dir)).toBe('设备 KIT-01')
  expect(summary({ command: 'release', data: { assetId } }, dir)).toBe('已删除的设备')
})


it('keeps each returned device paired with its condition and note in batch history', () => {
 const text=summary({command:'returnBatch',data:{items:[{assetId:'a',condition:'damaged',note:'接口损坏'},{assetId:'b',condition:'lost',note:'搬运后未找到'}]},refs:{assets:{a:'D-01',b:'L-02'}}},{})
 expect(text).toBe('设备 D-01 · 损坏归还 · 说明：接口损坏；设备 L-02 · 登记丢失 · 说明：搬运后未找到')
})
