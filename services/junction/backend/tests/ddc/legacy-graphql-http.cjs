// Read-only check against a running deployment; never submits a mutation.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const http = require('node:http')
const https = require('node:https')
const base = process.env.DDC_GRAPHQL_BASE || 'http://127.0.0.1:4180'

for (const route of ['/graphql', '/graphql/', '/GRAPHQL']) {
    for (const method of ['GET', 'POST', 'OPTIONS', 'HEAD']) test(`${method} ${route} is retired`, async () => {
        // Use HTTP directly: Fetch reserves port 4190 for Sieve, while this
        // deployment deliberately uses it for the loopback-only dev backend.
        const url = new URL(base + route + (method === 'GET' ? '?query=%7B__typename%7D' : ''))
        const response = await new Promise((resolve, reject) => {
            const request = (url.protocol === 'https:' ? https : http).request(url, {
                method, headers: { 'Content-Type': 'application/json', Origin: 'https://example.invalid' },
            }, res => {
                let body = ''
                res.setEncoding('utf8')
                res.on('data', chunk => { body += chunk })
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
            })
            request.on('error', reject)
            request.setTimeout(5000, () => request.destroy(new Error('Request timeout')))
            request.end(method === 'POST' ? JSON.stringify({ query: '{__typename}' }) : undefined)
        })
        assert.equal(response.status, 404)
        assert.equal(response.headers['access-control-allow-origin'], undefined)
        assert.doesNotMatch(response.body, /Query|CastError|Mongoose|stacktrace|INTERNAL_SERVER_ERROR/)
    })
}
test('WebSocket upgrade cannot reach GraphQL subscriptions', async () => {
    const url = new URL(base.replace(/\/$/, '') + '/graphql')
    const result = await new Promise((resolve, reject) => {
        const request = (url.protocol === 'https:' ? https : http).request(url, {
            headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Protocol': 'graphql-transport-ws' },
        })
        request.once('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode) })
        request.once('response', res => { res.resume(); resolve(res.statusCode) })
        request.once('error', reject)
        request.setTimeout(5000, () => request.destroy(new Error('Upgrade timeout')))
        request.end()
    })
    assert.equal(result, 404)
})
