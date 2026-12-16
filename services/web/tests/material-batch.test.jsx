import { StrictMode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import BatchLending from '../src/components/BatchLending'

// A scan returns a visit token; commits carry it instead of the 30-second personal code.
const person = { type: 'participant', user: 'u1', name: '示例 选手', eligible: true, visit: 'DDC:V:VISIT1' }
const asset = (id, code, state, extra = {}) => ({ type: 'asset', id, code, modelId: 'm1', state, version: 3, holder: 'u1', ...extra })
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const dir = { model: id => (id === 'm1' ? 'Robotics 开发板套装' : id), person: id => id, reload: async () => {} }

let requests
beforeEach(() => {
  vi.restoreAllMocks()
  requests = []
  window.history.replaceState({}, '', '/')
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    requests.push({ path: url.pathname, body, key: options?.headers?.['Idempotency-Key'], method: options?.method })
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'PERSON1') return response(person)
      if (code === 'PERSON2') return response({ ...person, user: 'u2', name: '示例 选手八' })
      if (code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
      if (code === 'R-002') return response(asset('a2', 'R-002', 'reserved'))
      if (code === 'R-003') return response(asset('a3', 'R-003', 'reserved', { holder: 'u2' }))
      if (code === 'L-001') return response(asset('a4', 'L-001', 'loaned'))
      if (code === 'L-002') return response(asset('a5', 'L-002', 'loaned', { holder: 'u2' }))
      return response({ error: '设备码无效或不属于本活动', code: 'NOT_FOUND' }, 404)
    }
    return response({ items: [], count: body.items?.length ?? 0 })
  }))
})

const show = () => render(<ToastProvider><BatchLending dir={dir} onChanged={async () => {}} /></ToastProvider>)
const scan = async (label, code) => {
  const field = screen.getByLabelText(label)
  await userEvent.type(field, code)
  await userEvent.type(field, '{Enter}')
}
const personField = () => screen.getByLabelText(/选手个人码/)
const assetField = () => screen.getByLabelText(/设备码/)

it('moves the scanner to the device field once the participant is known, and back after a commit', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  await screen.findByText(/已识别选手：示例选手/)
  expect(assetField()).toHaveFocus()
  await userEvent.keyboard('R-001{Enter}')
  expect(await screen.findByText('R-001')).toBeVisible()
  await userEvent.click(screen.getByRole('checkbox', { name: '附件已核对' }))
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（1 件）' }))
  await waitFor(() => expect(personField()).toHaveFocus())
})

it('scans the person once, queues each asset uniquely and commits through the atomic batch API', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText('R-001')).toBeVisible()
  // A duplicate scan is reported and not queued twice.
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText(/已在清单里/)).toBeVisible()
  expect(requests.filter(r => r.path.endsWith('/scan')).length).toBe(3)
  await scan(/设备码/, 'R-002')
  expect(await screen.findByText('R-002')).toBeVisible()
  // Accessories start unchecked on every row and must be confirmed explicitly.
  for (const box of screen.getAllByRole('checkbox', { name: '附件已核对' })) await userEvent.click(box)
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（2 件）' }))
  await waitFor(() => expect(requests.some(r => r.path.endsWith('/actions/checkoutBatch'))).toBe(true))
  const batch = requests.find(r => r.path.endsWith('/actions/checkoutBatch'))
  expect(batch.body).toEqual({
    participantCode: 'DDC:V:VISIT1',
    items: [
      { assetId: 'a1', version: 3, assetCode: 'R-001', accessoriesChecked: true },
      { assetId: 'a2', version: 3, assetCode: 'R-002', accessoriesChecked: true },
    ],
  })
  // Success clears the queue and the person binding for the next visitor.
  expect(screen.queryByText('R-001')).toBeNull()
  expect(screen.getByText(/清单 0 \/ 20 件/)).toBeVisible()
})

