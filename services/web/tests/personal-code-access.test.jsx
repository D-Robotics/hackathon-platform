import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { PersonalCodeButton } from '../src/components/codes'
const state = vi.hoisted(() => ({ access: null }))
vi.mock('../src/session', () => ({ useSession: () => ({ me: { name: '测试选手' }, access: state.access }) }))
beforeEach(() => { state.access = null })
it.each(['unregistered','incomplete','pending','rejected','accepted','cancelled'])('does not offer a personal code for %s', status => {
  state.access = { status, approved: status === 'accepted' }
  render(<PersonalCodeButton />)
  expect(screen.queryByRole('button', { name: '我的个人码' })).toBeNull()
})
it.each(['confirmed','checkedIn'])('offers a personal code for a confirmed participant: %s', status => {
  state.access = { status, approved: true }
  render(<PersonalCodeButton />)
  expect(screen.getByRole('button', { name: '我的个人码' })).toBeVisible()
})
it.each(['admin','staff','judge'])('does not offer a personal code to %s even with an old confirmed registration', role => {
  state.access = { status: 'confirmed', approved: true, [role]: true }
  render(<PersonalCodeButton />)
  expect(screen.queryByRole('button', { name: '我的个人码' })).toBeNull()
})
