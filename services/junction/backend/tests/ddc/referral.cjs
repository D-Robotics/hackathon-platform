// Partner referral links: short reusable codes beside legacy 16-hex links, name dedup,
// enable/disable, cross-device claims (a service.run command on the registration lock)
// without manual-entry priority, first-submission locking that survives withdrawal,
// audited admin correction, and the list/filter counts that follow it.
const assert=require('node:assert/strict'),mongoose=require('mongoose');(async()=>{const uri=process.env.DDC_REFERRAL_TEST_URI;if(!uri?.includes('127.0.0.1:27181/ddc_api_test_referral_'))throw Error('Refuse non-test DB');await mongoose.connect(uri,{});const db=mongoose.connection.db;try{await db.dropDatabase();const s=require('../../modules/ddc/service')(db,mongoose.connection.client);await s.init();const event=new mongoose.mongo.ObjectId();await db.collection('events').insertOne({_id:event,slug:'referral-test',owner:'admin',organisers:[],published:true,registrationStartTime:new Date(0),registrationEndTime:new Date(Date.now()+86400000)});for(const u of ['admin','demo|one','demo|two','demo|three','demo|four','demo|five','demo|six','community|123'])await db.collection('userprofiles').insertOne({userId:u,firstName:u,registrations:[]});let n=0;const run=(u,cmd,data)=>s.run('referral-test',u,cmd,data,'referral-test-key-'+String(++n).padStart(8,'0'));const claim=(u,data)=>run(u,'referralClaim',data);const reg=user=>db.collection('registrations').findOne({event,user});const form={schemaVersion:2,ageGroup:'18—30 岁',name:'测试选手',phone:'13800000000',email:'referral@example.com',skills:['软件开发'],experience:'项目经历',link:'主页 https://example.com/u',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',team:'寻找队友',projectBasis:'暂无项目（从零开发或现场组队）',idea:'想法',hardwareNeeds:'无',attendance:'计划全程参加',privacyConsent:true,privacyConsentVersion:require('../../../shared/registration-terms.json').version,source:'朋友介绍',version:0};

// Creation: one 8-character code per name, confusing characters excluded; a repeated
// name returns the existing source instead of quietly minting a second code.
const a=await run('admin','referralCreate',{name:'合作伙伴 A'});assert.equal(a.items.length,1);const codeA=a.items[0].code;assert.match(codeA,/^[2-9A-HJKMNP-Z]{8}$/);assert.equal(a.items[0].existing,false);
const dup=await run('admin','referralCreate',{name:'合作伙伴 A'});assert.equal(dup.items[0].existing,true);assert.equal(dup.items[0].code,codeA);assert.equal(await db.collection('ddc_referral_links').countDocuments({event}),1);
const batch=await run('admin','referralCreate',{names:['合作伙伴 B','合作伙伴 C','合作伙伴 B','']});assert.equal(batch.items.length,2);assert.equal(batch.items.filter(x=>x.existing).length,0);const codeB=batch.items.find(x=>x.name==='合作伙伴 B').code,codeC=batch.items.find(x=>x.name==='合作伙伴 C').code;assert.equal(await db.collection('ddc_referral_links').countDocuments({event}),3);
assert.equal((await s.referral.list('referral-test','admin')).items.find(i=>i.code===codeA).category,'external_partner');
await run('admin','referralSetCategory',{code:codeB,category:'internal_dgp'});
assert.equal((await s.referral.list('referral-test','admin')).items.find(i=>i.code===codeB).category,'internal_dgp');
await assert.rejects(run('demo|one','referralSetCategory',{code:codeB,category:'external_inviter'}),e=>e.status===403);
await assert.rejects(run('admin','referralSetCategory',{code:codeB,category:'unknown'}),e=>e.status===400);
assert.equal((await s.referral.lookup('referral-test','demo|one',codeB)).name,'合作伙伴 B');
await assert.rejects(()=>run('admin','referralCreate',{name:'x'.repeat(101)}),e=>e.status===400);
await assert.rejects(()=>run('admin','referralCreate',{}),e=>e.status===400);
await assert.rejects(()=>run('admin','referralCreate',{names:Array.from({length:101},(_,i)=>'n'+i)}),e=>e.status===400);
await assert.rejects(()=>run('demo|one','referralCreate',{name:'no'}),e=>e.status===403);
// A pre-existing 16-hex link keeps working; both formats match any input case.
await db.collection('ddc_referral_links').insertOne({event,code:'abcdef0123456789',name:'旧版伙伴',createdAt:new Date()});
assert.deepEqual(await s.referral.lookup('referral-test','demo|one','ABCDEF0123456789'),{code:'abcdef0123456789',name:'旧版伙伴'});
assert.deepEqual(await s.referral.lookup('referral-test','demo|one',codeB.toLowerCase()),{code:codeB,name:'合作伙伴 B'});
await assert.rejects(()=>s.referral.lookup('referral-test','demo|one','zzzzzzzz'),e=>e.status===404&&e.apiCode==='REFERRAL_INVALID');

// Claims bind the browser candidate to the logged-in account; staff may not claim, and a
// fresh link claim replaces a legacy manual one.
await assert.rejects(()=>claim('admin',{code:codeA}),e=>e.status===403);
assert.deepEqual(await claim('demo|two',{code:codeB}),{referral:{code:codeB,name:'合作伙伴 B',manual:false}});
assert.deepEqual(await s.referral.pending('referral-test','demo|two'),{referral:{code:codeB,name:'合作伙伴 B',manual:false,disabled:false}});
assert.deepEqual(await claim('demo|one',{code:codeA,manual:true}),{referral:{code:codeA,name:'合作伙伴 A',manual:false}});
await db.collection('ddc_referral_claims').updateOne({event,user:'demo|one'},{$set:{manual:true}});
assert.deepEqual(await claim('demo|one',{code:codeB}),{referral:{code:codeB,name:'合作伙伴 B',manual:false}},'a fresh link replaces a legacy manual claim');
assert.equal((await s.referral.pending('referral-test','demo|one')).referral.code,codeB);
assert.deepEqual(await claim('demo|four',{code:codeA,clear:true}),{referral:null});assert.equal((await s.referral.pending('referral-test','demo|four')).referral,null);

// Cross-device restore: submitting with no browser candidates still binds the claim.
await run('demo|two','submit',{...form,referralCandidates:[]});assert.equal((await reg('demo|two')).ddcAttribution.partner.code,codeB);
const twoPending=await s.referral.pending('referral-test','demo|two')
assert.equal(twoPending.locked,true);assert.equal(twoPending.referral.code,codeB,'pending reads the fixed source back once submitted')
assert.equal(await db.collection('ddc_referral_claims').countDocuments({event,user:'demo|two'}),0,'first submission consumes the claim');
// A fresh link candidate outranks a legacy manual pending claim.
await db.collection('ddc_referral_claims').updateOne({event,user:'demo|one'},{$set:{code:codeA,manual:true}});
await run('demo|one','submit',{...form,referralCandidates:[codeB]});assert.equal((await reg('demo|one')).ddcAttribution.partner.code,codeB);
assert.equal((await reg('demo|one')).ddcApplication.source,'朋友介绍');
// First submission fixes the source: withdrawing and resubmitting never rebinds.
await run('demo|one','withdraw',{version:(await reg('demo|one')).ddcVersion});
await run('demo|one','submit',{...form,version:(await reg('demo|one')).ddcVersion,referralCandidates:[codeA]});
assert.equal((await reg('demo|one')).ddcAttribution.partner.code,codeB);
// First submission fixes the source even after withdrawal: visiting another partner link
// neither creates a pending claim nor rebinds, and clear on a locked registration is a no-op.
const oneFixed={referral:{code:codeB,name:'合作伙伴 B',manual:false,disabled:false},locked:true}
assert.deepEqual(await claim('demo|one',{code:codeA}),oneFixed,'a locked registration returns its fixed source')
assert.deepEqual(await claim('demo|one',{clear:true}),oneFixed,'clearing a locked registration changes nothing')
assert.equal(await db.collection('ddc_referral_claims').countDocuments({event,user:'demo|one'}),0,'no new pending claim is created')
const onePending=await s.referral.pending('referral-test','demo|one')
assert.equal(onePending.locked,true);assert.equal(onePending.referral.code,codeB)

// Admin correction: audited, version-checked, preserves conference and everything else.
let one=await reg('demo|one');const fromVersion=one.ddcVersion;
const corrected=await run('admin','referralCorrect',{id:String(one._id),code:codeC,version:fromVersion});
assert.equal(corrected.partner.code,codeC);one=await reg('demo|one');
assert.equal(one.ddcAttribution.partner.name,'合作伙伴 C');assert.equal(one.status,'pending');assert.equal(one.ddcApplication.source,'朋友介绍');
const entry=one.ddcHistory.find(h=>h.action==='referralCorrected');assert.equal(entry.actor,'admin');assert.ok(entry.at);assert.equal(entry.from.code,codeB);assert.equal(entry.to.code,codeC);
await assert.rejects(()=>run('admin','referralCorrect',{id:String(one._id),code:codeA,version:fromVersion}),e=>e.status===409&&e.apiCode==='VERSION_CONFLICT');
await assert.rejects(()=>run('demo|one','referralCorrect',{id:String(one._id),code:codeA,version:one.ddcVersion}),e=>e.status===403);
await assert.rejects(()=>run('admin','referralCorrect',{id:String(one._id),code:codeC,version:one.ddcVersion}),e=>e.status===409);
const cleared=await run('admin','referralCorrect',{id:String(one._id),code:null,version:one.ddcVersion});assert.equal(cleared.partner,null);
one=await reg('demo|one');assert.equal(one.ddcAttribution.partner,undefined);assert.equal(one.ddcAttribution.conference,false);
assert.deepEqual(await s.referral.pending('referral-test','demo|one'),{referral:null,locked:true},'locked without a source too');
assert.deepEqual(await claim('demo|one',{code:codeB}),{referral:null,locked:true},'a locked sourceless registration claims nothing');
// Correcting onto a disabled code is refused until it is enabled again.
await run('admin','referralSetStatus',{code:codeA,disabled:true});
await assert.rejects(()=>run('admin','referralCorrect',{id:String(one._id),code:codeA,version:one.ddcVersion}),e=>e.status===409&&e.apiCode==='REFERRAL_DISABLED');
await run('admin','referralSetStatus',{code:codeA,disabled:false});
const again=await run('admin','referralCorrect',{id:String(one._id),code:codeA,version:one.ddcVersion});assert.equal(again.partner.code,codeA);
await assert.rejects(()=>run('admin','referralSetStatus',{code:codeA,disabled:'yes'}),e=>e.status===400);
await assert.rejects(()=>run('admin','referralSetStatus',{code:'zzzzzzzz',disabled:true}),e=>e.status===404);
await assert.rejects(()=>run('demo|one','referralSetStatus',{code:codeA,disabled:true}),e=>e.status===403);

// Conference attribution rides along independently and survives a source correction.
const conf=await run('community|123','submit',{...form,referralCandidates:[codeC],conferenceUid:'123'});
let three=await reg('community|123');assert.equal(three.ddcAttribution.partner.code,codeC);assert.equal(three.ddcAttribution.conference,true);
await run('admin','referralCorrect',{id:String(three._id),code:codeB,version:three.ddcVersion});
three=await reg('community|123');assert.equal(three.ddcAttribution.partner.code,codeB);assert.equal(three.ddcAttribution.conference,true);

// A disabled code binds nothing on first submission and stays clearable.
await run('admin','referralSetStatus',{code:codeC,disabled:true});
await assert.rejects(()=>s.referral.lookup('referral-test','demo|three',codeC),e=>e.status===404);
await assert.rejects(()=>claim('demo|three',{code:codeC}),e=>e.status===404);
await run('demo|three','submit',{...form,referralCandidates:[codeC.toLowerCase(),codeB]});
assert.equal((await reg('demo|three')).ddcAttribution.partner.code,codeB,'a disabled candidate is skipped, later candidates still apply');
const listed=await s.referral.list('referral-test','admin');
assert.equal(listed.items.find(x=>x.code===codeC).disabled,true);assert.equal(listed.items.find(x=>x.code===codeA).disabled,false);
assert.equal(listed.items.find(x=>x.code===codeB).submitted,3);assert.equal(listed.items.find(x=>x.code===codeC).submitted,0);
assert.equal(listed.conferenceSubmitted,1);
await assert.rejects(()=>s.referral.list('referral-test','demo|one'),e=>e.status===403);
assert.equal((await s.list('referral-test','admin',{referral:codeB})).applications.length,3);
assert.equal((await s.list('referral-test','admin',{referral:codeB.toLowerCase()})).applications.length,3,'codes filter case-insensitively');
await run('admin','referralSetStatus',{code:codeC,disabled:false});
assert.equal((await s.referral.lookup('referral-test','demo|three',codeC)).name,'合作伙伴 C');

// A legacy hex link claimed from an uppercase URL still binds on another device.
assert.deepEqual(await claim('demo|four',{code:'ABCDEF0123456789'}),{referral:{code:'abcdef0123456789',name:'旧版伙伴',manual:false}});
await run('demo|four','submit',{...form,referralCandidates:[]});assert.equal((await reg('demo|four')).ddcAttribution.partner.code,'abcdef0123456789');

// A disabled legacy manual claim no longer overrides fresh link candidates;
// clearing the claim first keeps the plain flow, and
// one account being locked never constrains another account claiming the same code.
await claim('demo|five',{code:codeC,manual:true});
await claim('demo|six',{code:codeC,manual:true});
await db.collection('ddc_referral_claims').updateMany({event,user:{$in:['demo|five','demo|six']}},{$set:{manual:true}});
assert.equal((await s.referral.pending('referral-test','demo|five')).referral.code,codeC,'each account holds its own claim');
await run('admin','referralSetStatus',{code:codeC,disabled:true});
assert.equal((await s.referral.pending('referral-test','demo|five')).referral.disabled,true);
await run('demo|five','submit',{...form,referralCandidates:[codeA]});
const five=await reg('demo|five');
assert.equal(five.ddcAttribution.partner.code,codeA,'a disabled legacy manual claim cannot override a valid link candidate');
assert.equal(five.ddcAttribution.conference,false);
assert.equal(await db.collection('ddc_referral_claims').countDocuments({event,user:'demo|five'}),0,'the claim is consumed anyway');
assert.equal((await s.referral.pending('referral-test','demo|five')).referral.code,codeA);
assert.equal((await s.referral.pending('referral-test','demo|five')).locked,true);
assert.deepEqual(await claim('demo|six',{clear:true}),{referral:null},'another account can still clear its own claim');
await run('demo|six','submit',{...form,referralCandidates:[codeA]});
assert.equal((await reg('demo|six')).ddcAttribution.partner.code,codeA,'after clearing, an ordinary link registration continues');
await run('admin','referralSetStatus',{code:codeC,disabled:false});
// Some migrated submitted records predate both attribution and history fields.
await db.collection('userprofiles').insertOne({userId:'demo|legacy-submitted',firstName:'legacy',registrations:[]});
await db.collection('registrations').insertOne({event,user:'demo|legacy-submitted',status:'pending'});
assert.deepEqual(await claim('demo|legacy-submitted',{code:codeA}),{referral:null,locked:true});
assert.equal(await db.collection('ddc_referral_claims').countDocuments({event,user:'demo|legacy-submitted'}),0);
console.log('PASS referral: short+legacy codes any case, name dedup, batch create, claims via service.run with link-only priority and cross-device restore, disabled legacy claims not blocking links, first-submit lock surviving withdrawal, locked pending/claim, audited correction, per-account isolation, counts/filters')}finally{await mongoose.disconnect()}})().catch(e=>{console.error(e);process.exit(1)})
