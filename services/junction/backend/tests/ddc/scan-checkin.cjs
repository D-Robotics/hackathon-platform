// Scan check-in: a live personal code checks a confirmed participant in without the manual ID
// step; only organisers may display someone else's personal code.
const assert = require('assert/strict'), mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.SCAN_TEST_MONGODB_URI
    if (!uri?.includes('127.0.0.1:27181/ddc_api_test_scan_checkin')) throw Error('Refuse non-isolated test database')
    await mongoose.connect(uri, {   })
    try {
        const db = mongoose.connection.db, client = mongoose.connection.client
        await db.dropDatabase()
        const event = new ObjectId()
        await db.collection('events').insertOne({ _id: event, slug: 'hackathon-demo', owner: 'admin', organisers: [], published: true })
        await db.collection('userprofiles').insertMany(['admin', 'desk', 'store', 'p1', 'p2', 'p3'].map(userId => ({ userId, firstName: userId, registrations: [] })))
        const reg = (user, status) => ({ _id: new ObjectId(), event, user, status, ddcVersion: 1, ddcApplication: { name: user + ' 选手', phone: '13800138000', org: '测试' }, ddcHistory: [] })
        const [r1, r2, r3] = [reg('p1', 'confirmed'), reg('p2', 'accepted'), reg('p3', 'confirmed')]
        await db.collection('registrations').insertMany([r1, r2, r3])
        const ddc = require('../../modules/ddc/service')(db, client); await ddc.init()
        let n = 0; const run = (u, cmd, d, k) => ddc.run('hackathon-demo', u, cmd, d, k || 'scan-checkin-test-' + (++n))
        await run('admin', 'staff', { user: 'desk', roles: ['checkin'], version: 0 })
        await run('admin', 'staff', { user: 'store', roles: ['hardwareManager'], version: 0 })
        const { badgeFor } = require('../../modules/material/badges'), badges = db.collection('material_badges')
        const codeOf = async user => (await badgeFor(badges, event, user)).code

        // A live code also checks hardware out in the holder's name, so check-in staff cannot display one.
        await assert.rejects(ddc.personalCode('hackathon-demo', 'desk', String(r1._id)), e => e.status === 403)
        assert.match((await ddc.personalCode('hackathon-demo', 'admin', String(r1._id))).code, /^DDC:U:/)

        const code1 = await codeOf('p1')
        await assert.rejects(run('store', 'scanCheckin', { code: code1 }), e => e.status === 403)
        await assert.rejects(run('desk', 'scanCheckin', { code: 'DDC:A:device' }), e => e.apiCode === 'WRONG_CODE')
        await assert.rejects(run('desk', 'scanCheckin', { code: 'DDC:U:ABCDEFGHJKLM' }), e => e.status === 404)

        const ok = await run('desk', 'scanCheckin', { code: code1 }, 'scan-checkin-first')
        assert.deepEqual([ok.ok, ok.status, ok.name, ok.id], [true, 'checkedIn', 'p1 选手', String(r1._id)])
        assert.ok(!JSON.stringify(ok).includes('13800138000'), 'the scan reply carries no phone number')
        const saved = await db.collection('registrations').findOne({ _id: r1._id })
        assert.equal(saved.status, 'checkedIn'); assert.equal(saved.ddcVersion, 2)
        assert.deepEqual((({ action, actor, method }) => ({ action, actor, method }))(saved.ddcHistory.at(-1)), { action: 'checkedIn', actor: 'desk', method: 'scan' })
        assert.deepEqual(await run('desk', 'scanCheckin', { code: code1 }, 'scan-checkin-first'), ok, 'a replayed scan returns the stored reply')

        const again = await run('desk', 'scanCheckin', { code: code1 })
        assert.deepEqual([again.ok, again.status], [false, 'checkedIn']); assert.ok(again.checkedInAt)
        assert.equal((await db.collection('registrations').findOne({ _id: r1._id })).ddcHistory.length, 1, 'a repeat scan changes nothing')

        await assert.rejects(run('desk', 'scanCheckin', { code: await codeOf('p2') }), e => e.status === 404, 'not yet confirmed')
        const code3 = await codeOf('p3')
        await badges.updateOne({ event, user: 'p3' }, { $set: { expiresAt: new Date(0) } })
        await assert.rejects(run('desk', 'scanCheckin', { code: code3 }), e => e.status === 404, 'an expired code')
        assert.equal((await db.collection('registrations').findOne({ _id: r3._id })).status, 'confirmed')

        // The manual list path still requires the on-site ID check.
        await assert.rejects(run('desk', 'checkin', { id: String(r3._id), version: 1 }), e => e.status === 400)
        assert.equal((await run('desk', 'checkin', { id: String(r3._id), version: 1, identityChecked: true })).status, 'checkedIn')
        console.log('PASS scan check-in: live code checks in without manual ID, staff cannot display personal codes, wrong/expired/unconfirmed codes, repeat scans and replay, manual path keeps the ID check')
    } finally { await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
