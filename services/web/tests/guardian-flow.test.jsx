import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi, beforeEach } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Apply from '../src/pages/Apply'
vi.mock('../src/lib/ddc')
vi.mock('../src/session',()=>({useSession:()=>({refresh:vi.fn(),refreshUnread:vi.fn()})}))
beforeEach(()=>{vi.resetAllMocks();ddc.application.mockResolvedValue({version:0,application:{status:'draft',skills:[]}});ddc.guardian.mockResolvedValue(null);ddc.saveDraft.mockResolvedValue({version:1})})
const show=()=>render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)
it('opens basic details immediately with an unselected age and keeps typed details when age is chosen',async()=>{
  show()
  const name=await screen.findByLabelText(/^真实姓名/)
  expect(name).toBeVisible()
  expect(screen.getByLabelText(/^联系电话/)).toBeVisible()
  expect(screen.getByLabelText(/^邮箱/)).toBeVisible()
  expect(screen.queryByRole('heading',{name:'选择年龄段'})).toBeNull()
  expect(screen.queryByRole('button',{name:'继续报名'})).toBeNull()
  expect(screen.getAllByRole('radio')).toHaveLength(3)
  for(const choice of screen.getAllByRole('radio')) expect(choice).not.toBeChecked()
  expect(screen.queryByLabelText(/^监护人联系电话/)).toBeNull()
  await userEvent.type(name,'直接填写的新用户')
  await userEvent.click(screen.getByRole('radio',{name:'18 岁以下'}))
  expect(screen.getByLabelText(/^真实姓名/)).toHaveValue('直接填写的新用户')
  expect(screen.getByLabelText(/^监护人联系电话/)).toBeVisible()
})
it('lets an under-18 applicant enter the form and provide a guardian phone without waiting for staff approval',async()=>{
  show()
  await userEvent.click(await screen.findByRole('radio',{name:'18 岁以下'}))
  expect(await screen.findByLabelText(/^监护人联系电话/)).toBeVisible()
  expect(screen.getByLabelText(/^真实姓名/)).toBeVisible()
  expect(screen.queryByText('等待监护人确认')).toBeNull()
  expect(ddc.requestGuardian).not.toHaveBeenCalled()
})
it('does not ask adults for a guardian phone',async()=>{
  show();await userEvent.click(await screen.findByRole('radio',{name:'18—30 岁'}))
  expect(await screen.findByLabelText(/^真实姓名/)).toBeVisible();expect(screen.queryByLabelText(/^监护人联系电话/)).toBeNull()
})
it('keeps edits when switching a draft from adult to under 18',async()=>{
  ddc.application.mockResolvedValue({version:6,application:{status:'draft',ageGroup:'18—30 岁',name:'原姓名',skills:[]}});ddc.saveDraft.mockResolvedValue({version:7});show()
  const name=await screen.findByLabelText(/^真实姓名/);await userEvent.clear(name);await userEvent.type(name,'新的姓名');await userEvent.click(screen.getByRole('radio',{name:'18 岁以下'}))
  expect(screen.getByLabelText(/^监护人联系电话/)).toBeVisible();expect(name).toHaveValue('新的姓名')
  await waitFor(()=>expect(ddc.saveDraft).toHaveBeenCalledWith(expect.objectContaining({name:'新的姓名',ageGroup:'18 岁以下'}),6,expect.any(String)),{timeout:4000})
})
it('resumes an old under-14 pending request with its guardian phone and no approval wait',async()=>{
  ddc.guardian.mockResolvedValue({ageGroup:'未满 14 岁',status:'pending',phone:'13800000001',updatedAt:'2030-10-30T00:00:00Z'})
  show();expect(await screen.findByLabelText(/^真实姓名/)).toBeVisible()
  expect(screen.getByRole('radio',{name:'18 岁以下'})).toBeChecked()
  expect(screen.getByLabelText(/^监护人联系电话/)).toHaveValue('13800000001')
  expect(screen.queryByText('等待监护人确认')).toBeNull()
})
it('shows a legacy 14–17 draft as under 18 and keeps its existing guardian phone',async()=>{
  ddc.application.mockResolvedValue({version:6,application:{status:'draft',ageGroup:'14—17 岁',guardianPhone:'13800000002',name:'保留姓名',skills:[]}})
  show();expect(await screen.findByRole('radio',{name:'18 岁以下'})).toBeChecked()
  expect(screen.getByLabelText(/^监护人联系电话/)).toHaveValue('13800000002');expect(screen.getByLabelText(/^真实姓名/)).toHaveValue('保留姓名')
})
it('keeps an adult age correction newer than an old guardian record',async()=>{
  ddc.application.mockResolvedValue({version:7,updatedAt:'2030-10-30T01:00:00Z',application:{status:'draft',ageGroup:'30 岁以上',name:'保留姓名',skills:[]}})
  ddc.guardian.mockResolvedValue({ageGroup:'未满 14 岁',status:'confirmed',phone:'13800000001',updatedAt:'2030-10-30T00:00:00Z'})
  show();expect(await screen.findByRole('radio',{name:'30 岁以上'})).toBeChecked();expect(screen.queryByLabelText(/^监护人联系电话/)).toBeNull()
})
