import { expect, it, vi } from 'vitest'
import { listOf } from '../src/lib/csv'

it('reads every page of a list instead of stopping at the first 200 rows', async () => {
  const rows = Array.from({ length: 450 }, (_, i) => ({ id: i }))
  const list = vi.fn(async (name, { page, limit }) => ({ items: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, hasMore: page * limit < rows.length } }))
  const all = await listOf(list, 'judges', { round: 'prelim' })
  expect(all).toHaveLength(450)
  expect(list.mock.calls.map(([name, p]) => [name, p.page, p.limit, p.round])).toEqual([['judges', 1, 200, 'prelim'], ['judges', 2, 200, 'prelim'], ['judges', 3, 200, 'prelim']])
})
