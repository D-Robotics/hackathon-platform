const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const { badgeFor, badgeFromCode, VALIDITY_MS } = require('../../modules/material/badges')

;(async () => {
    const uri = process.env.MATERIAL_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_material_test_')) throw Error('Refuse non-test database')
    const client = await MongoClient.connect(uri, {   })
    const db = client.db(), realNow = Date.now
    try {
        await db.dropDatabase()
        const material = require('../../modules/material/service')(db, client)
        const ddc = require('../../modules/ddc/service')(db, client)
        await material.init(); await ddc.init()
        const event = new ObjectId(), other = new ObjectId(), registration = new ObjectId(), eid = String(event)
        await db.collection('events').insertMany([{ _id: event, slug: 'dynamic', owner: 'admin' }, { _id: other, owner: 'admin' }])
        await db.collection('registrations').insertOne({ _id: registration, event, user: 'alice', status: 'confirmed', ddcApplication: { name: 'Alice' } })
        const badges = db.collection('material_badges')
        const legacy = 'DDC:U:ABCDEFGHJKLM'
        await badges.insertOne({ event, user: 'alice', token: legacy.slice(6) })
        assert.equal(await badgeFromCode(badges, event, legacy), null, 'static codes are invalid before being refreshed')
        await assert.rejects(() => ddc.byCode('dynamic', 'admin', legacy), e => e.status === 404)

        let now = Math.floor(realNow() / VALIDITY_MS) * VALIDITY_MS + 83000
        Date.now = () => now
        const current = (await material.snapshot(eid, 'alice', {})).badge
        assert.equal(Date.parse(current.expiresAt) - Date.parse(current.serverTime), VALIDITY_MS - 83000, 'opening 83 seconds into the window leaves the 37-second remainder, not a new 2-minute interval')
        assert.equal(new Date(current.expiresAt).getUTCSeconds(), 0, 'the 2-minute window ends on a full minute')
        assert.equal(Date.parse(current.expiresAt) % VALIDITY_MS, 0)
        const independent = await badgeFor(badges, event, 'another-user')
        assert.equal(independent.expiresAt, current.expiresAt, 'all users share the same boundary')
        assert.notEqual(current.code, legacy)
        assert.deepEqual(await ddc.personalCode('dynamic', 'admin', String(registration)), current, 'admin and participant share the same current code')
        assert.equal((await ddc.byCode('dynamic', 'admin', current.code)).user, 'alice')
        const typed = current.code.slice(6).toLowerCase().match(/.{4}/g).join('-')
        assert.equal((await material.scan(eid, 'admin', typed)).user, 'alice')
        await assert.rejects(() => material.scan(String(other), 'admin', current.code), e => e.status === 404)
        await assert.rejects(() => material.scan(eid, 'alice', current.code), e => e.status === 403)

        let seq = 0
        const act = (command, data, key = 'dynamic-code-test-' + ++seq) => material.mutate(eid, 'admin', command, data, key)
        const model = await act('createModel', { name: 'Dynamic QR test device' })
        await act('addAssets', { modelId: model.id, prefix: 'QR', quantity: 1 })
        const asset = (await material.snapshot(eid, 'admin')).assets[0]
        await act('reserve', { assetId: asset.id, userId: 'alice', version: asset.version, note: 'Test reservation' })
        const checkout = { assetId: asset.id, version: 1, assetCode: asset.qr, participantCode: current.code, accessoriesChecked: true }
        const entry = { participantCode: current.code, checkpoint: '入口', direction: 'entry', identityChecked: true }
        const beforeExpiry = await act('verifyEntry', entry, 'dynamic-entry-replay')
        now = Date.parse(current.expiresAt) - 1
        assert.equal((await badgeFor(badges, event, 'alice')).code, current.code)
        assert.equal((await material.scan(eid, 'admin', current.code)).user, 'alice')
        now++
        // Expiry is enforced even if nobody has fetched a replacement yet.
        await assert.rejects(() => material.scan(eid, 'admin', current.code), e => e.status === 404 && /过期/.test(e.message))
        await assert.rejects(() => material.scan(eid, 'admin', typed), e => e.status === 404)
        await assert.rejects(() => ddc.byCode('dynamic', 'admin', current.code), e => e.status === 404)
        await assert.rejects(() => act('verifyEntry', entry), e => e.status === 404)
        await assert.rejects(() => act('checkout', checkout), e => e.status === 409 && /过期/.test(e.message))
        assert.equal(await db.collection('material_loans').countDocuments(), 0)
        assert.deepEqual(await act('verifyEntry', entry, 'dynamic-entry-replay'), beforeExpiry, 'completed operations remain safely replayable')

        const refreshed = await Promise.all(Array.from({ length: 20 }, (_, i) => i % 2 ? ddc.personalCode('dynamic', 'admin', String(registration)) : badgeFor(badges, event, 'alice')))
        const next = refreshed[0]
        assert(refreshed.every(b => b.code === next.code && b.expiresAt === next.expiresAt), 'concurrent refreshes converge on one code')
        assert.notEqual(next.code, current.code)
        assert.equal(Date.parse(next.expiresAt) - now, VALIDITY_MS)
        assert.equal(new Date(next.expiresAt).getUTCSeconds(), 0, 'the 2-minute window expires at the full minute')
        assert.equal(await badgeFromCode(badges, event, current.code), null)
        assert.equal((await material.scan(eid, 'admin', next.code)).user, 'alice')
        assert.equal((await ddc.byCode('dynamic', 'admin', next.code)).user, 'alice')
        assert.equal((await act('verifyEntry', { ...entry, participantCode: next.code })).allowed, true)
        assert.equal((await act('checkout', { ...checkout, participantCode: next.code })).status, 'loaned')
        now += VALIDITY_MS
        assert.equal(await badgeFromCode(badges, event, next.code), null, 'the previous code expires at :00 too')
        const fullMinute = await badgeFor(badges, event, 'alice')
        assert.notEqual(fullMinute.code, next.code)
        assert.equal(Date.parse(fullMinute.expiresAt) - now, VALIDITY_MS)
        assert.equal(new Date(fullMinute.expiresAt).getUTCSeconds(), 0, 'the next 2-minute window also ends on a full minute')
        now += 11000
        const reopened = await badgeFor(badges, event, 'alice')
        assert.equal(reopened.code, fullMinute.code)
        assert.equal(reopened.expiresAt, fullMinute.expiresAt, 'reopening within the window does not postpone expiry')
        assert.equal(Date.parse(reopened.expiresAt) - Date.parse(reopened.serverTime), VALIDITY_MS - 11000)
        const unaligned = 'DDC:U:NPQRSTUVWXYZ'
        await badges.insertOne({ event, user: 'unaligned-user', token: unaligned.slice(6), expiresAt: new Date(now + VALIDITY_MS) })
        assert.equal(await badgeFromCode(badges, event, unaligned), null, 'old rolling-expiry codes are rejected immediately')
        const migrated = await badgeFor(badges, event, 'unaligned-user')
        assert.notEqual(migrated.code, unaligned)
        assert.equal(migrated.expiresAt, fullMinute.expiresAt)
        assert.equal((await material.scan(eid, 'admin', asset.qr)).id, asset.id, 'device QR remains valid across refresh cycles')
        assert.equal((await material.scan(eid, 'admin', asset.code)).qr, asset.qr, 'device label remains unchanged')
        assert.equal(await badges.countDocuments({ event, user: 'alice' }), 1)
        const initial = await Promise.all(Array.from({ length: 20 }, () => badgeFor(badges, event, 'new-user')))
        assert(initial.every(b => b.code === initial[0].code), 'concurrent initial issuance converges too')
        assert.equal(await badges.countDocuments({ event, user: 'new-user' }), 1)
        console.log('PASS dynamic personal codes: server-aligned 2-minute windows, mid-window opening/reopening, legacy invalidation, typed codes, check-in/entry/checkout, 20-way refresh and issuance, event/role isolation, idempotent replay, static equipment codes')
    } finally {
        Date.now = realNow
        await db.dropDatabase(); await client.close()
    }
})().catch(e => { console.error(e); process.exitCode = 1 })