it('keeps the queue and the request id when a batch fails or the network is uncertain', async () => {
  let fail = true
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'PERSON1') return response(person)
      if (code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
    }
    requests.push({ path: url.pathname, body, key: options?.headers?.['Idempotency-Key'] })
    if (url.pathname.endsWith('/actions/checkoutBatch')) return fail ? new Response(JSON.stringify({ error: 'boom', code: 'INTERNAL_ERROR' }), { status: 500 }) : response({ items: [], count: 1 })
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  await scan(/设备码/, 'R-001')
  for (const box of screen.getAllByRole('checkbox', { name: '附件已核对' })) await userEvent.click(box)
  await userEvent.click(await screen.findByRole('button', { name: '确认批量借出（1 件）' }))
  // The uncertain failure locks the queue instead of silently keeping it editable.
  await screen.findByText(/提交结果未知/, {}, { timeout: 4000 })
  // The failed batch keeps its item on screen for fixing.
  expect(screen.getByText('R-001')).toBeVisible()
  const commits = requests.filter(r => r.path.endsWith('/actions/checkoutBatch'))
  expect(commits.length).toBeGreaterThan(0)
  // Retrying the identical queue replays with the same request id and body.
  fail = false
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（1 件）' }))
  await waitFor(() => expect(screen.queryByText(/提交结果未知/)).toBeNull())
  const after = requests.filter(r => r.path.endsWith('/actions/checkoutBatch'))
  expect(after.length).toBeGreaterThan(commits.length)
  expect(new Set(after.map(r => r.key)).size).toBe(1)
  expect(new Set(after.map(r => JSON.stringify(r.body))).size).toBe(1)
  expect(requests[requests.length - 1].key).toBe(commits[0].key)
  expect(screen.queryByText('R-001')).toBeNull()
})

it('flags assets that do not belong to the scanned person and blocks the commit', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  await scan(/设备码/, 'R-003') // reserved for u2
  expect(await screen.findByText('预留对象不是这位选手')).toBeVisible()
  expect(screen.getByRole('button', { name: /确认批量借出/ })).toBeDisabled()
  // Switching mode with a non-empty queue asks in a dialog before clearing it.
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  await userEvent.click(within(screen.getByRole('dialog', { name: '切换到归还？' })).getByRole('button', { name: '取消' }))
  expect(screen.getByText('R-003')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '移出' }))
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  expect(await screen.findByRole('tab', { name: '归还', selected: true })).toBeVisible()
  // A loaned device of someone else is refused in return mode as well.
  await scan(/设备码/, 'L-002')
  expect(await screen.findByText('借用人不是这位选手')).toBeVisible()
})

it('collects per-item return condition and requires a note for damaged or lost devices', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  await userEvent.click(await screen.findByRole('tab', { name: '归还' }))
  await scan(/设备码/, 'L-001')
  const row = (await screen.findByText('L-001')).closest('li')
  const outcome = within(row).getByRole('radiogroup', { name: 'L-001 归还结果' })
  const box = within(row).getByRole('checkbox', { name: '附件已核对' })
  expect(box).not.toBeChecked()
  await userEvent.click(box)
  await userEvent.click(within(outcome).getByRole('radio', { name: '损坏（送修）' }))
  const note = within(row).getByLabelText('L-001 归还说明')
  expect(screen.getByRole('button', { name: /确认批量归还/ })).toBeDisabled()
  await userEvent.type(note, '云台轴磨损')
  await userEvent.click(screen.getByRole('button', { name: '确认批量归还（1 件）' }))
  await waitFor(() => expect(requests.some(r => r.path.endsWith('/actions/returnBatch'))).toBe(true))
  expect(requests.find(r => r.path.endsWith('/actions/returnBatch')).body.items).toEqual([
    { assetId: 'a4', version: 3, assetCode: 'L-001', accessoriesChecked: true, condition: 'damaged', note: '云台轴磨损' },
  ])
})

it('confirms before a different person clears a filled queue and keeps it for the same one', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText('R-001')).toBeVisible()
  // Same person rescan (an expired QR): no question, queue survives, code refreshes.
  await scan(/选手个人码/, 'PERSON1')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('R-001')).toBeVisible()
  // A different person must be confirmed first; cancelling keeps the queue.
  await scan(/选手个人码/, 'PERSON2')
  await userEvent.click(within(await screen.findByRole('dialog', { name: /更换借用人/ })).getByRole('button', { name: '取消' }))
  expect(screen.getByText('R-001')).toBeVisible()
  await scan(/选手个人码/, 'PERSON2')
  await userEvent.click(within(await screen.findByRole('dialog', { name: /更换借用人/ })).getByRole('button', { name: '更换借用人' }))
  expect(await screen.findByText(/已识别选手：示例选手八/)).toBeVisible()
  expect(screen.queryByText('R-001')).toBeNull()
})

