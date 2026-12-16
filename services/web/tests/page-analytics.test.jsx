import { StrictMode } from 'react'
import { render, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PageAnalytics from '../src/components/PageAnalytics'
import * as ddc from '../src/lib/ddc'
import { initHomeAnalytics } from '../src/lib/analytics'

vi.mock('../src/lib/ddc')
let dispose
const state = vi.hoisted(() => ({}))
vi.mock('../src/session', () => ({ useSession: () => state }))
beforeEach(() => { ddc.registrationWindow.mockResolvedValue({ galleryOpen: false }); Object.assign(state, { loading: false, session: { token: 'test' }, access: { approved: true, status: 'confirmed' } }); localStorage.clear(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 }))) })
afterEach(() => { dispose?.(); dispose = null; vi.unstubAllGlobals() })
const bodies = () => fetch.mock.calls.map(([, options]) => JSON.parse(options.body))
const setup = path => {
  const router = createMemoryRouter([{ path: '*', element: <PageAnalytics /> }], { initialEntries: [path] })
  render(<StrictMode><RouterProvider router={router} /></StrictMode>)
  return router
}
it('counts real SPA navigation and back once, ignores rerenders, query filtering and backstage pages', async () => {
  const router = setup('/apply?token=private')
  await waitFor(() => expect(bodies().map(b => b.path)).toEqual(['/apply']))
  await router.navigate('/apply?filter=changed')
  expect(fetch).toHaveBeenCalledTimes(1)
  await router.navigate('/team')
  await waitFor(() => expect(bodies().map(b => b.path)).toEqual(['/apply', '/team']))
  await router.navigate(-1)
  await waitFor(() => expect(bodies().map(b => b.path)).toEqual(['/apply', '/team', '/apply']))
  for(const path of ['/admin/members', '/judging', '/judging/project-1', '/login', '/staff-invite', '/bad-page']) await router.navigate(path)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(JSON.stringify(bodies())).not.toContain('private')
})
it('shares the homepage visitor with participant pages and counts cache restoration once', async () => {
  dispose = initHomeAnalytics({ publicPath: '', eventSlug: 'hackathon-demo' })
  setup('/devices')
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  expect(bodies()[1].visitorId).toBe(bodies()[0].visitorId)
  dispose(); dispose = null
  const restored = new Event('pageshow'); Object.defineProperty(restored, 'persisted', { value: true })
  window.dispatchEvent(restored)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(bodies()[2].path).toBe('/devices')
})
it('does not count staff guard redirects as participant page views, but counts their visible original application', async () => {
  state.access = { admin: true, staff: true, approved: true, status: 'confirmed' }
  const router = setup('/apply')
  for (const path of ['/team', '/project', '/devices']) await router.navigate(path)
  expect(fetch).not.toHaveBeenCalled()
  await router.navigate('/me')
  await waitFor(() => expect(bodies().map(b => b.path)).toEqual(['/me']))
})
it('does not count the apply route when the judge is immediately redirected', () => {
  state.access = { judge: true, approved: true }
  setup('/apply')
  expect(fetch).not.toHaveBeenCalled()
})


it('does not count anonymous visits or cache restores while the gallery is closed', async () => {
  state.session = null; state.access = null
  setup('/gallery')
  await waitFor(() => expect(ddc.registrationWindow).toHaveBeenCalled())
  expect(fetch).not.toHaveBeenCalled()
  const restored = new Event('pageshow'); Object.defineProperty(restored, 'persisted', { value: true })
  window.dispatchEvent(restored)
  expect(fetch).not.toHaveBeenCalled()
})

it('counts gallery visits only after the server confirms opening, and stops on closure', async () => {
  state.session = null; state.access = null
  ddc.registrationWindow.mockResolvedValue({ galleryOpen: true })
  setup('/gallery')
  await waitFor(() => expect(bodies().map(b => b.path)).toEqual(['/gallery']))
  const initialCalls = ddc.registrationWindow.mock.calls.length
  ddc.registrationWindow.mockResolvedValue({ galleryOpen: false })
  window.dispatchEvent(new Event('ddc:settings-updated'))
  await waitFor(() => expect(ddc.registrationWindow.mock.calls.length).toBeGreaterThan(initialCalls))
  await new Promise(resolve => setTimeout(resolve, 0))
  const restored = new Event('pageshow'); Object.defineProperty(restored, 'persisted', { value: true })
  window.dispatchEvent(restored)
  expect(bodies().map(b => b.path)).toEqual(['/gallery'])
})
