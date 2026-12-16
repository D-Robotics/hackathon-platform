import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import PageAnalytics from '../src/components/PageAnalytics'

vi.mock('../src/lib/config', () => ({ GALLERY_API_ORIGIN: '', PUBLIC_PATH: '/dev', SITE_PATH: '/dev', EVENT_SLUG: 'hackathon-demo' }))
vi.mock('../src/session', () => ({ useSession: () => ({ session: { token: 'test' }, loading: false, access: { approved: true } }) }))
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })
it('page views omit credentials under a deployment prefix', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
  render(<MemoryRouter initialEntries={['/team']}><PageAnalytics /></MemoryRouter>)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const [url, options] = fetch.mock.calls[0]
  expect(url).toBe('/dev/api/ddc/events/hackathon-demo/page-views')
  expect(options.credentials).toBe('omit')
  expect(JSON.parse(options.body).visitorId).toBe(localStorage.getItem('ddc:visitor:/dev'))
})
