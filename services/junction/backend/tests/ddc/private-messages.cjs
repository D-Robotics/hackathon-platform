const assert = require('node:assert/strict'), mongoose = require('mongoose'), express = require('express')
const { ObjectId } = mongoose.mongo
;(async () => {
 const uri = process.env.PRIVATE_MESSAGE_TEST_MONGODB_URI
 if (!uri?.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('isolated dev test database only')
 await mongoose.connect(uri, {   })
 const db = mongoose.connection.db, event = new ObjectId(), otherEvent = new ObjectId(), slug = 'private-messages'
 let server, serial = 0
 const key = () => 'private-message-test-' + (++serial)
 try {
  await db.dropDatabase()
  await db.collection('events').insertMany([{ _id: event, slug, owner: 'owner', organisers: ['organiser'], published: true }, { _id: otherEvent, slug: 'other-event', owner: 'foreign', organisers: [] }])
  const users = ['owner','organiser','reviewer','desk','judge','player','another','draft','closed','loginOnly','foreign']
  await db.collection('userprofiles').insertMany(users.map(userId => ({ userId, firstName: userId, ddcDisplayName: userId === 'owner' ? '活动管理员' : userId })))
  await db.collection('registrations').insertMany(['player','another','draft','closed'].map(user => ({ _id: new ObjectId(), event, user, status: user === 'draft' ? 'incomplete' : user === 'closed' ? 'cancelled' : 'pending', ddcVersion: 2, ddcApplication: { name: user, experience: '原始经历' }, createdAt: new Date() })))
  await db.collection('registrations').insertOne({ event: otherEvent, user: 'foreign', status: 'confirmed', ddcApplication: { name: '其他活动选手' } })
  await db.collection('ddc_login_users').insertOne({ event, user: 'loginOnly', firstSeenAt: new Date() })
  await db.collection('ddc_staff').insertMany([{ event, user: 'reviewer', roles: ['applicationReviewer'], version: 1 }, { event, user: 'desk', roles: ['checkin'], version: 1 }])
  await db.collection('ddc_judges').insertOne({ event, user: 'judge', group: 'A' })
  const service = require('../../modules/ddc/service')(db, mongoose.connection.client); await service.init()
  const run = (actor, command, body, operation = key()) => service.run(slug, actor, command, body, operation)
  const original = await db.collection('registrations').find().sort({ _id: 1 }).toArray()
  const operation = key(), body = { user: 'player', body: '  请补充 Demo 链接。\n谢谢。  ', sender: 'foreign', read: true }
  const sent = await run('owner', 'sendPrivateMessage', body, operation)
  assert(sent.id)
  await run('owner', 'sendPrivateMessage', body, operation)
  await assert.rejects(run('owner', 'sendPrivateMessage', { ...body, body: '其他内容' }, operation), e => e.status === 409)
  let row = await db.collection('ddc_notifications').findOne({ _id: new ObjectId(sent.id) })
  assert.equal(row.body, '请补充 Demo 链接。\n谢谢。'); assert.equal(row.type, 'message.direct')
  assert.equal(row.sender, 'owner'); assert.equal(row.senderName, '活动管理员'); assert.equal(row.read, false); assert.equal(row.readAt, undefined)
  assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'player' }), 1)
  assert.equal((await service.notifications(slug, 'player', {})).notifications[0].senderName, '活动管理员')
  await assert.rejects(run('reviewer', 'sendPrivateMessage', { user: 'player', body: '审核人员不能发送通知' }),e=>e.status===403)
  await run('owner', 'sendPrivateMessage', { user: 'player', body: '管理员补充说明' })
  await run('organiser', 'sendPrivateMessage', { user: 'another', body: '组织方消息' })
  for (const user of ['draft','closed','loginOnly']) await run('owner', 'sendPrivateMessage', { user, body: '请查看活动安排' })
  for (const actor of ['desk','judge','player']) {
   await assert.rejects(run(actor, 'sendPrivateMessage', { user: 'another', body: '不应送达' }), e => e.status === 403)
   await assert.rejects(service.privateMessages.history(slug, actor, { user: 'player' }), e => e.status === 403)
  }
  for (const user of ['foreign','missing']) await assert.rejects(run('owner', 'sendPrivateMessage', { user, body: '不应送达' }), e => e.status === 404)
  for (const text of ['', '  ', 123, 'x'.repeat(2001)]) await assert.rejects(run('owner', 'sendPrivateMessage', { user: 'player', body: text }), e => e.status === 400)
  await run('owner', 'sendPrivateMessage', { user: 'another', body: 'x'.repeat(2000) })
  await assert.rejects(service.privateMessages.history('other-event', 'owner', { user: 'foreign' }), e => e.status === 403)
  console.log('PASS reviewer permissions, event-scoped recipients, drafts/login-only users, message validation and idempotent delivery')

  await db.collection('ddc_notifications').insertOne({ event, user: 'player', type: 'application.accepted', title: '系统通知', body: '不属于私信记录', read: false, createdAt: new Date() })
  let history = await service.privateMessages.history(slug, 'reviewer', { user: 'player', page: '1', limit: '1' })
  assert.equal(history.messages.length, 1); assert.equal(history.pagination.total, 2); assert.equal(history.pagination.hasMore, true)
  history = await service.privateMessages.history(slug, 'owner', { user: 'player', page: '2', limit: '1' })
  assert.equal(history.messages[0]._id, sent.id); assert.equal(history.messages[0].read, false)
  assert.equal((await service.notifications(slug, 'another', {})).notifications.some(m => m._id === sent.id), false)
  await assert.rejects(run('another', 'readNotification', { id: sent.id }), e => e.status === 404)
  await assert.rejects(run('owner', 'readNotification', { id: sent.id }), e => e.status === 404)
  await run('player', 'readNotification', { id: sent.id })
  row = await db.collection('ddc_notifications').findOne({ _id: new ObjectId(sent.id) }); assert.equal(row.read, true); assert(row.readAt instanceof Date)
  assert.equal((await service.privateMessages.history(slug, 'owner', { user: 'player' })).messages.find(m => m._id === sent.id).read, true)
  const historicalReadAt = new Date('2030-10-20T08:00:00Z'), oldId = new ObjectId()
  await db.collection('ddc_notifications').insertOne({ _id: oldId, event, user: 'player', type: 'message.direct', title: '组织方私信', body: '历史已读私信', sender: 'owner', senderName: '活动管理员', read: true, readAt: historicalReadAt, createdAt: new Date('2030-10-19T08:00:00Z') })
  await run('player', 'readNotification', { id: String(oldId) })
  assert.deepEqual((await db.collection('ddc_notifications').findOne({ _id: oldId })).readAt, historicalReadAt)
  assert.deepEqual(await db.collection('registrations').find().sort({ _id: 1 }).toArray(), original)
  console.log('PASS private-only pagination, recipient isolation, sender read receipts, first-read timestamp and unchanged registrations')

  const app = express(); app.use(express.json()); app.use((req, res, next) => { req.user = req.get('x-test-user') ? { sub: req.get('x-test-user') } : null; next() })
  app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const call = async (actor, method, path, data) => {
   const r = await fetch(`http://127.0.0.1:${server.address().port}/api/ddc/events/${slug}${path}`, { method, headers: { ...(actor ? { 'x-test-user': actor } : {}), ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Idempotency-Key': key() }) }, ...(data ? { body: JSON.stringify(data) } : {}) }); return { status: r.status, body: await r.json() }
  }
  assert.equal((await call(null, 'GET', '/messages?user=player')).status, 401)
  assert.equal((await call('player', 'POST', '/messages', { user: 'owner', body: '不能回复' })).status, 403)
  assert.equal((await call('reviewer','POST','/messages',{user:'player',body:'审核人员不能发送通知'})).status,403)
  const http = await call('owner', 'POST', '/messages', { user: 'player', body: '真实 HTTP 私信' }); assert.equal(http.status, 200)
  assert.equal((await call('owner', 'GET', '/messages?user=player')).body.messages.some(m => m._id === http.body.id), true)
  assert.equal((await call('another', 'GET', '/messages?user=player')).status, 403)
  assert.equal((await call('player', 'POST', '/notifications/' + http.body.id + '/read', {})).status, 200)
  assert.equal((await call('owner', 'GET', '/messages?user=player')).body.messages.find(m => m._id === http.body.id).read, true)
  await db.collection('ddc_staff').deleteOne({ event, user: 'reviewer' })
  assert.equal((await call('reviewer', 'POST', '/messages', { user: 'player', body: '撤权后不应送达' })).status, 403)
  assert.equal((await call('reviewer', 'GET', '/messages?user=player')).status, 403)
  console.log('PASS authenticated HTTP sending/history/reading, one-way messaging and immediate permission revocation')
 } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
