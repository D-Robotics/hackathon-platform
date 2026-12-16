const assert = require('assert/strict')
const mongoose = require('mongoose'), express = require('express'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.TRAFFIC_DASHBOARD_TEST_MONGODB_URI
    if (!uri || !uri.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('isolated dev/test database only')
    await mongoose.connect(uri)
    const db = mongoose.connection.db, event = new ObjectId(), other = new ObjectId(), slug = 'traffic-chart'
    let server
    try {
        await db.dropDatabase()
        await db.collection('events').insertMany([{ _id: event, slug, owner: 'admin' }, { _id: other, slug: 'other-chart', owner: 'admin' }])
        await db.collection('ddc_staff').insertMany([
            { event, user: 'reviewer', roles: ['applicationReviewer'] }, { event, user: 'checkin', roles: ['checkin'] },
        ])
        await db.collection('ddc_judges').insertOne({ event, user: 'judge', group: 'A' })
        const service = require('../../modules/ddc/service')(db, mongoose.connection.client); await service.init()
        const points = [
            ['2025-01-01T15:59:59Z', 'a', null], ['2025-01-01T16:00:00Z', 'a', '/'],
            ['2025-01-02T07:00:00Z', 'a', '/apply'], ['2025-01-02T09:00:00Z', 'b', '/gallery'],
            ['2025-01-03T04:00:00Z', 'a', '/team'], ['2025-01-03T12:00:00Z', 'c', '/devices'],
            ['2025-01-03T16:00:00Z', 'a', '/project'],
        ]
        const expiresAt = new Date(Date.now() + 86400000)
        await db.collection('ddc_page_views').insertMany(points.map(([at, visitor, path], i) => ({ _id: 'chart-' + i, event, visitor, createdAt: new Date(at), expiresAt, ...(path ? { path } : {}) })))
        await db.collection('ddc_page_views').insertMany([
            { _id: 'admin-view', event, visitor: 'staff', path: '/admin/applications', createdAt: new Date('2025-01-02T08:00:00Z'), expiresAt },
            { _id: 'judge-view', event, visitor: 'staff', path: '/judging', createdAt: new Date('2025-01-02T08:00:00Z'), expiresAt },
            { _id: 'other-view', event: other, visitor: 'other', path: '/', createdAt: new Date('2025-01-02T08:00:00Z'), expiresAt },
        ])
        const app = express(); app.use(express.json())
        app.use((req, res, next) => { if (req.get('Authorization')) req.user = { sub: req.get('Authorization').slice(7) }; next() })
        app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        const origin = `http://127.0.0.1:${server.address().port}/api/ddc/events/`
        const get = (path, user = 'reviewer', target = slug) => fetch(origin + target + path, { headers: user ? { Authorization: 'Bearer ' + user } : {} })
        const query = '?from=2025-01-02&to=2025-01-05'
        const response = await get('/traffic' + query)
        assert.equal(response.status, 200, 'registration reviewers can read the independent traffic module')
        const data = await response.json()
        assert.equal(data.pageViews, 6)
        assert.equal(data.visitors, 3, 'range UV deduplicates people returning across multiple days')
        assert.deepEqual(data.daily, [
            { date: '2025-01-02', pageViews: 3, visitors: 2 }, { date: '2025-01-03', pageViews: 2, visitors: 2 },
            { date: '2025-01-04', pageViews: 1, visitors: 1 }, { date: '2025-01-05', pageViews: 0, visitors: 0 },
        ])
        assert.deepEqual(data.range, { from: '2025-01-02', to: '2025-01-05' })
        assert.equal(data.pages.find(p => p.path === '/apply').pageViews, 1)
        assert.equal(data.loggedInUsers, undefined, 'reviewer reports contain aggregate visit data only')
        assert.equal(response.headers.get('cache-control'), 'no-store')
        const legacy = await (await get('/traffic?from=2025-01-01&to=2025-01-01', 'admin')).json()
        assert.equal(legacy.pageViews, 1); assert.equal(legacy.pages.find(p => p.path === '/').pageViews, 1)
        assert.deepEqual(legacy.daily, [{ date: '2025-01-01', pageViews: 1, visitors: 1 }])
        const empty = await (await get('/traffic?from=2025-01-06&to=2025-01-07')).json()
        assert.equal(empty.visitors, 0); assert.equal(empty.pageViews, 0)
        assert.deepEqual(empty.daily, [{ date: '2025-01-06', pageViews: 0, visitors: 0 }, { date: '2025-01-07', pageViews: 0, visitors: 0 }])
        for (const user of ['player', 'checkin', 'judge']) assert.equal((await get('/traffic' + query, user)).status, 403)
        assert.equal((await get('/traffic' + query, null)).status, 401)
        assert.equal((await get('/traffic' + query, 'reviewer', 'other-chart')).status, 403)
        assert.equal((await get('/members/logins')).status, 403)
        assert.equal((await get('/members/statistics')).status, 403, 'member administration stays administrator-only')
        for (const q of ['?from=bad', '?from=2025-02-30', '?from=2025-01-05&to=2025-01-02', '?from=2024-01-01&to=2025-01-01'])
            assert.equal((await get('/traffic' + q)).status, 400)
        const defaults = await (await get('/traffic')).json()
        assert.equal(defaults.daily.length, 180, 'all retained dates have a bounded and zero-filled timeline')
        await db.collection('ddc_staff').updateOne({ event, user: 'reviewer' }, { $set: { roles: [] } })
        assert.equal((await get('/traffic' + query)).status, 403, 'revocation immediately removes analytics access')
        assert.equal(await db.collection('registrations').countDocuments({}), 0, 'statistics never create or mutate applications')
        console.log('PASS independent traffic access, daily/range UV, Beijing date boundaries, zero-filled dates, legacy views, event isolation and revocation')
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
