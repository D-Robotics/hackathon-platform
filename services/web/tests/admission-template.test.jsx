import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useReviewDraft } from '../src/lib/use-review-draft'
import GroupQr from '../src/components/GroupQr'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
const link='https://example.com/participants'
beforeEach(()=>vi.resetAllMocks())
it.each(['小林','{姓名}'])('loads the saved template for %s',async name=>{
 ddc.settings.mockResolvedValue({ddcAdmissionBody:'您好，{姓名}。请加入：{入群链接}',ddcAdmissionGroupLink:link})
 const {result}=renderHook(()=>useReviewDraft('accepted',name))
 await waitFor(()=>expect(result.current.templateLoading).toBe(false))
 expect(result.current.publicMessage).toBe(`您好，${name}。请加入：${link}`)
})
it('does not overwrite a notice edited while settings are loading',async()=>{
 let finish;ddc.settings.mockImplementation(()=>new Promise(r=>{finish=r}))
 const {result}=renderHook(()=>useReviewDraft('accepted','小林'))
 await waitFor(()=>expect(ddc.settings).toHaveBeenCalled())
 act(()=>result.current.setPublicMessage('手动通知'))
 await act(async()=>finish({ddcAdmissionBody:'默认内容'}))
 expect(result.current.publicMessage).toBe('手动通知')
})
it('exposes a load error to block admission',async()=>{
 ddc.settings.mockRejectedValue(new Error('offline'))
 const {result}=renderHook(()=>useReviewDraft('accepted','小林'))
 await waitFor(()=>expect(result.current.templateError?.message).toBe('offline'))
})
it('renders QR and safe external group link',()=>{
 render(<GroupQr link={link}/>);
 expect(screen.getByRole('link')).toHaveAttribute('href',link)
 expect(screen.getByRole('img')).toHaveAttribute('src',expect.stringMatching(/^data:image\/gif;base64,/))
})
it('loads final rejection independently and preserves edits while switching modes',async()=>{
 ddc.settings.mockResolvedValue({ddcRejectionBody:'你好，{姓名}：本次名额有限，感谢参与。',ddcAdmissionBody:'录取内容'})
 const {result}=renderHook(()=>useReviewDraft('rejected','小林'))
 await waitFor(()=>expect(result.current.templateLoading).toBe(false))
 expect(result.current.publicMessage).toContain('修改后可重新提交')
 act(()=>result.current.setRejectionMode('final'))
 expect(result.current.publicMessage).toBe('你好，小林：本次名额有限，感谢参与。')
 act(()=>result.current.setPublicMessage('已手动修改的不录取通知'))
 act(()=>result.current.setRejectionMode('return'))
 expect(result.current.publicMessage).toContain('修改后可重新提交')
 act(()=>result.current.setRejectionMode('final'))
 expect(result.current.publicMessage).toBe('已手动修改的不录取通知')
})
it('loads waitlist template without changing the internal reason',async()=>{
 ddc.settings.mockResolvedValue({ddcWaitlistBody:'你好，{姓名}：已列入候补，请留意后续沟通。'})
 const {result}=renderHook(()=>useReviewDraft('waitlist','测试选手'))
 await waitFor(()=>expect(result.current.templateLoading).toBe(false))
 expect(result.current.publicMessage).toBe('你好，测试选手：已列入候补，请留意后续沟通。')
 expect(result.current.reason).toContain('候补')
})
