// Hardware lab: batch applications with a purpose, model editing, listing/delisting and device search.
const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')

const URI = process.env.LAB_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27181/ddc_material_test_lab?replicaSet=ddcDev'

;(async () => {
  const c = await MongoClient.connect(URI, {  })
  try {
    const db = c.db(); await db.dropDatabase()
    const e = new ObjectId(), event = String(e)
    await db.collection('events').insertOne({ _id: e, owner: 'admin' })
    await db.collection('registrations').insertMany([
      { event: e, user: 'a', status: 'confirmed', ddcApplication: { name: '示例选手3' } },
      { event: e, user: 'b', status: 'confirmed', ddcApplication: { name: '示例选手4' } },
    ])
    await db.collection('teams').insertMany([{ event: e, name: '桌面整理臂', owner: 'a', members: [] }, { event: e, name: 'B Team', owner: 'b', members: [] }])
    const svc = create(db, c); await svc.init()
    let seq = 0
    const act = (who, command, data) => svc.mutate(event, who, command, data, 'lab-test-key-' + ++seq)
    const status = x => x.status

    // Models: 名称 + 型号 make the displayed name; category is guessed, then editable.
    const x5 = await act('admin', 'createModel', { title: '开发工具', variant: 'KIT', accessories: '电源', displayCapacity: 20, description: '开发板' })
    const cam = await act('admin', 'createModel', { title: 'USB摄像头', displayCapacity: 10 })
    await assert.rejects(act('admin', 'createModel', { title: '开发工具', variant: 'KIT' }), x => x.status === 409)
    const added = await act('admin', 'addAssets', { modelId: x5.id, prefix: 'KIT', quantity: 4 })
    assert.equal(added.count, 4); assert.equal(added.assetIds.length, 4); assert.equal(new Set(added.assetIds).size, 4)
    const created = await db.collection('material_assets').find({ _id: { $in: added.assetIds.map(id => new ObjectId(id)) } }).toArray()
    assert.deepEqual(created.map(a => a.code).sort(), ['KIT-0001', 'KIT-0002', 'KIT-0003', 'KIT-0004'])
    assert(created.every(a => a.token && a.state === 'available'))
    await assert.rejects(act('a', 'addAssets', { modelId: x5.id, prefix: 'NO', quantity: 1 }), x => x.status === 403)
    await assert.rejects(svc.list(event, 'a', 'assets', {}), x => x.status === 403)
    await act('admin', 'addAssets', { modelId: cam.id, prefix: 'CAM', quantity: 3 })
    let models = (await svc.list(event, 'admin', 'models', {})).items
    let m = models.find(r => r.id === x5.id)
    assert.equal(m.name, '开发工具 KIT'); assert.equal(m.title, '开发工具'); assert.equal(m.variant, 'KIT'); assert.equal(m.category, '计算与开发板')
    assert.deepEqual(m.stock, { available: 4 })
    assert.equal((await svc.list(event, 'a', 'models', {})).items[0].stock, undefined, 'participants never see physical stock')

    const edit = { modelId: x5.id, version: 0, title: '开发工具', variant: 'KIT', accessories: '电源、散热片', displayCapacity: 30, description: '开发板', category: '计算与开发板', requestLimit: 2 }
    await assert.rejects(act('a', 'updateModel', edit), x => x.status === 403)
    await assert.rejects(act('admin', 'updateModel', { ...edit, displayCapacity: 0 }), x => x.status === 400)
    await assert.rejects(act('admin', 'updateModel', { ...edit, variant: '', title: 'USB摄像头' }), x => x.status === 409)
    await act('admin', 'updateModel', edit)
    await assert.rejects(act('admin', 'updateModel', edit), x => x.status === 409, 'stale version')
    await assert.rejects(act('admin', 'setCategory', { modelId: x5.id, category: '其他设备', version: 0 }), x => x.status === 409, 'old editors cannot overwrite')
    m = (await svc.list(event, 'admin', 'models', {})).items.find(r => r.id === x5.id)
    assert.equal(m.displayCapacity, 30); assert.equal(m.requestLimit, 2); assert.equal(m.accessories, '电源、散热片'); assert.equal(m.version, 1)

    // Applications: several devices at once, one purpose, decided as a whole.
    const items = [{ modelId: x5.id, quantity: 2 }, { modelId: cam.id, quantity: 1 }]
    await assert.rejects(act('a', 'apply', { purpose: '  ', items }), x => x.status === 400)
    await assert.rejects(act('a', 'apply', { purpose: '调试', items: [] }), x => x.status === 400)
    await assert.rejects(act('a', 'apply', { purpose: '调试', items: [items[0], items[0]] }), x => x.status === 400)
    await assert.rejects(act('a', 'apply', { purpose: '调试', items: [{ modelId: cam.id, quantity: 2 }] }), x => x.status === 400, 'over quota needs a reason')
    await assert.rejects(act('a', 'apply', { purpose: '调试', items: [{ modelId: x5.id, quantity: 5, excessReason: '多套' }] }), x => x.status === 409, 'not enough stock')
    await assert.rejects(act('admin', 'apply', { purpose: '调试', items }), x => x.status === 403)
    const batch = await act('a', 'apply', { purpose: '机械臂视觉抓取调试', items })
    assert.equal(batch.count, 2)
    await assert.rejects(act('a', 'apply', { purpose: '再来', items: [{ modelId: cam.id, quantity: 1 }] }), x => x.status === 400, 'repeat over quota still requires excessReason')

    let apps = (await svc.list(event, 'admin', 'applications', { status: 'pending' })).items
    assert.equal(apps.length, 1)
    assert.equal(apps[0].id, batch.id); assert.equal(apps[0].purpose, '机械臂视觉抓取调试'); assert.equal(apps[0].name, '示例选手3'); assert.equal(apps[0].teamName, '桌面整理臂')
    assert.deepEqual(apps[0].items.map(r => [r.modelId, r.quantity]), [[x5.id, 2], [cam.id, 1]])
    assert.equal((await svc.list(event, 'b', 'applications', {})).items.length, 0, 'participants see only their own')

    // A single legacy request is a batch of one and is decided by its own id.
    const legacy = await act('b', 'request', { modelId: cam.id, quantity: 1 })
    apps = (await svc.list(event, 'admin', 'applications', {})).items
    assert.equal(apps.length, 2); assert.equal(apps.find(a => a.id === legacy.id).purpose, '')
    await act('admin', 'reject', { batchId: legacy.id })
    await assert.rejects(act('admin', 'approve', { batchId: legacy.id }), x => x.status === 409)

    await assert.rejects(act('b', 'cancel', { batchId: batch.id }), x => x.status === 404, 'cannot cancel someone else\'s')
    const ok = await act('admin', 'approve', { batchId: batch.id })
    assert.equal(ok.assetIds.length, 3)
    assert.deepEqual((await db.collection('material_requests').find({ batch: new ObjectId(batch.id) }).toArray()).map(status), ['approved', 'approved'])
    assert.equal((await svc.list(event, 'a', 'applications', {})).items[0].status, 'approved')

    // Device search: by code, model, holder name; retired devices hidden by inUse.
    const search = async query => (await svc.list(event, 'admin', 'assets', query)).items.map(a => a.code)
    assert.deepEqual(await search({ q: 'kit-000' }), ['KIT-0001', 'KIT-0002', 'KIT-0003', 'KIT-0004'])
    assert.deepEqual(await search({ q: 'usb' }), ['CAM-0001', 'CAM-0002', 'CAM-0003'])
    assert.deepEqual(await search({ q: '示例选手3' }), ['CAM-0001', 'KIT-0001', 'KIT-0002'])
    assert.deepEqual(await search({ state: 'reserved', q: 'KIT' }), ['KIT-0001', 'KIT-0002'])
    assert.deepEqual(await search({ state: 'lending' }), (await search({})).filter(code => ['CAM-0001', 'KIT-0001', 'KIT-0002'].includes(code)), 'lending: reserved and loaned only')
    assert.deepEqual(await search({ q: '(' }), [], 'regex characters are literal')
    await assert.rejects(svc.list(event, 'admin', 'assets', { state: 'gone' }), x => x.status === 400)
    await assert.rejects(svc.list(event, 'a', 'assets', {}), x => x.status === 403)

    // Delisting retires idle devices; listing again restores exactly those.
    const b2 = await act('b', 'apply', { purpose: '测试', items: [{ modelId: x5.id, quantity: 1 }] })
    await assert.rejects(act('admin', 'setArchived', { modelId: x5.id, archived: true }), x => x.status === 409, 'pending requests block delisting')
    await act('admin', 'reject', { batchId: b2.id })
    await act('admin', 'setArchived', { modelId: x5.id, archived: true })
    assert.deepEqual(await search({ state: 'inUse', q: 'KIT' }), ['KIT-0001', 'KIT-0002'])
    assert.equal((await svc.list(event, 'a', 'models', {})).items.find(r => r.id === x5.id).archived, true)
    await assert.rejects(act('b', 'apply', { purpose: '测试', items: [{ modelId: x5.id, quantity: 1 }] }), x => x.status === 404)
    await assert.rejects(act('admin', 'setArchived', { modelId: x5.id, archived: true }), x => x.status === 409)
    await act('admin', 'setArchived', { modelId: x5.id, archived: false })
    assert.deepEqual(await search({ state: 'available', q: 'KIT' }), ['KIT-0003', 'KIT-0004'])
    assert.equal(await db.collection('material_assets').countDocuments({ retireOnReturn: true }), 0)
    const extraCam = await act('a', 'apply', { purpose: '现场增补第二台', items: [{ modelId: x5.id, quantity: 1, excessReason: '双机联调' }] })
    assert.equal(extraCam.count, 1)
    console.log('PASS hardware lab batches, purpose, model edit, delist/relist and device search')
  } finally { await c.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
