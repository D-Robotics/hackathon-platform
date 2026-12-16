const assert = require('node:assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
;(async () => {
 const uri = process.env.FLOW_TEST_MONGODB_URI
 if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_flow_test_[a-z0-9_]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Isolated dev test database required')
 const client = await MongoClient.connect(uri), db = client.db()
 const guard = require('../../modules/event-flow/ssrf-guard')
 const originalRequest = guard.githubRequest
 try {
  await db.dropDatabase()
  const event = new ObjectId(), team = new ObjectId(), project = new ObjectId(), oldCover = new ObjectId(), newCover = new ObjectId()
  const ev = {_id:event, slug:'gate-test', owner:'admin', published:true, galleryOpen:true, submissionsStartTime:new Date(0), submissionsEndTime:new Date(Date.now()+86400000)}
  await db.collection('events').insertOne(ev)
  await db.collection('teams').insertOne({_id:team,event,owner:'captain',members:[],name:'Team'})
  await db.collection('projects').insertOne({_id:project,event,team,name:'Old',summary:'Old summary',track:'具身智能',technologies:['oldtech'],platforms:['Robotics'],source:'https://github.com/a/old',coverFileId:String(oldCover),ddcPublicationStatus:'published',ddcGalleryApproved:false,ddcRevision:2})
  await db.collection('ddc_project_files').insertMany([oldCover,newCover].map(_id=>({_id,event,project,active:true,name:'cover.png',bytes:Buffer.from([137,80,78,71,13,10,26,10])})))
  const pub=require('../../modules/ddc/service')(db,client), commands=require('../../modules/event-flow/projects')(db)
  const admin={event:ev,user:'admin',staff:true}, captain={event:ev,user:'captain',eligible:true}
  const act=(c,command,d)=>commands.run(c,command,d,undefined)
  const flow=require('../../modules/event-flow/service')(db,client)
  const listed=async work=>(await flow.list(String(event),'admin','teams',{work,withProject:'true'})).items
  assert.equal((await listed('pendingGallery')).length,1); assert.equal((await listed('galleryApproved')).length,0)
  const pid=String(project), approval={projectId:pid,approved:true,revision:2}
  for(const fn of ['galleryProject','projectCover','projectReadme']) await assert.rejects(()=>pub[fn]('gate-test',pid),e=>e.status===404)
  assert.equal((await pub.gallery('gate-test')).pagination.total,0)
  await assert.rejects(()=>act(captain,'project.approveGallery',approval),e=>e.status===403)
  await assert.rejects(()=>act(admin,'project.approveGallery',{...approval,revision:1}),e=>e.status===409&&e.apiCode==='VERSION_CONFLICT')
  await db.collection('events').updateOne({_id:event},{$set:{galleryOpen:false}}); admin.event.galleryOpen=false
  const receipt=await flow.mutate(String(event),'admin','project.approveGallery',approval,'gallery-approval-test-001')
  assert.equal(receipt.project.ddcGalleryApproved,true)
  assert.equal((await db.collection('events').findOne({_id:event})).galleryOpen,true)
  assert.equal((await listed('pendingGallery')).length,0); assert.equal((await listed('galleryApproved')).length,1)
  assert.equal((await pub.galleryProject('gate-test',pid)).project.name,'Old')
  assert.equal((await pub.projectCover('gate-test',pid)).type,'image/png')
  const requested=[]
  guard.githubRequest=async url=>(requested.push(String(url)),{ok:true,status:200,json:async()=>String(url).includes('/readme')?{encoding:'base64',content:Buffer.from('# old').toString('base64'),path:'README.md',sha:'abc',size:5}:{private:false,default_branch:'main'}})
  assert.equal((await pub.projectReadme('gate-test',pid)).markdown,'# old')
  const edit={revision:2,name:'New',summary:'New summary',track:'端侧 AI',technologies:['newtech'],platforms:['Robotics'],source:'https://github.com/a/new',coverFileId:String(newCover),priorWork:'a',onsiteWork:'b',rdkPlan:'c',aiNativePlan:'d'}
  await act(captain,'project.save',edit)
  assert.equal((await listed('pendingGallery')).length,1); assert.equal((await listed('galleryApproved')).length,1); assert.equal((await listed('galleryApproved'))[0].project.ddcGalleryHasUnapprovedChanges,true)
  assert.equal((await pub.galleryProject('gate-test',pid)).project.name,'Old')
  assert.equal((await pub.projectReadme('gate-test',pid)).source,'https://github.com/a/old')
  assert.equal((await pub.gallery('gate-test',{q:'newtech'})).pagination.total,0)
  assert.equal((await pub.gallery('gate-test',{q:'oldtech',track:'具身智能'})).pagination.total,1)
  assert.equal((await pub.gallery('gate-test',{track:'端侧 AI'})).pagination.total,0)
  await assert.rejects(()=>act(captain,'project.removeFile',{revision:3,fileId:String(oldCover)}),e=>e.status===409)
  const raw=await db.collection('projects').findOne({_id:project}); assert.equal(raw.ddcGallerySnapshot.source,'https://github.com/a/old')
  await act(admin,'project.approveGallery',{...approval,revision:3}); assert.equal((await pub.galleryProject('gate-test',pid)).project.name,'New'); assert.equal((await pub.projectReadme('gate-test',pid)).source,'https://github.com/a/new'); await act(captain,'project.removeFile',{revision:3,fileId:String(oldCover)})
  await act(admin,'project.approveGallery',{projectId:pid,approved:false}); for(const fn of ['galleryProject','projectCover','projectReadme']) await assert.rejects(()=>pub[fn]('gate-test',pid),e=>e.status===404)
  assert.equal((await pub.gallery('gate-test')).pagination.total,0)
  console.log('PASS gallery approval, revision, snapshot, cover protection, search and withdrawal')
 } finally {guard.githubRequest=originalRequest;await db.dropDatabase();await client.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
