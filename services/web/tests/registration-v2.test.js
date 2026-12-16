import { expect, it } from 'vitest'
import { formFrom, submitErrors, draftErrors, PRIVACY_VERSION, STEPS } from '../src/lib/application'
const base = () => ({ ...formFrom({}), ageGroup:'18—30 岁', name:'报名者', phone:'13800000000', email:'apply@example.com', skills:['软件开发'],experience:'做过小车',link:'作品 https://example.com/demo',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',team:'寻找队友',projectBasis:'暂无项目（从零开发或现场组队）',idea:'想加入机器人队',hardwareNeeds:'待组队后确认',city:'示例城市',travel:'交通与住宿均自行安排',attendance:'计划全程参加',privacyConsent:true })
it('submits the new-project branch without the old four separate plans',()=>{expect(submitErrors(base(),true)).toEqual({})})
it('requires email and at least one link for new applicants',()=>{const f={...base(),email:'',link:''};expect(submitErrors(f,true)).toMatchObject({email:expect.any(String),link:expect.any(String)});expect(submitErrors({...f,email:'apply@example.com',link:'看看 https://example.com'},true)).toEqual({});expect(submitErrors({...f,email:'apply@example.com',link:'javascript:alert(1)'},true)).toHaveProperty('link')})
it('asks 开发工具 usage and robotics experience as two separate required questions',()=>{const f={...base(),rdkUsage:'',roboticsExperience:''};expect(submitErrors(f,true)).toMatchObject({rdkUsage:expect.any(String),roboticsExperience:expect.any(String)});expect(submitErrors({...base(),rdkUsage:'都用过'},true)).toMatchObject({rdkUsage:'请选择有效选项'})})
it('retains the retired combined experience answer of an older draft without requiring it',()=>{const f={...base(),rdkExperience:'做过 开发工具 实机项目'};expect(formFrom({schemaVersion:2,rdkExperience:'做过 开发工具 实机项目'}).rdkExperience).toBe('做过 开发工具 实机项目');expect(submitErrors(f,true)).toEqual({});expect(draftErrors({...formFrom({}),rdkExperience:'x'.repeat(3001)})).not.toHaveProperty('rdkExperience')})
it('requires the selected project and team branches only',()=>{const f={...base(),team:'已有意向伙伴',projectBasis:'已有项目或半成品',idea:''};expect(submitErrors(f,true)).toMatchObject({teamInfo:expect.any(String),projectPlan:expect.any(String)});expect(submitErrors({...f,teamInfo:'未定，2人',projectPlan:'现状、现场计划、开发工具及AI工具'},true)).toEqual({})})
it('accepts multiple annotated links and checks each unsafe URL',()=>{expect(draftErrors({...base(),link:'小车 https://github.com/a/b\n演示 https://example.com/demo'})).toEqual({});expect(draftErrors({...base(),link:'javascript:alert(1)'})).toHaveProperty('link')})
it('requires the single privacy policy confirmation; the retired three never substitute',()=>{const e=submitErrors({...base(),privacyConsent:false},true);expect(Object.keys(e)).toEqual(['privacyConsent']);expect(e.privacyConsent).toBe('请阅读并确认个人信息保护协议')
 // 旧三项不再是表单字段：带上旧值也不能弥补未勾选的新政策。
 expect(Object.keys(submitErrors({...base(),privacyConsent:false,truthConsent:true,dataConsent:true,publicityConsent:true},true))).toEqual(['privacyConsent'])
 // 确认提交一步只含这一题。
 expect(STEPS.at(-1).fields).toEqual(['privacyConsent'])})
it('restores a checked policy only from the matching version, never from the old consents',()=>{expect(formFrom({schemaVersion:2,privacyConsent:true,privacyConsentVersion:PRIVACY_VERSION}).privacyConsent).toBe(true)
 expect(formFrom({schemaVersion:2,privacyConsent:true,privacyConsentVersion:'2030-10-29'}).privacyConsent).toBe(false)
 expect(formFrom({schemaVersion:2,truthConsent:true,dataConsent:true,publicityConsent:true}).privacyConsent).toBe(false)
 expect(formFrom({schemaVersion:2}).privacyConsentVersion).toBe(PRIVACY_VERSION)})
it('asks why the applicant cannot attend the whole event, and only then',async()=>{const f={...base(),attendance:'无法全程参加'}
 expect(submitErrors({...f,attendanceReason:'  '})).toHaveProperty('attendanceReason','请填写参赛时间说明')
 expect(submitErrors({...base(),attendance:'需根据正式日程确认',attendanceReason:''})).toHaveProperty('attendanceReason')
 expect(submitErrors({...f,attendanceReason:'周六有期末考试，预计 活动第二天中午后能到场'})).toEqual({})
 expect(submitErrors({...base(),attendanceReason:''})).toEqual({})
 // 选项显示顺序：可以全程参加、无法全程参加、还需确认时间（存储枚举不变）。
 expect((await import('../src/lib/application')).ATTENDANCE_OPTIONS).toEqual(['计划全程参加','无法全程参加','需根据正式日程确认'])
 expect(base().attendanceReason).toBe('')})
it('caps the attendance reason at 500 characters',()=>{const f={...base(),attendance:'需根据正式日程确认'}
 expect(draftErrors({...f,attendanceReason:'x'.repeat(500)})).not.toHaveProperty('attendanceReason')
 expect(draftErrors({...f,attendanceReason:'x'.repeat(501)})).toHaveProperty('attendanceReason','不能超过 500 字')})

it('labels legacy ideas without implying the applicant has no project', async () => {
 const { applicationLabel } = await import('../src/lib/application')
 expect(applicationLabel('idea', {})).toBe('项目想法与开发方向')
 expect(applicationLabel('idea', {schemaVersion:1})).toBe('项目想法与开发方向')
 expect(applicationLabel('rdkPlan', {})).toBe('开发工具 使用计划（旧版）')
 expect(applicationLabel('rdkExperience', {})).toBe('开发工具 / 机器人开发经验（原表单）')
 expect(applicationLabel('idea', {schemaVersion:2})).toBe('你想在黑客松做什么？')
})

it('does not ask or validate travel information for new applicants',async()=>{const {FORM_FIELDS,STEPS}=await import('../src/lib/application');for(const key of ['city','travel','departureCity','travelCost','specialNeeds'])expect(FORM_FIELDS.map(f=>f.key)).not.toContain(key);expect(STEPS.flatMap(s=>s.fields)).toContain('attendance');const f=base();delete f.city;delete f.travel;expect(submitErrors(f)).toEqual({})})

it('requires age group first with three choices and retains project branch values', async()=>{const {FORM_FIELDS,STEPS,FIELD_BY_KEY}=await import('../src/lib/application');expect(STEPS[0].fields[0]).toBe('ageGroup');expect(FIELD_BY_KEY.ageGroup.options).toEqual(['18 岁以下','18—30 岁','30 岁以上']);expect(submitErrors({...base(),ageGroup:''})).toHaveProperty('ageGroup');expect(submitErrors({...base(),ageGroup:'18—30 岁'})).not.toHaveProperty('ageGroup');expect(FIELD_BY_KEY.projectBasis.options).toContain('已有项目或半成品')})

it('requires guardian phone for every under-18 applicant, including legacy age values',()=>{for(const ageGroup of ['18 岁以下','未满 14 岁','14—17 岁']){expect(submitErrors({...base(),ageGroup,guardianPhone:''})).toHaveProperty('guardianPhone');expect(submitErrors({...base(),ageGroup,guardianPhone:'13800000001'})).not.toHaveProperty('guardianPhone')}expect(submitErrors({...base(),ageGroup:'18—30 岁',guardianPhone:''})).not.toHaveProperty('guardianPhone')})
