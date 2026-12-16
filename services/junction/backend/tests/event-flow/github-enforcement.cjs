const assert=require('assert/strict')
const {MongoClient,ObjectId}=require('mongoose').mongo
const create=require('../../modules/event-flow/service')
;(async()=>{
 const uri=process.env.FLOW_TEST_MONGODB_URI
 if(!uri?.includes('/ddc_flow_test_'))throw Error('Refuse non-test database')
 const client=await MongoClient.connect(uri,{}),db=client.db()
 try{
  await db.dropDatabase()
  const event=new ObjectId(),team=new ObjectId(),project=new ObjectId(),cover=new ObjectId()
  await db.collection('events').insertOne({_id:event,owner:'admin',published:true,submissionsStartTime:new Date(0),submissionsEndTime:new Date(Date.now()+86400000)})
  await db.collection('registrations').insertOne({event,user:'captain',status:'confirmed'})
  await db.collection('teams').insertOne({_id:team,event,owner:'captain',members:[],name:'A'})
  await db.collection('ddc_project_files').insertOne({_id:cover,event,project,active:true,name:'cover.png'})
  const draft={_id:project,event,team,name:'Bot',punchline:'P',summary:'S',description:'D',track:'具身智能',technologies:['开发工具'],video:'https://media.example.org/a/demo', source:'https://github.com/example/rdk_model_zoo',sourcePublic:true,platforms:['Robotics'],ddcCaseConsent:true,coverFileId:String(cover),ddcEvidence:{priorWork:'A',onsiteWork:'B',rdkPlan:'C',aiNativePlan:'D'},ddcRevision:1,ddcPublicationStatus:'draft'}
  await db.collection('projects').insertOne(draft)
  let valid=false,calls=0
  const api=create(db,client,{verifyGithub:async()=>{calls++;if(!valid){const e=new Error('missing README');e.status=400;e.apiCode='GITHUB_README_MISSING';throw e}}})
  await api.init()
  const act=(command,data,key)=>api.mutate(String(event),'captain',command,data,key)
  await assert.rejects(()=>act('project.submit',{revision:1},'github-enforcement-1'),e=>e.apiCode==='GITHUB_README_MISSING')
  assert.equal((await db.collection('projects').findOne({_id:project})).ddcPublicationStatus,'draft')
  assert.equal(await db.collection('ddc_flow_operations').countDocuments(),0)
  valid=true
  const submitted=await act('project.submit',{revision:1},'github-enforcement-1')
  assert.equal(submitted.project.ddcPublicationStatus,'published')
  valid=false
  await act('project.submit',{revision:1},'github-enforcement-1')
  assert.equal(calls,2,'successful replay does not re-check network')
  const update={...draft,...draft.ddcEvidence,caseConsent:true,revision:2,source:'https://github.com/unknown/missing'}
  await assert.rejects(()=>act('project.save',update,'github-enforcement-2'),e=>e.apiCode==='GITHUB_README_MISSING')
  assert.equal((await db.collection('projects').findOne({_id:project})).source,draft.source)
  await assert.rejects(()=>api.mutate(String(event),'outsider','project.submit',{revision:2},'github-enforcement-3'),e=>e.status===403)
  assert.equal(calls,3,'unauthorized request never reaches GitHub')
  console.log('PASS GitHub enforcement on submit, published edit, replay, unauthorized access, unchanged data after failed check')
 }finally{await db.dropDatabase();await client.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
