import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import { PUBLIC_PATH } from '../src/lib/config'
import TeamDetail from '../src/pages/admin/TeamDetail'

vi.mock('../src/lib/flow')
const team = { _id: 't1', name: '甲队', description: '', owner: 'cap', complete: true, count: 3, members: [{ user: 'cap', name: '队 长' }, { user: 'm1', name: '队员 一' }, { user: 'm2', name: '队员 二' }], candidates: [] }
// A data router, as in the app: the team page guards unsaved edits with useBlocker.
const routes = [{ path: '/admin/teams/:id', element: <TeamDetail /> }, { path: '/admin/teams', element: <p>团队列表页</p> }]
const show = () => render(<ToastProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin/teams/t1'] })} /></ToastProvider>)
beforeEach(() => {
  vi.resetAllMocks()
  flow.teams.mockResolvedValue({ items: [team] })
  flow.projects.mockResolvedValue({ items: [] })
  flow.projectFiles.mockResolvedValue({ items: [] })
})

it('removes a member from a locked team but never the captain', async () => {
  flow.removeMember.mockResolvedValue({})
  show()
  expect((await screen.findAllByText('队员一'))[0]).toBeVisible()
  expect(screen.getAllByRole('button', { name: '移出' })).toHaveLength(2)
  await userEvent.click(within(screen.getAllByText('队员二').find(el => el.closest('li')).closest('li')).getByRole('button', { name: '移出' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '移出' }))
  await waitFor(() => expect(flow.removeMember).toHaveBeenCalledWith('t1', 'm2'))
})

it('disbands the team and returns to the team list', async () => {
  flow.disbandTeam.mockResolvedValue({ disbanded: true })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '解散团队' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '解散团队' }))
  await waitFor(() => expect(flow.disbandTeam).toHaveBeenCalledWith('t1'))
  expect(await screen.findByText('团队列表页')).toBeVisible()
})

it('offers neither action once the project is submitted', async () => {
  flow.projects.mockResolvedValue({ items: [{ _id: 'p1', team: 't1', name: '作品', ddcPublicationStatus: 'published', technologies: [], ddcEvidence: {} }] })
  show()
  expect((await screen.findAllByText('队员一'))[0]).toBeVisible()
  // Both stay on the page, greyed, with the reason for screen readers.
  for (const b of screen.getAllByRole('button', { name: '移出' })) { expect(b).toBeDisabled(); expect(b).toHaveAccessibleDescription('团队已提交作品，成员不能再变动') }
  expect(screen.getByRole('button', { name: '解散团队' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '解散团队' })).toHaveAccessibleDescription('团队已提交作品，不能解散')
})

it('asks before leaving with an unsaved booth and saves it on 保存并继续', async () => {
  flow.setBooth.mockResolvedValue({})
  show()
  await userEvent.type(await screen.findByLabelText('展位编号'), 'b12')
  await userEvent.click(screen.getByRole('link', { name: '返回团队列表' }))
  const dialog = within(await screen.findByRole('dialog', { name: '团队修改尚未保存' }))
  await userEvent.click(dialog.getByRole('button', { name: '保存并继续' }))
  await waitFor(() => expect(flow.setBooth).toHaveBeenCalledWith('t1', 'B12', ''))
  expect(await screen.findByText('团队列表页')).toBeVisible()
})

it('shows and copies the permanent gallery URL before the first draft', async () => {
  const user = userEvent.setup()
  const projectId = '0123456789abcdef01234567'
  flow.teams.mockResolvedValue({ items: [{ ...team, projectId }] })
  const url = `${window.location.origin}${PUBLIC_PATH}/gallery/${projectId}`
  show()
  expect(await screen.findByText('固定展厅链接')).toBeVisible()
  expect(screen.getByText(url)).toBeVisible()
  expect(screen.queryByRole('link', { name: url })).toBeNull()
  expect(screen.getByText(projectId).parentElement).toHaveTextContent('作品编号 ' + projectId)
  await user.click(screen.getByRole('button', { name: '复制链接' }))
  expect(await navigator.clipboard.readText()).toBe(url)
  expect(await screen.findByText('已复制展厅链接')).toBeVisible()
})

it('lets organisers approve, update and withdraw the public version', async () => {
  const base = { _id: 'p1', team: 't1', name: '作品', ddcPublicationStatus: 'published', ddcRevision: 3, technologies: [], ddcEvidence: {} }
  flow.projects.mockResolvedValue({ items: [base] })
  flow.approveProjectGallery.mockResolvedValue({})
  const view = show()
  await userEvent.click(await screen.findByRole('button', { name: '确认公开发布' }))
  await waitFor(() => expect(flow.approveProjectGallery).toHaveBeenCalledWith('p1', true, 3))
  view.unmount()
  flow.projects.mockResolvedValue({ items: [{ ...base, ddcGalleryApproved: true, ddcGalleryHasUnapprovedChanges: true, ddcGalleryApprovedRevision: 2 }] })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '确认发布最新修改' }))
  await waitFor(() => expect(flow.approveProjectGallery).toHaveBeenCalledWith('p1', true, 3))
  await userEvent.click(screen.getByRole('button', { name: '撤回公开发布' }))
  const dialog = within(await screen.findByRole('dialog', { name: '撤回公开发布？' }))
  expect(dialog.getByText(/不影响评审/)).toBeVisible()
  await userEvent.click(dialog.getByRole('button', { name: '撤回公开' }))
  await waitFor(() => expect(flow.approveProjectGallery).toHaveBeenCalledWith('p1', false))
})
