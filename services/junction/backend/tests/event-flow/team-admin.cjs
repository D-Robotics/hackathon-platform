// Organiser overrides on teams: removing a member and disbanding a team.
const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.TEAM_ADMIN_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_flow_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const flow = require('../../modules/event-flow/service')(db, client); await flow.init()
        const e = new ObjectId(), eventId = String(e)
        await db.collection('events').insertOne({ _id: e, slug: 'team-admin', owner: 'owner', organisers: ['org'], published: true })
        const players = ['cap', 'm1', 'm2', 'solo', 'cap2']
        await db.collection('userprofiles').insertMany(['owner', 'org', 'chk', ...players].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('registrations').insertMany(players.map(user => ({ event: e, user, status: 'confirmed' })))
        await db.collection('ddc_staff').insertOne({ event: e, user: 'chk', roles: ['checkin'], version: 1 })
        const team = { _id: new ObjectId(), event: e, owner: 'cap', members: ['m1', 'm2'], candidates: [], name: '甲队', description: '', complete: true }
        const lone = { _id: new ObjectId(), event: e, owner: 'cap2', members: ['solo'], candidates: [], name: '乙队', description: '', complete: false }
        await db.collection('teams').insertMany([team, lone])
        let n = 0
        const act = (user, command, data) => flow.mutate(eventId, user, command, data, 'team-admin-' + (++n))
        const denied = e => e.status === 403

        // Only organisers; participants and staff cannot.
        for (const user of ['cap', 'm1', 'chk']) await assert.rejects(act(user, 'team.removeMember', { teamId: String(team._id), user: 'm2' }), denied)
        await assert.rejects(act('cap', 'team.disband', { teamId: String(team._id) }), denied)

        // Removing a member works on a locked team; the captain must be handed over first.
        await assert.rejects(act('org', 'team.removeMember', { teamId: String(team._id), user: 'cap' }), e => e.status === 409)
        await assert.rejects(act('org', 'team.removeMember', { teamId: String(team._id), user: 'solo' }), e => e.status === 404)
        await act('org', 'team.removeMember', { teamId: String(team._id), user: 'm2' })
        const after = await db.collection('teams').findOne({ _id: team._id })
        assert.deepEqual(after.members, ['m1']); assert.equal(after.complete, true)
        // The removed member is free to join another team.
        await db.collection('teams').updateOne({ _id: lone._id }, { $push: { candidates: { userId: 'm2', message: '加入', roles: [] } } })
        await act('cap2', 'team.accept', { teamId: String(lone._id), user: 'm2' })

        // Disbanding removes the team with its draft project; a submitted project blocks it.
        const draft = { _id: new ObjectId(), event: e, team: lone._id, name: '草稿', ddcPublicationStatus: 'draft' }
        await db.collection('projects').insertOne(draft)
        await db.collection('ddc_project_files').insertOne({ event: e, project: draft._id, name: 'a.txt', active: true })
        await db.collection('projects').insertOne({ event: e, team: team._id, name: '已提交', ddcPublicationStatus: 'published' })
        await assert.rejects(act('org', 'team.disband', { teamId: String(team._id) }), e => e.status === 409)
        await assert.rejects(act('org', 'team.removeMember', { teamId: String(team._id), user: 'm1' }), e => e.status === 409)
        const result = await act('owner', 'team.disband', { teamId: String(lone._id) })
        assert.equal(result.disbanded, true); assert.equal(result.projectsRemoved, 1)
        assert.equal(await db.collection('teams').findOne({ _id: lone._id }), null)
        assert.equal(await db.collection('projects').findOne({ _id: draft._id }), null)
        assert.equal((await db.collection('ddc_project_files').findOne({ project: draft._id })).active, false)
        // Former members can form a new team.
        await act('solo', 'team.create', { name: '丙队', description: '' })
        console.log('PASS team admin: organiser-only member removal (locked teams, captain guard), disband with drafts, submitted projects protected')
    } finally { await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