it('caps the unique queue at twenty devices', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  let n = 0
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      if (body.code === 'PERSON1') return response(person)
      return response(asset(`a${++n}`, `R-${String(n).padStart(3, '0')}`, 'reserved'))
    }
    return response({})
  }))
  for (let i = 0; i < 21; i++) await scan(/设备码/, `CODE-${i}`)
  expect(await screen.findByText(/一次最多 20 件/)).toBeVisible()
  expect(screen.getByText(/清单 20 \/ 20 件/)).toBeVisible()
})

const deferred = () => { let resolve; const promise = new Promise(res => { resolve = res }); return { promise, resolve } }

it('freezes the exact request when a committed response fails to parse, and replays it', async () => {
  const commits = []
  let readable = false
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      if (body.code === 'PERSON1') return response(person)
      if (body.code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
      return response({ error: 'x', code: 'NOT_FOUND' }, 404)
    }
    if (url.pathname.endsWith('/actions/checkoutBatch')) {
      commits.push({ body, key: options.headers['Idempotency-Key'] })
      // The server applied the batch, but a truncated body breaks res.json().
      if (!readable) return { ok: true, status: 200, json: () => Promise.reject(new TypeError('Unexpected end of JSON input')) }
      return response({ items: [], count: 1 })
    }
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  await scan(/设备码/, 'R-001')
  await userEvent.click(await screen.findByRole('checkbox', { name: '附件已核对' }))
  await userEvent.click(await screen.findByRole('button', { name: '确认批量借出（1 件）' }))
  // The unparsable (but committed) result locks the queue like any lost response.
  await screen.findByText(/提交结果未知/)
  expect(screen.getByText('R-001')).toBeVisible()
  expect(screen.getByLabelText(/设备码/)).toBeDisabled()
  // The replay sends the identical payload and key and then clears the queue.
  readable = true
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（1 件）' }))
  await waitFor(() => expect(screen.queryByText(/提交结果未知/)).toBeNull())
  expect(screen.queryByText('R-001')).toBeNull()
  expect(commits.length).toBe(2)
  expect(commits[1].key).toBe(commits[0].key)
  expect(commits[1].body).toEqual(commits[0].body)
  expect(commits[0].body.items).toEqual([
    { assetId: 'a1', version: 3, assetCode: 'R-001', accessoriesChecked: true },
  ])
})

it('still applies scan responses when StrictMode double-invokes the mount effect', async () => {
  const personGate = deferred()
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      if (body.code === 'PERSON1') return response(await personGate.promise)
      if (body.code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
    }
    return response({})
  }))
  // StrictMode's effect cleanup sets mounted=false; the setup must re-arm it or
  // every scan response is silently discarded in development.
  render(<StrictMode><ToastProvider><BatchLending dir={dir} onChanged={async () => {}} /></ToastProvider></StrictMode>)
  await scan(/选手个人码/, 'PERSON1')
  personGate.resolve(person)
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText('R-001')).toBeVisible()
  expect(screen.getByText(/清单 1 \/ 20 件/)).toBeVisible()
})

it('retains every unique rapid scan even when the responses resolve out of order', async () => {
  const gates = { 'R-001': deferred(), 'R-002': deferred(), 'R-003': deferred() }
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'PERSON1') return response(person)
      if (gates[code]) return response(await gates[code].promise)
    }
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  // The scan gun fires three different devices before any answer comes back.
  await scan(/设备码/, 'R-001')
  await scan(/设备码/, 'R-002')
  await scan(/设备码/, 'R-003')
  gates['R-003'].resolve(asset('a3', 'R-003', 'reserved'))
  gates['R-001'].resolve(asset('a1', 'R-001', 'reserved'))
  gates['R-002'].resolve(asset('a2', 'R-002', 'reserved'))
  expect(await screen.findByText('R-003')).toBeVisible()
  expect(screen.getByText('R-001')).toBeVisible()
  expect(screen.getByText('R-002')).toBeVisible()
  expect(screen.getByText(/清单 3 \/ 20 件/)).toBeVisible()
  for (const box of screen.getAllByRole('checkbox', { name: '附件已核对' })) await userEvent.click(box)
  await waitFor(() => expect(screen.getByRole('button', { name: '确认批量借出（3 件）' })).toBeEnabled())
})

