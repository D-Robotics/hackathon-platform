const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/event-flow/service')

;(async () => {
    const uri = process.env.JUDGE_ROSTER_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_flow_test_')) throw Error('Refuse non-test database')
    const client = await MongoClient.connect(uri, {   })
    const db = client.db()
    try {
        await db.dropDatabase()
        const s = create(db, client); await s.init()
        const event = new ObjectId(), eid = String(event)
        await db.collection('events').insertOne({ _id: event, name: '评委名单', slug: 'judge-roster', owner: 'owner', organisers: ['org'] })
        const users = ['owner', 'org', 'free', 'busy', 'legacy', 'b2']
        await db.collection('userprofiles').insertMany(users.map(userId => ({ userId, firstName: userId })))
        await db.collection('ddc_judges').insertMany([['free', 'A'], ['busy', 'A'], ['legacy', 'B'], ['b2', 'B']].map(([user, group]) => ({ event, user, group })))
        const p1 = new ObjectId(), p2 = new ObjectId()
        await db.collection('ddc_judging_assignments').insertMany([
            { event, round: 'prelim', project: p1, groups: ['A'], reviewers: [{ user: 'busy', group: 'A' }], snapshot: { name: '作品一', members: [] } },
            // An older assignment that reads its reviewers from the group roles.
            { event, round: 'prelim', project: p2, groups: ['B'], snapshot: { name: '作品二', members: [] } },
        ])
        await db.collection('ddc_scores').insertOne({ event, round: 'prelim', project: p2, judge: 'legacy', group: 'B', status: 'submitted', scores: [20, 20, 15, 10, 8] })
        let n = 0
        const act = (user, cmd, data) => s.mutate(eid, user, cmd, data, 'judge-roster-' + (++n))
        const status = code => e => e.status === code

        // Prelim: organisers remove a judge without tasks; one with tasks or scores stays, locked or not.
        await assert.rejects(act('b2', 'judge.removeRole', { user: 'free' }), status(403))
        await act('org', 'judge.removeRole', { user: 'free' })
        await assert.rejects(act('org', 'judge.removeRole', { user: 'busy' }), status(409))
        await assert.rejects(act('org', 'judge.removeRole', { user: 'legacy' }), status(409))
        await db.collection('ddc_judging_rounds').insertOne({ event, round: 'prelim', status: 'closed' })
        await assert.rejects(act('org', 'judge.removeRole', { user: 'busy' }), status(409))
        await assert.rejects(act('org', 'judge.removeRole', { user: 'legacy' }), status(409))
        await assert.rejects(act('org', 'judge.removeRole', { user: 'free' }), status(404))
        assert.deepEqual((await db.collection('ddc_judges').find({ event }).toArray()).map(j => j.user).sort(), ['b2', 'busy', 'legacy'])

        console.log('PASS judge roster permissions')
    } finally { await client.close() }
})().catch(e => { console.error(e); process.exit(1) })
