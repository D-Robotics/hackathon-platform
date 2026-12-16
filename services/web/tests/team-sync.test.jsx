import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import Team from '../src/pages/Team'

vi.mock('../src/lib/flow')
const empty = { eligible: true, myTeam: null }
const joined = { eligible: true, myTeam: { _id: 't1', name: '同步测试队', count: 2, owner: 'captain', ownerName: '队长', isOwner: false, members: [{ user: 'captain', name: '队长' }, { user: 'member', name: '新队员' }], candidates: [] } }
const show = () => render(<MemoryRouter><ToastProvider><Team /></ToastProvider></MemoryRouter>)
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

it('updates an already-open applicant team page when returning after captain acceptance', async () => {
  flow.state.mockResolvedValue(empty)
  flow.teams.mockResolvedValue({ items: [], pagination: { total: 0 } })
  show()
  expect(await screen.findByRole('heading', { name: '组队大厅', exact: true })).toBeVisible()
  flow.state.mockResolvedValue(joined)
  await act(async () => window.dispatchEvent(new Event('focus')))
  expect(screen.getByRole('heading', { name: '我的团队', exact: true })).toBeVisible()
  expect(screen.getByText('新队员')).toBeVisible()
})

it('refreshes membership on a visible team page without a manual reload', async () => {
  flow.state.mockResolvedValue(empty)
  flow.teams.mockResolvedValue({ items: [], pagination: { total: 0 } })
  vi.useFakeTimers()
  await act(async () => { show() })
  expect(screen.getByRole('heading', { name: '组队大厅', exact: true })).toBeVisible()
  flow.state.mockResolvedValue(joined)
  await act(async () => { vi.advanceTimersByTime(5000) })
  expect(screen.getByRole('heading', { name: '我的团队', exact: true })).toBeVisible()
})
