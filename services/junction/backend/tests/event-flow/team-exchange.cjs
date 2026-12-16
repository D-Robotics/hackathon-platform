const assert = require('node:assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
;(async () => {
 const uri = process.env.TEAM_EXCHANGE_TEST_MONGODB_URI
 if (uri !== 'mongodb://127.0.0.1:27181/ddc_flow_test_team_exchange_1116?replicaSet=ddcDev') throw Error('Isolated test database only')
 const client = await MongoClient.connect(uri), db = client.db()
 try {
  await db.dropDatabase()
  const flow = require('../../modules/event-flow/service')(db, client); await flow.init()
  const event = new ObjectId(), eid = String(event); let seq = 0
  await db.collection('events').insertOne({_id:event, owner:'admin', slug:'exchange-test'})
  const act = (user, command, data, key = 'team-exchange-test-' + ++seq) => flow.mutate(eid, user, command, data, key)
  const person = async () => { const user = 'person-' + ++seq; await db.collection('userprofiles').insertOne({userId:user,firstName:user});await db.collection('registrations').insertOne({event,user,status:'confirmed'});return user }
  const create = async user => (await act(user,'team.create',{name:'team-'+ ++seq,description:'测试队伍'})).id
  const team = teamId => db.collection('teams').findOne({_id:new ObjectId(teamId)})
  const own = user => db.collection('teams').find({event,$or:[{owner:user},{members:user}]}).toArray()
  const pair = async () => { const user=await person(), captain=await person();return {user,captain,from:await create(user),to:await create(captain)} }
  const apply = p => act(p.user,'team.apply',{teamId:p.to,message:'先沟通好了，希望换队',switchFromTeamId:p.from,confirmSwitch:true})

  const p = await pair()
  await assert.rejects(act(p.user,'team.apply',{teamId:p.to,message:'旧客户端申请'}),e=>e.status===409)
  await apply(p)
  assert.equal((await own(p.user))[0]._id.toString(),p.from,'application preserves old team')
  assert.equal((await team(p.to)).candidates[0].switchFromTeamId,p.from)
  const key='exchange-accept-idempotent';await act(p.captain,'team.accept',{teamId:p.to,user:p.user},key)
  await act(p.captain,'team.accept',{teamId:p.to,user:p.user},key)
  assert.deepEqual((await own(p.user)).map(t=>String(t._id)),[p.to])
  assert.equal(await team(p.from),null)
  assert.ok(await db.collection('ddc_team_archives').findOne({event,teamId:new ObjectId(p.from)}))
  assert.equal(await db.collection('ddc_notifications').countDocuments({event,user:p.user,type:'team.accepted'}),1)

  const rejected=await pair();await apply(rejected);await act(rejected.captain,'team.reject',{teamId:rejected.to,user:rejected.user});assert.equal((await own(rejected.user))[0]._id.toString(),rejected.from)
  await apply(rejected);await act(rejected.user,'team.cancel',{teamId:rejected.to});assert.equal((await own(rejected.user))[0]._id.toString(),rejected.from)

  const member=await person(),oldCaptain=await person(),newCaptain=await person(),oldTeam=await create(oldCaptain),newTeam=await create(newCaptain)
  await act(member,'team.apply',{teamId:oldTeam,message:'加入'});await act(oldCaptain,'team.accept',{teamId:oldTeam,user:member})
  await db.collection('projects').insertOne({event,team:new ObjectId(oldTeam),name:'原队作品草稿',ddcPublicationStatus:'draft'})
  await act(member,'team.apply',{teamId:newTeam,message:'换队',switchFromTeamId:oldTeam,confirmSwitch:true});await act(newCaptain,'team.accept',{teamId:newTeam,user:member})
  assert.deepEqual((await team(oldTeam)).members,[]);assert.ok(await db.collection('projects').findOne({event,team:new ObjectId(oldTeam)}));assert.deepEqual((await own(member)).map(t=>String(t._id)),[newTeam]);assert.ok((await db.collection('ddc_notifications').findOne({event,user:oldCaptain,type:'team.memberLeft'})).title.includes(member))

  const leader=await pair(),follower=await person();await act(follower,'team.apply',{teamId:leader.from,message:'加入'});await act(leader.user,'team.accept',{teamId:leader.from,user:follower})
  await assert.rejects(apply(leader),e=>e.status===409&&/移交/.test(e.message));await act(leader.user,'team.transfer',{teamId:leader.from,user:follower});await apply(leader);await act(leader.captain,'team.accept',{teamId:leader.to,user:leader.user});assert.equal((await team(leader.from)).owner,follower)

  const blocked=await pair();await apply(blocked)
  await db.collection('material_assets').insertOne({event,holder:blocked.user,state:'loaned',quotaTeamId:blocked.from})
  await assert.rejects(act(blocked.captain,'team.accept',{teamId:blocked.to,user:blocked.user}),e=>e.status===409&&e.apiCode==='ACTIVE_OBLIGATIONS')
  assert.equal((await own(blocked.user))[0]._id.toString(),blocked.from);assert.equal((await team(blocked.to)).members.length,0)
  await db.collection('material_assets').deleteMany({event,holder:blocked.user});await act(blocked.user,'team.lock',{teamId:blocked.from,locked:true});await assert.rejects(act(blocked.captain,'team.accept',{teamId:blocked.to,user:blocked.user}),e=>e.status===409);assert.equal((await own(blocked.user))[0]._id.toString(),blocked.from)
  await act(blocked.user,'team.lock',{teamId:blocked.from,locked:false});await db.collection('projects').insertOne({event,team:new ObjectId(blocked.from),ddcHistory:[{action:'submitted'}],ddcPublicationStatus:'draft'});await assert.rejects(act(blocked.captain,'team.accept',{teamId:blocked.to,user:blocked.user}),e=>e.status===409);assert.equal((await own(blocked.user))[0]._id.toString(),blocked.from)

  const stale=await pair();await apply(stale);await act(stale.user,'team.leave',{teamId:stale.from});const replacement=await create(stale.user);await assert.rejects(act(stale.captain,'team.accept',{teamId:stale.to,user:stale.user}),e=>e.status===409);assert.equal((await own(stale.user))[0]._id.toString(),replacement)

  const one=await pair(),two=await person(),fromTwo=await create(two);await apply(one);await act(two,'team.apply',{teamId:one.to,message:'换队二',switchFromTeamId:fromTwo,confirmSwitch:true})
  const occupants=[await person(),await person()];await db.collection('teams').updateOne({_id:new ObjectId(one.to)},{$set:{members:occupants}})
  const outcomes=await Promise.allSettled([act(one.captain,'team.accept',{teamId:one.to,user:one.user}),act(one.captain,'team.accept',{teamId:one.to,user:two})]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal((await team(one.to)).members.length,3)
  const loser=outcomes[0].status==='rejected'?one.user:two;assert.equal((await own(loser))[0]._id.toString(),loser===one.user?one.from:fromTwo)
  console.log('PASS team exchange: consent, approval, cancellation/rejection, archive, member and captain handover, lock/hardware/stale guards, concurrent last seat and replay')
 } finally {await db.dropDatabase();await client.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
