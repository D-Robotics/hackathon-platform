const assert = require('assert/strict')
const mongoose = require('mongoose'), express = require('express'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.TRAFFIC_TEST_MONGODB_URI
    if (!uri || !uri.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('isolated dev/test database only')
    process.env.DDC_EVENT_SLUG = 'traffic-demo'
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, event = new ObjectId(), other = new ObjectId(), slug = 'traffic-demo'
    let server
    try {
        await db.dropDatabase()
        await db.collection('events').insertMany([{ _id: event, slug, owner: 'admin', organisers: [] }, { _id: other, slug: 'other', owner: 'admin' }])
        await db.collection('userprofiles').insertMany([
            { userId: 'admin', firstName: '管理员' }, { userId: 'new-user', firstName: '社区昵称', ddcDisplayName: '还没报名的用户' },
            { userId: 'player', firstName: '报名用户' }, { userId: 'worker', firstName: '工作人员' },
            { userId: 'returning', firstName: '此前登录用户' },
            { userId: 'demo|seeded', firstName: '只初始化但未登录' },
        ])
        await db.collection('ddc_staff').insertOne({ event, user: 'worker', roles: ['checkin'] })
        await db.collection('registrations').insertOne({ event, user: 'player', status: 'pending', ddcApplication: { name: '报名姓名' } })
        const service = require('../../modules/ddc/service')(db, mongoose.connection.client); await service.init()
        assert.equal(typeof service.traffic?.summary, 'function', 'member and homepage traffic statistics are available')
        const traffic = service.traffic, recordLogin = require('../../modules/ddc/traffic').recordLogin
        await Promise.all(Array.from({ length: 5 }, () => recordLogin(db, slug, 'new-user')))
        await recordLogin(db, slug, 'returning'); await recordLogin(db, slug, 'player'); await recordLogin(db, slug, 'worker')
        assert.equal(await db.collection('registrations').countDocuments({ event, user: 'new-user' }), 0, 'logging in never starts an application')
        let summary = await traffic.summary(slug, 'admin')
        assert.equal(summary.loggedInUsers, 4, 'same account counted once, verified historical logins included, seeded profiles excluded')
        assert.equal(summary.visitors, 0); assert.equal(summary.pageViews, 0)
        const all = await traffic.logins(slug, 'admin', { limit: '2' })
        assert.equal(all.pagination.total, 4); assert.equal(all.items.length, 2); assert.equal(all.pagination.hasMore, true)
        const found = await traffic.logins(slug, 'admin', { q: '还没报名' })
        assert.equal(found.items.length, 1); assert.equal(found.items[0].status, 'unregistered'); assert.equal(found.items[0].name, '还没报名的用户')
        assert.ok(found.items[0].lastSeenAt)
        assert.equal((await traffic.logins(slug, 'admin', { q: '报名姓名' })).items[0].status, 'pending')
        assert.equal((await traffic.logins(slug, 'admin', { q: '[' })).pagination.total, 0, 'search is literal')
        for (const user of ['new-user', 'worker', undefined]) {
            await assert.rejects(traffic.summary(slug, user), e => e.status === 403)
            await assert.rejects(traffic.logins(slug, user), e => e.status === 403)
        }
        const a = { visitorId: 'a'.repeat(32), viewId: '1'.repeat(32) }
        await Promise.all(Array.from({ length: 5 }, () => traffic.view(slug, a)))
        await traffic.view(slug, { ...a, viewId: '2'.repeat(32) })
        await traffic.view(slug, { visitorId: 'b'.repeat(32), viewId: '3'.repeat(32) })
        await traffic.view('other', a); await recordLogin(db, 'other', 'new-user')
        summary = await traffic.summary(slug, 'admin')
        assert.equal(summary.pageViews, 3); assert.equal(summary.visitors, 2); assert.ok(summary.trackingStartedAt)
        assert.equal((await traffic.summary('other', 'admin')).pageViews, 1)
        assert.equal((await traffic.summary('other', 'admin')).loggedInUsers, 1)
        await assert.rejects(traffic.view(slug, { ...a, visitorId: '../../bad' }), e => e.status === 400)
        await assert.rejects(traffic.view(slug, { ...a, viewId: {} }), e => e.status === 400)
        const stored = await db.collection('ddc_page_views').find({ event }).toArray()
        assert.equal(JSON.stringify(stored).includes(a.visitorId), false, 'raw browser identifiers are not stored')

        const whole = new ObjectId(), fullSlug = 'all-pages'
        await db.collection('events').insertOne({ _id: whole, slug: fullSlug, owner: 'admin' })
        await traffic.view(fullSlug, { ...a, path: '/' })
        await traffic.view(fullSlug, { ...a, viewId: '5'.repeat(32), path: '/apply' })
        await traffic.view(fullSlug, { ...a, viewId: '5'.repeat(32), path: '/apply' })
        await traffic.view(fullSlug, { visitorId: 'b'.repeat(32), viewId: '6'.repeat(32), path: '/apply' })
        let full = await traffic.summary(fullSlug, 'admin')
        assert.equal(full.pageViews, 3); assert.equal(full.visitors, 2, 'whole-site UV is deduplicated across pages')
        assert.equal(full.pages.find(p => p.path === '/apply').pageViews, 2)
        assert.equal(full.pages.find(p => p.path === '/apply').visitors, 2)
        for (const path of ['/admin', '/admin/members', '/judging', '/login', '/apply?phone=123', 'https://bad.invalid/'])
            await assert.rejects(traffic.view(fullSlug, { ...a, path }), e => e.status === 400)
        await db.collection('ddc_page_views').insertMany([
            { _id: 'legacy-home', event: whole, visitor: 'legacy', createdAt: new Date('2025-01-01T15:59:59Z') },
            { _id: 'date-start', event: whole, visitor: 'range', path: '/gallery', createdAt: new Date('2025-01-01T16:00:00Z') },
            { _id: 'date-end', event: whole, visitor: 'range', path: '/gallery', createdAt: new Date('2025-01-02T16:00:00Z') },
        ])
        full = await traffic.summary(fullSlug, 'admin', { from: '2025-01-02', to: '2025-01-02' })
        assert.equal(full.pageViews, 1); assert.equal(full.visitors, 1, 'inclusive calendar dates use Beijing midnight boundaries')
        assert.equal(full.pages.find(p => p.path === '/gallery').pageViews, 1)
        full = await traffic.summary(fullSlug, 'admin')
        assert.equal(full.pageViews, 6); assert.equal(full.pages.find(p => p.path === '/').pageViews, 2, 'legacy views remain homepage views')
        for (const query of [{ from: '2025-02-30', to: '2025-03-01' }, { from: 'bad' }, { from: '2025-01-03', to: '2025-01-01' }, { from: ['2025-01-01'] }])
            await assert.rejects(traffic.summary(fullSlug, 'admin', query), e => e.status === 400)

        const app = express(); app.use(express.json())
        app.use((req, res, next) => { if (req.get('Authorization')) req.user = { sub: req.get('Authorization').slice(7) }; next() })
        app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        app.use('/api/ddc', require('../../modules/ddc/identity').routes())
        server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        const origin = `http://127.0.0.1:${server.address().port}`
        const request = (path, body, user) => fetch(origin + '/api/ddc' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Origin: origin, ...(user ? { Authorization: 'Bearer ' + user } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
        assert.equal((await request(`/events/${slug}/members/statistics`)).status, 401)
        assert.equal((await request(`/events/${slug}/members/logins`, undefined, 'worker')).status, 403)
        assert.equal((await request(`/events/${slug}/members/statistics`, undefined, 'admin')).status, 200)
        const filteredHttp = await request(`/events/${fullSlug}/members/statistics?from=2025-01-02&to=2025-01-02`, undefined, 'admin')
        assert.equal(filteredHttp.status, 200); assert.equal((await filteredHttp.json()).pageViews, 1, 'HTTP route forwards date filters')
        assert.equal((await request(`/events/${slug}/page-views`, { ...a, viewId: '4'.repeat(32) })).status, 204)
        assert.equal((await request(`/events/${slug}/page-views`, {})).status, 400)
        const foreign = await fetch(origin + `/api/ddc/events/${slug}/page-views`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://other.invalid' }, body: JSON.stringify(a) })
        assert.equal(foreign.status, 403)
        assert.equal((await request('/me', undefined, 'admin')).status, 200)
        assert.equal((await traffic.summary(slug, 'admin')).loggedInUsers, 5, 'existing authenticated sessions are included')
        assert.equal(await db.collection('registrations').countDocuments({ event }), 1, 'existing applications unchanged')
        console.log('PASS login-only members, historical logins, search/pagination, live registration states, PV/UV idempotency, event isolation, anonymous ingestion and administrator-only reads')
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
