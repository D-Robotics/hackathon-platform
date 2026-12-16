const assert = require('assert/strict')
const mongoose = require('mongoose'), express = require('express'), jwt = require('jsonwebtoken')

// Probe the mounted routers against an isolated database.
;(async () => {
    const uri = process.env.DDC_TEST_MONGODB_URI
    if (!uri || !uri.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('Refuse non-test database')
    process.env.DDC_EVENT_SLUG = 'retirement-fixture'
    process.env.ENVIRONMENT_TAG = 'dev'
    delete process.env.DDC_EMAIL_ENABLED
    delete process.env.DDC_WEBHOOKS_ENABLED
    global.gConfig = { MONGODB_URI: uri }
    process.env.NODE_ENV = 'test'
    await mongoose.connect(uri, {   autoIndex:false })
    const db = mongoose.connection.db, O = mongoose.mongo.ObjectId
    let server
    const print=console.log;console.log=()=>{}
    const results=[]
    async function check(name, f) { try { await f(); results.push({name,passed:true}) } catch(e) { results.push({name,passed:false,message:e.message}) } }
    try {
        await db.dropDatabase()
        const event=new O(), project=new O(), team=new O()
        await db.collection('events').insertOne({_id:event,slug:'retirement-fixture',name:'Fixture event',owner:'fixture-admin',organisers:[],recruiters:[],published:true,galleryOpen:false,submissionsStartTime:new Date(0),submissionsEndTime:new Date(Date.now()+3600000)})
        await db.collection('userprofiles').insertMany([{userId:'fixture-player',firstName:'Player',lastName:'Fixture',email:'player@example.invalid',registrations:[],recruiterEvents:[]},{userId:'fixture-admin',firstName:'Admin',lastName:'Fixture',email:'admin@example.invalid',registrations:[],recruiterEvents:[]},{userId:'fixture-other',firstName:'Other',lastName:'Fixture',email:'private@example.invalid',registrations:[],recruiterEvents:[{eventId:'another-event'}]}])
        await db.collection('registrations').insertOne({_id:new O(),event,user:'fixture-player',status:'confirmed',ddcVersion:1,ddcApplication:{name:'Fixture Player'}})
        await db.collection('teams').insertOne({_id:team,event,name:'Fixture Team',owner:'fixture-player',members:[]})
        await db.collection('projects').insertOne({_id:project,event,team,name:'Fixture Project',status:'final',ddcPublicationStatus:'published'})
        const app=express(),secret=require('crypto').randomBytes(16).toString('hex')
        app.use(express.json())
        require('../../modules/auth-adapter').setTestAuthenticator(req => {
            const token = req.get('Authorization')?.split(' ')[1]
            return token && jwt.verify(token, secret, { algorithms: ['HS256'] })
        })
        require('../../modules/routes')(app)
        app.use((e,req,res,next)=>res.status(({UnauthorizedError:401,InsufficientPrivilegesError:403,ForbiddenError:403})[e.name]||e.status||500).json({error:e.name}))
        server=app.listen(0,'127.0.0.1');await new Promise(ok=>server.once('listening',ok));const host='http://127.0.0.1:'+server.address().port
        async function call(url,{user='fixture-player',method='GET',body}={}){const t=user&&jwt.sign({sub:user,roles:[],permissions:[]},secret,{expiresIn:120});const z=await fetch(host+url,{method,signal:AbortSignal.timeout(2000),headers:{...(t?{Authorization:'Bearer '+t}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});let value;try{value=await z.json()}catch{}return{status:z.status,body:value}}
        const retired=['email','newsletter','upload','winner-votes','voting-token','rankings','events','filter-groups','registrations','teams','projects','user-profiles','recruitment','project-scores','hackerpack','banner','organization','reviewing','admin','devtools','printing']
        await check('all retired route prefixes return 404 for all identities',async()=>{
            for(const prefix of retired)for(const user of [null,'fixture-player','fixture-admin'])for(const method of ['GET','POST','DELETE'])assert.equal((await call('/api/'+prefix+'/retirement-probe',{user,method,body:method==='GET'?undefined:{}})).status,404,method+' '+prefix+' '+user)
        })
        await check('ordinary user cannot read private recruiter profiles',async()=>assert.equal((await call('/api/user-profiles/recruiters/get')).status,404))
        await check('ordinary user cannot change recruitment association',async()=>{
            const z=await call('/api/user-profiles/recruiters/update',{method:'PATCH',body:{recruiterId:'fixture-player',event:'retirement-fixture',organisation:'Fixture'}});assert.equal(z.status,404);assert.equal((await db.collection('userprofiles').findOne({userId:'fixture-player'})).recruiterEvents.length,0)
        })
        await check('ordinary user cannot add recruiter to event',async()=>{
            const z=await call('/api/events/recruiters/retirement-fixture/fixture-player',{method:'POST',body:{organization:'Fixture'}});assert.equal(z.status,404);assert.equal((await db.collection('events').findOne({_id:event})).recruiters.length,0)
        })
        await check('retired public project interfaces cannot bypass closed gallery',async()=>{
            assert.equal((await call('/api/projects/retirement-fixture',{user:null})).status,404);assert.equal((await call('/api/projects/id/'+project,{user:null})).status,404)
            const z=await call('/api/ddc/events/retirement-fixture/gallery',{user:null});assert.equal(z.status,200);assert.equal(z.body.projects.length,0)
        })
        await check('anonymous cannot trigger legacy contact email',async()=>{assert.equal((await call('/api/email/contact',{user:null,method:'POST',body:{params:{subject:'fixture',body:'fixture'}}})).status,404)})
        await check('manage:event permission is not granted to ordinary users',async()=>{
            const middleware=require('../../common/middleware/permissions').hasPermission('manage:event')
            for(const [user,allowed] of [[{sub:'fixture-player',roles:[],permissions:[]},false],[{sub:'manager',roles:[],permissions:['manage:event']},true],[{sub:'super',roles:['SuperAdmin'],permissions:[]},true]]){
                const error=await new Promise(resolve=>middleware({user},{},err=>resolve(err||null)));assert.equal(!error,allowed,user.sub)
            }
        })
        await check('current API and profile remain available',async()=>{assert.equal((await call('/api',{user:null})).status,200);const a=await call('/api/ddc/me');assert.equal(a.status,200);assert.equal(a.body.id,'fixture-player')})
        await check('current registration remains available',async()=>assert.equal((await call('/api/ddc/events/retirement-fixture/application')).status,200))
        await check('current team/project state remains available',async()=>assert.equal((await call('/api/event-flow/events/retirement-fixture/state')).status,200))
        await check('current administrator material interface remains available',async()=>assert.equal((await call('/api/material/events/retirement-fixture/models',{user:'fixture-admin'})).status,200))
        print(JSON.stringify({results,passed:results.filter(x=>x.passed).length,total:results.length},null,2));if(results.some(x=>!x.passed))process.exitCode=1
    } finally {
        console.log=print
        if(server)await new Promise(ok=>server.close(ok))
        await db.dropDatabase();await mongoose.disconnect()
    }
})().catch(e=>{console.error(e.stack);process.exitCode=1})
