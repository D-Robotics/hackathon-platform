const assert=require('assert/strict'),{MongoClient,ObjectId}=require('mongoose').mongo,create=require('../../modules/event-flow/service');
(async()=>{const uri=process.env.FLOW_TEST_MONGODB_URI;if(!uri||!uri.includes('/ddc_flow_test_'))throw Error('Refuse non-test database');const client=await MongoClient.connect(uri,{});const db=client.db();
try{
await db.dropDatabase();const s=create(db,client,{verifyGithub:async()=>{}});await s.init();
const event=new ObjectId(),eid=String(event),other=new ObjectId();
await db.collection('events').insertMany([{_id:event,owner:'admin',published:true,submissionsStartTime:new Date(0),submissionsEndTime:new Date(Date.now()+86400000)},{_id:other,owner:'admin'}]);
const app=over=>({name:'姓名',phone:'+86 138 0000 0000',org:'某大学',experience:'经验',link:'https://example.com',idea:'想法',priorWork:'赛前A',onsiteWork:'现场B',rdkPlan:'开发工具C',aiNativePlan:'AID',hardwareNeeds:'需要',team:'已有意向伙伴',attendance:'计划全程参加',skills:['开发工具','Vision'],...over});
const people=['a','b','d','x','p1','e','f','lg','g','h','i','j',...Array.from({length:8},(_,i)=>'j'+i)];
for(const u of people){await db.collection('userprofiles').insertOne({userId:u,lastName:'姓'+u,firstName:'名'});await db.collection('registrations').insertOne({event,user:u,status:'confirmed',ddcApplication:app({name:u})});}
let n=0;const act=(u,cmd,d,k)=>s.mutate(eid,u,cmd,d,k||'v13-flow-op-'+(++n));
const {PDF,PNG,ZIP}=require('../fixtures/files.cjs');
const draft={name:'Bot',punchline:'P',summary:'S',description:'D',track:'具身智能',technologies:['开发工具'],source:'https://github.com/ddc-labs/bot',sourcePublic:true,platforms:['Robotics'],caseConsent:true,demo:'',video:'https://media.example.org/a/demo',priorWork:'A',onsiteWork:'B',rdkPlan:'C',aiNativePlan:'D'};

// ---------- 1. permanent team lock ----------
const t1=await act('a','team.create',{name:'LockOne',description:'lock target',recruitment:'招募 开发工具 队友',memberRoles:[{user:'a',role:'队长'}]});
await act('b','team.apply',{teamId:t1.id,message:'hi'});await act('a','team.accept',{teamId:t1.id,user:'b'});
await act('x','team.apply',{teamId:t1.id,message:'me too'});
let p=(await act('a','project.save',{...draft,revision:0})).project;
let st=await s.state(eid,'a');
assert.equal(st.myTeam.permanentLocked,false,'draft does not lock');
await assert.rejects(()=>act('a','project.submit',{revision:p.ddcRevision}),e=>e.status===400,'submit without files fails');
st=await s.state(eid,'a');assert.equal(st.myTeam.permanentLocked,false,'failed submit does not lock');
await act('a','team.lock',{teamId:t1.id,locked:true});await act('a','team.lock',{teamId:t1.id,locked:false},'v13-unlock-mutable');
await s.upload(eid,'a',{projectId:p._id,revision:p.ddcRevision},{name:'e.pdf',bytes:PDF},'v13-upload-lock1');
const cover=await s.upload(eid,'a',{projectId:p._id,revision:p.ddcRevision+1},{name:'cover.png',bytes:PNG},'v13-upload-cover');
p=(await act('a','project.save',{...draft,coverFileId:cover.id,revision:p.ddcRevision+2})).project;
p=(await s.state(eid,'a')).project;
const sub=await act('a','project.submit',{revision:p.ddcRevision},'v13-submit-lock1');
assert.equal(sub.project.ddcPublicationStatus,'published');
await act('a','project.submit',{revision:p.ddcRevision},'v13-submit-lock1');
st=await s.state(eid,'a');
assert.equal(st.myTeam.permanentLocked,true,'submitted locks permanently');
const rawT=await db.collection('teams').findOne({_id:new ObjectId(t1.id)});assert.ok(rawT.ddcLockedAt,'ddcLockedAt set');
await assert.rejects(()=>act('a','team.lock',{teamId:t1.id,locked:false}),e=>e.status===409,'no unlock');
await assert.rejects(()=>act('a','team.edit',{teamId:t1.id,name:'NewName'}),e=>e.status===409,'no edit');
await assert.rejects(()=>act('a','team.transfer',{teamId:t1.id,user:'b'}),e=>e.status===409,'no transfer');
await assert.rejects(()=>act('b','team.leave',{teamId:t1.id}),e=>e.status===409,'no leave');
await assert.rejects(()=>act('admin','team.edit',{teamId:t1.id,name:'AdminName'}),e=>e.status===409,'admin no bypass');
await assert.rejects(()=>act('admin','team.lock',{teamId:t1.id,locked:false}),e=>e.status===409,'admin no unlock');
// candidate cancel still allowed on locked team
let xp=await s.state(eid,'x');
assert.ok(xp.pendingTeams.some(t=>t._id===t1.id),'pending team listed');
assert.equal(xp.pendingTeams.find(t=>t._id===t1.id).members,undefined,'pending view sanitized');
await act('x','team.cancel',{teamId:t1.id},'v13-cancel-locked');
assert.equal((await s.state(eid,'x')).pendingTeams.some(t=>t._id===t1.id),false,'cancel cleared');
// frozen registration baseline after submit
assert.ok(Array.isArray(st.registrationBaseline)&&st.registrationBaseline.length===2,'baseline for own team');
const ba=st.registrationBaseline.find(r=>r.user==='a');
assert.equal(ba.priorWork,'赛前A');assert.equal(ba.rdkPlan,'开发工具C');assert.equal(ba.onsiteWork,'现场B');assert.equal(ba.aiNativePlan,'AID');
assert.ok(ba.registrationId);assert.equal(ba.version,0);assert.ok(ba.capturedAt);assert.ok(ba.name);
assert.equal(['phone','email','org','experience','idea','hardwareNeeds','link'].some(k=>k in ba),false,'baseline whitelist');
await db.collection('registrations').updateOne({event,user:'a'},{$set:{'ddcApplication.priorWork':'改掉的'}});
assert.equal(st.registrationBaseline.find(r=>r.user==='a').priorWork,'赛前A','frozen not live');
assert.ok((await db.collection('projects').findOne({_id:new ObjectId(p._id)})).ddcRegistrationBaseline.length===2,'project freeze');
// project.save preserves frozen snapshot
p=(await act('a','project.save',{...draft,name:'Bot2',revision:st.project.ddcRevision})).project;
const rawP=await db.collection('projects').findOne({_id:new ObjectId(p._id)});
assert.ok(Array.isArray(rawP.ddcRegistrationBaseline)&&rawP.ddcRegistrationBaseline.length===2,'snapshot survives save');
// legacy: history-submitted but status reverted is still locked
const lt=new ObjectId();await db.collection('teams').insertOne({_id:lt,event,owner:'lg',members:[],name:'Legacy',description:'',complete:false,candidates:[],createdAt:new Date()});
await db.collection('projects').insertOne({_id:new ObjectId(),event,team:lt,name:'LegacyP',status:'draft',ddcPublicationStatus:'draft',ddcHistory:[{action:'submitted',actor:'lg',at:new Date()}],createdAt:new Date()});
await assert.rejects(()=>act('lg','team.edit',{teamId:String(lt),name:'L2'}),e=>e.status===409,'legacy history-submitted locked');
const lst=await s.state(eid,'lg');
assert.equal(lst.myTeam.permanentLocked,true,'legacy permanentLocked flag');
assert.deepEqual(lst.registrationBaseline,[],'legacy submitted without snapshot -> honest empty, not live values');
// legacy resubmit: history-submitted project can be completed and submitted again, but the
// missing snapshot stays missing — the live application is never retrofitted as history.
const lproj=(await act('lg','project.save',{...draft,name:'LegacyP2',punchline:'P',description:'D',technologies:['开发工具'],priorWork:'NEW',onsiteWork:'NEW',rdkPlan:'NEW',aiNativePlan:'NEW',revision:0})).project;
await s.upload(eid,'lg',{projectId:lproj._id,revision:lproj.ddcRevision},{name:'l.zip',bytes:ZIP},'v13-upload-legacy');
const lcover=await s.upload(eid,'lg',{projectId:lproj._id,revision:lproj.ddcRevision+1},{name:'cover.png',bytes:PNG},'v13-upload-legacy-cover');
await act('lg','project.save',{...draft,name:'LegacyP2',punchline:'P',description:'D',technologies:['开发工具'],priorWork:'NEW',onsiteWork:'NEW',rdkPlan:'NEW',aiNativePlan:'NEW',coverFileId:lcover.id,revision:lproj.ddcRevision+2});
const lproj2=(await s.state(eid,'lg')).project;
await act('lg','project.submit',{revision:lproj2.ddcRevision},'v13-submit-legacy2');
const lstate=await s.state(eid,'lg');
assert.deepEqual(lstate.registrationBaseline,[],'resubmit keeps legacy baseline unavailable');
assert.equal(await db.collection('projects').countDocuments({_id:new ObjectId(lproj._id),ddcRegistrationBaseline:{$exists:true}}),0,'no retroactive snapshot');
assert.equal(lstate.myTeam.permanentLocked,true,'legacy still locked');
// race accept vs submit
const t2=await act('e','team.create',{name:'RaceTeam'});
await act('x','team.apply',{teamId:t2.id,message:'race'});
const pr=(await act('e','project.save',{...draft,name:'RaceBot',revision:0})).project;
await s.upload(eid,'e',{projectId:pr._id,revision:pr.ddcRevision},{name:'r.pdf',bytes:PDF},'v13-upload-race');
const rcover=await s.upload(eid,'e',{projectId:pr._id,revision:pr.ddcRevision+1},{name:'cover.png',bytes:PNG},'v13-upload-race-cover');
await act('e','project.save',{...draft,name:'RaceBot',coverFileId:rcover.id,revision:pr.ddcRevision+2});
const prj=(await s.state(eid,'e')).project;
const race=await Promise.allSettled([act('e','team.accept',{teamId:t2.id,user:'x'}),act('e','project.submit',{revision:prj.ddcRevision})]);
assert.equal(race[1].status,'fulfilled','submit succeeds either way');
const membersNow=((await db.collection('teams').findOne({_id:new ObjectId(t2.id)})).members||[]);
assert.equal(membersNow.includes('x'),race[0].status==='fulfilled','accept/submit consistent');

// ---------- 2. recruitment / memberRoles / teamViews ----------
await assert.rejects(()=>act('f','team.create',{name:'Bad',recruitment:'x'.repeat(301)}),e=>e.status===400);
await assert.rejects(()=>act('f','team.create',{name:'Bad2',memberRoles:[{user:'f',role:'r'},{user:'f',role:'r2'}]}),e=>e.status===400);
await assert.rejects(()=>act('f','team.create',{name:'Bad3',memberRoles:[{user:'nobody',role:'r'}]}),e=>e.status===400);
await assert.rejects(()=>act('f','team.create',{name:'Bad4',memberRoles:[{user:'f',role:'r'.repeat(101)}]}),e=>e.status===400);
const t3=await act('f','team.create',{name:'Fields',description:'desc',recruitment:'招前端',memberRoles:[{user:'f',role:'队长兼硬件'}]});
let st3=await s.state(eid,'f');
assert.equal(st3.myTeam.recruitment,'招前端');
assert.deepEqual(st3.myTeam.members.map(m=>({user:m.user,role:m.role,skills:m.skills})),[{user:'f',role:'队长兼硬件',skills:['开发工具','Vision']}]);
assert.equal(st3.myTeam.booth,null);assert.equal(st3.myTeam.permanentLocked,false);
await act('p1','team.apply',{teamId:t3.id,message:'join fields'});
st3=await s.state(eid,'f');
assert.deepEqual(st3.myTeam.candidates,[{user:'p1',name:st3.myTeam.candidates[0].name,message:'join fields',skills:['开发工具','Vision'],org:'某大学'}]);
await assert.rejects(()=>act('x','team.edit',{teamId:t3.id,name:'Nope'}),e=>e.status===403,'member cannot edit');
await act('f','team.edit',{teamId:t3.id,name:'Fields2'});
st3=await s.state(eid,'f');
assert.equal(st3.myTeam.recruitment,'招前端','omitted recruitment preserved');
assert.equal(st3.myTeam.members[0].role,'队长兼硬件','omitted roles preserved');
await act('f','team.edit',{teamId:t3.id,name:'Fields2',recruitment:'招全栈',memberRoles:[{user:'f',role:'队长'}]});
st3=await s.state(eid,'f');
assert.equal(st3.myTeam.recruitment,'招全栈');assert.equal(st3.myTeam.members[0].role,'队长');
const pub=(await s.list(eid,'p1','teams',{q:'Fields2'})).items.find(i=>i._id===t3.id);
assert.equal(pub.recruitment,'招全栈','public sees recruitment');
assert.equal(pub.members,undefined,'public no members');assert.equal(pub.candidates,undefined,'public no candidates');
assert.equal(pub.applied,true);assert.equal(pub.permanentLocked,false);assert.equal(pub.booth,null);
const dump=JSON.stringify(await s.list(eid,'x','teams',{}));
assert.equal(dump.includes('+86 138'),false,'no phone in public list');
assert.equal(dump.includes('某大学'),false,'no org in public list');
assert.equal(dump.includes('赛前A'),false,'no application body in public list');

// ---------- 3. teams list filters, pendingTeams ----------
const t4=await act('g','team.create',{name:'FullTeam',recruitment:'满了'});
for(const u of ['h','i']){await act(u,'team.apply',{teamId:t4.id,message:'m'});await act('g','team.accept',{teamId:t4.id,user:u});}
await act('j','team.apply',{teamId:t4.id,message:'third'});await act('g','team.accept',{teamId:t4.id,user:'j'});
let items=(await s.list(eid,'x','teams',{})).items;
assert.equal(items.length,5,'all teams listed');
assert.equal((await s.list(eid,'x','teams',{q:'Fields2'})).items.length,1,'q by name');
assert.deepEqual((await s.list(eid,'x','teams',{q:'招'})).items.map(i=>i.name).sort(),['Fields2','LockOne'],'q by recruitment');
assert.equal((await s.list(eid,'x','teams',{q:'^F'})).items.length,0,'q literal not regex prefix');
assert.equal((await s.list(eid,'x','teams',{q:'F.*m'})).items.length,0,'q literal not regex star');
assert.equal((await s.list(eid,'x','teams',{q:'fields2'})).items.length,1,'q case-insensitive');
await assert.rejects(()=>s.list(eid,'x','teams',{q:'x'.repeat(101)}),e=>e.status===400,'q bounded');
await assert.rejects(()=>s.list(eid,'x','teams',{onlyOpen:'yes'}),e=>e.status===400,'boolean strict');
items=(await s.list(eid,'x','teams',{onlyOpen:'true'})).items;
assert.deepEqual(items.map(i=>i.name),['Fields2'],'onlyOpen excludes full and locked');
items=(await s.list(eid,'p1','teams',{applied:'true'})).items;
assert.deepEqual(items.map(i=>i.name),['Fields2'],'applied filter');
const page1=await s.list(eid,'x','teams',{q:'招',page:1,limit:1});
assert.equal(page1.pagination.total,2,'filter before pagination');assert.equal(page1.items.length,1);
const stp=await s.state(eid,'p1');
assert.ok(Array.isArray(stp.pendingTeams));
const pend=stp.pendingTeams.find(t=>t._id===t3.id);
assert.equal(pend.name,'Fields2');assert.equal(pend.recruitment,'招全栈');assert.ok(typeof pend.ownerName==='string'&&pend.ownerName.length>0);
assert.equal(pend.members,undefined);assert.equal(pend.candidates,undefined);assert.equal(pend.owner,undefined);

// ---------- 4. assignment snapshot: frozen baseline + booth ----------
await act('admin','team.setBooth',{teamId:t1.id,code:' a-01 ',zone:' 东厅 '});
st=await s.state(eid,'a');
assert.deepEqual(st.myTeam.booth,{code:'A-01',zone:'东厅'},'booth normalized');
for(let i=0;i<8;i++){const r=await db.collection('registrations').findOne({event,user:'j'+i});await act('admin','judge.assignRole',{user:'j'+i,group:i<4?'A':'B',transfer:{confirm:true,registrationId:String(r._id),version:r.ddcVersion||0}});}
await act('admin','judge.assignProject',{projectId:p._id,round:'prelim',groups:['A','B']});
const asg=await db.collection('ddc_judging_assignments').findOne({event,project:new ObjectId(p._id)});
assert.equal(asg.snapshot.booth.code,'A-01','snapshot carries booth at assign time');
assert.equal(asg.snapshot.registrationBaseline.length,2,'snapshot carries baseline');
assert.equal(asg.snapshot.registrationBaseline.find(r=>r.user==='a').rdkPlan,'开发工具C');
let jst=await s.state(eid,'j0');
let ja=jst.assignments.find(a=>String(a.project)===String(p._id));
assert.equal(ja.snapshot.registrationBaseline.length,2,'judge sees snapshot baseline');
assert.equal(ja.snapshot.booth.code,'A-01');
assert.equal(JSON.stringify(jst).includes('+86 138'),false,'judge payload no phone');
assert.equal(JSON.stringify(jst).includes('某大学'),false,'judge payload no org');
// live current booth without mutating frozen evidence
await act('admin','team.setBooth',{teamId:t1.id,code:'B-99',zone:'西厅'});
jst=await s.state(eid,'j0');
ja=jst.assignments.find(a=>String(a.project)===String(p._id));
assert.equal(ja.snapshot.booth.code,'A-01','snapshot booth frozen');
assert.deepEqual(ja.booth,{code:'B-99',zone:'西厅'},'assignment exposes current booth');
const rl=await s.reviewList(eid,'admin',{});
assert.deepEqual(rl.items.find(r=>r.project===String(p._id)).booth,{code:'B-99',zone:'西厅'},'task list current booth');
const alist=await s.list(eid,'admin','assignments',{});
const arow=alist.items.find(r=>String(r.project)===String(p._id));
assert.deepEqual(arow.booth,{code:'B-99',zone:'西厅'});
assert.equal(arow.snapshot.booth.code,'A-01');
// existing assignment missing baseline is not fabricated
await db.collection('ddc_judging_assignments').updateOne({event,project:new ObjectId(p._id)},{$unset:{'snapshot.registrationBaseline':'','snapshot.booth':''}});
jst=await s.state(eid,'j0');
ja=jst.assignments.find(a=>String(a.project)===String(p._id));
assert.equal(ja.snapshot.registrationBaseline,undefined,'no fabricated baseline');
assert.equal(ja.snapshot.booth,undefined,'no fabricated snapshot booth');
assert.deepEqual(ja.booth,{code:'B-99',zone:'西厅'},'current booth still live');
// participant sees only own team baseline
const stb=await s.state(eid,'g');
assert.equal(stb.registrationBaseline.find(r=>r.user==='g').user,'g');
assert.equal(stb.registrationBaseline.length,4,'full team baseline members');

// ---------- 5. team.setBooth rules ----------
await assert.rejects(()=>act('a','team.setBooth',{teamId:t3.id,code:'X-1'}),e=>e.status===403,'participant denied');
await assert.rejects(()=>act('j0','team.setBooth',{teamId:t3.id,code:'X-1'}),e=>e.status===403,'judge denied');
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t3.id,code:'b'.repeat(31)}),e=>e.status===400,'code max 30');
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t3.id,code:'A B!'}),e=>e.status===400,'code format');
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t3.id,code:'E-01',zone:'z'.repeat(31)}),e=>e.status===400,'zone max 30');
await act('admin','team.setBooth',{teamId:t3.id,code:'c-01',zone:'东厅'});
assert.equal((await s.state(eid,'f')).myTeam.booth.code,'C-01');
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t4.id,code:'C- 01'}),e=>e.status===400,'inner space rejected');
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t4.id,code:'C-01'}),e=>e.status===409||e.code===11000,'duplicate code per event');
const ot=new ObjectId();await db.collection('teams').insertOne({_id:ot,event:other,owner:'admin',members:[],name:'OtherEv',candidates:[]});
await s.mutate(String(other),'admin','team.setBooth',{teamId:String(ot),code:'C-01'},'v13-booth-otherev');
assert.equal((await s.list(String(other),'admin','teams',{})).items.find(i=>i._id===String(ot)).booth.code,'C-01','unique per event only');
// setBooth allowed after permanent lock (logistics)
await act('admin','team.setBooth',{teamId:t1.id,code:'B-99',zone:'西厅'},'v13-booth-locked');
await act('admin','team.setBooth',{teamId:t4.id,code:'D-01'});
assert.equal((await s.state(eid,'g')).myTeam.booth.zone,'','zone optional');
await act('admin','team.setBooth',{teamId:t3.id,code:'  '},'v13-booth-clear');
assert.equal((await s.state(eid,'f')).myTeam.booth,null,'empty code clears');
// resubmit of a reverted-but-already-submitted project preserves FIRST baseline and lock timestamp
const rt=new ObjectId();await db.collection('projects').updateOne({event,team:new ObjectId(t2.id)},{$set:{status:'draft',ddcPublicationStatus:'draft'}});
const raceProj=(await s.state(eid,'e')).project;
const firstBaseline=(await db.collection('projects').findOne({_id:new ObjectId(raceProj._id)})).ddcRegistrationBaseline;
const firstLockAt=(await db.collection('teams').findOne({_id:new ObjectId(t2.id)})).ddcLockedAt;
await db.collection('registrations').updateOne({event,user:'e'},{$set:{'ddcApplication.rdkPlan':'RESUBMIT-LEAK'}});
const rsub=await act('e','project.submit',{revision:raceProj.ddcRevision},'v13-submit-resubmit');
const rdoc=await db.collection('projects').findOne({_id:new ObjectId(rsub.project._id)});
assert.deepEqual(rdoc.ddcRegistrationBaseline,firstBaseline,'FIRST baseline preserved on resubmit');
assert.equal((await db.collection('teams').findOne({_id:new ObjectId(t2.id)})).ddcLockedAt.getTime(),firstLockAt.getTime(),'original ddcLockedAt preserved');
// onlyOpen also excludes manually completed teams, and combines with ?team=
const t5=await act('p1','team.create',{name:'DoneTeam'});
await db.collection('teams').updateOne({_id:new ObjectId(t5.id)},{$set:{complete:true}});
assert.deepEqual((await s.list(eid,'x','teams',{onlyOpen:'true'})).items.map(i=>i.name),['Fields2'],'onlyOpen excludes complete');
assert.equal((await s.list(eid,'x','teams',{team:t5.id,onlyOpen:'true'})).items.length,0,'?team + onlyOpen combines');
assert.equal((await s.list(eid,'x','teams',{team:t3.id,onlyOpen:'true'})).items.length,1,'?team + onlyOpen still matches open');
// V13 x organiser overrides: removeMember/disband are admin-only, work on manually locked
// unsubmitted teams, and are denied on permanently locked teams (incl. legacy history).
await db.collection('userprofiles').insertOne({userId:'rm1',lastName:'姓rm1',firstName:'名'});
await db.collection('registrations').insertOne({event,user:'rm1',status:'confirmed',ddcApplication:app({name:'rm1'})});
const rt2=await act('d','team.create',{name:'RmTeam'});
await act('rm1','team.apply',{teamId:rt2.id,message:'rm'});await act('d','team.accept',{teamId:rt2.id,user:'rm1'});
await assert.rejects(()=>act('d','team.removeMember',{teamId:rt2.id,user:'rm1'}),e=>e.status===403,'captain cannot removeMember');
await assert.rejects(()=>act('d','team.disband',{teamId:rt2.id}),e=>e.status===403,'captain cannot disband');
await act('d','team.lock',{teamId:rt2.id,locked:true});
assert.equal((await act('admin','team.removeMember',{teamId:rt2.id,user:'rm1'})).id,rt2.id,'admin removeMember on manually locked unsubmitted');
const disbanded=await act('admin','team.disband',{teamId:rt2.id});
assert.equal(disbanded.disbanded,true,'admin disband on manually locked unsubmitted');
assert.equal(disbanded.disbanded,true,'admin disband on manually locked unsubmitted');
await assert.rejects(()=>act('admin','team.removeMember',{teamId:t1.id,user:'b'}),e=>e.status===409,'removeMember denied on permanent lock');
await assert.rejects(()=>act('admin','team.disband',{teamId:t1.id}),e=>e.status===409,'disband denied on permanent lock');
const lt2=new ObjectId();await db.collection('teams').insertOne({_id:lt2,event,owner:'lg',members:['x'],name:'LegacyDis',description:'',complete:false,candidates:[],createdAt:new Date()});
await db.collection('projects').insertOne({_id:new ObjectId(),event,team:lt2,name:'LegacyDisP',status:'draft',ddcPublicationStatus:'draft',ddcHistory:[{action:'submitted',actor:'lg',at:new Date()}],createdAt:new Date()});
await assert.rejects(()=>act('admin','team.removeMember',{teamId:String(lt2),user:'x'}),e=>e.status===409,'removeMember denied on legacy history lock');
await assert.rejects(()=>act('admin','team.disband',{teamId:String(lt2)}),e=>e.status===409,'disband denied on legacy history lock');
// revoked admin cannot replay a stored setBooth result
await act('admin','team.setBooth',{teamId:t5.id,code:'Z-01',zone:'北厅'},'v13-booth-revoke');
await db.collection('events').updateOne({_id:event},{$set:{owner:'nobody',organisers:[]}});
await assert.rejects(()=>act('admin','team.setBooth',{teamId:t5.id,code:'Z-01',zone:'北厅'},'v13-booth-revoke'),e=>e.status===403,'revoked admin cannot replay');

console.log('PASS v13 flow: permanent lock, recruitment/memberRoles, list filters/pendingTeams, frozen registration baseline + snapshot, booth rules');
}finally{await db.dropDatabase();await client.close()}})().catch(e=>{console.error(e);process.exitCode=1});
