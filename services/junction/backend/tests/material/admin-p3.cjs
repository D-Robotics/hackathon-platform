const assert = require('assert/strict'), crypto = require('crypto')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')

// Marking an idle device without a loan, listing one model's devices for labels, and the log by kind.
;(async () => {
  const uri = process.env.ADMIN_P3_TEST_MONGODB_URI
  if (!uri?.includes('127.0.0.1:27181/ddc_material_test_admin_p3')) throw Error('Refuse non-isolated test database')
  const client = await MongoClient.connect(uri, {  }), db = client.db()
  try {
    await db.dropDatabase()
    const event = new ObjectId(), eid = String(event), service = create(db, client)
    await service.init()
    await db.collection('events').insertOne({ _id: event, owner: 'admin' })
    let seq = 0
    const act = (cmd, data, user = 'admin') => service.mutate(eid, user, cmd, data, `admin-p3-material-${++seq}`)
    const status = code => e => e.status === code
    const board = await act('createModel', { title: '测试板', displayCapacity: 5, category: '视觉与相机', requestLimit: 3 })
    const model = await db.collection('material_models').findOne({ _id: new ObjectId(board.id) })
    assert.equal(model.category, '视觉与相机'); assert.equal(model.requestLimit, 3)
    const other = await act('createModel', { title: '另一型号', displayCapacity: 5 })
    await act('addAssets', { modelId: board.id, prefix: 'TB', quantity: 3 })
    await act('addAssets', { modelId: other.id, prefix: 'OT', quantity: 2 })
    const devices = (await service.list(eid, 'admin', 'assets', { modelId: board.id, limit: 50 })).items
    assert.deepEqual(devices.map(a => a.code).sort(), ['TB-0001', 'TB-0002', 'TB-0003'])
    assert.ok(devices.every(a => a.qr), 'labels need the QR text')
    await assert.rejects(service.list(eid, 'admin', 'assets', { modelId: 'nope' }), status(400))

    const [a1, a2] = devices.sort((x, y) => x.code.localeCompare(y.code))
    await assert.rejects(act('markAsset', { assetId: a1.id, version: a1.version, state: 'available', note: 'x' }), status(400))
    await assert.rejects(act('markAsset', { assetId: a1.id, version: a1.version, state: 'lost' }), status(400), 'a note is required')
    assert.deepEqual(await act('markAsset', { assetId: a1.id, version: a1.version, state: 'lost', note: '盘点未找到' }), { assetId: a1.id, status: 'lost' })
    await assert.rejects(act('markAsset', { assetId: a1.id, version: a1.version + 1, state: 'maintenance', note: 'x' }), status(409), 'only an idle device')
    await act('restore', { assetId: a1.id, version: a1.version + 1, note: '找到了' })
    await act('markAsset', { assetId: a2.id, version: a2.version, state: 'retired', note: '损耗' })
    const retired = await db.collection('material_assets').findOne({ _id: new ObjectId(a2.id) })
    assert.equal(retired.state, 'retired'); assert.ok(retired.retiredAt)
    assert.equal((await service.list(eid, 'admin', 'assets', { modelId: board.id, state: 'inUse' })).pagination.total, 2, 'labels leave retired devices out')

    const kinds = async kind => (await service.list(eid, 'admin', 'operations', { kind, limit: 100 })).items.map(o => o.command)
    assert.deepEqual([...new Set(await kinds('stock'))].sort(), ['addAssets', 'createModel'])
    assert.deepEqual([...new Set(await kinds('lending'))].sort(), ['markAsset', 'restore'])
    await assert.rejects(service.list(eid, 'admin', 'operations', { kind: 'other' }), status(400))
    console.log('PASS material admin P3: create with category and quota, devices by model for labels, mark idle devices, log by kind')
  } finally { await db.dropDatabase(); await client.close() }
})().catch(e => { console.error(e); process.exit(1) })
