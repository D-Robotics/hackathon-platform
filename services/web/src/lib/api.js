import { PUBLIC_PATH } from './config'
import { clearSession, getToken } from './token'

// Every failed response is { error, code }; ApiError keeps both plus the HTTP status.
export class ApiError extends Error {
  constructor({ status, code, message, retryAfter }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

const fallbackCodes = { 400: 'INVALID_INPUT', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'STATE_CONFLICT', 429: 'RATE_LIMITED' }

// One key per user operation. Network retries of that operation reuse it, so the
// server replays the first result instead of applying the change twice.
// getRandomValues also works on plain-HTTP origins, unlike randomUUID.
export function newIdempotencyKey() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return 'web-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

// Only failures where the request may not have reached the server, or the server
// was briefly unavailable, are retried.
const retryable = err => err.status === 0 || [502, 503, 504].includes(err.status)
export const retryDelays = [400, 1200]
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function toError(res, token) {
  let data = {}
  try { data = await res.json() } catch { /* not JSON, e.g. an nginx error page */ }
  const retryAfter = Number(res.headers.get('Retry-After')) || undefined
  if (res.status === 401 && token && token === getToken()) clearSession(data.code || 'UNAUTHENTICATED')
  return new ApiError({
    status: res.status,
    code: data.code || fallbackCodes[res.status] || 'INTERNAL_ERROR',
    message: data.error || (res.status >= 500 ? '服务暂不可用，请稍后重试' : '请求失败'),
    retryAfter,
  })
}

async function send(path, { method = 'GET', body, headers = {}, auth = true, accept = 'application/json', signal, absolute = false }) {
  const token = auth ? getToken() : null
  const h = { Accept: accept, ...headers }
  // FormData sets its own multipart Content-Type with the boundary.
  const form = typeof FormData !== 'undefined' && body instanceof FormData
  if (body !== undefined && !form) h['Content-Type'] = 'application/json'
  if (token) h.Authorization = 'Bearer ' + token
  let res
  try {
    res = await fetch((absolute ? '' : PUBLIC_PATH) + path, { method, headers: h, body: body === undefined || form ? body : JSON.stringify(body), credentials: 'same-origin', signal })
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: '网络连接失败，请检查网络后重试' })
  }
  if (!res.ok) throw await toError(res, token)
  return res
}

async function withRetry(fn) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (!(err instanceof ApiError) || !retryable(err) || attempt >= retryDelays.length) throw err
      await sleep(retryDelays[attempt])
    }
  }
}

export async function get(path, options = {}) {
  const res = await withRetry(() => send(path, options))
  return res.json()
}

// Business writes: body and Idempotency-Key stay identical across retries.
export async function write(method, path, body = {}, { key = newIdempotencyKey(), auth = true } = {}) {
  const res = await withRetry(() => send(path, { method, body, auth, headers: { 'Idempotency-Key': key } }))
  return res.json()
}

// Multipart upload under the same protocol: the same FormData and key on every retry.
export async function upload(path, form, { key = newIdempotencyKey() } = {}) {
  const res = await withRetry(() => send(path, { method: 'POST', body: form, headers: { 'Idempotency-Key': key } }))
  return res.json()
}

// Writes outside the idempotency protocol (login, logout).
export async function post(path, body = {}, { auth = true, signal } = {}) {
  const res = await send(path, { method: 'POST', body, auth, signal })
  return res.json()
}

// A file's bytes for showing in the page (an image preview), with the caller's own type.
export async function fetchBlob(path, type, accept = 'application/octet-stream') {
  const res = await withRetry(() => send(path, { accept }))
  return new Blob([await res.blob()], { type })
}

export async function download(path, filename, accept = 'text/csv') {
  const res = await withRetry(() => send(path, { accept }))
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// A message for the person using the page. Pages that can recover from a
// VERSION_CONFLICT (reload and let them retry) handle it before falling back here.
export function errorMessage(err) {
  if (!(err instanceof ApiError)) return '出现了意外错误，请刷新页面后重试'
  switch (err.code) {
    case 'GITHUB_UNAVAILABLE': return '暂时无法连接 GitHub 校验仓库，请稍后重试'
    case 'RATE_LIMITED': return `操作太频繁，请 ${err.retryAfter || 60} 秒后再试`
    case 'VERSION_CONFLICT': return '数据已在其他页面或由其他人更新，已载入最新内容，请确认后再操作'
    case 'IDEMPOTENCY_CONFLICT': return '这次操作与之前提交的内容冲突，请刷新页面后重试'
    case 'UNAUTHENTICATED':
    case 'TOKEN_REVOKED': return '登录已失效，请重新登录'
    default: return err.message
  }
}
