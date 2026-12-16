const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo

// 报名审核 batch decisions, the one-request tab counts, undoing a check-in and an organiser
// withdrawing a no-show.
;(async () => {
    const uri = process.env.DDC_ADMIN_P3_TEST_MONGODB_URI
    if (!uri || !/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_admin_p3\?replicaSet=ddcDev$/.test(uri)) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const s = require('../../modules/ddc/service')(db, client); await s.init()
        const event = new ObjectId(), slug = 'admin-p3', now = new Date()
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', organisers: ['org'] })
        const reg = (user, status, extra = {}) => ({ _id: new ObjectId(), event, user, status, ddcVersion: 1, createdAt: now, ddcApplication: { name: user, phone: '13800138000' }, ...extra })
        const rows = [reg('p1', 'pending'), reg('p2', 'pending'), reg('p3', 'pending', { ddcReview: { stage: 'interview' } }), reg('p4', 'accepted'), reg('c1', 'confirmed'), reg('c2', 'confirmed'), reg('in1', 'checkedIn'), reg('draft', 'incomplete')]
        await db.collection('registrations').insertMany(rows)
        await db.collection('userprofiles').insertMany(['admin', 'org', 'desk', ...rows.map(r => r.user)].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('ddc_staff').insertOne({ event, user: 'desk', roles: ['checkin'] })
        const id = user => String(rows.find(r => r.user === user)._id)
        const get = user => db.collection('registrations').findOne({ _id: new ObjectId(id(user)) })
        let seq = 0
        const run = (command, data, actor = 'admin') => s.run(slug, actor, command, data, 'admin-p3-test-' + (++seq))
        const status = code => e => e.status === code
        const code = name => e => e.apiCode === name

        // Counts: one read for every tab, under the search; check-in staff see only their two statuses.
        let counts = await s.counts(slug, 'admin', {})
        assert.equal(counts.total, 7, 'drafts are not counted')
        assert.deepEqual(counts.stage, { initial: 2, interview: 1, review: 3, waitlist: 0 })
        assert.equal(counts.status.pending, 3); assert.equal(counts.status.confirmed, 2)
        assert.equal((await s.counts(slug, 'admin', { q: 'p1' })).total, 1)
        await assert.rejects(s.counts(slug, 'desk', {}), status(403))
        assert.deepEqual((await s.counts(slug, 'desk', {}, 'checkin')).status, { confirmed: 2, checkedIn: 1 })

        // Batch review: all or none, versions checked, same reason rules, every applicant notified.
        const items = ['p1', 'p2'].map(u => ({ id: id(u), version: 1 }))
        await assert.rejects(run('reviewBatch', { items, decision: 'rejected', reason: '方向不符' }), status(400), 'reject needs the notice too')
        await assert.rejects(run('reviewBatch', { items, decision: 'waitlist', reason: '现场名额有限', publicMessage: '已列入候补' }, 'desk'), status(403))
        await assert.rejects(run('reviewBatch', { items: [...items, { id: id('p4'), version: 1 }], decision: 'waitlist', reason: '现场名额有限', publicMessage: '已列入候补' }), code('STATE_CONFLICT'))
        assert.equal((await get('p1')).ddcReview?.stage, undefined, 'a refused batch changes nothing')
        await assert.rejects(run('reviewBatch', { items: [{ id: id('p1'), version: 0 }], decision: 'waitlist', reason: '现场名额有限', publicMessage: '已列入候补' }), code('VERSION_CONFLICT'))
        await assert.rejects(run('reviewBatch', { items: [items[0], items[0]], decision: 'waitlist', reason: '现场名额有限', publicMessage: '已列入候补' }), status(400))
        assert.deepEqual(await run('reviewBatch', { items, decision: 'waitlist', reason: '名额已满', publicMessage: '先列入候补' }), { ok: true, count: 2, decision: 'waitlist' })
        for (const u of ['p1', 'p2']) {
            const r = await get(u)
            assert.equal(r.ddcReview.stage, 'waitlist'); assert.equal(r.ddcVersion, 2)
            assert.equal(r.ddcHistory.at(-1).action, 'waitlist'); assert.equal(r.ddcHistory.at(-1).reason, '名额已满')
            assert.equal(await db.collection('ddc_notifications').countDocuments({ user: u, type: 'application.waitlist' }), 1)
        }

        // Undo check-in: check-in staff may, with a reason; only a checked-in applicant.
        await assert.rejects(run('undoCheckin', { id: id('in1'), version: 1, reason: '' }, 'desk'), status(400))
        await assert.rejects(run('undoCheckin', { id: id('c1'), version: 1, reason: '扫错' }, 'desk'), code('STATE_CONFLICT'))
        assert.deepEqual(await run('undoCheckin', { id: id('in1'), version: 1, reason: '扫错人' }, 'desk'), { ok: true, status: 'confirmed', version: 2 })
        assert.equal((await get('in1')).ddcHistory.at(-1).action, 'checkinUndone')

        // Withdraw a no-show: organisers only, reason required, not while in a team.
        await db.collection('teams').insertOne({ event, owner: 'c2', members: [], name: '有队' })
        await assert.rejects(run('cancelParticipation', { id: id('c1'), version: 1, reason: '未到场' }, 'desk'), status(403))
        await assert.rejects(run('cancelParticipation', { id: id('c1'), version: 1 }), status(400))
        await assert.rejects(run('cancelParticipation', { id: id('c2'), version: 1, reason: '未到场' }), code('ACTIVE_OBLIGATIONS'))
        await db.collection('registrations').updateOne({ _id: new ObjectId(id('p4')) }, { $set: { status: 'checkedIn' } })
        await assert.rejects(run('cancelParticipation', { id: id('p4'), version: 1, reason: '未到场' }), code('STATE_CONFLICT'), 'a checked-in applicant is not a no-show')
        assert.deepEqual(await run('cancelParticipation', { id: id('c1'), version: 1, reason: '开赛未到场' }), { ok: true, status: 'cancelled', version: 2 })
        const cancelled = await get('c1')
        assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.ddcHistory.at(-1).action, 'cancelledByOrganiser')
        const view = await s.detail(slug, 'admin', id('c1'))
        assert.equal(view.status, 'cancelled')
        // Judge invitation preview: a live link names its group; a used or unknown one reads INVITATION_INVALID.
        const invite = await run('invite', { recipientLabel: '张老师 / B 组', group: 'B' })
        const preview = await s.invitationPreview(slug, 'p1', invite.token)
        assert.equal(preview.group, 'B'); assert.equal(preview.recipientLabel, '张老师 / B 组'); assert.ok(preview.expiresAt)
        assert.equal(JSON.stringify(preview).includes(invite.token), false)
        await assert.rejects(s.invitationPreview(slug, 'p1', 'f'.repeat(64)), code('INVITATION_INVALID'))
        await run('acceptInvite', { token: invite.token, transfer: { confirm: true, registrationId: id('p1'), version: (await get('p1')).ddcVersion } }, 'p1')
        await assert.rejects(s.invitationPreview(slug, 'p1', invite.token), code('INVITATION_INVALID'), 'a used link no longer previews')
        console.log('PASS admin P3: one-read tab counts, all-or-none batch review with versions and reasons, undo check-in, organiser withdraws a no-show, judge invitation preview')
    } finally {
        await db.dropDatabase()
        await mongoose.disconnect()
    }
})().catch(e => { console.error(e); process.exit(1) })