it('adds a rapid duplicate scan of the same device only once', async () => {
  const gate = deferred()
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      if (body.code === 'PERSON1') return response(person)
      if (body.code === 'R-001') return response(await gate.promise)
    }
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  await scan(/设备码/, 'R-001')
  await scan(/设备码/, 'R-001')
  gate.resolve(asset('a1', 'R-001', 'reserved'))
  expect(await screen.findByText(/已在清单里/)).toBeVisible()
  expect(screen.getAllByText('R-001').length).toBe(1)
  expect(screen.getByText(/清单 1 \/ 20 件/)).toBeVisible()
})

it('ignores scan responses that arrive after the person, mode or queue changed', async () => {
  const personGate = deferred()
  const assetGates = [deferred(), deferred(), deferred()]
  let assetN = 0
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'PERSON1') return response(await personGate.promise)
      if (code === 'PERSON2') return response({ ...person, user: 'u2', name: '示例 选手八' })
      return response(await assetGates[assetN++].promise)
    }
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  personGate.resolve(person)
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  // A device scan is still pending when the operator clears the list, then it lands anyway.
  await scan(/设备码/, 'R-001')
  await userEvent.click(screen.getByRole('button', { name: '清空清单' }))
  assetGates[0].resolve(asset('a1', 'R-001', 'reserved'))
  await waitFor(() => expect(screen.queryByText('R-001')).toBeNull())
  expect(screen.getByText(/清单 0 \/ 20 件/)).toBeVisible()
  // A stale response from before a mode switch is dropped too.
  await scan(/设备码/, 'R-002')
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  assetGates[1].resolve(asset('a2', 'R-002', 'loaned'))
  await waitFor(() => expect(screen.queryByText('R-002')).toBeNull())
  // A stale response from before a person change must not pollute the new visit.
  await scan(/设备码/, 'R-003')
  await scan(/选手个人码/, 'PERSON2') // empty queue: no confirm needed
  expect(await screen.findByText(/已识别选手：示例选手八/)).toBeVisible()
  assetGates[2].resolve(asset('a3', 'R-003', 'reserved'))
  await waitFor(() => expect(screen.queryByText('R-003')).toBeNull())
  expect(screen.getByText(/清单 0 \/ 20 件/)).toBeVisible()
})

it('locks the exact batch after an uncertain commit and replays the same body and key', async () => {
  const commits = []
  let reachable = false
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      if (body.code === 'PERSON1') return response(person)
      if (body.code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
      return response({ error: 'x', code: 'NOT_FOUND' }, 404)
    }
    if (url.pathname.endsWith('/actions/checkoutBatch')) {
      commits.push({ body, key: options.headers['Idempotency-Key'] })
      if (!reachable) throw new TypeError('network lost') // the server may still have applied it
      return response({ items: [], count: 1 })
    }
    return response({})
  }))
  show()
  await scan(/选手个人码/, 'PERSON1')
  expect(await screen.findByText(/已识别选手：示例选手/)).toBeVisible()
  await scan(/设备码/, 'R-001')
  await userEvent.click(await screen.findByRole('checkbox', { name: '附件已核对' }))
  await userEvent.click(await screen.findByRole('button', { name: '确认批量借出（1 件）' }))
  // The response is lost, so the outcome is unknown and the queue locks.
  await screen.findByText(/提交结果未知/, {}, { timeout: 4000 })
  expect(screen.getByText('R-001')).toBeVisible()
  expect(screen.getByLabelText(/选手个人码/)).toBeDisabled()
  expect(screen.getByLabelText(/设备码/)).toBeDisabled()
  expect(screen.getByRole('tab', { name: '归还' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '移出' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '清空清单' })).toBeDisabled()
  // Retrying sends the byte-identical payload and idempotency key — the server
  // replays the first result instead of lending the device twice.
  reachable = true
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（1 件）' }))
  await waitFor(() => expect(screen.queryByText(/提交结果未知/)).toBeNull(), { timeout: 4000 })
  expect(screen.queryByText('R-001')).toBeNull()
  expect(commits.length).toBeGreaterThanOrEqual(2)
  expect(new Set(commits.map(c => c.key)).size).toBe(1)
  expect(new Set(commits.map(c => JSON.stringify(c.body))).size).toBe(1)
  expect(commits[0].body).toEqual({
    participantCode: 'DDC:V:VISIT1',
    items: [{ assetId: 'a1', version: 3, assetCode: 'R-001', accessoriesChecked: true }],
  })
})

