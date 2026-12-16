const assert=require('assert/strict'),{fetchReadme}=require('../../modules/event-flow/readme')
const {MongoClient,ObjectId}=require('mongoose').mongo
const create=require('../../modules/event-flow/service')
;(async()=>{
 let urls=[];const request=async url=>{urls.push(url);return{ok:true,status:200,json:async()=>url.match(/\/repos\/a\/b$/)?{private:false,default_branch:'main'}:{encoding:'base64',content:Buffer.from('# 文档').toString('base64'),path:'docs/README.md',sha:'abc',size:8}}}
 let d=await fetchReadme('https://github.com/a/b/tree/main/docs',request);assert.equal(d.markdown,'# 文档');assert.equal(d.rawBaseUrl,'https://raw.githubusercontent.com/a/b/main/docs/');assert(urls[1].includes('/readme/docs?ref=main'))
 urls=[];await fetchReadme('https://github.com/a/b/blob/dev/docs/test.md',request);assert(urls[1].includes('/contents/docs/test.md?ref=dev'))
 await assert.rejects(()=>fetchReadme('https://evil.test/a/b',request),e=>e.apiCode==='GITHUB_URL_INVALID')
 await assert.rejects(()=>fetchReadme('https://github.com/a/b',async()=>({ok:true,status:200,json:async()=>({private:true})})),e=>e.status===404)
 await assert.rejects(()=>fetchReadme('https://github.com/a/b',async()=>({ok:false,status:403})),e=>e.apiCode==='GITHUB_UNAVAILABLE')
 const uri=process.env.FLOW_TEST_MONGODB_URI;if(!uri?.includes('/ddc_flow_test_'))throw Error('Refuse non-test database')
 const client=await MongoClient.connect(uri,{}),db=client.db()
 try{await db.dropDatabase();const event=new ObjectId(),team=new ObjectId(),project=new ObjectId();await db.collection('events').insertOne({_id:event,owner:'admin'});await db.collection('teams').insertOne({_id:team,event,owner:'captain',members:['member']});await db.collection('projects').insertOne({_id:project,event,team,source:'https://github.com/a/current'});await db.collection('ddc_judges').insertMany([{event,user:'judge',group:'A'},{event,user:'otherJudge',group:'A'}]);await db.collection('ddc_judging_assignments').insertOne({event,project,round:'prelim',reviewers:[{user:'judge',group:'A'}],snapshot:{source:'https://github.com/a/snapshot',members:['captain','member']}})
 let reads=0;const api=create(db,client,{readGithub:async source=>{reads++;return{source,markdown:'# test'}}});
 for(const user of ['captain','member','admin'])assert.equal((await api.readme(String(event),user,String(project))).source,'https://github.com/a/current')
 assert.equal((await api.readme(String(event),'judge',String(project),'prelim')).source,'https://github.com/a/snapshot')
 const before=reads;for(const user of ['stranger','otherJudge'])await assert.rejects(()=>api.readme(String(event),user,String(project),'prelim'),e=>e.status===404);assert.equal(reads,before,'no GitHub call for unauthorized access')
 await assert.rejects(()=>api.readme(String(event),'judge',String(new ObjectId()),'prelim'),e=>e.status===404)
 console.log('PASS README root/path loading, failure handling, member/admin access, assigned-judge source and denial')
 }finally{await db.dropDatabase();await client.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
