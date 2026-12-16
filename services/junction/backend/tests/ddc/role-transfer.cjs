const assert = require('assert/strict'), mongoose = require('mongoose'), express = require('express')
const { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.ROLE_TRANSFER_TEST_MONGODB_URI
    if (!uri?.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('isolated dev test database only')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, event = new ObjectId(), slug = 'role-transfer'
    let serial = 0, server
    const key = () => 'role-transfer-test-' + (++serial)
    try {
        await db.dropDatabase()
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', organisers: [], published: true })
        const users = ['admin', 'staff', 'judge', 'dual', 'teamOwner', 'teamMember', 'loan', 'reserve', 'request', 'returned', 'inviteStaff', 'inviteJudge', 'draft']
        await db.collection('userprofiles').insertMany(users.map(userId => ({ userId, firstName: userId, registrations: [] })))
        const createdAt = new Date('2030-10-20T08:00:00Z')
        await db.collection('registrations').insertMany(users.filter(u => u !== 'admin').map(user => ({
            _id: new ObjectId(), event, user, status: user === 'judge' ? 'pending' : user === 'draft' ? 'incomplete' : 'confirmed',
            ddcApplication: { name: user + '原报名', phone: '13800138000', experience: '原始项目与经历', idea: '参赛想法' },
            ddcReview: { stage: user === 'judge' ? 'interview' : null, notes: [{ id: 'original', text: '原审核备注', by: 'admin', at: createdAt }] },
            ddcVersion: 3, ddcHistory: [{ action: 'submitted', actor: user, at: createdAt }], createdAt,
        })))
        const ddc = require('../../modules/ddc/service')(db, mongoose.connection.client); await ddc.init()
        const flow = require('../../modules/event-flow/service')(db, mongoose.connection.client); await flow.init()
        const reg = user => db.collection('registrations').findOne({ event, user })
        const consent = async user => { const r = await reg(user); return { confirm: true, registrationId: String(r._id), version: r.ddcVersion || 0 } }
        const act = (command, data, actor = 'admin', id = key()) => ddc.run(slug, actor, command, data, id)
        const judge = (user, transfer) => flow.mutate(String(event), 'admin', 'judge.assignRole', { user, group: 'A', ...(transfer ? { transfer } : {}) }, key())
        const before = await reg('staff'), initial = await ddc.overview(slug, 'admin')
        await assert.rejects(act('staff', { user: 'staff', roles: ['applicationReviewer'], version: 0 }), e => e.status === 409)
        let firstError
        try { await act('staff', { user: 'staff', roles: ['applicationReviewer'], version: 0, transfer: await consent('staff') }) } catch (e) { firstError = e.message }
        assert.equal(firstError, undefined, 'explicitly confirmed transfer must grant staff and preserve the original application')
        let r = await reg('staff')
        assert.equal(r.status, 'cancelled'); assert.equal(r.ddcVersion, 4); assert.equal(r.ddcRoleTransfer.active, true)
        assert.deepEqual(r.ddcApplication, before.ddcApplication); assert.deepEqual(r.ddcReview, before.ddcReview); assert.deepEqual(r.createdAt, before.createdAt)
        assert.deepEqual(r.ddcHistory[0], before.ddcHistory[0]); assert.equal(r.ddcHistory.at(-1).action, 'roleTransferred')
        const reviewMember = (await ddc.members(slug, 'admin')).reviewStaff.find(x => x.user === 'staff')
        assert.equal(reviewMember.registrationId, String(r._id))
        assert.equal(reviewMember.registrationStatus, 'cancelled')
        assert.equal(reviewMember.version, 1, 'grant version must not be replaced by the registration version')
        assert.deepEqual((await ddc.players(slug, 'admin', { transfer: 'active' })).players.map(x => x.user), ['staff'])
        await assert.rejects(ddc.players(slug, 'admin', { transfer: 'invalid' }), e => e.status === 400)
        const embedded = await db.collection('userprofiles').findOne({ userId: 'staff' })
        assert.equal(embedded.registrations.find(x => String(x.event) === String(event)).status, 'cancelled')
        assert.equal((await ddc.mine(slug, 'staff')).readOnly, true)
        assert.equal((await ddc.mine(slug, 'staff')).application.experience, before.ddcApplication.experience)
        const access = await require('../../modules/participant-access').access(db, String(event), 'staff')
        assert.equal(access.hasRegistration, true); assert.equal(access.approved, false)
        await assert.rejects(act('draft', { version: 4 }, 'staff'), e => e.status === 403)
        await assert.rejects(act('restoreParticipation', { id: String(r._id), version: 4, reason: '测试恢复' }), e => e.status === 409)
        await act('staff', { user: 'staff', roles: [], version: 1 })
        assert.equal((await reg('staff')).status, 'cancelled'); assert.equal((await ddc.mine(slug, 'staff')).readOnly, true)
        assert.equal((await ddc.staffList(slug, 'admin', {})).items.find(x => x.user === 'staff').registrationId, String(r._id))
        await assert.rejects(act('restoreParticipation', { id: String(r._id), version: 4, reason: '越权恢复' }, 'staff'), e => e.status === 403)
        await assert.rejects(act('restoreParticipation', { id: String(r._id), version: 4, reason: '恢复', publicMessage: 'x'.repeat(1001) }), e => e.status === 400)
        assert.equal((await reg('staff')).ddcRoleTransfer.active, true)
        assert.equal((await ddc.notifications(slug, 'staff', {})).notifications.length, 0)
        const restoreKey = key(), restoreBody = { id: String(r._id), version: 4, reason: '内部处理：撤销工作身份，恢复原参赛状态', publicMessage: '已恢复你的报名，可以继续参赛。' }
        await act('restoreParticipation', restoreBody, 'admin', restoreKey)
        await act('restoreParticipation', restoreBody, 'admin', restoreKey)
        r = await reg('staff'); assert.equal(r.status, 'confirmed'); assert.equal(r.ddcRoleTransfer.active, false)
        assert.equal((await ddc.mine(slug, 'staff')).readOnly, false)
        const restoredMessages = (await ddc.notifications(slug, 'staff', {})).notifications.filter(n => n.type === 'application.participationRestored')
        assert.equal(restoredMessages.length, 1, 'restoration must deliver one notification even after an idempotent retry')
        assert.equal(restoredMessages[0].title, '原报名已恢复')
        assert(restoredMessages[0].body.includes(restoreBody.publicMessage))
        assert(!restoredMessages[0].body.includes(restoreBody.reason), 'internal reason must not appear in the public notification')
        assert.equal(restoredMessages[0].read, false)
        assert.equal(r.ddcHistory.at(-1).publicMessage, restoreBody.publicMessage)
        await act('readNotification', { id: String(restoredMessages[0]._id) }, 'staff')
        assert.equal((await ddc.notifications(slug, 'staff', {})).unread, 0)
        console.log('PASS staff transfer preserves application/history, read-only self access, counts contract, explicit restore and permission checks')

        await assert.rejects(judge('judge'), e => e.status === 409)
        await judge('judge', await consent('judge'))
        r = await reg('judge'); assert.equal(r.status, 'cancelled'); assert.equal(r.ddcRoleTransfer.previousStatus, 'pending')
        assert.equal((await ddc.mine(slug, 'judge')).readOnly, true)
        await assert.rejects(act('submit', { version: r.ddcVersion }, 'judge'), e => e.status === 403)
        await flow.mutate(String(event), 'admin', 'judge.removeRole', { user: 'judge' }, key())
        assert.equal((await reg('judge')).status, 'cancelled')
        await act('restoreParticipation', { id: String(r._id), version: r.ddcVersion, reason: '恢复审核' })
        r = await reg('judge'); assert.equal(r.status, 'pending'); assert.equal(r.ddcReview.stage, 'interview')
        assert.equal((await ddc.notifications(slug, 'judge', {})).notifications[0].body, '原报名已恢复')
        const operation = key(), body = { user: 'dual', roles: ['applicationReviewer'], version: 0, transfer: await consent('dual') }
        await act('staff', body, 'admin', operation); await act('staff', body, 'admin', operation)
        await judge('dual')
        assert.equal((await reg('dual')).ddcHistory.filter(h => h.action === 'roleTransferred').length, 1)
        await act('staff', { user: 'dual', roles: [], version: 1 })
        r = await reg('dual')
        await assert.rejects(act('restoreParticipation', { id: String(r._id), version: r.ddcVersion, reason: '仍有评委身份' }), e => e.apiCode === 'WORK_ROLES_ACTIVE')
        assert.equal((await ddc.notifications(slug, 'dual', {})).notifications.length, 0, 'blocked restoration must not send a notification')
        console.log('PASS judge transfer, independent revocation, restored review stage, dual roles and idempotent retries')

        await db.collection('teams').insertOne({ event, name: '拦截队伍', owner: 'teamOwner', members: ['teamMember'] })
        await db.collection('material_loans').insertMany([{ event, user: 'loan', active: true }, { event, user: 'returned', active: false, condition: 'normal' }])
        await db.collection('material_assets').insertOne({ event, holder: 'reserve', state: 'reserved' })
        await db.collection('material_requests').insertOne({ event, user: 'request', active: true, status: 'pending' })
        for (const user of ['teamOwner', 'teamMember', 'loan', 'reserve', 'request']) {
            const original = await reg(user), transfer = await consent(user)
            await assert.rejects(act('staff', { user, roles: ['checkin'], version: 0, transfer }), e => e.apiCode === 'ROLE_TRANSFER_BLOCKED')
            await assert.rejects(judge(user, transfer), e => e.apiCode === 'ROLE_TRANSFER_BLOCKED')
            assert.deepEqual(await reg(user), original); assert.equal(await db.collection('ddc_staff').findOne({ event, user }), null)
            assert.equal(await db.collection('ddc_judges').findOne({ event, user }), null)
        }
        const stale = await consent('returned'); stale.version--
        await assert.rejects(act('staff', { user: 'returned', roles: ['checkin'], version: 0, transfer: stale }), e => e.apiCode === 'VERSION_CONFLICT')
        await act('staff', { user: 'returned', roles: ['checkin'], version: 0, transfer: await consent('returned') })
        console.log('PASS team owners/members, open loans, reservations, active requests block atomically; returned loans allow transfer; stale consent is rejected')

        const staffInvite = await act('inviteStaff', { recipientLabel: '转任工作人员', roles: ['checkin'] })
        await assert.rejects(act('acceptStaffInvite', { token: staffInvite.token }, 'inviteStaff'), e => e.status === 409)
        await act('acceptStaffInvite', { token: staffInvite.token, transfer: await consent('inviteStaff') }, 'inviteStaff')
        const judgeInvite = await act('invite', { recipientLabel: '转任评委', group: 'B' })
        await assert.rejects(act('acceptInvite', { token: judgeInvite.token }, 'inviteJudge'), e => e.status === 409)
        await act('acceptInvite', { token: judgeInvite.token, transfer: await consent('inviteJudge') }, 'inviteJudge')
        const preDraftTotal = (await ddc.overview(slug, 'admin')).applications.total
        await act('staff', { user: 'draft', roles: ['checkin'], version: 0, transfer: await consent('draft') })
        assert.equal((await ddc.overview(slug, 'admin')).applications.total, preDraftTotal, 'draft transfers must not increase submitted application counts')
        const overview = await ddc.overview(slug, 'admin')
        assert.equal(overview.applications.total, initial.applications.total)
        assert.equal(overview.applications.confirmed + overview.applications.checkedIn, initial.applications.confirmed + initial.applications.checkedIn - 4)
        assert.equal(overview.applications.pending, initial.applications.pending)
        assert.equal((await ddc.detail(slug, 'admin', String((await reg('dual'))._id))).roleTransfer.active, true)
        console.log('PASS invitation conversion consent, preserved total applications, effective participant/review counts and draft counts')

        const app = express(); app.use(express.json()); app.use((req, res, next) => { req.user = { sub: req.get('x-test-user') }; next() })
        app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        const preview = async user => { const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ddc/events/${slug}/members/transfer-preview?user=teamOwner`, { headers: { 'x-test-user': user } }); return { status: res.status, body: await res.json() } }
        assert.equal((await preview('admin')).body.blockers.length > 0, true)
        assert.equal((await preview('teamOwner')).status, 200)
        assert.equal((await preview('teamMember')).status, 403)
        console.log('PASS authenticated transfer preview limits access to administrators or the account itself')
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