it('allows scanning any unloaned same-model unit up to the approved team count and blocks excess', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    requests.push({ path: url.pathname, body })
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'TEAM_MEMBER') {
        return response({
          ...person,
          user: 'u_tm',
          name: '李 队友',
          teamName: '示例有一手',
          teamMembers: ['u1', 'u_tm'],
          reservedModels: [{ modelId: 'm1', count: 2 }],
        })
      }
      if (code === 'FREE-01') return response(asset('af1', 'FREE-01', 'available', { holder: '', requestId: null }))
      if (code === 'OTHER-02') return response(asset('ao2', 'OTHER-02', 'reserved', { holder: 'u_other', requestId: 'req_other' }))
      if (code === 'EXTRA-03') return response(asset('ae3', 'EXTRA-03', 'available', { holder: '', requestId: null }))
      return response({ error: 'not found' }, 404)
    }
    return response({ items: [], count: body.items?.length ?? 0 })
  }))
  show()
  await scan(/选手个人码/, 'TEAM_MEMBER')
  expect(await screen.findByText(/已识别选手：李队友（示例有一手）/)).toBeVisible()
  expect(screen.getByText(/已扫 0\/2/)).toBeVisible()

  await scan(/设备码/, 'FREE-01')
  await scan(/设备码/, 'OTHER-02')
  expect(await screen.findByText(/已扫 2\/2/)).toBeVisible()

  // A 3rd unit exceeds the 2 approved slots and is flagged until removed.
  await scan(/设备码/, 'EXTRA-03')
  expect(await screen.findByText(/该型号仅余 2 件待领取，已超出批准数量/)).toBeVisible()
  expect(screen.getByRole('button', { name: /确认批量借出/ })).toBeDisabled()

  // Removing the extra item re-enables commit once accessories are checked.
  const extraRow = screen.getByText('EXTRA-03').closest('li')
  await userEvent.click(within(extraRow).getByRole('button', { name: '移出' }))
  for (const box of screen.getAllByRole('checkbox', { name: '附件已核对' })) await userEvent.click(box)
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（2 件）' }))
  await waitFor(() => expect(requests.some(r => r.path.endsWith('/actions/checkoutBatch'))).toBe(true))
})

it('allows universal same-model swap on both manual reservations and batch returns', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'PIN_USER') {
        return response({
          ...person,
          user: 'u_pin',
          name: '王 通扫',
          teamName: '测试队',
          teamMembers: ['u_pin'],
          reservedModels: [{ modelId: 'm1', count: 1 }],
          loanedModels: [{ modelId: 'm1', count: 1 }],
          pinnedAssets: [],
        })
      }
      if (code === 'GENERIC-02') return response(asset('ag2', 'GENERIC-02', 'available', { holder: '', requestId: null }))
      return response({ error: 'not found' }, 404)
    }
    return response({ items: [], count: body.items?.length ?? 0 })
  }))
  show()
  await scan(/选手个人码/, 'PIN_USER')
  expect(await screen.findByText(/同型号任意标签通扫自动对调/)).toBeVisible()

  // Borrow mode: scanning any available unit of m1 is accepted immediately
  await scan(/设备码/, 'GENERIC-02')
  await userEvent.click(await screen.findByRole('checkbox', { name: '附件已核对' }))
  expect(screen.getByRole('button', { name: '确认批量借出（1 件）' })).toBeEnabled()

  // Switch to Return mode: scanning an 'available' box of m1 when the team has 1 loaned m1 is also accepted!
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  await userEvent.click(await screen.findByRole('button', { name: '切换' }))
  expect(await screen.findByText(/在借清单/)).toBeVisible()
  await scan(/设备码/, 'GENERIC-02')
  await userEvent.click(await screen.findByRole('checkbox', { name: '附件已核对' }))
  expect(screen.getByRole('button', { name: '确认批量归还（1 件）' })).toBeEnabled()
})

