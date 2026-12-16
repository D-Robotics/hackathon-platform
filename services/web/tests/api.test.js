import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, errorMessage, get, newIdempotencyKey, retryDelays, write } from '../src/lib/api'
import { getSession, setSession } from '../src/lib/token'

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
const later = () => new Date(Date.now() + 3600000).toISOString()

describe('api client', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    retryDelays.splice(0, retryDelays.length, 1, 1)
    setSession({ token: 'tok', expiresAt: later(), provider: 'dev' })
  })
  afterEach(() => { vi.unstubAllGlobals(); retryDelays.splice(0, retryDelays.length, 400, 1200) })

  it('makes keys the API accepts, unique per operation', () => {
    const a = newIdempotencyKey(), b = newIdempotencyKey()
    expect(a).toMatch(/^[a-zA-Z0-9_-]{12,100}$/)
    expect(a).not.toBe(b)
  })

  it('sends Bearer token, JSON body and Idempotency-Key on writes', async () => {
    fetch.mockResolvedValueOnce(json(200, { ok: true }))
    await write('PUT', '/api/x', { version: 3 })
    const [path, init] = fetch.mock.calls[0]
    expect(path).toBe('/api/x')
    expect(init.method).toBe('PUT')
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(init.headers['Idempotency-Key']).toMatch(/^web-[0-9a-f]{32}$/)
    expect(JSON.parse(init.body)).toEqual({ version: 3 })
  })

  it('retries a network failure with the same key and body', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(json(503, { error: 'x', code: 'SERVICE_UNAVAILABLE' })).mockResolvedValueOnce(json(200, { version: 4 }))
    expect(await write('POST', '/api/submit', { version: 3 })).toEqual({ version: 4 })
    expect(fetch).toHaveBeenCalledTimes(3)
    const keys = fetch.mock.calls.map(c => c[1].headers['Idempotency-Key']), bodies = fetch.mock.calls.map(c => c[1].body)
    expect(new Set(keys).size).toBe(1)
    expect(new Set(bodies).size).toBe(1)
  })

  it('uses a caller-supplied key', async () => {
    fetch.mockResolvedValueOnce(json(200, {}))
    await write('PUT', '/api/draft', {}, { key: 'my-key-123456' })
    expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe('my-key-123456')
  })

  it('does not retry conflicts and exposes {error, code}', async () => {
    fetch.mockResolvedValue(json(409, { error: '报名版本已变化，请刷新', code: 'VERSION_CONFLICT' }))
    const err = await write('POST', '/api/confirm', { version: 1 }).catch(e => e)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', message: '报名版本已变化，请刷新' })
    expect(errorMessage(err)).toContain('已载入最新内容')
  })

  it('reports IDEMPOTENCY_CONFLICT with its own message', async () => {
    fetch.mockResolvedValue(json(409, { error: '操作编号已用于其他内容', code: 'IDEMPOTENCY_CONFLICT' }))
    const err = await write('POST', '/api/submit', {}).catch(e => e)
    expect(err.code).toBe('IDEMPOTENCY_CONFLICT')
    expect(errorMessage(err)).toContain('冲突')
  })

  it('reads Retry-After on RATE_LIMITED', async () => {
    fetch.mockResolvedValue(json(429, { error: '操作太频繁，请稍后重试', code: 'RATE_LIMITED' }, { 'Retry-After': '17' }))
    const err = await write('PUT', '/api/draft', {}).catch(e => e)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(err.retryAfter).toBe(17)
    expect(errorMessage(err)).toBe('操作太频繁，请 17 秒后再试')
  })

  it('drops the session when the token is rejected', async () => {
    fetch.mockResolvedValue(json(401, { error: '登录凭证已退出，请重新登录', code: 'TOKEN_REVOKED' }))
    await expect(get('/api/ddc/me')).rejects.toMatchObject({ code: 'TOKEN_REVOKED' })
    expect(getSession()).toBeNull()
  })

  it('falls back to a code when the error body is not JSON', async () => {
    fetch.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 404 }))
    await expect(get('/api/missing')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })
})
