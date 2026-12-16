const assert=require('assert/strict'),{MongoClient,ObjectId}=require('mongoose').mongo,create=require('../../modules/material/service');
(async()=>{const c=await MongoClient.connect('mongodb://127.0.0.1:27181/ddc_material_test_quota?replicaSet=ddcDev',{});try{const db=c.db();await db.dropDatabase();const e=new ObjectId(),event=String(e);await db.collection('events').insertOne({_id:e,owner:'admin'});await db.collection('registrations').insertMany(['a','b'].map(user=>({event:e,user,status:'confirmed'})));await db.collection('teams').insertMany(['a','b'].map(owner=>({event:e,owner,members:[],name:owner+' team'})));const svc=create(db,c);await svc.init();let seq=0;const act=(user,cmd,data,key)=>svc.mutate(event,user,cmd,data,key||'quota-test-'+ ++seq);const m=await act('admin','createModel',{name:'Quota sample'});await act('admin','addAssets',{modelId:m.id,prefix:'QUOTA',quantity:5});
await assert.rejects(act('a','setCategory',{modelId:m.id,category:'视觉与相机',version:0}),e=>e.status===403);
await assert.rejects(act('admin','setCategory',{modelId:m.id,category:'invalid',version:0}),e=>e.status===400);
await act('admin','setCategory',{modelId:m.id,category:'视觉与相机',version:0});
await assert.rejects(act('admin','setCategory',{modelId:m.id,category:'工具与工位',version:0}),e=>e.status===409);
assert.equal((await svc.list(event,'a','models',{})).items[0].category,'视觉与相机');
for(const reason of [undefined,'','  '])await assert.rejects(act('a','request',{modelId:m.id,quantity:2,excessReason:reason}),e=>e.status===400);
await assert.rejects(act('a','setRequestLimit',{modelId:m.id,requestLimit:2,version:0}),e=>e.status===403);
for(const value of [0,51,1.5,'2'])await assert.rejects(act('admin','setRequestLimit',{modelId:m.id,requestLimit:value,version:0}),e=>e.status===400);
await assert.rejects(act('a','request',{modelId:m.id,quantity:6,excessReason:'足够长的理由'}),e=>e.status===409);
const r=await act('a','request',{modelId:m.id,quantity:2,excessReason:'两套设备同步调试'},'quota-replay-test');assert.deepEqual(await act('a','request',{modelId:m.id,quantity:2,excessReason:'两套设备同步调试'},'quota-replay-test'),r);
let row=(await svc.list(event,'admin','requests',{})).items[0];assert.equal(row.requestLimit,1);assert.equal(row.exceedsQuota,true);assert.equal(row.excessReason,'两套设备同步调试');
await act('admin','setRequestLimit',{modelId:m.id,requestLimit:3,version:0});await assert.rejects(act('admin','setRequestLimit',{modelId:m.id,requestLimit:4,version:0}),e=>e.status===409);
row=(await svc.list(event,'a','requests',{})).items[0];assert.equal(row.requestLimit,1);const r2=await act('b','request',{modelId:m.id,quantity:3});row=(await svc.list(event,'b','requests',{})).items[0];assert.equal(row.exceedsQuota,false);assert.equal(row.requestLimit,3);await act('admin','approve',{requestId:r.id});await act('admin','approve',{requestId:r2.id});assert.equal(await db.collection('material_assets').countDocuments({state:'reserved'}),5);console.log('PASS server-enforced quota reasons, stock limit, permission, stale version, immutable quota snapshot, idempotency and approval')
}finally{await c.close()}})().catch(e=>{console.error(e);process.exitCode=1})
