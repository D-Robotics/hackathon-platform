const assert = require('node:assert/strict')
const {validate,view}=require('../../modules/ddc/application')
const terms=require('../../../shared/registration-terms.json')
const form={schemaVersion:2,ageGroup:'18—30 岁',name:'测试者',phone:'13800000000',email:'test@example.com',position:'嵌入式工程师',skills:['软件开发'],experience:'机器人实践',link:'作品 https://example.com/demo',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',team:'寻找队友',projectBasis:'暂无项目（从零开发或现场组队）',idea:'探索方向',hardwareNeeds:'待组队后确认',city:'示例城市',travel:'交通与住宿均自行安排',attendance:'计划全程参加',privacyConsent:true,privacyConsentVersion:terms.version}
const out=validate(form,{},true);assert.equal(out.schemaVersion,2);assert.equal(out.email,'test@example.com');assert.equal(out.position,'嵌入式工程师')
// 新提交只生成政策确认时间，不再生成含义不明的 confirmedAt；客户端带来的时间不被采信。
assert.ok(out.privacyConsentAt);assert.equal(out.privacyConsentVersion,terms.version);assert.equal('confirmedAt' in out,false)
assert.notEqual(validate({...form,privacyConsentAt:'2000-01-01T00:00:00.000Z'},{},true).privacyConsentAt,'2000-01-01T00:00:00.000Z')
assert.equal('privacyConsentAt' in validate({...form,privacyConsentAt:'2000-01-01T00:00:00.000Z'},{},false),false)
for(const key of ['email','link','rdkUsage','roboticsExperience']) assert.throws(()=>validate({...form,[key]:''},{},true))
// 单一政策：未勾选不能提交，旧三项 true 不能替代，错误版本同样拒绝。
assert.throws(()=>validate({...form,privacyConsent:false},{},true),/个人信息保护协议/)
assert.throws(()=>validate({...form,privacyConsent:false,truthConsent:true,dataConsent:true,publicityConsent:true},{},true),/个人信息保护协议/)
assert.throws(()=>validate({...form,privacyConsentVersion:'2030-10-29'},{},true),/刷新/)
// 草稿也不允许旧版本带勾选静默升级；未勾选草稿可自由保存。
assert.throws(()=>validate({...form,privacyConsentVersion:'2030-10-29'},{},false),/刷新/)
assert.equal(validate({...form,privacyConsent:false,privacyConsentVersion:'2030-10-29'},{},false).privacyConsent,false)
assert.equal(validate({...form,privacyConsent:false},{},false).privacyConsentVersion,terms.version)
assert.throws(()=>validate({...form,rdkUsage:'都用过'},{},true),/开发板/)
assert.throws(()=>validate({...form,roboticsExperience:'老手'},{},true),/机器人项目/)
// 机器人经验旧第四档：原值照常保存与提交（未改动的旧草稿、旧客户端），只有未知值被拒。
assert.equal(validate({...form,roboticsExperience:'独立完成或主导过机器人项目'},{},false).roboticsExperience,'独立完成或主导过机器人项目')
assert.equal(validate({...form,roboticsExperience:'独立完成或主导过机器人项目'},{},true).roboticsExperience,'独立完成或主导过机器人项目')
assert.equal(validate({...form,link:'Demo https://example.com\n代码 https://github.com/test/demo'},{},true).link.includes('github.com'),true)
assert.throws(()=>validate({...form,link:'javascript:alert(1)'},{},true))
assert.equal(validate({...form,name:'',privacyConsent:false},{},false).privacyConsent,false)
console.log('PASS registration v2: conditional questions, required email and links, separate experience questions, single version-checked policy, drafts')

// 参赛安排：不能全程/还需确认必须说明时间；全程不需要，提交时清掉不适用的原因，草稿保留。
assert.throws(()=>validate({...form,attendance:'无法全程参加'},{},true),/参赛时间说明/)
assert.throws(()=>validate({...form,attendance:'需根据正式日程确认',attendanceReason:'  '},{},true),/参赛时间说明/)
assert.equal(validate({...form,attendance:'无法全程参加',attendanceReason:'周六下午才能到场'},{},true).attendanceReason,'周六下午才能到场')
assert.throws(()=>validate({...form,attendance:'需根据正式日程确认',attendanceReason:'x'.repeat(501)},{},true),/过长/)
assert.equal('attendanceReason' in validate({...form,attendanceReason:'不应随全程提交保留'},{},true),false)
assert.equal(validate({...form,attendanceReason:'草稿中保留，重新选择可恢复'},{},false).attendanceReason,'草稿中保留，重新选择可恢复')
console.log('PASS registration v2: attendance reason required for partial or unconfirmed attendance only')

// The retired combined question stays answerable for already-open clients and is never required.
const legacy=validate({...form,rdkExperience:'做过 开发工具 实机项目'},{},true)
assert.equal(legacy.rdkExperience,'做过 开发工具 实机项目')
assert.equal('rdkExperience' in validate(form,{},true),false)
assert.throws(()=>validate({...form,rdkExperience:'x'.repeat(3001)},{},true))
console.log('PASS registration v2: retired rdkExperience passes through when sent, absent otherwise, length-limited')

const {city,travel,departureCity,travelCost,specialNeeds,...newForm}=form
const noTravel=validate(newForm,{},true)
for(const key of ['city','travel','departureCity','travelCost','specialNeeds'])assert.equal(Object.hasOwn(noTravel,key),false,`${key} must not be collected`)
console.log('PASS signup does not require or collect travel information')

assert.throws(()=>validate({...form,ageGroup:''},{},true), /年龄段/)
for(const ageGroup of ['18 岁以下','未满 14 岁','14—17 岁','18—30 岁','30 岁以上']) assert.equal(validate({...form,ageGroup,guardianPhone:'13800000001'},{},true).ageGroup,ageGroup)
assert.throws(()=>validate({...form,ageGroup:'17 岁'}, {}, true))
console.log('PASS age group required and limited to supported categories')

assert.throws(()=>validate({...form,ageGroup:'14—17 岁',guardianPhone:''},{},true), /监护人联系电话/)
assert.equal(validate({...form,ageGroup:'14—17 岁',guardianPhone:'13800000001'},{},true).guardianPhone,'13800000001')

// 旧 schema（无 schemaVersion）路径同样要求新政策，且同样只在版本匹配时存储勾选。
const legacyForm={name:'旧客户端',phone:'13800000000',experience:'经验',idea:'想法',priorWork:'基础',onsiteWork:'现场',rdkPlan:'开发工具',aiNativePlan:'AI',hardwareNeeds:'设备',skills:['开发工具'],team:'寻找队友',attendance:'计划全程参加',consent:true,email:'legacy@example.com',privacyConsent:true,privacyConsentVersion:terms.version}
const legacyOut=validate(legacyForm,{},true)
assert.equal(legacyOut.privacyConsent,true);assert.equal(legacyOut.privacyConsentVersion,terms.version);assert.ok(legacyOut.privacyConsentAt);assert.equal('confirmedAt' in legacyOut,false)
assert.throws(()=>validate({...legacyForm,privacyConsent:false},{},true),/个人信息保护协议/)
assert.throws(()=>validate({...legacyForm,consent:true,privacyConsentVersion:'2030-10-29'},{},true),/刷新/)
assert.throws(()=>validate({...legacyForm,privacyConsentVersion:'2030-10-29'},{},false),/刷新/)
console.log('PASS legacy schema path requires the same single policy and matching version')

// 报名表回显：新用户不再预填社区昵称和组队意向，须本人填写；联系邮箱仍从账号带入。
const newcomer={firstName:'社区昵称',lastName:'',email:'x@example.com'}
const fresh=view(newcomer,null)
assert.equal(fresh.application.name,'');assert.equal(fresh.application.team,'');assert.equal(fresh.application.email,'x@example.com')
// 已保存的报名记录原样保留本人填写的姓名与组队意向，不被新默认值覆盖。
const kept=view(newcomer,{_id:'reg-1',ddcApplication:{name:'已填写姓名',team:'已有意向伙伴'}})
assert.equal(kept.application.name,'已填写姓名');assert.equal(kept.application.team,'已有意向伙伴')
console.log('PASS registration v2: view prefills email only, keeps stored name and team answers')
