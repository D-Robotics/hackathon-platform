import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import ConsentField from '../src/components/ConsentField'
it('asks only for personal information consent and explains the later project display', async () => {
  render(<ConsentField field={{key:'privacyConsent',options:['我已阅读并同意']}} checked={false} onChange={vi.fn()} />)
  expect(screen.getByRole('checkbox',{name:/我已阅读并同意.*个人信息保护协议/})).not.toBeChecked()
  expect(screen.queryByRole('button',{name:/团队作品授权协议/})).toBeNull()
  expect(screen.queryByText('作品展示提示：')).toBeNull()
  expect(screen.getByText(/最终参赛作品将公开展示，具体展示内容与授权范围将在提交作品时确认。/)).toBeVisible()
  await userEvent.click(screen.getByRole('button',{name:'《个人信息保护协议》'}))
  const dialog=screen.getByRole('dialog')
  expect(within(dialog).getByText(/个人信息保护/,{selector:'h2, h3'})).toBeVisible()
  expect(within(dialog).queryByText(/团队作品授权协议/)).toBeNull()
})

it('preserves the old combined agreement label and labels the new agreement as privacy only', async () => {
  const { privacyConsentLabel } = await import('../src/lib/application')
  expect(privacyConsentLabel({privacyConsentVersion:'legacy-r50'})).toBe('个人信息保护协议与团队作品授权协议')
  expect(privacyConsentLabel({privacyConsentVersion:'demo-v1'})).toBe('个人信息保护协议')
})