it('provides a one-tap bulk accessories check button when two or more devices are queued', async () => {
  show()
  await scan(/选手个人码/, 'PERSON1')
  await scan(/设备码/, 'R-001')
  expect(screen.queryByRole('button', { name: '全选「附件已核对」' })).toBeNull()
  await scan(/设备码/, 'R-002')
  const bulkBtn = await screen.findByRole('button', { name: '全选「附件已核对」' })
  expect(screen.getByRole('button', { name: '确认批量借出（2 件）' })).toBeDisabled()
  await userEvent.click(bulkBtn)
  for (const box of screen.getAllByRole('checkbox', { name: '附件已核对' })) {
    expect(box).toBeChecked()
  }
  expect(screen.getByRole('button', { name: '确认批量借出（2 件）' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: '取消全选核对' }))
  expect(screen.getByRole('button', { name: '确认批量借出（2 件）' })).toBeDisabled()
})


it('adds unlabeled devices via quick button in borrow and return modes and avoids slot collision with labeled scans', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    const body = options?.body ? JSON.parse(options.body) : {}
    requests.push({ path: url.pathname, body, method: options?.method })
    if (url.pathname.endsWith('/scan')) {
      const code = body.code || ''
      if (code === 'NOLABEL_USER') {
        return response({
          ...person,
          reservedModels: [{ modelId: 'm1', count: 2 }],
          loanedModels: [{ modelId: 'm1', count: 1 }],
          reservedAssets: [
            { id: 'a1', code: 'R-001', modelId: 'm1', state: 'reserved', version: 3, holder: 'u1', requestId: 'req1' },
            { id: 'a2', code: 'R-002', modelId: 'm1', state: 'reserved', version: 3, holder: 'u1', requestId: 'req1' },
          ],
          loanedAssets: [
            { id: 'a4', code: 'L-001', modelId: 'm1', state: 'loaned', version: 5, holder: 'u1', requestId: 'req2' },
          ],
        })
      }
      if (code === 'R-001') return response(asset('a1', 'R-001', 'reserved'))
    }
    return response({ items: [], count: body.items?.length ?? 0 })
  }))

  show()
  await scan(/选手个人码/, 'NOLABEL_USER')
  const addBtn = await screen.findByRole('button', { name: '无标加入 Robotics 开发板套装' })
  // Click quick button first (picks R-001), then scan physical R-001 -> unlabeled auto-shifts to R-002!
  await userEvent.click(addBtn)
  expect(await screen.findByText('R-001')).toBeVisible()
  expect(screen.getByText('无标免码')).toBeVisible()
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText('R-002')).toBeVisible()
  expect(screen.getByRole('button', { name: '无标加入 Robotics 开发板套装' })).toBeDisabled()

  await userEvent.click(screen.getByRole('button', { name: '全选「附件已核对」' }))
  await userEvent.click(screen.getByRole('button', { name: '确认批量借出（2 件）' }))
  await waitFor(() => expect(requests.some(r => r.path.endsWith('/actions/checkoutBatch'))).toBe(true))
  const checkoutBody = requests.find(r => r.path.endsWith('/actions/checkoutBatch')).body
  expect(checkoutBody.items.map(i => i.assetCode).sort()).toEqual(['R-001', 'R-002'])

  // Return mode quick button
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  await scan(/选手个人码/, 'NOLABEL_USER')
  await userEvent.click(await screen.findByRole('button', { name: '无标加入 Robotics 开发板套装' }))
  expect(await screen.findByText('L-001')).toBeVisible()
})

