const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')

;(async () => {
    const uri = process.env.MATERIAL_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_material_test_')) throw Error('Refuse non-test database')
    const client = await MongoClient.connect(uri, {   })
    const db = client.db(), realNow = Date.now
    try {
        await db.dropDatabase()
        const svc = create(db, client)
        await svc.init()
        const event = new ObjectId(), eid = String(event)
        await db.collection('events').insertOne({ _id: event, slug: 'batch', owner: 'admin', organisers: [] })
        await db.collection('registrations').insertMany(['alice', 'bob'].map(user => ({ event, user, status: 'confirmed' })))
        await db.collection('teams').insertMany([{ event, owner: 'alice', members: [], name: 'Alice Team' }, { event, owner: 'bob', members: [], name: 'Bob Team' }])
        await db.collection('ddc_staff').insertMany([
            { event, user: 'desk', roles: ['hardwareOperator'], version: 1 },
            { event, user: 'gate', roles: ['checkin'], version: 1 },
        ])
        // Frozen just inside a personal-code window so every scan stays deterministic.
        let now = Math.floor(realNow() / 60000) * 60000 + 2000
        Date.now = () => now
        const act = (who, command, data, key) => svc.mutate(eid, who, command, data, 'v13-batch-' + key)
        const badgeOf = async user => (await svc.snapshot(eid, user, {})).badge
        const fresh = async () => (await svc.snapshot(eid, 'admin')).assets
        const take = (asset, extra = {}) => ({ assetId: asset.id, version: asset.version, assetCode: asset.qr, accessoriesChecked: true, ...extra })
        const back = (asset, condition = 'normal', extra = {}) => ({ assetId: asset.id, version: asset.version, assetCode: asset.code, accessoriesChecked: true, condition, ...extra })
        const loanCount = async filter => db.collection('material_loans').countDocuments(filter)

        const model = await act('admin', 'createModel', { name: 'Batch 开发工具 kit', requestLimit: 5 }, 'model')
        await act('admin', 'addAssets', { modelId: model.id, prefix: 'BAT', quantity: 8 }, 'assets')
        const assets = await fresh()
        for (let i = 0; i < 4; i++) await act('admin', 'reserve', { assetId: assets[i].id, userId: 'alice', version: assets[i].version, note: 'batch setup' }, 'reserve-a' + i)
        await act('admin', 'reserve', { assetId: assets[4].id, userId: 'bob', version: assets[4].version, note: 'PRIVATE-ALLOC-NOTE' }, 'reserve-b')
        const req = await act('alice', 'request', { modelId: model.id, quantity: 1 }, 'req')
        await act('admin', 'approve', { requestId: req.id }, 'approve')

        // Denied roles: participants and check-in-only staff never touch the lending desk.
        const alice1 = await badgeOf('alice')
        await assert.rejects(() => act('alice', 'checkoutBatch', { participantCode: alice1.code, items: [take(assets[0])] }, 'deny-p'), e => e.status === 403)
        await assert.rejects(() => act('gate', 'checkoutBatch', { participantCode: alice1.code, items: [take(assets[0])] }, 'deny-c'), e => e.status === 403)
        await assert.rejects(() => act('gate', 'returnBatch', { participantCode: alice1.code, items: [back(assets[0])] }, 'deny-cr'), e => e.status === 403)

        // Shape validation: 1–20 unique devices.
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code, items: [] }, 'empty'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code }, 'noitems'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code, items: Array.from({ length: 21 }, () => ({ assetId: String(new ObjectId()), version: 1, assetCode: 'x', accessoriesChecked: true })) }, 'many'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code, items: [take(assets[0]), take(assets[0])] }, 'dupe'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code, items: [{ assetId: 'nope', version: 1, assetCode: 'x', accessoriesChecked: true }] }, 'badid'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'checkoutBatch', { items: [take(assets[0])] }, 'nocode'), e => e.status === 400)

        // Expired personal code: rejected before anything is touched.
        now = Date.parse(alice1.expiresAt) + 1000
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice1.code, items: [take(assets[0])] }, 'expired'), e => e.status === 409 && /过期/.test(e.message))
        assert.equal(await loanCount({}), 0)
        now += 1000 // inside the next window
        const alice = await badgeOf('alice'), bob = await badgeOf('bob')

        // No teammate impersonation: one foreign device rolls the whole batch back.
        let cur = await fresh()
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [take(cur[0]), take(cur[1]), take(cur[2]), take(cur[3]), take(cur[5]), take(cur[4])] }, 'foreign'), e => e.status === 409 && /不匹配/.test(e.message))
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: bob.code, items: [take(cur[4]), take(cur[0])] }, 'foreign-b'), e => e.status === 409 && /不匹配/.test(e.message))
        assert.equal(await loanCount({}), 0)
        assert.equal((await act('desk', 'checkoutBatch', { participantCode: bob.code, items: [take(cur[4])] }, 'bob-ok')).count, 1)

        // Per-item checks roll everything back: stale version, wrong scan, unverified, not loaned.
        cur = await fresh()
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [take(cur[0]), { ...take(cur[1]), version: 99 }] }, 'stale'), e => e.status === 409 && e.apiCode === 'VERSION_CONFLICT')
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [take(cur[0]), { ...take(cur[1]), assetCode: 'BAT-9999' }] }, 'wrongscan'), e => e.status === 409 && /扫描的设备不匹配/.test(e.message))
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [{ ...take(cur[0]), accessoriesChecked: false }] }, 'unverified'), e => e.status === 400)
        await assert.rejects(() => act('desk', 'returnBatch', { participantCode: alice.code, items: [back(cur[7])] }, 'notloaned'), e => e.status === 409 && /未借出/.test(e.message))
        assert.equal(await loanCount({ active: true }), 1)

        // Injected failure: assets, loans and the audit row all roll back together.
        const broken = create(db, client, { afterWrite: () => { throw Error('injected failure') } })
        await broken.init()
        await assert.rejects(() => broken.mutate(eid, 'desk', 'checkoutBatch', { participantCode: alice.code, items: [take(cur[0]), take(cur[1]), take(cur[2])] }, 'v13-batch-injected'), /injected failure/)
        assert.equal(await loanCount({ active: true }), 1)
        assert.equal(await db.collection('material_operations').countDocuments({ key: 'v13-batch-injected' }), 0)
        assert.equal((await fresh()).filter(a => a.state === 'reserved').length, 5) // four setup reserves + the approved request

        // Happy path: one transaction, three loans, request outcome tracked.
        cur = await fresh()
        const payload = { participantCode: alice.code, items: [take(cur[0]), take(cur[1]), take(cur[5])] }
        const batch = await act('desk', 'checkoutBatch', payload, 'checkout-1')
        assert.equal(batch.count, 3)
        assert(batch.items.every(i => i.status === 'loaned' && i.loanId))
        assert.equal(new Set(batch.items.map(i => i.loanId)).size, 3)
        const loans = await db.collection('material_loans').find({ active: true, user: 'alice' }).toArray()
        assert.equal(loans.length, 3)
        assert(loans.every(l => l.teamName === 'Alice Team' && l.issuedBy === 'desk'))
        assert.equal((await db.collection('material_requests').findOne({ _id: new ObjectId(req.id) })).status, 'loaned')
        assert.deepEqual(await act('desk', 'checkoutBatch', payload, 'checkout-1'), batch, 'replay returns the stored result')
        assert.equal(await loanCount({}), 4)
        await assert.rejects(() => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [take(cur[2])] }, 'checkout-1'), e => e.status === 409 && e.apiCode === 'IDEMPOTENCY_CONFLICT')

        // Same-device race: exactly one of ten parallel batches wins.
        cur = await fresh()
        const target = take(cur[2])
        const races = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => act('desk', 'checkoutBatch', { participantCode: alice.code, items: [target] }, 'race-' + i)))
        assert.equal(races.filter(r => r.status === 'fulfilled').length, 1)
        assert.equal(await loanCount({ active: true, user: 'alice' }), 4)

        // Singles keep working unchanged alongside the batch: reserve + single checkout.
        cur = await fresh()
        await act('admin', 'reserve', { assetId: cur[6].id, userId: 'alice', version: cur[6].version, note: 'single path' }, 'reserve-single')
        cur = await fresh()
        assert.equal((await act('admin', 'checkout', { assetId: cur[6].id, version: cur[6].version, assetCode: cur[6].qr, participantCode: alice.code, accessoriesChecked: true }, 'single')).status, 'loaned')
        assert.equal((await db.collection('material_requests').findOne({ _id: new ObjectId(req.id) })).status, 'loaned')

        // Mixed returns: normal, damaged with note, and the request's device.
        cur = await fresh()
        const returned = await act('desk', 'returnBatch', { participantCode: alice.code, items: [back(cur[0]), back(cur[1], 'damaged', { note: '碎屏' }), back(cur[5])] }, 'return-1')
        assert.deepEqual(returned.items.map(i => i.status), ['available', 'maintenance', 'available'])
        assert.equal(returned.count, 3)
        const closed = await db.collection('material_loans').find({ user: 'alice', active: false }).toArray()
        assert.equal(closed.length, 3)
        assert(closed.every(l => l.returnedBy === 'desk' && l.returnedAt))
        assert.equal(closed.find(l => l.condition === 'damaged').note, '碎屏')
        assert.equal((await db.collection('material_requests').findOne({ _id: new ObjectId(req.id) })).status, 'returned')
        // Every batch return item must carry a valid device scan; singles stay optional.
        cur = await fresh()
        const noScan = back(cur[2]); delete noScan.assetCode
        await assert.rejects(() => act('desk', 'returnBatch', { participantCode: alice.code, items: [noScan] }, 'return-noscan'), e => e.status === 409 && /不匹配/.test(e.message))
        await assert.rejects(() => act('desk', 'returnBatch', { participantCode: alice.code, items: [{ ...back(cur[2]), assetCode: 'BAT-0000' }] }, 'return-badscan'), e => e.status === 409 && /不匹配/.test(e.message))
        assert.equal(await loanCount({ active: true, user: 'alice' }), 2, 'missing/wrong scans return nothing')
        // Alice's code cannot return bob's loaned device; a mixed return yields nothing.
        cur = await fresh()
        await assert.rejects(() => act('desk', 'returnBatch', { participantCode: alice.code, items: [back(cur[2]), back(cur[6]), back(cur[4])] }, 'return-mix'), e => e.status === 409 && /不匹配/.test(e.message))
        assert.equal(await loanCount({ active: true, user: 'bob' }), 1)
        assert.equal((await act('desk', 'returnBatch', { participantCode: bob.code, items: [back(cur[4])] }, 'return-bob')).items[0].status, 'available')

        // Retirement on return still applies to a normal batch return.
        await db.collection('material_models').updateOne({ _id: new ObjectId(model.id) }, { $set: { archived: true } })
        cur = await fresh()
        assert.equal((await act('desk', 'returnBatch', { participantCode: alice.code, items: [back(cur[6])] }, 'return-retire')).items[0].status, 'retired')

        // Audit copies carry no scan tokens, at any depth.
        const audits = await db.collection('material_operations').find({ command: { $in: ['checkoutBatch', 'returnBatch'] } }).toArray()
        assert(audits.length >= 6)
        for (const doc of audits) {
            assert(!('participantCode' in doc.data))
            for (const item of doc.data.items || []) assert(!('assetCode' in item) && !('participantCode' in item))
        }
        const auditText = JSON.stringify(audits.map(d => d.data))
        assert(!auditText.includes('BAT-') && !auditText.includes('DDC:A:'))
        assert(!auditText.includes(alice.code) && !auditText.includes(bob.code) && !auditText.includes(alice1.code))
        assert.equal(audits.find(d => d.key === 'v13-batch-checkout-1').result.count, 3)

        // Item 7: participant views keep quota aggregates and never show admin reservations.
        const view = await svc.snapshot(eid, 'alice')
        assert(!('assets' in view) && !('operations' in view))
        const viewText = JSON.stringify(view)
        assert(!viewText.includes('PRIVATE-ALLOC-NOTE'))
        assert(!viewText.includes('bob') && !viewText.includes('desk') && !viewText.includes('admin'))
        assert(!viewText.includes('holder') && !viewText.includes('"state"'))
        assert(!view.loans.some(l => 'issuedBy' in l || 'note' in l || 'requestId' in l))
        const m = view.models.find(x => x.id === model.id)
        assert.equal(m.quotaUsed, 2) // the race-won loan plus the untouched reservation
        assert.equal(m.requestLimit, 5)
        assert.equal(m.quotaRemaining, 3)
        assert.equal(m.quotaScope, 'team')
        assert(!('stock' in m))
        const state = await svc.snapshot(eid, 'alice', {})
        assert.equal(state.role, 'participant')
        assert.equal(state.team.name, 'Alice Team')
        assert(state.badge.code)
        console.log('PASS v13 batch: atomic checkout/return batches, denied roles, one shared QR, wrong-holder rollback, expired codes, version/scan conflicts, mixed returns, retirement, request outcomes, replay, audit redaction, participant privacy')
    } finally {
        Date.now = realNow
        await db.dropDatabase(); await client.close()
    }
})().catch(e => { console.error(e); process.exitCode = 1 })
