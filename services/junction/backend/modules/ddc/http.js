const crypto = require('crypto')
const codes = { 400: 'INVALID_INPUT', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'STATE_CONFLICT', 410: 'ENDPOINT_RETIRED', 413: 'FILE_TOO_LARGE', 415: 'UNSUPPORTED_MEDIA_TYPE', 429: 'RATE_LIMITED', 503: 'SERVICE_UNAVAILABLE' }
function fail(status, message, code) { const e = new Error(message); e.status = status; e.apiCode = code || codes[status]; throw e }
// One error body for /api/ddc, /api/event-flow and /api/material: { error, code }, code always set.
// Errors raised with fail() keep their message; others get the module's message for their status
// (statusOf maps library errors, e.g. a duplicate key to 409).
function errorsFor(name, { statusOf = () => 500, messages = {} } = {}) {
    return (err, req, res, next) => {
        if (res.headersSent) return next(err)
        const status = err.status || statusOf(err)
        if (status >= 500) console.error(name, status)
        res.status(status).json({ error: err.apiCode && status < 500 ? err.message : messages[status] || '服务暂不可用，请稍后重试', code: err.apiCode || codes[status] || 'INTERNAL_ERROR' })
    }
}
const errors = errorsFor('ddc-api', { statusOf: err => (err.code === 11000 ? 409 : err.name === 'MulterError' ? 400 : 500), messages: { 400: '上传内容无效', 409: '数据已变化，请刷新后重试' } })
// Also covers the existing route adapters, preserving their human-readable errors.
function envelope(req, res, next) {
    res.set('Cache-Control', 'no-store')
    const send = res.json.bind(res)
    res.json = value => send(value && value.error && !value.code ? { ...value, code: codes[res.statusCode] || 'INTERNAL_ERROR' } : value)
    next()
}
function validateInput(query, body) {
    for (const [key, value] of Object.entries(query || {})) {
        if (typeof value !== 'string' || key.startsWith('$') || /[.\[\]]/.test(key) ||
            (key === 'q' && (value.length > 100 || value.includes('\0')))) fail(400, '查询参数无效')
    }
    function check(value, depth) {
        if (!value || typeof value !== 'object') return
        if (depth > 32) fail(400, '请求内容无效')
        for (const [key, child] of Object.entries(value)) {
            if (key.startsWith('$') || key.includes('.') || key.includes('\0') ||
                ['__proto__', 'prototype', 'constructor'].includes(key)) fail(400, '请求字段无效')
            check(child, depth + 1)
        }
    }
    check(body, 0)
}

// Writes require JSON except for the listed multipart POST paths.
function guard({ multipart = [], body = true } = {}) {
    return (req, res, next) => {
        try {
            res.set('Cache-Control', 'no-store')
            validateInput(req.query, req.body)
            if (!['GET', 'HEAD'].includes(req.method)) {
                const origin = req.get('origin')
                if (origin) { let host; try { host = new URL(origin).host } catch (_) {} if (host !== req.get('host')) fail(403, '请求来源不匹配', 'ORIGIN_MISMATCH') }
                const upload = req.method === 'POST' && multipart.includes(req.path) && req.is('multipart/form-data')
                if (!upload && !req.is('application/json')) fail(415, '需要 JSON 请求')
                if (body && !upload && (!req.body || Array.isArray(req.body) || typeof req.body !== 'object')) fail(400, '请求内容无效')
            }
            next()
        } catch (e) { next(e) }
    }
}
const input = guard()
function page(query = {}) {
    const integer = (v, fallback, max) => { if (v === undefined) return fallback; if (!/^\d+$/.test(String(v)) || !Number.isSafeInteger(Number(v)) || Number(v) < 1 || Number(v) > max) fail(400, '分页参数无效'); return Number(v) }
    const limit = integer(query.limit, 50, 200), number = integer(query.page, 1, 100000)
    return { page: number, limit, skip: (number - 1) * limit }
}
const meta = (p, total) => ({ page: p.page, limit: p.limit, total, hasMore: p.skip + p.limit < total })
const pick = (row, fields) => Object.fromEntries(fields.filter(k => row[k] !== undefined).map(k => [k, row[k]]))
// MongoDB-backed fixed windows work across Node workers. Only trusted socket IPs
// or authenticated subjects are used; clients cannot bypass limits with headers.
// `only` limits a bucket to some requests (scan desks get their own, larger bucket); `except` leaves them out.
function rateLimit(bucket, limit, windowMs = 60000, { only, except, includeReads = false, key: subjectKey } = {}) {
    return async (req, res, next) => {
        try {
            if ((!includeReads && ['GET', 'HEAD'].includes(req.method)) || (only && !only(req)) || (except && except(req))) return next()
            const mongoose = require('mongoose'), db = mongoose.connection.db
            if (!db) fail(503, '数据库连接中')
            const now = Date.now(), start = Math.floor(now / windowMs) * windowMs
            const subject = subjectKey ? subjectKey(req) : req.user?.sub || req.actor?.sub || req.ip
            const key = crypto.createHash('sha256').update(`${bucket}:${subject}:${start}`).digest('hex')
            const collection = db.collection('ddc_rate_limits')
            let row
            try { row = (await collection.findOneAndUpdate({ _id: key }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start + windowMs * 2) } }, { upsert: true, returnDocument: 'after', includeResultMetadata: true })).value }
            catch (e) { if (e.code !== 11000) throw e; row = (await collection.findOneAndUpdate({ _id: key }, { $inc: { count: 1 } }, { returnDocument: 'after', includeResultMetadata: true })).value }
            if (row.count > limit) { res.set('Retry-After', String(Math.ceil((start + windowMs - now) / 1000))); fail(429, '操作太频繁，请稍后重试') }
            next()
        } catch (e) { next(e) }
    }
}
// Scanning a code at a desk is a read or a single check-in, sent by a scanner gun far faster than
// typed writes: those requests skip the 60/min write bucket and share a 600/min one per account.
const SCAN_LIMIT = 600
module.exports = { validateInput, SCAN_LIMIT, fail, errors, errorsFor, guard, envelope, input, page, meta, pick, rateLimit }
