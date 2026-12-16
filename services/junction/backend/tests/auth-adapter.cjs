const assert = require('node:assert/strict')
const test = require('node:test')
const express = require('express')
const retired = require('../modules/retired-route')

delete process.env.AUTH_ADAPTER_PATH
const auth = require('../modules/auth-adapter')

test('unconfigured auth, anonymous access and process-only test identities', async t => {
    const app = express()
    app.use('/api/auth', auth.routes())
    app.use('/api/admin', retired)
    app.use(auth.authenticate)
    app.get('/public', (req, res) => res.json({ user: req.user }))
    app.get('/private', auth.verifyToken, (req, res) => res.json(req.user))
    const mode = process.env.NODE_ENV
    t.after(() => {
        if (mode === undefined) delete process.env.NODE_ENV
        else process.env.NODE_ENV = mode
    })
    // Exercise Express routing in memory without opening a listening socket.
    const request = url => new Promise((resolve, reject) => {
        const { IncomingMessage, ServerResponse } = require('node:http')
        const req = new IncomingMessage(new (require('node:net').Socket)())
        req.method = 'GET'
        req.url = url
        req.headers = { authorization: 'Bearer arbitrary', 'x-user': 'fixture' }
        const res = new ServerResponse(req)
        res.end = body => resolve({ status: res.statusCode, json: () => JSON.parse(body) })
        app.handle(req, res, error => reject(error || new Error('Unhandled request')))
    })
    const response = await request('/api/auth/login')
    assert.equal(response.status, 501)
    assert.deepEqual(await response.json(), {
        error: 'Authentication adapter is not configured. See docs/AUTH_INTEGRATION.md.',
        code: 'AUTH_ADAPTER_NOT_CONFIGURED',
    })
    assert.equal((await request('/api/admin/probe')).status, 404)
    assert.deepEqual(await (await request('/public')).json(), {})
    assert.equal((await request('/private')).status, 401)
    process.env.NODE_ENV = 'production'
    assert.throws(() => auth.setTestAuthenticator(() => ({ sub: 'fixture' })))
    process.env.NODE_ENV = 'test'
    assert.equal((await request('/private')).status, 401)
    auth.setTestAuthenticator(() => ({ sub: 'fixture' }))
    assert.deepEqual(await (await request('/private')).json(), { sub: 'fixture' })
    process.env.NODE_ENV = 'production'
    assert.equal((await request('/private')).status, 401)
    process.env.NODE_ENV = 'test'
    auth.setTestAuthenticator(null)
    assert.equal((await request('/private')).status, 401)
})
