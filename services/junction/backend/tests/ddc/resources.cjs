const assert = require('node:assert/strict')
const { once } = require('node:events')
const express = require('express')
const mongoose = require('mongoose')

async function run() {
    const testUri = 'mongodb://127.0.0.1:27181/ddc_test_resources?replicaSet=ddcDev'
    const uri = process.env.DDC_RESOURCES_TEST_URI || testUri
    assert.equal(uri, testUri)
    await mongoose.connect(uri)
    const db = mongoose.connection.db
    let server
    try {
        await db.dropDatabase()
        const event = new mongoose.mongo.ObjectId(), slug = 'resources-test'
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', organisers: ['organiser'] })
        const states = { player: 'confirmed', deskPlayer: 'checkedIn', pending: 'pending', accepted: 'accepted',
            withdrawn: 'cancelled', judge: 'confirmed', worker: 'confirmed', admin: 'confirmed', transferred: 'confirmed' }
        const registrations = Object.entries(states).map(([user, status], n) => ({ event, user, status,
            ddcApplication: { name: '选手' + n, phone: String(13800000000 + n), email: user + '@test.invalid' },
            ddcRoleTransfer: { active: user === 'transferred' } }))
        await db.collection('registrations').insertMany(registrations)
        await db.collection('ddc_judges').insertOne({ event, user: 'judge', group: 'A' })
        await db.collection('ddc_staff').insertOne({ event, user: 'worker', roles: ['checkin'] })
        await db.collection('teams').insertOne({ event, name: '资源组', owner: 'player', members: ['deskPlayer'] })
        const create = () => require('../../modules/ddc/service')(db, mongoose.connection.client)
        await Promise.all([create().resources.init(event), create().resources.init(event)])
        const resources = db.collection('ddc_resources'), claims = db.collection('ddc_resource_claims')
        assert.equal(await resources.countDocuments({ event }), 2)
        assert((await resources.indexes()).some(i => i.unique && i.key.event && i.key.slugKey))
        assert((await claims.indexes()).some(i => i.unique && i.key.event && i.key.resourceId && i.key.user))
        const app = express()
        app.use(express.json())
        app.use((req, res, next) => { if (req.get('x-test-user')) req.user = { sub: req.get('x-test-user') }; next() })
        app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        server = app.listen(0, '127.0.0.1')
        await once(server, 'listening')
        const base = 'http://127.0.0.1:' + server.address().port + '/api/ddc/events/' + slug
        async function request(user, route, method = 'GET', body = {}, expected = 200) {
            const res = await fetch(base + route, { method,
                headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
                ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) })
            const value = await res.json()
            assert.equal(res.status, expected, [user, method, route, JSON.stringify(value)].join(' '))
            return value
        }
        const list = '/resources', admin = '/admin/resources', history = admin + '/claims'
        const initial = await request('organiser', admin)
        assert.deepEqual(initial.resources.map(r => r.slugKey), ['token-center', 'huaqiu-pcb'])
        const first = initial.resources[0], open = id => list + '/' + id + '/open'
        for (const user of [null, 'absent', 'accepted', 'pending', 'withdrawn', 'judge', 'worker', 'admin', 'transferred']) {
            const status = user ? 403 : 401
            await request(user, list, 'GET', {}, status)
            await request(user, open(first.id), 'POST', {}, status)
        }
        for (const user of [null, 'player', 'judge', 'worker']) {
            const status = user ? 403 : 401
            for (const [route, method] of [[admin,'GET'],[history,'GET'],[admin,'POST'],[admin+'/'+first.id,'PATCH'],[admin+'/'+first.id,'DELETE']])
                await request(user, route, method, {}, status)
        }
        for (const reg of registrations.slice(0, 2)) {
            const result = await request(reg.user, list + '?user=judge')
            assert.deepEqual(result.verifyInfo, { phone: reg.ddcApplication.phone, email: reg.ddcApplication.email })
            assert(result.resources.every(row => row.claim === null))
        }
        const data = { title: '到场权益', provider: '伙伴', redeemUrl: 'https://fixture.invalid/arrival',
            requireCheckedIn: true, sharedCode: 'ARRIVED', sortOrder: -2 }
        const { resource } = await request('admin', admin, 'POST', data)
        const record = admin + '/' + resource.id
        const hidden = (await request('player', list)).resources
        assert.equal(hidden[0].id, resource.id)
        assert.equal(hidden[0].locked, true)
        assert(!JSON.stringify(hidden).includes(data.redeemUrl) && !JSON.stringify(hidden).includes(data.sharedCode))
        await request('player', open(resource.id), 'POST', {}, 403)
        assert.equal(await claims.countDocuments({ event }), 0)
        const unlocked = (await request('deskPlayer', list)).resources[0]
        assert.equal(unlocked.locked, false)
        assert.equal(unlocked.sharedCode, data.sharedCode)
        const opened = await request('deskPlayer', open(resource.id), 'POST')
        assert.equal(opened.opened, true)
        assert.equal(opened.redeemUrl, data.redeemUrl)
        const clicks = await Promise.all(Array.from({ length: 8 }, () => request('player', open(first.id), 'POST')))
        assert.deepEqual(clicks.map(r => r.claim.openCount).sort((a,b) => a-b), [1,2,3,4,5,6,7,8])
        assert.equal(new Set(clicks.map(r => r.claim.firstOpenedAt)).size, 1)
        await request('deskPlayer', open(first.id), 'POST')
        const playerCard = (await request('player', list)).resources.find(r => r.id === first.id)
        assert.equal(playerCard.claim.openCount, 8)
        assert(Date.parse(playerCard.claim.lastOpenedAt) >= Date.parse(playerCard.claim.firstOpenedAt))
        const stats = (await request('admin', admin)).resources.find(r => r.id === first.id)
        assert.deepEqual([stats.uniqueUsers, stats.totalOpens], [2,9])
        const filter = history + '?limit=1&resourceId=' + first.id
        const rows = []
        for (const page of [1,2,3]) {
            const result = await request('admin', filter + '&page=' + page)
            assert.deepEqual([result.total, result.limit, result.page, result.claims.length], [2,1,page,page === 3 ? 0 : 1])
            rows.push(...result.claims)
        }
        assert.equal((await request('admin', history)).total, 3)
        assert.deepEqual(rows.map(r => r.user).sort(), ['deskPlayer','player'])
        for (const row of rows) {
            const { ddcApplication } = registrations.find(r => r.user === row.user)
            assert.deepEqual([row.resourceId,row.resourceTitle,row.provider,row.teamName], [first.id,first.title,first.provider,'资源组'])
            assert.deepEqual([row.name,row.phone,row.email], [ddcApplication.name,ddcApplication.phone,ddcApplication.email])
        }
        await request('admin', history + '?page=0', 'GET', {}, 400)
        await request('admin', history + '?resourceId=invalid', 'GET', {}, 400)
        await request('admin', record, 'DELETE', {}, 409)
        const patched = await request('admin', record, 'PATCH', { title: '已停用', enabled: false })
        assert.equal(patched.resource.title, '已停用')
        assert(!(await request('deskPlayer', list)).resources.some(r => r.id === resource.id))
        await request('deskPlayer', open(resource.id), 'POST', {}, 404)
        for (const invalid of [{ title: '' }, { provider: [] }, { badges: Array(9).fill('x') }, { kind: 'download' },
            { redeemUrl: '/relative' }, { redeemUrl: 'ftp://fixture.invalid/' }, { redeemUrl: 'https://user@fixture.invalid/' },
            { enabled: 'true' }, { sortOrder: 1.5 }, { event: 'other' }]) {
            await request('admin', admin, 'POST', { ...data, ...invalid }, 400)
            await request('admin', record, 'PATCH', invalid, 400)
        }
        const disposable = (await request('admin', admin, 'POST', { ...data, enabled: false })).resource
        assert.deepEqual(await request('admin', admin + '/' + disposable.id, 'DELETE'), { deleted: true })
        await request('admin', admin + '/' + disposable.id, 'PATCH', { title: 'test' }, 404)
        // A fresh worker must preserve administrative edits and deliberate seed deletions.
        const removedSeed = initial.resources[1]
        await request('admin', admin + '/' + removedSeed.id, 'DELETE')
        await create().resources.init(event)
        assert.equal(await resources.countDocuments({ event }), 2)
        assert.equal(await resources.countDocuments({ event, slugKey: removedSeed.slugKey }), 0)
        assert.equal((await resources.findOne({ event, title: '已停用' })).enabled, false)

        const other = new mongoose.mongo.ObjectId()
        await db.collection('events').insertOne({ _id: other, slug: 'other', owner: 'admin' })
        await create().resources.init(other)
        const foreign = await resources.findOne({ event: other })
        await request('deskPlayer', open(foreign._id), 'POST', {}, 404)
        await request('admin', admin + '/' + foreign._id, 'PATCH', { title: '越界' }, 404)
        await request('admin', admin + '/' + foreign._id, 'DELETE', {}, 404)
        assert.equal((await request('admin', history + '?resourceId=' + foreign._id)).total, 0)
        assert.equal(await claims.countDocuments({ event }), 3)
        console.log('PASS resource seeds, role guards, contact privacy, locked fields, concurrent opens, management, claim joins and pagination')
    } finally {
        if (server) await new Promise(resolve => server.close(resolve))
        await db.dropDatabase()
        await mongoose.disconnect()
    }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
