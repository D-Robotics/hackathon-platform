import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { initHomeAnalytics } from '../src/lib/analytics.js'

let dispose
beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/dev/'); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 }))) })
afterEach(() => { dispose?.(); dispose = null; vi.unstubAllGlobals(); window.history.replaceState(null, '', '/') })

it('counts the homepage without authentication, sends only random ids and stays on dev', async () => {
  dispose = initHomeAnalytics({ publicPath: '/dev', eventSlug: 'hackathon-demo' })
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = fetch.mock.calls[0]
  expect(url).toBe('/dev/api/ddc/events/hackathon-demo/page-views')
  expect(options.method).toBe('POST'); expect(options.credentials).toBe('omit')
  expect(Object.keys(JSON.parse(options.body)).sort()).toEqual(['path', 'viewId', 'visitorId'])
  expect(JSON.parse(options.body).path).toBe('/')
  expect(options.headers.Authorization).toBeUndefined()
})
it('reuses the visitor across page loads but gives each load a different view id', () => {
  dispose = initHomeAnalytics({ publicPath: '/dev', eventSlug: 'hackathon-demo' })
  const first = JSON.parse(fetch.mock.calls[0][1].body)
  dispose(); dispose = initHomeAnalytics({ publicPath: '/dev', eventSlug: 'hackathon-demo' })
  const second = JSON.parse(fetch.mock.calls[1][1].body)
  expect(second.visitorId).toBe(first.visitorId); expect(second.viewId).not.toBe(first.viewId)
  const restored = new Event('pageshow'); Object.defineProperty(restored, 'persisted', { value: true }); window.dispatchEvent(restored)
  expect(fetch).toHaveBeenCalledTimes(3)
  window.dispatchEvent(new Event('pageshow')); expect(fetch).toHaveBeenCalledTimes(3)
})
it('keeps the homepage usable when statistics are unavailable or browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked') })
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('offline')))
  expect(() => { dispose = initHomeAnalytics({ publicPath: '/dev', eventSlug: 'hackathon-demo' }) }).not.toThrow()
  await Promise.resolve(); await Promise.resolve()
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.restoreAllMocks()
})
