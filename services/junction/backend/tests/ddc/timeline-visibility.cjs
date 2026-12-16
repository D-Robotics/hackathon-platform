const assert = require('assert/strict')
const application = require('../../modules/ddc/application')

const times = [0, 1, 2, 3, 4].map(n => new Date(Date.UTC(2030, 10, 3, 5, 0, n)))
const history = [
    { action: 'submitted', actor: 'player', at: times[0] },
    { action: 'accepted', actor: 'reviewer', at: times[1], reason: 'mistaken decision', participantHidden: true },
    { action: 'reopened', actor: 'admin', at: times[2], reason: 'correction', participantHidden: true },
    { action: 'accepted', actor: 'admin', at: times[3], reason: 'later valid decision' },
    { action: 'note', actor: 'admin', at: times[4], reason: 'internal note' },
]
const expected = [{ action: 'submitted', at: times[0] }, { action: 'accepted', at: times[3] }]
const before = structuredClone(history)
assert.deepEqual(application.timeline(history), expected, 'participants see the later valid decision but not the specifically hidden ones')
assert.deepEqual(history, before, 'building the participant timeline does not alter the audit trail')
assert.deepEqual(application.timeline([{ action: 'accepted', at: times[3], participantHidden: false }]), [{ action: 'accepted', at: times[3] }])

async function integration() {
    const uri = process.env.DDC_TIMELINE_TEST_URI
    if (!uri) { console.log('PASS timeline visibility unit checks'); return }
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_timeline_visibility_[a-zA-Z0-9]+\?replicaSet=ddcDev$/.test(uri)) throw Error('Refuse non-isolated dev/test database')
    const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
    const options = Number(mongoose.version.split('.')[0]) < 6 ? { useNewUrlParser: true, useUnifiedTopology: true } : {}
    await mongoose.connect(uri, options)
    const db = mongoose.connection.db
    try {
        const event = new ObjectId(), reg = new ObjectId(), slug = 'timeline-visibility-test'
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', organisers: [] })
        await db.collection('userprofiles').insertMany(['admin', 'reviewer', 'player'].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('registrations').insertOne({ _id: reg, event, user: 'player', status: 'accepted', ddcApplication: { name: '测试选手' }, ddcHistory: history })
        const service = require('../../modules/ddc/service')(db, mongoose.connection.client)
        await service.init()
        const mine = await service.mine(slug, 'player')
        assert.deepEqual(mine.application.timeline.map(h => h.action), ['submitted', 'accepted'])
        assert.equal(new Date(mine.application.timeline[1].at).getTime(), +times[3])
        const detail = await service.detail(slug, 'admin', String(reg))
        assert.deepEqual(detail.history.map(h => h.action), history.map(h => h.action))
        assert.equal(detail.history[1].reason, 'mistaken decision')
        assert.equal(detail.history[2].reason, 'correction')
        assert.equal(detail.history[3].reason, 'later valid decision')
        assert.deepEqual((await db.collection('registrations').findOne({ _id: reg })).ddcHistory, history)
        console.log('PASS participant timeline hides only flagged decisions; administrator and database retain all audit records')
    } finally { await db.dropDatabase(); await mongoose.disconnect() }
}
integration().catch(error => { console.error(error); process.exitCode = 1 })
