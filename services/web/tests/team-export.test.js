import { expect, it, vi } from 'vitest'
import { teams } from '../src/lib/exports'
import { PUBLIC_PATH } from '../src/lib/config'
import * as flow from '../src/lib/flow'
import { downloadCsv, toCsv } from '../src/lib/csv'

vi.mock('../src/lib/flow')
vi.mock('../src/lib/csv', async importOriginal => ({ ...await importOriginal(), downloadCsv: vi.fn() }))

it('appends the fixed project ID and gallery URL to the teams CSV', async () => {
  flow.teams.mockResolvedValue({ items: [
    { _id: 'a', projectId: 'reserved', project: null },
    { _id: 'b', projectId: 'fallback', project: { _id: 'published' } },
    { _id: 'c' },
  ] })
  await teams()
  const [name, columns, rows] = downloadCsv.mock.calls[0]
  expect(name).toBe('ddc-teams')
  const [header, ...lines] = toCsv(columns, rows).trimEnd().split('\r\n')
  expect(header.endsWith('"作品更新时间","作品编号","展厅链接"')).toBe(true)
  for (const [i, id] of ['reserved', 'published'].entries()) {
    expect(lines[i].endsWith(`"${id}","${window.location.origin}${PUBLIC_PATH}/gallery/${id}"`)).toBe(true)
  }
  expect(lines[2].endsWith('"",""')).toBe(true)
})
