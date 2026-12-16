// 借还台按人归还: the desk finds a person's (and their teammates') loaned devices by name or team
// name, and registers the return without any personal or device code.
const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')
const { badgeFor } = require('../../modules/material/badges')

const URI = process.env.MANUAL_RETURN_TEST_MONGODB_URI
;(async () => {
  if (!URI?.includes('127.0.0.1:27181/ddc_material_test_manual_return')) throw Error('Refuse non-isolated test database')
  const c = await MongoClient.connect(URI, {})
  try {
    const db = c.db(); await db.dropDatabase()
    const e = new ObjectId(), event = String(e)
    await db.collection('events').insertOne({ _id: e, owner: 'admin' })
    await db.collection('registrations').insertMany([
      { event: e, user: 'a', status: 'confirmed', ddcApplication: { name: '示例选手3' } },
      { event: e, user: 'b', status: 'confirmed', ddcApplication: { name: '李同队' } },
      { event: e, user: 'x', status: 'confirmed', ddcApplication: { name: '王别队' } },
    ])
    await db.collection('teams').insertMany([{ event: e, name: '桌面整理臂', owner: 'a', members: ['b'] }, { event: e, name: '别的队', owner: 'x', members: [] }])
    await db.collection('ddc_staff').insertOne({ event: e, user: 'desk', roles: ['hardwareOperator'], version: 1 })
    const svc = create(db, c); await svc.init()
    let seq = 0
    const act = (who, command, data) => svc.mutate(event, who, command, data, 'manual-return-key-' + ++seq)
    const m = await act('admin', 'createModel', { title: '开发工具', variant: 'KIT', displayCapacity: 20 })
    await act('admin', 'addAssets', { modelId: m.id, prefix: 'KIT', quantity: 4 })
    const free = (await svc.list(event, 'admin', 'assets', { state: 'available' })).items
    // Lend one each to a, b (same team) and x (another team).
    for (const [asset, user] of [[free[0], 'a'], [free[1], 'b'], [free[2], 'x']]) {
      await act('admin', 'reserve', { assetId: asset.id, version: asset.version, userId: user, note: '测试' })
      const r = (await svc.list(event, 'admin', 'assets', { state: 'reserved' })).items.find(i => i.id === asset.id)
      const badge = await badgeFor(db.collection('material_badges'), e, user)
      await act('desk', 'checkout', { assetId: r.id, version: r.version, assetCode: r.code, participantCode: badge.code, accessoriesChecked: true })
    }
    const holders = async query => (await svc.list(event, 'desk', 'assets', { state: 'loaned', ...query })).items.map(i => i.holder).sort()
    // A name alone finds only that person; with team=1 it brings in teammates, never another team.
    assert.deepEqual(await holders({ q: '示例选手3' }), ['a'])
    assert.deepEqual(await holders({ q: '示例选手3', team: '1' }), ['a', 'b'])
    assert.deepEqual(await holders({ q: '李同队', team: '1' }), ['a', 'b'])
    // A team name finds every member's devices.
    assert.deepEqual(await holders({ q: '桌面整理' }), ['a', 'b'])
    assert.deepEqual(await holders({ q: '王别队', team: '1' }), ['x'])
    // Manual return: no participant code, no device code.
    const rows = (await svc.list(event, 'desk', 'assets', { state: 'loaned', q: '桌面整理', team: '1' })).items
    for (const r of rows) await act('desk', 'return', { assetId: r.id, version: r.version, condition: 'normal', note: '', accessoriesChecked: true })
    assert.deepEqual(await holders({ q: '桌面整理', team: '1' }), [])
    assert.deepEqual(await holders({}), ['x'])
    const closed = await db.collection('material_loans').find({ event: e, active: false }).toArray()
    assert.equal(closed.length, 2)
    assert.ok(closed.every(l => l.returnedBy === 'desk' && l.condition === 'normal'))
    // A stale version is refused rather than applied twice.
    await assert.rejects(act('desk', 'return', { assetId: rows[0].id, version: rows[0].version, condition: 'normal', note: '', accessoriesChecked: true }), x => x.status === 409)
    console.log('manual return: ok')
  } finally { await c.db().dropDatabase().catch(() => {}); await c.close() }
})().catch(e => { console.error(e); process.exit(1) })
