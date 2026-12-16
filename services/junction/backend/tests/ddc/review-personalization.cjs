const assert=require('assert/strict'),mongoose=require('mongoose')
;(async()=>{const uri=process.env.DDC_NOTICE_TEST_URI;if(!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_notice_[a-z0-9]+\?replicaSet=ddcDev$/.test(uri||''))throw Error('Isolated dev database only');await mongoose.connect(uri);const db=mongoose.connection.db;try{
 const event=new mongoose.mongo.ObjectId(),slug='notice-test';await db.collection('events').insertOne({_id:event,slug,owner:'admin'})
 await db.collection('userprofiles').insertMany(['admin','one','two'].map(userId=>({userId,firstName:userId,registrations:[]})))
 const rows=['示例选手6','小$&雨（测试）'].map((name,i)=>({_id:new mongoose.mongo.ObjectId(),event,user:i?'two':'one',status:'pending',ddcVersion:1,ddcApplication:{name},ddcHistory:[]}));await db.collection('registrations').insertMany(rows)
 const service=require('../../modules/ddc/service')(db,mongoose.connection.client);await service.init();let seq=0
 const run=data=>service.run(slug,'admin','reviewBatch',data,'notice-personalization-'+(++seq))
 const batch={decision:'rejected',rejectionMode:'return',publicMessage:'你好，{姓名}：请补充项目分工后重新提交。',personalizeNames:true,items:rows.map(r=>({id:String(r._id),version:1}))}
 await assert.rejects(run({...batch,personalizeNames:'yes'}),e=>e.status===400)
 await assert.rejects(run({...batch,publicMessage:'{姓名}'.repeat(150)}),e=>e.status===400)
 assert.equal(await db.collection('ddc_notifications').countDocuments({event}),0)
 assert.equal((await db.collection('registrations').findOne({_id:rows[0]._id})).status,'pending')
 await run(batch)
 for(const r of rows){const msg=(await service.notifications(slug,r.user)).notifications[0],mine=await service.mine(slug,r.user),detail=await service.detail(slug,'admin',String(r._id));const expected='你好，'+r.ddcApplication.name+'：请补充项目分工后重新提交。';assert(msg.body.includes(expected));assert(!msg.body.includes('{姓名}'));assert.equal(mine.returnRequest.message,expected);assert.equal(detail.history.at(-1).publicMessage,expected)}
 console.log('PASS batch per-applicant greetings, literal special characters, versioned history, notification consistency and atomic length/type validation')
}finally{await db.dropDatabase();await mongoose.disconnect()}})().catch(e=>{console.error(e);process.exit(1)})
