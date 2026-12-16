import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import * as judging from '../src/lib/judging'
import JudgingAdmin from '../src/pages/admin/JudgingAdmin'

let access
vi.mock('../src/session', () => ({ useSession: () => ({ session: { token: 'test' }, me: { name: '组织者' }, access }) }))
vi.mock('../src/lib/flow')
vi.mock('../src/lib/judging', async importOriginal => ({
  ...await importOriginal(),
  list: vi.fn(), tasks: vi.fn(), invitations: vi.fn(), removeRole: vi.fn(), assignRole: vi.fn(),
}))

const stub = prelim => {
  flow.state.mockResolvedValue({ rounds: [{ round: 'prelim', status: prelim }] })
  flow.projects.mockResolvedValue({ items: [] }); flow.teams.mockResolvedValue({ items: [] })
  judging.list.mockImplementation(async name => ({
    judges: { items: [{ user: 'busy', group: 'A' }, { user: 'free', group: 'A' }] },
  }[name] || { items: [] }))
  judging.tasks.mockResolvedValue({ items: [], pages: 1, workload: [{ judge: 'busy', round: 'prelim', name: '忙评委', total: 3, complete: 3, recused: 0 }] })
  judging.invitations.mockResolvedValue({ invitations: [] })
  judging.removeRole.mockResolvedValue({})
}
beforeEach(() => { vi.resetAllMocks(); access = { admin: true, owner: false } })
const show = (tab = '') => render(<MemoryRouter initialEntries={['/admin/judging' + tab]}><ToastProvider><JudgingAdmin /></ToastProvider></MemoryRouter>)
const openJudge = async name => { await userEvent.click(await screen.findByRole('button', { name })); return within(await screen.findByRole('dialog')) }

it('lets an organiser delete only judges without tasks, even after the prelim is locked, greyed out otherwise, with visible explanations', async () => {
  stub('open')
  const view = show()
  let dialog = await openJudge('忙评委')
  expect(dialog.getByRole('button', { name: '删除' })).toBeDisabled()
  expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled()
  expect(dialog.queryByText(/不能/)).toBeNull()
  await userEvent.click(dialog.getByRole('button', { name: '取消' }))
  dialog = await openJudge('free')
  expect(dialog.getByRole('button', { name: '删除' })).toBeVisible()
  expect(dialog.getByRole('button', { name: '保存' })).toBeVisible()
  view.unmount()
  stub('closed')
  show()
  dialog = await openJudge('忙评委')
  expect(dialog.getByRole('button', { name: '删除' })).toBeDisabled()
  expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled()
  await userEvent.click(dialog.getByRole('button', { name: '取消' }))
  dialog = await openJudge('free')
  await userEvent.click(dialog.getByRole('button', { name: '删除' }))
  await userEvent.click(within(screen.getByRole('dialog', { name: '删除评委 free？' })).getByRole('button', { name: '删除' }))
  await waitFor(() => expect(judging.removeRole).toHaveBeenCalledWith('free'))
})

it('keeps judging filters in the URL and points judge invitations to the shared member entry', async () => {
  stub('open')
  show('?tab=prelimJudges')
  expect(await screen.findByRole('link', { name: '成员与邀请' })).toHaveAttribute('href', '/admin/members?tab=invites')
  expect(screen.queryByRole('button', { name: '邀请评委' })).toBeNull()
})

it('rounds the trimmed mean and drops exactly one of each tied extreme', () => {
  for (const [input, expected] of [
    [[], null], [[88], 88], [[90, 80], 85], [[98, 70, 86], 86],
    [[70, 70, 85, 95, 95], 83.33], [[50, 90, 90, 90, 95], 90],
  ]) expect(judging.trimmedMean(Object.freeze(input))).toBe(expected)
})

