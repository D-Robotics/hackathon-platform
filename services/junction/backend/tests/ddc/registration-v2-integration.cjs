const assert = require('node:assert/strict'), mongoose = require('mongoose')
;(async()=>{
 const uri=process.env.REGISTRATION_V2_TEST_MONGODB_URI
 if(!uri || !uri.includes('127.0.0.1:27181/ddc_api_test_registration_v2_')) throw Error('Refuse non-test DB')
 await mongoose.connect(uri,{})
 const db=mongoose.connection.db
 try {
  await db.dropDatabase()
  const service=require('../../modules/ddc/service')(db,mongoose.connection.client);await service.init()
  const terms=require('../../../shared/registration-terms.json')
  const cols=require('../../modules/ddc/export-columns')
  const event=new mongoose.mongo.ObjectId()
  await db.collection('events').insertOne({_id:event,slug:'registration-v2',owner:'admin',organisers:[],published:true,registrationStartTime:new Date(0),registrationEndTime:new Date(Date.now()+86400000)})
  await db.collection('userprofiles').insertMany(['admin','applicant','history'].map(userId=>({userId,firstName:userId,email:'',registrations:[]})))
  const form={schemaVersion:2,ageGroup:'18—30 岁',name:'选手',phone:'13800000000',email:'player@example.com',position:'自动化专业',skills:['软件开发'],experience:'小车实践',link:'作品 https://example.com/player',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',rdkExperience:'做过 开发工具 实机项目',team:'已有意向伙伴',teamInfo:'未定，2人',projectBasis:'暂无项目（从零开发或现场组队）',idea:'先找队友，再定方向',hardwareNeeds:'待组队后确认',city:'杭州',travel:'需要往返交通及统一住宿',travelCost:'0',attendance:'无法全程参加',attendanceReason:'周日上午有考试，预计 活动第二天中午后能到场',truthConsent:true,dataConsent:true,publicityConsent:true,privacyConsent:false,privacyConsentVersion:terms.version}
  let version=0,n=0;const run=(cmd,data)=>service.run('registration-v2','applicant',cmd,{...data,version},'registration-v2-test-'+(++n))
  const draft=await run('draft',form);version=draft.version
  assert.equal((await service.mine('registration-v2','applicant')).application.city,undefined)
  await db.collection('registrations').updateOne({event,user:'applicant'},{$set:{'ddcApplication.city':'杭州','ddcApplication.travel':'需要往返交通及统一住宿','ddcApplication.travelCost':0}})
  const {city,travel,travelCost,rdkExperience,...nextForm}=form
  const updated=await run('draft',nextForm);version=updated.version
  assert.equal((await service.mine('registration-v2','applicant')).application.city,'杭州')
  // A new client no longer sends the retired combined question; the stored answer survives.
  assert.equal((await service.mine('registration-v2','applicant')).application.rdkExperience,'做过 开发工具 实机项目')
  await assert.rejects(()=>run('draft',{name:'旧页面'}),e=>e.apiCode==='FORM_VERSION_CHANGED')
  // A checked policy with a stale version is refused on drafts as on submissions:
  // an older checked draft must never silently re-consent to the current policy.
  await assert.rejects(()=>run('draft',{...nextForm,privacyConsent:true,privacyConsentVersion:'2030-10-29'}),e=>e.status===400&&/刷新/.test(e.message))
  await assert.rejects(()=>run('submit',{...nextForm,privacyConsent:true,privacyConsentVersion:'2030-10-29'}),e=>e.status===400&&/刷新/.test(e.message))
  await assert.rejects(()=>run('submit',{...nextForm,roboticsExperience:''}),e=>e.status===400)
  // The retired three confirmations a client keeps sending do not substitute for the policy.
  await assert.rejects(()=>run('submit',{...nextForm}),e=>e.status===400&&/个人信息保护协议/.test(e.message))
  const submitted=await run('submit',{...nextForm,privacyConsent:true});version=submitted.version
  const record=await db.collection('registrations').findOne({event,user:'applicant'})
  assert.equal(record.ddcApplication.ageGroup,'18—30 岁');assert.equal(record.status,'pending');assert.equal(record.ddcApplication.email,'player@example.com');assert.equal(record.ddcApplication.position,'自动化专业');assert.equal(record.ddcApplication.rdkUsage,'用开发工具做过项目');assert.equal(record.ddcApplication.rdkExperience,'做过 开发工具 实机项目');assert.equal(record.ddcApplication.travelCost,0)
  assert.ok(record.ddcApplication.privacyConsentAt);assert.equal(record.ddcApplication.privacyConsentVersion,terms.version);assert.equal('confirmedAt' in record.ddcApplication,false)
  // Client-forged retired consents never reach a record that did not already carry them.
  for(const key of ['truthConsent','dataConsent','publicityConsent']) assert.equal(key in record.ddcApplication,false)
  // The attendance reason is visible to reviewers and in the CSV.
  const detail=await service.detail('registration-v2','admin',String(record._id));assert.equal(detail.details.ageGroup,'18—30 岁');assert.equal(detail.details.teamInfo,'未定，2人');assert.equal(detail.details.attendanceReason,'周日上午有考试，预计 活动第二天中午后能到场')
  const row=cols.row(record)
  assert.equal(row[cols.headers.indexOf('参赛时间说明')],'周日上午有考试，预计 活动第二天中午后能到场')
  assert.equal(row[cols.headers.indexOf('个人信息保护确认')],'已确认（个人信息保护协议）')
  assert.equal(row[cols.headers.indexOf('个人信息保护确认版本')],terms.version)
  assert.ok(row[cols.headers.indexOf('个人信息保护确认时间')])
  assert.equal(row[cols.headers.indexOf('真实性与报名审核确认（原表单）')],'')
  assert.equal(cols.headers.includes('往返交通预估费用（元）'),false)
  assert.equal((await service.mine('registration-v2','applicant')).application.schemaVersion,2)
  // Switching to full attendance on a withdrawn application drops the inapplicable reason.
  await run('withdraw',{});const withdrawn=await db.collection('registrations').findOne({event,user:'applicant'});version=withdrawn.ddcVersion
  const resubmitted=await run('submit',{...nextForm,attendance:'计划全程参加',privacyConsent:true});version=resubmitted.version
  const finalRecord=await db.collection('registrations').findOne({event,user:'applicant'})
  assert.equal(finalRecord.status,'pending');assert.equal('attendanceReason' in finalRecord.ddcApplication,false)
  // --- A historical draft carrying the retired consents and its own confirmedAt ---
  const oldConfirmedAt='2030-10-20T08:00:00.000Z'
  const seededApp={schemaVersion:2,ageGroup:'18—30 岁',name:'老选手',phone:'13800000002',email:'history@example.com',skills:['嵌入式'],experience:'旧经历',link:'主页 https://example.com/history',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',team:'寻找队友',projectBasis:'暂无项目（从零开发或现场组队）',idea:'旧想法',hardwareNeeds:'无',attendance:'需根据正式日程确认',truthConsent:true,dataConsent:true,publicityConsent:true,confirmedAt:oldConfirmedAt,rdkExperience:'做过 开发工具 实机项目',city:'南京',travel:'交通与住宿均自行安排'}
  const historyForm={...seededApp,attendanceReason:'活动第二天下午才能到场',privacyConsent:true,privacyConsentVersion:terms.version}
  delete historyForm.confirmedAt
  await db.collection('registrations').insertOne({_id:new mongoose.mongo.ObjectId(),event,user:'history',status:'incomplete',createdAt:new Date(),ddcVersion:3,ddcApplication:seededApp})
  let hn=0;const runH=(cmd,data)=>service.run('registration-v2','history',cmd,{...data,version:3},'registration-v2-history-'+(++hn))
  // The stored old three do not satisfy the new policy on their own.
  await assert.rejects(()=>runH('submit',{...historyForm,privacyConsent:false,privacyConsentVersion:terms.version}),e=>e.status===400&&/个人信息保护协议/.test(e.message))
  await runH('draft',historyForm)
  const historyRow=await db.collection('registrations').findOne({event,user:'history'})
  assert.equal(historyRow.ddcApplication.truthConsent,true);assert.equal(historyRow.ddcApplication.confirmedAt,oldConfirmedAt)
  const historySubmit=await service.run('registration-v2','history','submit',{...historyForm,version:historyRow.ddcVersion},'registration-v2-history-submit')
  const historyRecord=await db.collection('registrations').findOne({event,user:'history'})
  assert.equal(historyRecord.status,'pending')
  // Draft and submit keep the historical confirmations and their original time untouched.
  for(const key of ['truthConsent','dataConsent','publicityConsent']) assert.equal(historyRecord.ddcApplication[key],true)
  assert.equal(historyRecord.ddcApplication.confirmedAt,oldConfirmedAt)
  assert.ok(historyRecord.ddcApplication.privacyConsentAt);assert.notEqual(historyRecord.ddcApplication.privacyConsentAt,oldConfirmedAt)
  assert.equal(historyRecord.ddcApplication.attendanceReason,'活动第二天下午才能到场')
  const historyDetail=await service.detail('registration-v2','admin',String(historyRecord._id))
  assert.equal(historyDetail.details.publicityConsent,true);assert.equal(historyDetail.details.confirmedAt,oldConfirmedAt)
  const historyCsv=cols.row(historyRecord)
  assert.equal(historyCsv[cols.headers.indexOf('公开项目展示与宣传授权（原表单）')],'已确认')
  assert.equal(historyCsv[cols.headers.indexOf('授权确认时间（原表单）')],cols.row({ddcApplication:{confirmedAt:oldConfirmedAt}})[cols.headers.indexOf('授权确认时间（原表单）')])
  assert.equal(historyCsv[cols.headers.indexOf('个人信息保护确认')],'已确认（个人信息保护协议）')
  console.log('PASS registration v2 integration: draft, server validation, version-gated policy, retired consents preserved and never forged, attendance reason in detail and CSV, hidden reason dropped, admin detail, reload')
 } finally {await mongoose.disconnect()}
})().catch(e=>{console.error(e);process.exit(1)})
