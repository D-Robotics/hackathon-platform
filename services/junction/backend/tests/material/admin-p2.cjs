const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')
const { overdueReservation, OVERDUE_HOURS } = require('../../modules/material/asset-filter')
;(async () => {
  const uri = process.env.ADMIN_P2_TEST_MONGODB_URI
  if (!uri?.includes('127.0.0.1:27181/ddc_material_test_admin_p2')) throw Error('Refuse non-isolated test database')
  const client = await MongoClient.connect(uri, {  }), db = client.db()
  try {
    await db.dropDatabase()
    const event = new ObjectId(), eid = String(event), modelId = new ObjectId(), service = create(db, client)
    await service.init()
    await db.collection('events').insertOne({ _id: event, owner: 'admin' })
    await db.collection('material_models').insertOne({ _id: modelId, event, name: '测试板' })
    // `day` is the overdue window (6 hours); fixtures sit just past it or exactly on it.
    const now = Date.now(), day = OVERDUE_HOURS * 3600 * 1000
    const rows = Array.from({ length: 55 }, (_, i) => ({ event, modelId, code: `BOARD-${String(i).padStart(3, '0')}`, state: 'reserved', reservedAt: new Date(now - day - 3600000), updatedAt: new Date(now) }))
    rows.push({ event, modelId, code: 'LEGACY', state: 'reserved', updatedAt: new Date(now - day - 1) }, { event, modelId, code: 'NULL-TIME', state: 'reserved', reservedAt: null, updatedAt: new Date(now - day - 1) })
    rows.push({ event, modelId, code: 'RECENT', state: 'reserved', reservedAt: new Date(now), updatedAt: new Date(now - day * 3) }, { event, modelId, code: 'LOANED', state: 'loaned', reservedAt: new Date(now - day * 3) })
    await db.collection('material_assets').insertMany(rows.map(r => ({ ...r, token: crypto.randomUUID() })))
    const first = await service.list(eid, 'admin', 'assets', { state: 'overdue', page: 1, limit: 50 })
    const second = await service.list(eid, 'admin', 'assets', { state: 'overdue', page: 2, limit: 50 })
    assert.equal(first.items.length, 50); assert.equal(first.pagination.total, 57); assert.equal(first.pagination.hasMore, true)
    assert.equal(second.items.length, 7); assert.equal(second.pagination.total, 57); assert.equal(second.pagination.hasMore, false)
    assert.equal(new Set([...first.items, ...second.items].map(a => a.id)).size, 57)
    const searched = await service.list(eid, 'admin', 'assets', { state: 'overdue', q: 'BOARD-05', limit: 1 })
    assert.equal(searched.pagination.total, 5)
    assert.equal((await service.list(eid, 'admin', 'assets', { state: 'overdue', q: 'RECENT' })).pagination.total, 0)
    assert.equal(await db.collection('material_assets').countDocuments({ event, ...overdueReservation(now) }), 57)
    await db.collection('material_assets').insertOne({ event, modelId, code: 'BOUNDARY', token: crypto.randomUUID(), state: 'reserved', reservedAt: new Date(now - day) })
    assert.equal(await db.collection('material_assets').countDocuments({ event, ...overdueReservation(now) }), 57, 'exactly the overdue window is not overdue')
    assert.equal(OVERDUE_HOURS, 6)

    // The log names people and devices: profile names for organisers, codes for devices, also for rows written before.
    await db.collection('userprofiles').insertOne({ userId: 'admin', firstName: '管理员', lastName: '测' })
    const legacyAsset = await db.collection('material_assets').findOne({ event, code: 'LEGACY' })
    await db.collection('material_operations').insertMany([{ event, actor: 'admin', key: 'legacy-release', command: 'release', data: { assetId: String(legacyAsset._id) }, createdAt: new Date(now + 1000) } ])
    const named = (await service.list(eid, 'admin', 'operations', { limit: 100 })).items
    const release = named.find(o => o.command === 'release')
    assert.equal(release.actorName, '测 管理员'); assert.deepEqual(release.refs.assets, { [String(legacyAsset._id)]: 'LEGACY' })
    console.log('PASS P2: overdue boundary, legacy dates, search, pagination/count consistency')
  } finally { await db.dropDatabase(); await client.close() }
})().catch(e => { console.error(e); process.exit(1) })
