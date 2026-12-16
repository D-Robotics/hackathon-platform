// Organiser console: the overview counts, the team list filters and hardware reject reasons.
const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.CONSOLE_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_api_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const s = require('../../modules/ddc/service')(db, client); await s.init()
        const flow = require('../../modules/event-flow/service')(db, client); await flow.init()
        const m = require('../../modules/material/service')(db, client); await m.init()
        const e = new ObjectId(), eventId = String(e), slug = 'console-demo'
        await db.collection('events').insertOne({ _id: e, slug, owner: 'owner', organisers: ['owner', 'org'], published: true })
        const app = { ddcApplication: { name: 'x' } }
        await db.collection('registrations').insertMany([
            { event: e, user: 'a', status: 'pending', ...app }, { event: e, user: 'b', status: 'pending', ddcReview: { stage: 'interview' }, ...app },
            { event: e, user: 'c', status: 'confirmed', ...app }, { event: e, user: 'd', status: 'checkedIn', ...app }, { event: e, user: 'e', status: 'incomplete', ...app },
            { event: e, user: 'cap', status: 'confirmed', ...app },
        ])
        const open = { _id: new ObjectId(), event: e, owner: 'c', members: [], candidates: [], name: '开放队', complete: false }
        const locked = { _id: new ObjectId(), event: e, owner: 'd', members: [], candidates: [], name: '锁定队', complete: true }
        const done = { _id: new ObjectId(), event: e, owner: 'x', members: [], candidates: [], name: '已提交队', complete: false }
        const capTeam = { _id: new ObjectId(), event: e, owner: 'cap', members: [], candidates: [], name: '队长队', complete: false }
        await db.collection('teams').insertMany([open, locked, done, capTeam])
        await db.collection('projects').insertMany([{ event: e, team: open._id, ddcPublicationStatus: 'draft' }, { event: e, team: done._id, ddcPublicationStatus: 'published' }])
        await db.collection('ddc_staff').insertMany([{ event: e, user: 's1', roles: ['checkin'] }, { event: e, user: 's2', roles: [] }])
        await db.collection('ddc_judges').insertOne({ event: e, user: 'j1', group: 'A' })

        // Overview: organiser only, with counts across modules.
        await assert.rejects(s.overview(slug, 's1'), e => e.status === 403)
        const o = await s.overview(slug, 'org')
        assert.deepEqual(o.applications, { total: 5, pending: 2, interview: 1, waitlist: 0, accepted: 0, confirmed: 2, checkedIn: 1, rejected: 0, cancelled: 0 })
        assert.deepEqual(o.teams, { total: 4, locked: 1, submitted: 1, drafts: 1, unteamed: 0 })
        assert.deepEqual(o.members, { organisers: 2, staff: 1, judges: 1, pendingInvitations: 0 })
        assert.equal(o.judging.prelim.status, 'open')
        // Unteamed participants, applications counted as batches, and reservations left for a day.
        await db.collection('registrations').insertOne({ event: e, user: 'loner', status: 'confirmed', ...app })
        const sameBatch = new ObjectId(), day = 24 * 3600 * 1000, mark = { overviewFixture: true }
        await db.collection('material_requests').insertMany([{ event: e, user: 'c', batch: sameBatch, status: 'pending', ...mark }, { event: e, user: 'c', batch: sameBatch, status: 'pending', ...mark }, { event: e, user: 'd', status: 'pending', ...mark }, { event: e, user: 'd', batch: new ObjectId(), status: 'approved', ...mark }])
        const asset = (n, at) => ({ event: e, code: 'OV-' + n, token: 'overview-fixture-' + n, state: 'reserved', ...at, ...mark })
        await db.collection('material_assets').insertMany([asset(1, { reservedAt: new Date(Date.now() - 2 * day) }), asset(2, { reservedAt: new Date() }), asset(3, { updatedAt: new Date(Date.now() - 2 * day) })])
        const o2 = await s.overview(slug, 'org')
        assert.equal(o2.teams.unteamed, 1); assert.equal(o2.hardware.pendingRequests, 2); assert.equal(o2.hardware.staleReservations, 2); assert.equal(o2.hardware.reserved, 3)
        await Promise.all([db.collection('material_requests').deleteMany(mark), db.collection('material_assets').deleteMany(mark), db.collection('registrations').deleteOne({ event: e, user: 'loner' })])

        // Team filters: submitted projects count as locked; work status by project.
        const names = async query => (await flow.list(eventId, 'org', 'teams', query)).items.map(t => t.name).sort()
        assert.deepEqual(await names({ stage: 'open' }), ['开放队', '队长队'])
        assert.deepEqual(await names({ stage: 'locked' }), ['已提交队', '锁定队'])
        assert.deepEqual(await names({ work: 'none' }), ['锁定队', '队长队'])
        assert.deepEqual(await names({ work: 'draft' }), ['开放队'])
        assert.deepEqual(await names({ stage: 'open', work: 'none' }), ['队长队'])
        assert.deepEqual(await names({ stage: 'open', q: '开放' }), ['开放队'])
        await assert.rejects(flow.list(eventId, 'org', 'teams', { stage: 'maybe' }), e => e.status === 400)
        await assert.rejects(flow.list(eventId, 'cap', 'teams', { stage: 'open' }), e => e.status === 403)

        // Hardware reject keeps the reason and shows it to the participant.
        let n = 0
        const act = (user, cmd, data) => m.mutate(eventId, user, cmd, data, 'console-material-' + (++n))
        const model = await act('org', 'createModel', { name: 'Robotics' })
        await act('org', 'addAssets', { modelId: model.id, prefix: 'B1', quantity: 1 })
        const batch = await act('cap', 'apply', { purpose: '开发', items: [{ modelId: model.id, quantity: 1 }] })
        await act('org', 'reject', { batchId: batch.id, reason: '本批设备已分配完，请改申请 Edge AI' })
        const mine = (await m.list(eventId, 'cap', 'requests', {})).items
        assert.equal(mine[0].status, 'rejected'); assert.equal(mine[0].rejectReason, '本批设备已分配完，请改申请 Edge AI')
        console.log('PASS admin console: overview counts and access, team stage/work filters, hardware reject reasons')
    } finally { await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
