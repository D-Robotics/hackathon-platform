const assert = require('node:assert/strict')
const test = require('node:test')
const express = require('express')

test('retired privacy and management endpoints reject all identities before database access', async () => {
    const app = express()
    require('../../modules/graphql')(app)
    require('../../modules/routes')(app)
    const { IncomingMessage, ServerResponse } = require('node:http')
    const { Socket } = require('node:net')
    const request = (method, url, user) => new Promise((resolve, reject) => {
        const req = Object.assign(new IncomingMessage(new Socket()), { method, url, user })
        const res = new ServerResponse(req)
        res.end = body => resolve({ status: res.statusCode, body: JSON.parse(body) })
        app.handle(req, res, err => reject(err || new Error('Unhandled route')))
    })
    for (const user of [undefined, { sub: 'participant' }, { sub: 'admin', roles: ['SuperAdmin'] }]) {
        for (const [method, path] of [
            ['GET', '/api/registrations/me'],
            ['GET', '/api/user-profiles/search/test?include=email,registrations'],
            ['PATCH', '/api/events/test'],
            ['DELETE', '/api/organization/test'],
            ['POST', '/api/project-scores'],
            ['POST', '/graphql'],
        ]) {
            const res = await request(method, path, user)
            assert.equal(res.status, 404, method + ' ' + path)
            assert.deepEqual(res.body, { error: 'Not found' })
        }
    }
})
