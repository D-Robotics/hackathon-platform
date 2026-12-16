import { afterEach, describe, expect, it, vi } from 'vitest'
import * as judging from '../src/lib/judging'

afterEach(() => vi.unstubAllGlobals())

describe('judging client and score rules', () => {
  it('maps list names to the event-flow routes', async () => {
    const fetch = vi.fn(async () => new Response('{"items":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    await judging.list('prelimResults', { limit: 200 })
    await judging.list('assignments')
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/event-flow\/events\/[^/]+\/results\/prelim\?limit=200$/)
    expect(fetch.mock.calls[1][0]).toMatch(/\/assignments$/)
  })

  it('accepts five integers within each criterion maximum', () => {
    expect(judging.validScores([30, 25, 20, 15, 10])).toBe(true)
    expect(judging.validScores([0, 0, 0, 0, 0])).toBe(true)
    expect(judging.validScores([31, 0, 0, 0, 0])).toBe(false)
    expect(judging.validScores([1.5, 0, 0, 0, 0])).toBe(false)
    expect(judging.validScores([NaN, 0, 0, 0, 0])).toBe(false)
    expect(judging.validScores([1, 2, 3, 4])).toBe(false)
    expect(judging.total([29, 23, 19, 14, 9])).toBe(94)
  })
})