it('returns scanned devices without any personal code, one single return each', async () => {
  show()
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  expect(screen.getByText(/选手找不到个人码时，用上方按队伍或姓名查找/)).toBeVisible()
  await scan(/设备码/, 'L-001')
  await scan(/设备码/, 'L-002')
  await scan(/设备码/, 'R-001')
  expect(await screen.findByText(/不是在借/)).toBeVisible()
  const reserved = screen.getByText('R-001').closest('li')
  await userEvent.click(within(reserved).getByRole('button', { name: '移出' }))
  await userEvent.click(screen.getByRole('button', { name: '全选「附件已核对」' }))
  await userEvent.click(screen.getByRole('button', { name: '确认批量归还（2 件）' }))
  await waitFor(() => expect(screen.queryByText('L-002')).toBeNull())
  const returns = requests.filter(r => r.path.endsWith('/return')).map(r => r.body)
  expect(returns).toEqual([
    { assetId: 'a4', version: 3, assetCode: 'L-001', condition: 'normal', note: '', accessoriesChecked: true },
    { assetId: 'a5', version: 3, assetCode: 'L-002', condition: 'normal', note: '', accessoriesChecked: true },
  ])
  expect(requests.some(r => r.path.endsWith('/returnBatch'))).toBe(false)
})

it('finds a team by name in the scan panel and returns all its devices without a personal code', async () => {
  const teamDir = { ...dir, person: id => ({ u1: '示例选手', u2: '示例选手八', x: '王外' }[id] || id), people: [
    { id: 'u1', name: '示例 选手', status: 'confirmed', teamName: '桌面整理臂' },
    { id: 'u2', name: '示例 选手八', status: 'confirmed', teamName: '桌面整理臂' },
    { id: 'x', name: '王 外', status: 'confirmed', teamName: '别的队' },
  ] }
  const base = fetch.getMockImplementation()
  fetch.mockImplementation(async (path, options) => {
    const url = new URL(path, 'http://localhost')
    if (url.pathname.endsWith('/assets')) {
      requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams) })
      return response({ items: [
        { id: 'a4', code: 'L-001', modelId: 'm1', state: 'loaned', version: 3, holder: 'u1' },
        { id: 'a5', code: 'L-002', modelId: 'm1', state: 'loaned', version: 4, holder: 'u2' },
        { id: 'a9', code: 'L-009', modelId: 'm1', state: 'loaned', version: 1, holder: 'x' },
      ], pagination: { total: 3, page: 1, hasMore: false } })
    }
    return base(path, options)
  })
  render(<ToastProvider><BatchLending dir={teamDir} onChanged={async () => {}} /></ToastProvider>)
  await userEvent.click(screen.getByRole('tab', { name: '归还' }))
  await userEvent.type(screen.getByLabelText('按队伍或姓名查找（免个人码）'), '八')
  await userEvent.click(within(screen.getByRole('list', { name: '查找结果' })).getByRole('button', { name: /桌面整理臂/ }))
  expect(await screen.findByText(/已选择：桌面整理臂，在借 2 件/)).toBeVisible()
  expect(requests.find(r => r.path.endsWith('/assets')).query).toMatchObject({ state: 'loaned', q: '桌面整理臂', team: '1' })
  await userEvent.click(screen.getByRole('button', { name: '全部加入清单（2 件）' }))
  expect(screen.getByText('L-002')).toBeVisible()
  expect(screen.queryByText('L-009')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: '全选「附件已核对」' }))
  await userEvent.click(screen.getByRole('button', { name: '确认批量归还（2 件）' }))
  await waitFor(() => expect(requests.filter(r => r.path.endsWith('/return')).length).toBe(2))
  expect(requests.filter(r => r.path.endsWith('/return')).map(r => r.body)).toEqual([
    { assetId: 'a4', version: 3, assetCode: 'L-001', condition: 'normal', note: '', accessoriesChecked: true },
    { assetId: 'a5', version: 4, assetCode: 'L-002', condition: 'normal', note: '', accessoriesChecked: true },
  ])
  expect(requests.some(r => r.path.endsWith('/returnBatch'))).toBe(false)
})
