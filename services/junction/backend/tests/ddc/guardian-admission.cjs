const assert = require('assert/strict'), mongoose = require('mongoose')
;(async () => {
 const uri = process.env.DDC_GUARDIAN_ADMISSION_TEST_URI
 if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_guardian_admission_[a-z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Isolated dev test DB only')
 await mongoose.connect(uri)
 const db = mongoose.connection.db
 try {
  const s = require('../../modules/ddc/service')(db, mongoose.connection.client); await s.init()
  const event = new mongoose.mongo.ObjectId(), slug = 'guardian-admission'
  await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', published: true })
  const ages = { adult: '18—30 岁', pending: '18 岁以下', verified: '18 岁以下', declined: '18 岁以下', missing: '18 岁以下', unknown: '', changed: '18 岁以下', legacy: '14—17 岁', admitted: '18 岁以下' }
  await db.collection('userprofiles').insertMany(['admin', ...Object.keys(ages)].map(userId => ({ userId, firstName: userId, registrations: [] })))
  const registrations = Object.entries(ages).map(([user, ageGroup]) => ({ ...require('../../modules/ddc/registration-defaults')(), _id: new mongoose.mongo.ObjectId(), event, user, status: user === 'admitted' ? 'accepted' : 'pending', ddcVersion: 1, ddcApplication: { name: user, ageGroup, ...(user === 'legacy' ? {} : { guardianPhone: user === 'changed' ? '13800000002' : '13800000001' }) }, ddcHistory: [] }))
  await db.collection('registrations').insertMany(registrations)
  await db.collection('ddc_guardian_confirmations').insertMany(['pending', 'verified', 'declined', 'changed', 'legacy', 'admitted'].map(user => ({ event, user, ageGroup: ages[user], phone: '13800000001', status: ['verified', 'changed', 'legacy'].includes(user) ? 'confirmed' : user === 'declined' ? 'declined' : 'pending', version: 1 })))
  let n = 0
  const r = user => registrations.find(r => r.user === user)
  const admit = user => s.run(slug, 'admin', 'review', { id: String(r(user)._id), version: 1, decision: 'accepted' }, 'guardian-admit-qa-' + (++n))
  for (const user of ['pending', 'declined', 'missing', 'changed']) await assert.rejects(admit(user), e => e.apiCode === 'GUARDIAN_CONFIRMATION_REQUIRED')
  await assert.rejects(admit('unknown'), e => e.apiCode === 'AGE_GROUP_REQUIRED')
  await assert.rejects(s.run(slug, 'admin', 'reviewBatch', { items: ['adult', 'pending'].map(u => ({ id: String(r(u)._id), version: 1 })), decision: 'accepted' }, 'guardian-batch-block-qa'), e => e.apiCode === 'GUARDIAN_CONFIRMATION_REQUIRED')
  assert.equal((await db.collection('registrations').findOne({ event, user: 'adult' })).status, 'pending')
  assert.equal(await db.collection('ddc_notifications').countDocuments({ event }), 0)
  for (const user of ['adult', 'verified', 'legacy']) await admit(user)
  await assert.rejects(s.run(slug, 'admitted', 'confirm', { version: 1 }, 'guardian-old-confirm-qa'), e => e.apiCode === 'GUARDIAN_CONFIRMATION_REQUIRED')
  const pending = await s.guardian.own(slug, 'pending')
  await s.guardian.decide(slug, 'admin', pending.id, { version: pending.version, status: 'confirmed', guardianIdentityConfirmed: true, participationConfirmed: true, informationConfirmed: true })
  await admit('pending')
  const detail = await s.detail(slug, 'admin', String(r('missing')._id))
  assert.equal(detail.guardianAdmission.blocked, true)
  const list = await s.list(slug, 'admin', { status: 'pending' })
  assert.equal(list.applications.find(r => r.user === 'missing').guardianAdmission.blocked, true)
  assert.equal((await s.mine(slug, 'admitted')).guardianAdmission.blocked, true)
  console.log('PASS guardian-first single/batch admission, atomic rollback, adult/legacy cases, missing age, changed contact, legacy confirmation and UI readiness')
 } finally { await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exit(1) })
