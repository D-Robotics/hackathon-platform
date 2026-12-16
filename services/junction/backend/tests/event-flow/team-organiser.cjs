// Organiser view of teams: hardware guards on removal and disbanding, member notifications,
// search by people, the two kinds of lock, unteamed participants and organiser-only contacts.
const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.TEAM_ORGANISER_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_flow_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const flow = require('../../modules/event-flow/service')(db, client); await flow.init()
        const e = new ObjectId(), eventId = String(e)
        await db.collection('events').insertOne({ _id: e, slug: 'team-organiser', owner: 'owner', organisers: ['org'], published: true })
        const people = { cap: '陈队长', m1: '李成员', m2: '王借用', cap2: '孙二队', cap3: '吴三队', cap4: '周四队', m4: '示例选手11队长', free1: '赵未组', free2: '钱申请' }
        await db.collection('userprofiles').insertMany(['owner', 'org', ...Object.keys(people)].map(userId => ({ userId, firstName: people[userId] || userId, lastName: '', registrations: [] })))
        await db.collection('registrations').insertMany(Object.entries(people).map(([user, name], i) => ({ event: e, user, status: user === 'free2' ? 'checkedIn' : 'confirmed', ddcApplication: { name, org: '测试大学', phone: '1380000000' + i, email: user + '@example.invalid' }, createdAt: new Date(Date.now() + i) })))
        const T = (name, owner, members, extra = {}) => ({ _id: new ObjectId(), event: e, owner, members, candidates: [], name, description: '', complete: false, createdAt: new Date(), ...extra })
        const t1 = T('甲队', 'cap', ['m1', 'm2']), t2 = T('乙队', 'cap2', [], { complete: true, ddcLockedAt: new Date(), candidates: [{ userId: 'free2', message: '想加入', roles: [] }] })
        const t3 = T('丙队', 'cap3', [], { complete: true }), t4 = T('丁队', 'cap4', ['m4'])
        await db.collection('teams').insertMany([t1, t2, t3, t4])
        let n = 0
        const act = (user, command, data) => flow.mutate(eventId, user, command, data, 'team-organiser-' + (++n))
        const names = async (user, query) => (await flow.list(eventId, user, 'teams', query)).items.map(t => t.name).sort()
        const inbox = (user, type) => db.collection('ddc_notifications').find({ event: e, user, ...(type ? { type } : {}) }).toArray()

        // Search reaches captains and members by application or account name.
        assert.deepEqual(await names('org', { q: '陈队长' }), ['甲队'])
        assert.deepEqual(await names('org', { q: '王借用' }), ['甲队'])
        assert.deepEqual(await names('org', { q: '示例选手11' }), ['丁队'])
        assert.deepEqual(await names('org', { q: '乙' }), ['乙队'])

        // A submit locks for good; an organiser or captain lock is manual. locked covers both.
        assert.deepEqual(await names('org', { stage: 'permanent' }), ['乙队'])
        assert.deepEqual(await names('org', { stage: 'manual' }), ['丙队'])
        assert.deepEqual(await names('org', { stage: 'open' }), ['丁队', '甲队'])
        assert.deepEqual(await names('org', { stage: 'locked' }), ['丙队', '乙队'])
        await assert.rejects(flow.list(eventId, 'org', 'teams', { stage: 'frozen' }), err => err.status === 400)
        const view = (await flow.list(eventId, 'org', 'teams', { team: String(t1._id) })).items[0]
        assert.equal(view.permanentLocked, false); assert.equal(view.complete, false)

        // Organisers see every member's application phone, never the email; a member of the team sees neither.
        assert.deepEqual(view.members.map(m => [m.user, m.phone, m.email]), [['cap', '13800000000', undefined], ['m1', '13800000001', undefined], ['m2', '13800000002', undefined]])
        const own = (await flow.list(eventId, 'cap', 'teams', { team: String(t1._id) })).items[0]
        assert.ok(own.members.length === 3 && own.members.every(m => m.phone === undefined && m.email === undefined))

        // Confirmed participants in no team, with contacts and the teams they applied to; organisers only.
        const unteamed = await flow.list(eventId, 'org', 'unteamed', { page: '1', limit: '20' })
        assert.ok(unteamed.items.every(r => r.email === undefined))
        assert.deepEqual(unteamed.items.map(r => [r.user, r.name, r.status, r.phone, r.appliedTo]), [['free1', '赵未组', 'confirmed', '13800000007', []], ['free2', '钱申请', 'checkedIn', '13800000008', ['乙队']]])
        assert.equal(unteamed.pagination.total, 2)
        await assert.rejects(flow.list(eventId, 'cap', 'unteamed', {}), err => err.status === 403)

        // A member holding a device cannot be removed; once returned they can, and they are told.
        const asset = { _id: new ObjectId(), event: e, holder: 'm2', state: 'loaned', quotaTeamId: String(t1._id) }
        await db.collection('material_assets').insertOne(asset)
        await assert.rejects(act('org', 'team.removeMember', { teamId: String(t1._id), user: 'm2' }), err => err.apiCode === 'ACTIVE_OBLIGATIONS')
        await act('org', 'team.removeMember', { teamId: String(t1._id), user: 'm1' })
        const [removed] = await inbox('m1', 'team.removed')
        assert.equal(removed.title, '你已被移出团队「甲队」'); assert.equal(removed.read, false)
        assert.equal((await inbox('cap')).length, 0, 'only the removed member is told')

        // The team's quota blocks disbanding even after the holder's device is back, while an open request remains.
        await db.collection('material_assets').updateOne({ _id: asset._id }, { $set: { state: 'available' }, $unset: { holder: '' } })
        await db.collection('material_requests').insertOne({ event: e, user: 'someone-else', active: true, quotaTeamId: String(t1._id) })
        await assert.rejects(act('org', 'team.disband', { teamId: String(t1._id) }), err => err.apiCode === 'ACTIVE_OBLIGATIONS')
        await db.collection('material_requests').updateMany({ event: e }, { $set: { active: false } })

        // Captain locks notify other members; organiser locks notify the whole team.
        await act('cap', 'team.lock', { teamId: String(t1._id), locked: true })
        assert.equal((await inbox('m2', 'team.locked')).length, 1)
        await act('org', 'team.lock', { teamId: String(t3._id), locked: false })
        assert.equal((await inbox('cap3', 'team.unlocked'))[0].title, '团队「丙队」已被组织方解锁')
        await act('org', 'team.lock', { teamId: String(t3._id), locked: false })
        assert.equal((await inbox('cap3', 'team.unlocked')).length, 1, 'no change, no second notice')

        // An organiser handing over the captaincy tells the team who now leads it.
        await act('org', 'team.transfer', { teamId: String(t4._id), user: 'm4' })
        for (const user of ['cap4', 'm4']) assert.equal((await inbox(user, 'team.transferred'))[0].title, '示例选手11队长 已成为团队「丁队」的队长')

        // Disbanding tells every former member.
        await act('org', 'team.disband', { teamId: String(t1._id) })
        for (const user of ['cap', 'm2']) assert.equal((await inbox(user, 'team.disbanded'))[0].title, '团队「甲队」已被解散')
        assert.equal(await db.collection('teams').findOne({ _id: t1._id }), null)
        console.log('PASS team organiser: hardware guards on removal and disband, member notifications, search by people, manual vs permanent lock, unteamed participants, organiser-only contacts')
    } finally { await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
