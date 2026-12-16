const assert = require('node:assert/strict')
const { test, before, after } = require('node:test')
const http = require('node:http')
const express = require('express')
let server, base
before(async () => {
    const app = express()
    app.use(express.json())
    app.get('/api/health-fixture', (req, res) => res.json({ ok: true }))
    // Only mounts the transport, with no database or business models loaded.
    server = require('../../modules/graphql')(app)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    base = 'http://127.0.0.1:' + server.address().port
})
after(async () => { if (server) await new Promise(resolve => server.close(resolve)) })
const payloads = [
    { query: '{ registrations { _id } organizations { _id } }' },
    { query: 'mutation { updateEvent(_id:"fixture", event:{name:"changed",owner:"other"}) { _id } }' },
    { query: 'mutation { updateRegistrationAnswers(_id:"notanobjectid", answers:{}) { __typename } }' },
    { query: 'mutation { sendMessage(message:{content:"fixture"}) { __typename } }' },
    { query: '{ a:events{_id} b:events{_id} }' },
    [{ query: '{__typename}' }, { query: '{__typename}' }],
    { query: '{registrationById(_id:"notanobjectid"){_id}}' },
    { query: '{__schema{queryType{name}}}' },
]
payloads.forEach((payload, index) => test(`retired transport rejects report payload ${index + 1}`, async () => {
    const response = await fetch(base + '/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.invalid' }, body: JSON.stringify(payload) })
    assert.equal(response.status, 404)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
    assert.deepEqual(await response.json(), { error: 'Not found' })
}))
test('REST routes still operate', async () => {
    const response = await fetch(base + '/api/health-fixture')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
})
test('no Apollo or subscription runtime loaded', () => {
    assert.equal(Object.keys(require.cache).some(name => /node_modules\/(apollo-server|graphql-ws|graphql-tools)/.test(name)), false)
})
test('direct WebSocket connection is rejected without authentication or DB access', async () => {
    const status = await new Promise((resolve, reject) => {
        const request = http.request(base + '/graphql', { headers: {
            Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Protocol': 'graphql-transport-ws',
        } })
        request.on('upgrade', (response, socket) => { socket.destroy(); resolve(response.statusCode) })
        request.on('response', response => { response.resume(); resolve(response.statusCode) })
        request.on('error', reject)
        request.setTimeout(5000, () => request.destroy(Error('timeout')))
        request.end()
    })
    assert.equal(status, 404)
})
