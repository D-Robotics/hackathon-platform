const assert=require('assert/strict'),express=require('express'),mongoose=require('mongoose'),crypto=require('crypto')
process.env.NODE_ENV='test'
process.env.DDC_EVENT_SLUG='lifecycle-test'
const adapter=require('../../modules/auth-adapter')
const sessions=new Map()
function issue(sub,sv=0){
 const token=crypto.randomBytes(24).toString('hex')
 sessions.set(token,{sub,sv,exp:Math.floor(Date.now()/1000)+3600})
 return token
}
adapter.setTestAuthenticator(req=>sessions.get(req.get('authorization')?.split(' ')[1]))
const identity=require('../../modules/ddc/identity'),life=require('../../modules/ddc/lifecycle')
;(async()=>{let server;try{
 await mongoose.connect('mongodb://127.0.0.1:27181/ddc_api_test_lifecycle?replicaSet=ddcDev',{});const db=mongoose.connection.db;await db.dropDatabase()
 await db.collection('events').insertOne({slug:'lifecycle-test',owner:'demo|admin',organisers:[]})
 for(const user of ['demo|admin','demo|applicant-a'])await db.collection('userprofiles').insertOne({userId:user})
 await db.collection('registrations').insertOne({user:'demo|applicant-a',marker:'retained'})
 const app=express();app.use(express.json());app.use(adapter.authenticate);app.use(identity.revoked);app.use('/api/ddc',identity.routes());app.use(require('../../modules/ddc/http').errors)
 server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s))});const base='http://127.0.0.1:'+server.address().port+'/api/ddc'
 const call=async(path,token,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}}
 const a=issue('demo|applicant-a'),b=issue('demo|applicant-a'),admin=issue('demo|admin');assert.notEqual(a,b)
 assert.equal((await call('/logout',a,{})).status,200);assert.equal((await call('/me',a)).status,401);assert.equal((await call('/me',b)).status,200)
 assert.equal((await call('/logout-all',b,{})).status,200);assert.equal((await call('/me',b)).body.code,'SESSION_REVOKED')
 const c=issue('demo|applicant-a',1)
 const target='demo|applicant-a';let state=await call('/accounts/state?user='+encodeURIComponent(target),admin);assert.equal(state.body.version,1)
 assert.equal((await call('/accounts/state',c,{user:target,action:'disable',reason:'test',version:1})).status,403)
 assert.equal((await call('/accounts/state',admin,{user:'demo|admin',action:'disable',reason:'test',version:0})).status,403)
 assert.equal((await call('/accounts/state',admin,{user:target,action:'disable',reason:'test',version:1})).status,200)
 assert.equal((await call('/me',c)).body.code,'ACCOUNT_DISABLED')
 assert.equal((await call('/accounts/state',admin,{user:target,action:'enable',reason:'test restore',version:1})).status,409)
 assert.equal((await call('/accounts/state',admin,{user:target,action:'enable',reason:'test restore',version:2})).status,200)
 assert.equal((await call('/me',c)).body.code,'SESSION_REVOKED');assert.equal((await call('/me',issue(target,3))).status,200)
 assert.equal((await db.collection('registrations').findOne({user:target})).marker,'retained');assert.equal((await db.collection('userprofiles').findOne({userId:target})).ddcLifecycleHistory.length,3)
 console.log('PASS independent sessions; logout replay; logout-all; new login; disable; role/self protection; version conflict; restore rejects old tokens; business data retained; audit')
 }finally{if(server)await new Promise(r=>server.close(r));await mongoose.disconnect()}})().catch(e=>{console.error(e);process.exit(1)})
