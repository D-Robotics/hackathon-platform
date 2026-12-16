const assert = require('assert/strict');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const create = require('../../modules/material/service');
(async () => {
 const uri = process.env.MATERIAL_TEST_MONGODB_URI;
 if (!uri || !uri.includes('/ddc_material_test_')) throw Error('Refuse non-test database');
 const client = await MongoClient.connect(uri, {});
 const db = client.db();
 try {
  await db.dropDatabase(); const svc=create(db,client); await svc.init();
  const event=new ObjectId(), other=new ObjectId(), eid=String(event);
  await db.collection('events').insertMany([{_id:event,owner:'admin'}, {_id:other,owner:'admin'}]);
  await db.collection('registrations').insertMany([{event,user:'alice',status:'confirmed'},{event,user:'bob',status:'pending'}]);
  const badge=(await svc.snapshot(eid,'alice')).badge.code;
  assert.equal((await svc.snapshot(eid,'bob')).badge,undefined,'pending applicants are not issued a code');
  // Simulate a code left over from the former login-only issuance rule.
  const bobBadge=(await require('../../modules/material/badges').badgeFor(db.collection('material_badges'),event,'bob')).code;
  assert(/^DDC:U:[A-HJ-NP-Z2-9]{12}$/.test(badge)); assert.equal((await svc.snapshot(eid,'alice')).badge.code,badge);
  assert.equal((await svc.scan(eid,'admin',badge.slice(6).toLowerCase())).user,'alice');
  const data={participantCode:badge,checkpoint:'主入口',direction:'entry',identityChecked:true};
  const act=(who,d,k)=>svc.mutate(eid,who,'verifyEntry',d,'identity-operation-'+k);
  await assert.rejects(()=>act('alice',data,'forbidden'),e=>e.status===403);
  await assert.rejects(()=>act('admin',{...data,identityChecked:false},'unchecked'),e=>e.status===400);
  const rows=await Promise.all(Array.from({length:12},()=>act('admin',data,'same')));
  assert(rows.every(r=>r.id===rows[0].id)); assert.equal(rows[0].allowed,true);
  assert.equal(await db.collection('material_identity_checks').countDocuments(),1);
  const denied=await act('admin',{...data,participantCode:bobBadge},'pending');
  assert.equal(denied.allowed,false);
  await db.collection('registrations').updateOne({event,user:'alice'},{$set:{status:'rejected'}});
  assert.equal((await act('admin',data,'revoked')).allowed,false);
  await assert.rejects(()=>act('admin',{...data,checkpoint:'other'},'same'),e=>e.status===409);
  await assert.rejects(()=>svc.mutate(String(other),'admin','verifyEntry',data,'identity-other-event'),e=>e.status===404);
  const me=await svc.snapshot(eid,'alice');assert.equal(me.identityChecks.length,2);assert.equal(me.badge,undefined,'revoked participants can read records without being issued a new code');
  assert(me.identityChecks.every(c=>c.user==='alice'));
  assert.equal((await svc.snapshot(eid,'admin')).identityChecks.length,3);
  assert(!JSON.stringify(await db.collection('material_identity_checks').find().toArray()).includes(badge));
  assert(!JSON.stringify(await db.collection('material_operations').find().toArray()).includes(badge));
  assert.equal((await db.collection('registrations').findOne({event,user:'bob'})).status,'pending');
  await assert.rejects(()=>act('admin',{...data,direction:'unlock'},'door'),e=>e.status===400);
  const broken=create(db,client,{afterWrite:()=>{throw Error('rollback')}});
  await assert.rejects(()=>broken.mutate(eid,'admin','verifyEntry',data,'identity-rollback-test'),/rollback/);
  assert.equal(await db.collection('material_identity_checks').countDocuments(),3);
  console.log('PASS identity: role, manual confirmation, 12-way replay, eligibility revocation, event isolation, privacy, no login/check-in mutation, rollback');
 } finally {await db.dropDatabase();await client.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
