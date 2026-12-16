const assert=require('assert/strict'),mongoose=require('mongoose'),{ObjectId}=mongoose.mongo
;(async()=>{
 const uri=process.env.ADMIN_ROLE_TRANSFER_TEST_MONGODB_URI
 if(!uri?.includes('127.0.0.1:27181/ddc_api_test_'))throw Error('isolated dev test database only')
 await mongoose.connect(uri,{})
 const db=mongoose.connection.db,client=mongoose.connection.client,event=new ObjectId(),other=new ObjectId(),slug='admin-role-transfer'
 try{
  await db.dropDatabase()
  await db.collection('events').insertOne({_id:event,slug,owner:'owner',organisers:['legacy-admin','team-admin']})
  await db.collection('userprofiles').insertMany(['owner','legacy-admin','ordinary','team-admin'].map(userId=>({userId,firstName:userId,registrations:[{event:other,status:'confirmed'}]})))
  const at=new Date('2030-11-02T01:53:37Z')
  await db.collection('registrations').insertMany(['legacy-admin','ordinary','team-admin'].map(user=>({_id:new ObjectId(),event,user,status:'pending',ddcVersion:3,createdAt:at,ddcApplication:{name:'原始报名',experience:'原项目经历',phone:'13800138000'},ddcReview:{stage:'interview',notes:[{text:'原备注'}]},ddcHistory:[{action:'submitted',at}]})))
  const service=require('../../modules/ddc/service')(db,client);await service.init()
  const transfer=require('../../modules/ddc/role-transfer'),e=await db.collection('events').findOne({_id:event}),original=await db.collection('registrations').findOne({event,user:'legacy-admin'})
  assert.equal(typeof transfer.reconcileAdmin,'function','legacy administrator registrations need an explicit, guarded reconciliation')
  const apply=async user=>{
   const r=await db.collection('registrations').findOne({event,user}),s=client.startSession()
   try{await s.withTransaction(async()=>{await db.collection('events').updateOne({_id:event},{$inc:{ddcFlowRevision:1}},{session:s});await transfer.reconcileAdmin(db,e,user,'system:admin-role-reconciliation',{confirm:true,registrationId:String(r._id),version:r.ddcVersion},s)})}finally{await s.endSession()}
  }
  await assert.rejects(apply('ordinary'),x=>x.apiCode==='ADMIN_ROLE_REQUIRED')
  await db.collection('teams').insertOne({event,owner:'team-admin',members:[],name:'已有队伍'})
  await assert.rejects(apply('team-admin'),x=>x.apiCode==='ROLE_TRANSFER_BLOCKED')
  await apply('legacy-admin')
  const current=await db.collection('registrations').findOne({_id:original._id})
  assert.equal(current.status,'cancelled');assert.equal(current.ddcVersion,4);assert.equal(current.ddcRoleTransfer.kind,'admin');assert.equal(current.ddcRoleTransfer.previousStatus,'pending')
  for(const k of ['ddcApplication','ddcReview','createdAt'])assert.deepEqual(current[k],original[k])
  assert.deepEqual(current.ddcHistory[0],original.ddcHistory[0]);assert.equal(current.ddcHistory.at(-1).actor,'system:admin-role-reconciliation')
  const self=await service.mine(slug,'legacy-admin');assert.equal(self.readOnly,true);assert.equal(self.application.experience,'原项目经历')
  const p=await db.collection('userprofiles').findOne({userId:'legacy-admin'});assert.equal(p.registrations.length,2);assert.equal(p.registrations.find(x=>String(x.event)===String(event)).status,'cancelled')
  const overview=await service.overview(slug,'owner');assert.equal(overview.applications.total,3);assert.equal(overview.applications.pending,2)
  await assert.rejects(service.run(slug,'owner','restoreParticipation',{id:String(original._id),version:4,reason:'管理员权限仍存在'},'admin-role-restore-block'),x=>x.apiCode==='WORK_ROLES_ACTIVE')
  await apply('legacy-admin');assert.equal((await db.collection('registrations').findOne({_id:original._id})).ddcVersion,4)
  assert.equal((await db.collection('registrations').findOne({event,user:'ordinary'})).status,'pending')
  console.log('PASS legacy administrator reconciliation: role and obligation guards, complete application/history preservation, own read-only view, profile reference, review counts, restoration guard and idempotency')
 }finally{await db.dropDatabase();await mongoose.disconnect()}
})().catch(e=>{console.error(e);process.exitCode=1})
