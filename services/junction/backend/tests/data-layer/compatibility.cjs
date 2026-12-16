const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createRequire } = require('node:module')
const mongoose = require('mongoose')
const uri = process.env.DATA_LAYER_TEST_MONGODB_URI
if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_data_layer_[a-z0-9_]+\?replicaSet=ddcDev$/.test(uri || '')) throw new Error('Disposable dev test database required')
;(async () => {
  let dir
  try {
    assert.equal(mongoose.version.split('.')[0], '9', 'maintained Mongoose major is installed')
    assert.equal(require('mongodb/package.json').version.split('.')[0], '7', 'current MongoDB driver is installed')
    const sharedRequire = createRequire(require.resolve('@hackjunction/shared/package.json'))
    assert.equal(sharedRequire('mongoose'), mongoose, 'shared schemas use the backend Mongoose instance')
    global.gConfig = { MONGODB_URI:uri, LOG_LEVEL:'error' }
    await require('../../misc/db').connect()
    const db = mongoose.connection.db, { ObjectId, Binary } = mongoose.mongo
    await db.dropDatabase()
    const event = new ObjectId()
    const Event = require('../../modules/event/model')
    for(const field of ['tracksEnabled','challengesEnabled','hackerpacksEnabled']) {
      assert.equal(Event.schema.path(field).instance,'Boolean')
      assert.equal(Event.hydrate({_id:event,slug:'existing-event',[field]:true})[field],true)
    }
    console.log('PASS legacy event schema compiles and preserves stored feature flags')
    const Team = require('../../modules/team/model')
    const first = await Team.create({ event, owner:'wave2-first', name:'Data layer compatibility' })
    assert.ok(first.code)
    const existingCode=first.code
    first.description='updated without regenerating existing team code'
    await first.save()
    assert.equal((await Team.findById(first._id)).code, existingCode)
    const second=await Team.create({ event, owner:'wave2-second', name:'Another team' })
    assert.notEqual(second.code,existingCode)
    console.log('PASS shared schema identity, async team hooks and preserved existing IDs/codes')
    const SlugSchema=new mongoose.Schema({name:String})
    SlugSchema.plugin(require('../../common/plugins/event-slug'))
    const Slug=mongoose.model('DataLayerSlug',SlugSchema)
    const s1=await Slug.create({name:"DDC's Hackathon"}),s2=await Slug.create({name:"DDC's Hackathon"})
    assert.equal(s1.slug,'ddcs-hackathon'); assert.equal(s2.slug,'ddcs-hackathon-1')
    s1.name='Renamed event';await s1.save();assert.equal(s1.slug,'ddcs-hackathon')
    assert.deepEqual([...s1.slug_history],['ddcs-hackathon'])
    console.log('PASS async slug creation, collision resolution and stable existing event URLs')
    const rows=db.collection('data_layer_compat')
    const result=await rows.findOneAndUpdate({_id:'counter'},{$inc:{n:1}},{upsert:true,returnDocument:'after',includeResultMetadata:true})
    assert.equal(result.value.n,1)
    const session=mongoose.connection.getClient().startSession()
    try { await assert.rejects(session.withTransaction(async()=>{await rows.updateOne({_id:'counter'},{$inc:{n:10}},{session});throw new Error('test rollback')}),/test rollback/) } finally { await session.endSession() }
    assert.equal((await rows.findOne({_id:'counter'})).n,1)
    console.log('PASS driver update metadata and atomic transaction rollback')
    dir=await fs.mkdtemp(path.join(os.tmpdir(),'ddc-data-layer-'));process.env.DDC_FILE_ROOT=dir
    const storage=require('../../modules/ddc/storage')(db),bytes=Buffer.from('historical binary file\u0000\ufffd')
    await rows.insertOne({_id:'old-file',bytes:new Binary(bytes)})
    const historical=await rows.findOne({_id:'old-file'})
    assert.deepEqual(await storage.read(historical),bytes)
    const stored=await storage.put(bytes)
    assert.deepEqual(await storage.read(stored),bytes)
    assert.equal(stored.sha256,require('node:crypto').createHash('sha256').update(bytes).digest('hex'))
    console.log('PASS historical BSON and external attachment bytes/hash roundtrip')
    const Project=require('../../modules/project/model')
    await Project.init();await db.collection('projects').drop()
    await require('../../migrations/01-remove-project-unique-index').run()
    await db.createCollection('projects');await db.collection('projects').createIndex({event:1,team:1},{unique:true})
    await require('../../migrations/01-remove-project-unique-index').run()
    assert.ok(!(await db.collection('projects').indexes()).some(i=>i.name==='event_1_team_1'))
    console.log('PASS empty-database migration and removal of only the obsolete project index')
  } finally {
    if (mongoose.connection.readyState===1) await mongoose.connection.db.dropDatabase()
    await mongoose.disconnect()
    if(dir)await fs.rm(dir,{recursive:true,force:true})
  }
})().catch(e=>{console.error(e);process.exitCode=1})
