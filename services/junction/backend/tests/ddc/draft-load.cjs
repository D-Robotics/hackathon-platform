// Optional load regression on a disposable database in the isolated dev instance.
const assert = require('assert/strict'), mongoose = require('mongoose')
const { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.DDC_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_api_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const s = require('../../modules/ddc/service')(db, client); await s.init()
        const event = new ObjectId(), users = Array.from({ length: 200 }, (_, i) => 'load-' + i)
        await db.collection('events').insertOne({ _id: event, slug: 'load', owner: 'admin', published: true, registrationStartTime: new Date(0), registrationEndTime: new Date(Date.now() + 86400000) })
        await db.collection('userprofiles').insertMany(users.map(userId => ({ userId, email: userId + '@test.invalid', registrations: [] })))
        const timings = {}
        for (const [phase, version, idea] of [['create', 0, 'initial'], ['update', 1, 'changed'], ['unchanged', 2, 'changed']]) {
            const start = performance.now()
            const rows = await Promise.all(users.map(u => s.run('load', u, 'draft', { name: u, idea, version }, phase + '-draft-' + u)))
            timings[phase + 'Ms'] = Math.round(performance.now() - start)
            assert.ok(rows.every(r => r.version === (phase === 'unchanged' ? 2 : version + 1)))
        }
        assert.equal((await db.collection('events').findOne({ _id: event })).ddcFlowRevision, undefined)
        assert.equal(await db.collection('registrations').countDocuments({ event, 'ddcHistory.0': { $exists: true } }), 0)
        assert.equal(await db.collection('ddc_api_operations').countDocuments({ event, expiresAt: { $exists: true } }), 600)
        console.log(JSON.stringify({ pass: true, concurrentApplicants: users.length, ...timings, histories: 0, eventLockWrites: 0 }))
    } finally { await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
