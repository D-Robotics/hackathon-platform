const assert=require('assert/strict');const {MongoClient,ObjectId}=require('mongoose').mongo;
const create=require('../../modules/material/service');
(async()=>{const uri=process.env.MATERIAL_TEST_MONGODB_URI;if(!uri||!uri.includes('/ddc_material_test_'))throw Error('Refuse non-test database');const client=await MongoClient.connect(uri,{});const db=client.db();try{await db.dropDatabase();const svc=create(db,client);await svc.init();const event=new ObjectId();const eid=String(event);await db.collection('events').insertOne({_id:event,owner:'admin',organisers:[]});await db.collection('registrations').insertMany(['a','b','pending'].map(user=>({event,user,status:user==='pending'?'pending':'confirmed'})));await db.collection('teams').insertMany([{event,owner:'a',members:[],name:'Test Team'},{event,owner:'b',members:[],name:'B Team'}]);await db.collection('userprofiles').insertMany(['a','b','pending','admin'].map(userId=>({userId,firstName:userId,lastName:'Test'})));const key=n=>'test-operation-'+n;const act=(who,cmd,data,k)=>svc.mutate(eid,who,cmd,data,key(k));
await assert.rejects(()=>act('a','createModel',{name:'x'},'bad'),e=>e.status===403);
const model=await act('admin','createModel',{name:'Test 开发工具',description:'kit',accessories:'电源、线材'},'model');
await assert.rejects(()=>act('pending','request',{modelId:model.id},'pending'),e=>e.status===403);
const asset=await act('admin','addAssets',{modelId:model.id,prefix:'TEST',quantity:2},'assets');assert.equal(asset.count,2);
const admin=await svc.snapshot(eid,'admin');const first=admin.assets[0],second=admin.assets[1];
await act('admin','reserve',{assetId:first.id,userId:'b',note:'private allocation',version:0},'reserve');
const pub=await svc.snapshot(eid,'a');assert.equal(pub.models[0].available,1);assert(!('assets'in pub));assert(!JSON.stringify(pub).includes('private allocation'));assert(!JSON.stringify(pub).includes('reserved'));
const requests=await Promise.allSettled(Array.from({length:10},(_,i)=>act('a','request',{modelId:model.id},'request-'+i)));assert.equal(requests.filter(x=>x.status==='fulfilled').length,1);const req=requests.find(x=>x.status==='fulfilled').value;
await assert.rejects(()=>act('b','cancel',{requestId:req.id},'foreign'),e=>e.status===404);
const approve=await act('admin','approve',{requestId:req.id},'approve');assert.equal(approve.assetId,second.id);
assert.deepEqual(await act('admin','approve',{requestId:req.id},'approve'),approve);
await assert.rejects(()=>act('admin','approve',{requestId:'000000000000000000000000'},'approve'),e=>e.status===409);

const me=await svc.snapshot(eid,'a');const badge=me.badge;const data={assetId:second.id,version:1,participantCode:badge.code,assetCode:second.qr,accessoriesChecked:true};
await assert.rejects(()=>act('admin','checkout',{...data,participantCode:'bad-code'},'wrong'),e=>e.status===409);
await db.collection('registrations').updateOne({event,user:'a'},{$set:{status:'rejected'}});await assert.rejects(()=>act('admin','checkout',data,'revoked'),e=>e.status===403);await db.collection('registrations').updateOne({event,user:'a'},{$set:{status:'confirmed'}});
const scans=await Promise.all(Array.from({length:20},()=>act('admin','checkout',data,'scan')));assert(scans.every(x=>x.loanId===scans[0].loanId));assert.equal(await db.collection('material_loans').countDocuments(),1);
await db.collection('teams').deleteMany({event});const boundLoan=await db.collection('material_loans').findOne({user:'a',active:true});assert.equal(boundLoan.teamName,'Test Team');assert.equal(boundLoan.user,'a');
await assert.rejects(()=>act('admin','checkout',data,'oldscan'),e=>e.status===409);
await act('admin','return',{assetId:second.id,version:2,condition:'damaged',note:'missing cable',accessoriesChecked:true},'return');assert.equal((await svc.snapshot(eid,'a')).models[0].available,0);
await act('admin','release',{assetId:first.id,version:1,note:'released'},'release');assert.equal((await svc.snapshot(eid,'a')).models[0].available,1);
await act('admin','restore',{assetId:second.id,version:3,note:'repaired'},'restore');assert.equal((await svc.snapshot(eid,'a')).models[0].available,2);
const resolvedLoan=(await svc.list(eid,'a','loans',{})).items.find(l=>l.assetCode===second.code);assert.equal(resolvedLoan.condition,'damaged');assert.equal(resolvedLoan.returnNote,'missing cable');assert.equal(resolvedLoan.resolution.state,'available');assert.equal(resolvedLoan.resolution.note,'repaired');const staffLoan=(await svc.list(eid,'admin','loans',{})).items.find(l=>String(l._id)===resolvedLoan.id);assert.deepEqual(staffLoan.resolution,resolvedLoan.resolution);
const repaired=(await svc.snapshot(eid,'admin')).assets.find(x=>x.id===second.id);await act('admin','markAsset',{assetId:second.id,version:repaired.version,state:'maintenance',note:'independent later inspection'},'later-mark');await act('admin','restore',{assetId:second.id,version:repaired.version+1,note:'later inspection passed'},'later-restore');assert.deepEqual((await svc.list(eid,'a','loans',{})).items.find(l=>l.id===resolvedLoan.id).resolution,resolvedLoan.resolution,'later asset inspections must not overwrite the old loan resolution');

// Active work must not disappear behind an arbitrary history limit.
await db.collection('material_requests').insertOne({event,user:'b',modelId:new ObjectId(model.id),status:'pending',active:true,createdAt:new Date(0)});
await db.collection('material_requests').insertMany(Array.from({length:510},()=>({event,user:'b',modelId:new ObjectId(model.id),status:'cancelled',active:false,createdAt:new Date()})));
assert((await svc.snapshot(eid,'admin')).requests.some(r=>r.user==='b'&&r.status==='pending'));
assert((await svc.snapshot(eid,'b')).requests.some(r=>r.status==='pending'));
assert.equal((await svc.snapshot(eid,'a')).models[0].displayCapacity,10,'public scale must not reveal physical stock total');
// Failure injection verifies asset/request/operation rollback, not just happy-path transactions.
const broken=create(db,client,{afterWrite:()=>{throw Error('injected failure')}});await broken.init();await assert.rejects(()=>broken.mutate(eid,'admin','reserve',{assetId:first.id,userId:'a',note:'rollback',version:2},key('rollback')),/injected failure/);assert.equal((await db.collection('material_assets').findOne({_id:new ObjectId(first.id)})).state,'available');assert.equal(await db.collection('material_operations').countDocuments({key:key('rollback')}),0);
// Race same physical device, different beneficiaries.
const races=await Promise.allSettled(Array.from({length:40},(_,i)=>act('admin','reserve',{assetId:first.id,userId:i%2?'a':'b',note:'race',version:2},'race-'+i)));assert.equal(races.filter(x=>x.status==='fulfilled').length,1);
await assert.rejects(()=>svc.snapshot(String(new ObjectId()),'admin'),e=>e.status===404);
// Archived catalogue keeps existing history and cannot replenish retired stock.
await db.collection('material_models').updateOne({_id:new ObjectId(model.id)},{$set:{archived:true}});
const held=await db.collection('material_assets').findOne({_id:new ObjectId(first.id)});
await act('admin','release',{assetId:first.id,version:held.version,note:'archive release'},'archive-release');
assert.equal((await db.collection('material_assets').findOne({_id:held._id})).state,'retired');
await assert.rejects(()=>act('admin','addAssets',{modelId:model.id,prefix:'OLD',quantity:1},'archive-add'),e=>e.status===404);
await db.collection('teams').insertOne({event,owner:'a',members:[],name:'Rejoined Team'});
await assert.rejects(()=>act('a','request',{modelId:model.id},'archive-request'),e=>e.status===404);
assert((await svc.snapshot(eid,'admin')).models.find(m=>m.id===model.id).archived);
console.log('PASS material integration: role isolation, eligibility, private reserve, duplicate requests, 40-way allocation, 20-way idempotency, wrong scans, state/version checks, damaged return, restore, atomic rollback');
}finally{await db.dropDatabase();await client.close()}})().catch(e=>{console.error(e);process.exitCode=1});
