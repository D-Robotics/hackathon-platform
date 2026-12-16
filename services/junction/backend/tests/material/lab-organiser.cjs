// Hardware lab organiser fixes: desk visit tokens outlive the 30-second personal code, reservation
// and loan times, participant notifications, partial approval, confirmed-only reservations, team
// names for holders, and searching applications and the operations log.
const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/material/service')
const { badgeFor } = require('../../modules/material/badges')

const URI = process.env.LAB_ORGANISER_TEST_MONGODB_URI
;(async () => {
  if (!URI?.includes('127.0.0.1:27181/ddc_material_test_lab_organiser')) throw Error('Refuse non-isolated test database')
  const c = await MongoClient.connect(URI, {  })
  try {
    const db = c.db(); await db.dropDatabase()
    const e = new ObjectId(), event = String(e)
    await db.collection('events').insertOne({ _id: e, owner: 'admin' })
    await db.collection('registrations').insertMany([
      { event: e, user: 'a', status: 'confirmed', ddcApplication: { name: '示例选手3' } },
      { event: e, user: 'b', status: 'checkedIn', ddcApplication: { name: '示例选手4' } },
      { event: e, user: 'late', status: 'accepted', ddcApplication: { name: '未确认' } },
    ])
    await db.collection('teams').insertMany([{ event: e, name: '桌面整理臂', owner: 'a', members: [] }, { event: e, name: 'B Team', owner: 'b', members: [] }])
    await db.collection('ddc_staff').insertMany([{ event: e, user: 'desk', roles: ['hardwareOperator'], version: 1 }, { event: e, user: 'desk2', roles: ['hardwareOperator'], version: 1 }])
    const svc = create(db, c); await svc.init()
    let seq = 0
    const act = (who, command, data) => svc.mutate(event, who, command, data, 'lab-organiser-key-' + ++seq)
    const inbox = (user, type) => db.collection('ddc_notifications').find({ event: e, user, type }).toArray()
    const badges = db.collection('material_badges')

    const x5 = await act('admin', 'createModel', { title: '开发工具', variant: 'KIT', accessories: '电源', displayCapacity: 20 })
    const cam = await act('admin', 'createModel', { title: 'USB摄像头', displayCapacity: 10 })
    await act('admin', 'setRequestLimit', { modelId: x5.id, requestLimit: 5, version: 0 })
    await act('admin', 'setRequestLimit', { modelId: cam.id, requestLimit: 5, version: 0 })
    await act('admin', 'addAssets', { modelId: x5.id, prefix: 'KIT', quantity: 4 })
    await act('admin', 'addAssets', { modelId: cam.id, prefix: 'CAM', quantity: 3 })

    // Multi-round partial approval: approving KIT leaves camera pending (deferred) with NO mandatory reason.
    const app = await act('a', 'apply', { purpose: '机械臂', items: [{ modelId: x5.id, quantity: 3 }, { modelId: cam.id, quantity: 2 }] })
    const rows = (await svc.list(event, 'admin', 'requests', {})).items
    const xRow = rows.find(r => String(r.modelId) === x5.id), cRow = rows.find(r => String(r.modelId) === cam.id)
    await assert.rejects(act('admin', 'approve', { batchId: app.id, items: [{ requestId: String(xRow._id), quantity: 0 }, { requestId: String(cRow._id), quantity: 0 }] }), x => x.status === 400, 'at least one item must be approved')
    await assert.rejects(act('admin', 'approve', { batchId: app.id, items: [{ requestId: String(xRow._id), quantity: 4 }] }), x => x.status === 400, 'more than asked')
    // Round 1: approve KIT (2 of 3), defer camera (quantity: 0), no reason required.
    const round1 = await act('admin', 'approve', { batchId: app.id, items: [{ requestId: String(xRow._id), quantity: 2 }, { requestId: String(cRow._id), quantity: 0 }] })
    assert.equal(round1.deferredCount, 1)
    const afterRound1 = (await svc.list(event, 'a', 'applications', {})).items[0]
    assert.equal(afterRound1.hasPending, true)
    assert.equal(afterRound1.pendingCount, 1)
    assert.match(afterRound1.statusLabel, /另有 1 项待审批/)
    const xi1 = afterRound1.items.find(i => i.modelId === x5.id), ci1 = afterRound1.items.find(i => i.modelId === cam.id)
    assert.deepEqual([xi1.status, xi1.quantity, xi1.requestedQuantity, xi1.reservedQuantity], ['approved', 2, 3, 2])
    assert.equal(ci1.status, 'pending')
    // Batch remains visible in staff pending queue AND active queue.
    assert.ok((await svc.list(event, 'admin', 'applications', { status: 'pending' })).items.some(a => a.id === app.id))
    assert.ok((await svc.list(event, 'admin', 'applications', { status: 'active' })).items.some(a => a.id === app.id))
    const [approved] = await inbox('a', 'material.approved')
    assert.equal(approved.title, '设备申请部分批准，请到物料台领取')
    assert.match(approved.body, /已批准：开发工具 KIT × 2（申请 3 件）/); assert.match(approved.body, /暂留待审：USB摄像头 × 2/)
    // Round 2: reject remaining pending camera (reason optional, here provided) without touching approved KIT.
    await act('admin', 'reject', { batchId: app.id, reason: '摄像头留给其他队' })
    const decided = (await svc.list(event, 'a', 'applications', {})).items[0]
    assert.equal(decided.hasPending, false)
    assert.equal((await svc.list(event, 'admin', 'applications', { status: 'pending' })).items.some(a => a.id === app.id), false)
    const xi = decided.items.find(i => i.modelId === x5.id), ci = decided.items.find(i => i.modelId === cam.id)
    assert.deepEqual([xi.status, xi.quantity, xi.requestedQuantity, xi.reservedQuantity], ['approved', 2, 3, 2])
    assert.deepEqual([ci.status, ci.rejectReason], ['rejected', '摄像头留给其他队'])

    // A full approval and a rejection tell the participant too.
    const full = await act('b', 'apply', { purpose: '视觉', items: [{ modelId: cam.id, quantity: 1 }] })
    await act('admin', 'approve', { batchId: full.id })
    assert.equal((await inbox('b', 'material.approved'))[0].title, '设备申请已批准，请到物料台领取')
    const no = await act('b', 'apply', { purpose: '再借', items: [{ modelId: x5.id, quantity: 1 }] })
    await act('admin', 'reject', { batchId: no.id, reason: '数量不足' })
    assert.match((await inbox('b', 'material.rejected'))[0].body, /原因：数量不足/)

    // Reservation time is shown and the reserve dialog only takes people who can collect.
    let assets = (await svc.list(event, 'admin', 'assets', { state: 'reserved' })).items
    assert.ok(assets.length === 3 && assets.every(a => a.reservedAt && !a.loanedAt))
    const free = (await svc.list(event, 'admin', 'assets', { state: 'available', q: 'KIT' })).items[0]
    await assert.rejects(act('admin', 'reserve', { assetId: free.id, version: free.version, userId: 'late', note: '预留' }), x => x.status === 403)
    const people = (await svc.list(event, 'admin', 'people', {})).items
    assert.deepEqual(people.map(p => [p.id, p.teamName]), [['a', '桌面整理臂'], ['b', 'B Team'], ['late', '']])

    // A desk visit: the scan issues a token that still checks out after the personal code rotated,
    // but only for the staff member who scanned, and not once it has expired.
    await badgeFor(badges, e, 'a')
    const scanned = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'a')).code)
    assert.equal(scanned.user, 'a'); assert.match(scanned.visit, /^DDC:V:/)
    await badges.updateOne({ event: e, user: 'a' }, { $set: { expiresAt: new Date(0) } })
    const [first, second] = (await svc.list(event, 'desk', 'assets', { state: 'reserved', q: '示例选手3' })).items
    await assert.rejects(act('desk2', 'checkout', { assetId: first.id, version: first.version, assetCode: first.code, participantCode: scanned.visit, accessoriesChecked: true }), x => x.status === 409, "another desk cannot use this visit")
    await act('desk', 'checkout', { assetId: first.id, version: first.version, assetCode: first.code, participantCode: scanned.visit, accessoriesChecked: true })
    await svc.mutate(event, 'desk', 'checkoutBatch', { participantCode: scanned.visit, items: [{ assetId: second.id, version: second.version, assetCode: second.code, accessoriesChecked: true }] }, 'lab-organiser-batch-1')
    assert.ok((await svc.list(event, 'admin', 'assets', { state: 'loaned' })).items.every(a => a.loanedAt && !a.reservedAt))
    await db.collection('material_visits').updateMany({}, { $set: { createdAt: new Date(Date.now() - 30 * 60 * 1000) } })
    const back = (await svc.list(event, 'desk', 'assets', { state: 'loaned', q: '示例选手3' })).items[0]
    await assert.rejects(svc.mutate(event, 'desk', 'returnBatch', { participantCode: 'DDC:V:invalid-token', items: [{ assetId: back.id, version: back.version, assetCode: back.code, condition: 'normal', accessoriesChecked: true }] }, 'lab-organiser-batch-invalid'), x => x.status === 409)
    assert.ok(!JSON.stringify(await db.collection('material_operations').find({}).toArray()).includes(scanned.visit.slice(6)), 'the visit token never reaches the log')

    // Returning damaged, and releasing a reservation, tell the holder.
    await act('desk', 'return', { assetId: back.id, version: back.version, assetCode: back.code, condition: 'damaged', note: '屏幕裂了', accessoriesChecked: true })
    assert.match((await inbox('a', 'material.damaged'))[0].body, /屏幕裂了/)
    const held = (await svc.list(event, 'admin', 'assets', { state: 'reserved' })).items.find(a => a.holder === 'b')
    await act('admin', 'release', { assetId: held.id, version: held.version, note: '未领取' })
    assert.equal((await inbox('b', 'material.released'))[0].title, '预留的设备已释放')

    // Searching applications and narrowing them by outcome; searching the log by person or device.
    const search = async (query) => (await svc.list(event, 'admin', 'applications', query)).items.map(x => x.name).sort()
    assert.deepEqual(await search({ q: '示例选手4' }), ['示例选手4', '示例选手4'])
    assert.deepEqual(await search({ q: 'B Team' }), ['示例选手4', '示例选手4'])
    assert.deepEqual(await search({ q: 'USB' }), ['示例选手3', '示例选手4'].sort())
    assert.deepEqual(await search({ status: 'declined' }), ['示例选手4'])
    assert.deepEqual(await search({ status: 'active' }), ['示例选手3'])
    assert.deepEqual(await search({ status: 'done' }), ['示例选手4'])
    await assert.rejects(svc.list(event, 'admin', 'applications', { status: 'odd' }), x => x.status === 400)
    const log = async q => (await svc.list(event, 'admin', 'operations', { q })).items.map(o => o.command)
    assert.ok((await log('示例选手3')).includes('apply'))
    assert.deepEqual((await log(back.code)).sort(), ['checkout', 'return'])
    // Round 1 omitted optional reason, so xi keeps empty rejectReason while Round 2 rejected row keeps its optional reason.
    assert.equal(xi.rejectReason, '')
    assert.equal(ci.rejectReason, '摄像头留给其他队')

    // FIFO ordering: earlier-submitted pending applications appear first for staff review.
    const t1 = new Date('2030-11-18T01:00:00.000Z'), t2 = new Date('2030-11-19T01:00:00.000Z'), t3 = new Date('2030-11-20T01:00:00.000Z')
    await db.collection('registrations').insertOne({ event: e, user: 'c', status: 'confirmed', ddcApplication: { name: '示例选手9' } })
    await db.collection('teams').insertOne({ event: e, name: 'C Team', owner: 'c', members: [] })
    const b2 = await act('b', 'apply', { purpose: '第二次提交', items: [{ modelId: cam.id, quantity: 1 }] })
    const b1 = await act('a', 'apply', { purpose: '最早提交', items: [{ modelId: cam.id, quantity: 1 }] })
    const b3 = await act('c', 'apply', { purpose: '最晚提交', items: [{ modelId: x5.id, quantity: 1 }] })
    await db.collection('material_requests').updateMany({ batch: new ObjectId(b1.id) }, { $set: { createdAt: t1 } })
    await db.collection('material_requests').updateMany({ batch: new ObjectId(b2.id) }, { $set: { createdAt: t2 } })
    await db.collection('material_requests').updateMany({ batch: new ObjectId(b3.id) }, { $set: { createdAt: t3 } })
    const pendingFifo = (await svc.list(event, 'admin', 'applications', { status: 'pending' })).items
    assert.deepEqual(pendingFifo.map(x => x.id), [b1.id, b2.id, b3.id], 'pending review queue must be FIFO (oldest first)')
    const allDefault = (await svc.list(event, 'admin', 'applications', {})).items
    assert.deepEqual(allDefault.slice(0, 3).map(x => x.id), [b1.id, b2.id, b3.id], 'staff all-list puts pending first in FIFO order')
    const pendingNewest = (await svc.list(event, 'admin', 'applications', { status: 'pending', sort: 'newest' })).items
    assert.deepEqual(pendingNewest.map(x => x.id), [b3.id, b2.id, b1.id], 'explicit sort=newest reverses order')
    await assert.rejects(svc.list(event, 'admin', 'applications', { sort: 'invalid' }), x => x.status === 400)

    // Round 2 approval of a deferred item in a multi-item batch (no reason required in either round)
    await db.collection('registrations').insertOne({ event: e, user: 'd', status: 'confirmed', ddcApplication: { name: '示例选手10' } })
    await db.collection('teams').insertOne({ event: e, name: 'D Team', owner: 'd', members: [] })
    const b4 = await act('d', 'apply', { purpose: '分两轮批', items: [{ modelId: x5.id, quantity: 1 }, { modelId: cam.id, quantity: 1 }] })
    const b4Rows = (await svc.list(event, 'admin', 'requests', {})).items.filter(r => String(r.batch) === b4.id)
    const b4x = b4Rows.find(r => String(r.modelId) === x5.id), b4c = b4Rows.find(r => String(r.modelId) === cam.id)
    await act('admin', 'approve', { batchId: b4.id, items: [{ requestId: String(b4x._id), quantity: 1 }, { requestId: String(b4c._id), quantity: 0 }] })
    assert.ok((await svc.list(event, 'admin', 'applications', { status: 'pending' })).items.some(a => a.id === b4.id), 'batch with deferred item stays in pending queue')
    await act('admin', 'approve', { batchId: b4.id, items: [{ requestId: String(b4c._id), quantity: 1 }] })
    assert.equal((await svc.list(event, 'admin', 'applications', { status: 'pending' })).items.some(a => a.id === b4.id), false, 'batch leaves pending queue once deferred item is approved')

    // Swap-on-scan + teammate pickup & return:
    // D Team (owner 'd', member 'tm') has 1 KIT + 1 CAM reserved; E Team ('e') has 1 CAM reserved.
    await db.collection('registrations').insertMany([
      { event: e, user: 'tm', status: 'confirmed', ddcApplication: { name: '队友小陈' } },
      { event: e, user: 'e', status: 'confirmed', ddcApplication: { name: '示例选手2' } },
    ])
    await db.collection('teams').updateOne({ event: e, name: 'D Team' }, { $set: { members: ['tm'] } })
    await db.collection('teams').insertOne({ event: e, name: 'E Team', owner: 'e', members: [] })
    const b5 = await act('e', 'apply', { purpose: '视觉', items: [{ modelId: cam.id, quantity: 1 }] })
    await act('admin', 'approve', { batchId: b5.id })

    // Teammate 'tm' scans personal QR -> sees D Team's 2 reserved models (KIT x1, CAM x1)
    const tmScan = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'tm')).code)
    assert.equal(tmScan.teamName, 'D Team')
    assert.equal(tmScan.reservedModels.length, 2)

    // Case 1: Swap with an 'available' KIT unit (not the one assigned to 'd')
    const freeKIT = (await svc.list(event, 'desk', 'assets', { state: 'available', q: 'KIT' })).items[0]
    const dReservedKIT = (await svc.list(event, 'desk', 'assets', { state: 'reserved', q: 'KIT' })).items.find(a => a.holder === 'd')
    assert.ok(freeKIT && dReservedKIT && freeKIT.id !== dReservedKIT.id)
    // Case 2: Swap with E Team's request-reserved CAM unit!
    const eReservedCam = (await svc.list(event, 'desk', 'assets', { state: 'reserved', q: 'CAM' })).items.find(a => a.holder === 'e')
    const dReservedCam = (await svc.list(event, 'desk', 'assets', { state: 'reserved', q: 'CAM' })).items.find(a => a.holder === 'd')
    assert.ok(eReservedCam && dReservedCam && eReservedCam.id !== dReservedCam.id)

    const swappedBatch = await act('desk', 'checkoutBatch', {
      participantCode: tmScan.visit,
      items: [
        { assetId: freeKIT.id, version: freeKIT.version, assetCode: freeKIT.code, accessoriesChecked: true },
        { assetId: eReservedCam.id, version: eReservedCam.version, assetCode: eReservedCam.code, accessoriesChecked: true },
      ],
    })
    assert.equal(swappedBatch.count, 2)
    // Immediately upon commit (before E Team visits the desk), E Team's request must still show exact 1 reserved / 0 loaned / approved!
    const eReqAfterSwap = (await svc.list(event, 'admin', 'requests', {})).items.find(r => String(r.batch) === b5.id)
    assert.equal(eReqAfterSwap.status, 'approved')
    assert.equal(eReqAfterSwap.reservedQuantity, 1)
    assert.equal(eReqAfterSwap.loanedQuantity, 0)
    assert.equal(eReqAfterSwap.returnedQuantity, 0)
    assert.equal(eReqAfterSwap.releasedQuantity, 0)
    const rawEReq = await db.collection('material_requests').findOne({ batch: new ObjectId(b5.id) })
    assert.deepEqual(rawEReq.assetIds.map(String), [dReservedCam.id])
    // d's old KIT became available; d's old CAM now holds E Team's reservation!
    const x5After = (await svc.list(event, 'desk', 'assets', { q: dReservedKIT.code })).items[0]
    assert.equal(x5After.state, 'available')
    const camForE = (await svc.list(event, 'desk', 'assets', { q: dReservedCam.code })).items[0]
    assert.equal(camForE.state, 'reserved')
    assert.equal(camForE.holder, 'e')

    // Even if D Team returns the borrowed CAM BEFORE E Team checks out, E Team's request stays approved with 1 reserved!
    const loanedCam = (await svc.list(event, 'desk', 'assets', { q: eReservedCam.code })).items[0]
    const eScan = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'e')).code)
    await assert.rejects(
      act('desk', 'return', { assetId: loanedCam.id, version: loanedCam.version, assetCode: loanedCam.code, participantCode: eScan.visit, condition: 'normal', accessoriesChecked: true }),
      err => err.status === 409 && err.apiCode === 'ASSET_HOLDER_MISMATCH'
    )
    const dScan = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'd')).code)
    const singleRet = await act('desk', 'return', { assetId: loanedCam.id, version: loanedCam.version, assetCode: loanedCam.code, participantCode: dScan.visit, condition: 'normal', accessoriesChecked: true })
    assert.equal(singleRet.returnedByParticipant, 'd')
    const eReqAfterDReturn = (await svc.list(event, 'admin', 'requests', {})).items.find(r => String(r.batch) === b5.id)
    assert.equal(eReqAfterDReturn.status, 'approved')
    assert.equal(eReqAfterDReturn.reservedQuantity, 1)
    assert.equal(eReqAfterDReturn.loanedQuantity, 0)
    assert.equal(eReqAfterDReturn.returnedQuantity, 0)

    // E Team can now smoothly check out camForE!
    await act('desk', 'checkoutBatch', {
      participantCode: eScan.visit,
      items: [{ assetId: camForE.id, version: camForE.version, assetCode: camForE.code, accessoriesChecked: true }],
    })
    const eReqAfterECheckout = (await svc.list(event, 'admin', 'requests', {})).items.find(r => String(r.batch) === b5.id)
    assert.equal(eReqAfterECheckout.status, 'loaned')
    assert.equal(eReqAfterECheckout.reservedQuantity, 0)
    assert.equal(eReqAfterECheckout.loanedQuantity, 1)

    const loanedKIT = (await svc.list(event, 'desk', 'assets', { q: freeKIT.code })).items[0]
    await act('desk', 'returnBatch', {
      participantCode: dScan.visit,
      items: [{ assetId: loanedKIT.id, version: loanedKIT.version, assetCode: loanedKIT.code, condition: 'normal', accessoriesChecked: true }],
    })

    // Universal same-model swap-on-scan: manual admin reservation also swaps across same-model units (while blocking outsiders),
    // and returnBatch swaps seamlessly when returning a different physical box of the same model!
    const freeForPin = (await svc.list(event, 'admin', 'assets', { state: 'available', q: 'KIT' })).items[0]
    const otherFreeKIT = (await svc.list(event, 'admin', 'assets', { state: 'available', q: 'KIT' })).items[1]
    await act('admin', 'reserve', { assetId: freeForPin.id, version: freeForPin.version, userId: 'd', note: '特调样机' })
    const pinnedRow = (await svc.list(event, 'desk', 'assets', { q: freeForPin.code })).items[0]
    await assert.rejects(
      act('desk', 'checkout', { assetId: pinnedRow.id, version: pinnedRow.version, assetCode: pinnedRow.code, participantCode: eScan.visit, accessoriesChecked: true }),
      err => err.status === 409 && err.apiCode === 'ASSET_RESERVED_OTHER'
    )
    const tmScan2 = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'tm')).code)
    assert.equal(tmScan2.pinnedAssets.length, 0)
    assert.equal(tmScan2.reservedModels.length, 1)
    assert.equal(tmScan2.reservedModels[0].count, 1)
    const swappedManual = await act('desk', 'checkout', { assetId: otherFreeKIT.id, version: otherFreeKIT.version, assetCode: otherFreeKIT.code, participantCode: tmScan2.visit, accessoriesChecked: true })
    assert.equal(swappedManual.swappedFromAssetId, pinnedRow.id)
    const freedPinRow = (await svc.list(event, 'desk', 'assets', { q: freeForPin.code })).items[0]
    assert.equal(freedPinRow.state, 'available')

    // Swap-on-return: 'tm' has otherFreeKIT loaned in DB, but brings physical unit freedPinRow ('available' in DB) back to the desk!
    const tmScanReturn = await svc.scan(event, 'desk', (await badgeFor(badges, e, 'tm')).code)
    assert.equal(tmScanReturn.loanedModels.length, 1)
    assert.equal(tmScanReturn.loanedModels[0].count, 1)
    const custodyId = new ObjectId()
    const custody = { assetId: String(custodyId), assetCode: 'CUSTODY-KIT', version: 1, condition: 'normal', accessoriesChecked: true }
    await db.collection('material_assets').insertOne({ _id: custodyId, event: e, modelId: new ObjectId(x5.id), code: custody.assetCode, token: String(custodyId), state: 'loaned', holder: 'internal-custody:desk', version: 1 })
    await db.collection('material_loans').insertOne({ event: e, assetId: custodyId, active: true, user: 'internal-custody:desk' })
    const custodyConflict = err => err.status === 409 && err.apiCode === 'ASSET_INTERNAL_CUSTODY'
    await assert.rejects(act('desk', 'checkout', { ...custody, participantCode: tmScanReturn.visit }), custodyConflict)
    await assert.rejects(act('desk', 'returnBatch', { participantCode: tmScanReturn.visit, items: [custody] }), custodyConflict)
    assert.equal((await act('desk', 'return', custody)).status, 'available')
    const retSwap = await act('desk', 'returnBatch', {
      participantCode: tmScanReturn.visit,
      items: [{ assetId: freedPinRow.id, version: freedPinRow.version, assetCode: freedPinRow.code, condition: 'normal', accessoriesChecked: true }],
    })
    assert.equal(retSwap.count, 1)
    assert.equal(retSwap.items[0].swappedFromAssetId, otherFreeKIT.id)
    const afterOther = (await svc.list(event, 'desk', 'assets', { q: otherFreeKIT.code })).items[0]
    const afterFreed = (await svc.list(event, 'desk', 'assets', { q: freeForPin.code })).items[0]
    assert.equal(afterOther.state, 'available')
    assert.equal(afterFreed.state, 'available')

    const partial = await act('d', 'apply', { purpose: '撤销剩余项', items: [{ modelId: cam.id, quantity: 1 }, { modelId: x5.id, quantity: 1 }] })
    const requests = db.collection('material_requests')
    const batch = new ObjectId(partial.id)
    const selectedRow = await requests.findOne({ batch, modelId: new ObjectId(x5.id) })
    await act('admin', 'approve', { batchId: partial.id, items: [{ requestId: String(selectedRow._id), quantity: 1 }] })
    const approvedBeforeCancel = await requests.findOne({ _id: selectedRow._id })
    await act('d', 'cancel', { batchId: partial.id })
    assert.deepEqual(await requests.findOne({ _id: selectedRow._id }), approvedBeforeCancel)
    const cancelled = await requests.findOne({ batch, modelId: new ObjectId(cam.id) })
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(cancelled.active, false)

    const stillLoaned = (await svc.list(event, 'desk', 'assets', { state: 'loaned', q: '示例选手3' })).items[0]
    await svc.mutate(event, 'desk', 'returnBatch', { participantCode: scanned.visit, items: [{ assetId: stillLoaned.id, version: stillLoaned.version, assetCode: stillLoaned.code, condition: 'normal', accessoriesChecked: true }] }, 'lab-organiser-batch-no-expiry')
    console.log('PASS lab organiser: desk visit tokens, reservation/loan times, participant notifications, partial approval, confirmed-only reservations, holder teams, application and log search, swap-on-scan & team pickup')
  } finally { await c.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
