import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { Topbar } from '../src/components/Shell'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/session', () => ({ useSession: () => ({session:{token:'test'},me:{name:'测试选手'},access:{status:'pending',approved:false},logout:vi.fn(),unread:0}) }))
it('keeps gallery navigation hidden until the administrator opens it and removes it after closing', async () => {
  let open=false
  vi.spyOn(ddc,'registrationWindow').mockImplementation(async()=>({open:true,entryVisible:true,galleryOpen:open}))
  render(<MemoryRouter><Topbar /></MemoryRouter>)
  await waitFor(()=>expect(ddc.registrationWindow).toHaveBeenCalled())
  expect(screen.queryByRole('link',{name:'项目展示'})).toBeNull()
  open=true;fireEvent(window,new Event('ddc:settings-updated'))
  expect(await screen.findByRole('link',{name:'项目展示'})).toBeVisible()
  open=false;fireEvent(window,new Event('ddc:settings-updated'))
  await waitFor(()=>expect(screen.queryByRole('link',{name:'项目展示'})).toBeNull())
})
