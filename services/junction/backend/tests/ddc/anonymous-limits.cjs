const assert = require('node:assert/strict'), mongoose = require('mongoose'), express = require('express'), crypto = require('crypto')
;(async () => {
    const uri = process.env.DDC_TEST_MONGODB_URI
    if (!uri?.includes('127.0.0.1:27181/ddc_api_test_wave1_')) throw Error('isolated test database required')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db; let server, failed = 0
    const check = async (name, fn) => { try { await fn(); console.log('PASS ' + name) } catch (e) { failed++; console.error('FAIL ' + name + ': ' + e.message) } }
    try {
        await db.dropDatabase(); const event = new mongoose.mongo.ObjectId(), createdAt = new Date(Date.now() - 86400000)
        await db.collection('events').insertOne({ _id: event, slug: 'limits', owner: 'admin', published: true })
        await db.collection('ddc_page_views').insertOne({ _id: 'legacy-view', event, visitor: 'legacy', createdAt })
        const http = require('../../modules/ddc/http'), app = express(); app.use(express.json()); app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        app.get('/limited-read', http.rateLimit('fixture-get', 2, 60000, { includeReads: true }), (req, res) => res.json({ ok: true }))
        server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) }); const origin = 'http://127.0.0.1:' + server.address().port
        const view = (visitor, extra = {}) => fetch(origin + '/api/ddc/events/limits/page-views', { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify({ visitorId: visitor, viewId: crypto.randomBytes(16).toString('hex'), path: '/' }) })
        await check('anonymous visitor gets a real 60/minute budget', async () => {
            const visitor = crypto.randomBytes(16).toString('hex')
            for (let i = 0; i < 60; i++) { const z = await view(visitor); assert.equal(z.status, 204); await z.arrayBuffer() }
            const z = await view(visitor); assert.equal(z.status, 429); assert(Number(z.headers.get('retry-after')) > 0)
        })
        await check('another visitor sharing the same address can still navigate', async () => { assert.equal((await view(crypto.randomBytes(16).toString('hex'))).status, 204) })
        await check('GET budgets apply and untrusted forwarded headers do not reset them', async () => {
            for (let i = 0; i < 2; i++) assert.equal((await fetch(origin + '/limited-read')).status, 200)
            assert.equal((await fetch(origin + '/limited-read', { headers: { 'X-Forwarded-For': '203.0.113.9' } })).status, 429)
        })
        await check('raw views expire after 180 days and legacy rows are backfilled', async () => {
            const row = await db.collection('ddc_page_views').findOne({ _id: 'legacy-view' }); assert.equal(+row.expiresAt, +createdAt + 180 * 86400000)
            const index = (await db.collection('ddc_page_views').indexes()).find(i => i.key.expiresAt === 1); assert.equal(index?.expireAfterSeconds, 0)
            const fresh = await db.collection('ddc_page_views').findOne({ _id: { $ne: 'legacy-view' } }); assert.equal(+fresh.expiresAt - +fresh.createdAt, 180 * 86400000)
        })
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
    if (failed) process.exitCode = 1
})().catch(e => { console.error(e); process.exitCode = 1 })
