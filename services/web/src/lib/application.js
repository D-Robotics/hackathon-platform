import schema from '../registration-form.json'
import terms from '../registration-terms.json'
export const RETIRED_FIELDS = ['city','travel','departureCity','travelCost','specialNeeds']
export const FORM_FIELDS = schema.fields.filter(f => !RETIRED_FIELDS.includes(f.key))
export const FIELD_BY_KEY = Object.fromEntries(schema.fields.map(f => [f.key,f]))
export const SKILLS = FIELD_BY_KEY.skills.options
export const TEAM_OPTIONS = FIELD_BY_KEY.team.options
export const ATTENDANCE_OPTIONS = FIELD_BY_KEY.attendance.options
// The current policy version; the server stamps and checks the same value.
export const PRIVACY_VERSION = terms.version
export const LEGACY_LABELS = { priorWork:'赛前基础（旧版）', onsiteWork:'现场新增量（旧版）', rdkPlan:'开发工具 使用计划（旧版）', aiNativePlan:'AI native 使用计划（旧版）', rdkExperience:'开发工具 / 机器人开发经验（原表单）' }
// Consents retired with the single-policy form; historical answers keep their own labels.
export const RETIRED_CONSENTS = ['truthConsent','dataConsent','publicityConsent']
const RETIRED_CONSENT_LABELS = { truthConsent:'真实性与报名审核确认（原表单）', dataConsent:'报名信息使用同意（原表单）', publicityConsent:'公开项目展示与宣传授权（原表单）' }
export const LABELS = {...LEGACY_LABELS,...RETIRED_CONSENT_LABELS,...Object.fromEntries(FORM_FIELDS.map(f => [f.key,f.label]))}
// r49 covered only 个人信息保护政策; r50 confirmed 个人信息保护协议 and 团队作品授权协议 in
// one check; the current version confirms 个人信息保护协议 alone — the showcase materials
// and their authorization are confirmed again at project submission. Stored records keep
// the name of the version they actually agreed to — an r49 confirmation is never displayed
// as team-works authorization.
const R50_VERSION = 'legacy-r50'
export const privacyConsentLabel = application => application.privacyConsentVersion === PRIVACY_VERSION ? LABELS.privacyConsent : application.privacyConsentVersion === R50_VERSION ? '个人信息保护协议与团队作品授权协议' : '个人信息保护政策'
// Legacy ideas were not conditional on the applicant having no existing project.
export const applicationLabel = (key, application = {}) => key === 'privacyConsent' ? privacyConsentLabel(application) : key === 'idea' && application.schemaVersion !== 2 ? '项目想法与开发方向' : LABELS[key]
// The 开发工具 usage question dropped its fourth tier; a stored 在多个项目中使用过开发工具 answer
// still shows as 实际做过项目 via optionLabels, and reopens the edit form on the closest option.
const LEGACY_TOOL_USAGE = { '在多个项目中使用过开发工具': '用开发工具做过项目' }
export const optionLabel = (key, value) => FIELD_BY_KEY[key]?.optionLabels?.[value] || value
// The robotics question dropped its fourth tier too, but its stored 独立完成或主导过机器人项目
// answer keeps its value: viewing, autosave and edits to other fields never rewrite it, so
// unlike rdkUsage the form holds the raw enum and only the radio highlight follows the alias.
const LEGACY_SELECT_OPTIONS = {
 ageGroup: { '未满 14 岁': '18 岁以下', '14—17 岁': '18 岁以下' },
 roboticsExperience: { '独立完成或主导过机器人项目': '参与完成过机器人项目' },
}
// The current option a stored select value highlights in the editor; values without an alias stay as-is.
export const selectOptionFor = (key, value) => LEGACY_SELECT_OPTIONS[key]?.[value] || value
export const LIMITS = Object.fromEntries(FORM_FIELDS.map(f => [f.key,f.max]))
export const STEPS = [
 {title:'基本资料',heading:'先认识一下你',lead:'',fields:['ageGroup','guardianPhone','name','phone','email','org','position']},
 {title:'技能与经历',heading:'你擅长什么，做过什么？',lead:'',fields:['skills','experience','link','rdkUsage','roboticsExperience','team','teamInfo']},
 {title:'开发计划',heading:'活动中你想做出什么？',lead:'',fields:['projectBasis','projectPlan','idea','hardwareNeeds']},
 {title:'参赛安排',heading:'确认参赛时间',lead:'请根据活动公告确认参赛时间。',fields:['attendance','attendanceReason','source']},
 {title:'确认提交',heading:'检查一遍，然后提交',lead:'提交后组织方进行审核，录取后还需本人确认参赛。',fields:['privacyConsent']},
]
export const isVisible = (field,form) => !field.when || field.when.values.includes(form[field.when.key])
// Detail views stay honest about which form a record was filed on: an old submission
// shows its own three confirmations, a new one the single policy — never a false
// "policy unconfirmed" line, and the attendance reason only where the form asked for it.
export const hasCurrentPolicy = application => application.privacyConsent !== undefined || application.privacyConsentVersion !== undefined || application.privacyConsentAt !== undefined
export const hasRetiredConsents = application => RETIRED_CONSENTS.some(key => application[key] !== undefined)
export const consentKeys = application => [
 ...(hasCurrentPolicy(application) ? ['privacyConsent'] : []),
 ...RETIRED_CONSENTS.filter(key => application[key] !== undefined),
]
export const showsDetailField = (key, application) => isVisible(FIELD_BY_KEY[key], application)
 && (key !== 'attendanceReason' || application.attendanceReason !== undefined || hasCurrentPolicy(application))
export function formFrom(application={}) {
 const form={schemaVersion:2}
 for(const f of FORM_FIELDS) form[f.key]=f.type==='consent' ? application[f.key] === true : f.type==='multi' ? (Array.isArray(application[f.key]) ? application[f.key] : []) : application[f.key] ?? ''
 // A checked policy only carries over when it was checked on the current version;
 // the old three confirmations never auto-agree to the new policy.
 form.privacyConsent = application.privacyConsent === true && application.privacyConsentVersion === PRIVACY_VERSION
 form.privacyConsentVersion = PRIVACY_VERSION
 // 组队意向 has no default: an unset value or a retired option reopens the choice
 // empty so the applicant actively picks one; a valid saved selection stays as-is.
 if(!TEAM_OPTIONS.includes(form.team)) form.team=''
 // Old drafts keep a selectable value instead of an option the form no longer offers.
 form.rdkUsage=LEGACY_TOOL_USAGE[form.rdkUsage] || form.rdkUsage
 // Older drafts retain their content until the applicant selects the new project branch.
 for(const k of Object.keys(LEGACY_LABELS)) if(application[k]) form[k]=application[k]
 return form
}
export const sameForm=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function draftErrors(form) {
 const errors={}
 for(const f of FORM_FIELDS) {
  const v=form[f.key]
  if(f.type==='text' && String(v||'').trim().length>f.max) errors[f.key]=`不能超过 ${f.max} 字`
  if(f.type==='select' && v && !f.options.includes(selectOptionFor(f.key,v))) errors[f.key]='请选择有效选项'
 }
 if(form.guardianPhone?.trim() && !/^\+?[0-9 ()-]{6,25}$/.test(form.guardianPhone.trim())) errors.guardianPhone='请填写有效的监护人联系电话'
 if(form.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email='请填写有效的邮箱地址'
 if(form.skills.length>10) errors.skills='最多选择 10 项'
 if(form.link?.trim()) {
  const urls=form.link.match(/(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:)[^\s]+/gi)||[]
  if(!urls.length || urls.some(url=>{try{const u=new URL(url);return !['http:','https:'].includes(u.protocol)||u.username||u.password}catch{return true}})) errors.link='请填写 http:// 或 https:// 链接，每行一个，可附说明'
 }
 return errors
}
export function submitErrors(form) {
 const errors=draftErrors(form)
 for(const f of FORM_FIELDS) if(isVisible(f,form) && f.required) {
  const v=form[f.key],valid=f.type==='consent'?v===true:f.type==='multi'?v.length>0:typeof v==='string'&&v.trim()
  if(!valid && !errors[f.key]) errors[f.key]=f.type==='consent'?`请阅读并确认${f.label}`:`请填写${f.label}`
 }
 if(form.phone && !/^\+?[0-9 ()-]{6,25}$/.test(form.phone.trim())) errors.phone='请填写有效的联系电话（6–25 位数字，可带国家或地区代码）'
 return errors
}
export const stepOf=field=>STEPS.findIndex(s=>s.fields.includes(field))

// Badge for both the participant view (draft/submitted) and raw admin statuses (incomplete/pending).
// Participants see 报名 → 审核 → 确认; the review stages read as one 审核 phase.
export function statusBadge(status, stage, roleTransfer, rejectionMode) {
  if (status === 'rejected' && rejectionMode === 'return') return { tone: 'waitlist', label: '已退回' }
  if (status === 'cancelled' && roleTransfer?.active) return { tone: 'draft', label: '已退出参赛' }
  if (status === 'submitted' || status === 'pending') {
    if (stage === 'waitlist') return { tone: 'waitlist', label: '候补' }
    return { tone: 'pending', label: '待审核' }
  }
  return {
    unregistered: { tone: 'draft', label: '未报名' },
    draft: { tone: 'draft', label: '草稿' },
    incomplete: { tone: 'draft', label: '草稿' },
    softAccepted: { tone: 'accepted', label: '预录取' },
    accepted: { tone: 'accepted', label: '已录取 · 待确认' },
    confirmed: { tone: 'confirmed', label: '已确认参赛' },
    checkedIn: { tone: 'done', label: '已签到' },
    rejected: { tone: 'rejected', label: '未通过' },
    cancelled: { tone: 'draft', label: '已放弃' },
  }[status] || { tone: 'draft', label: status || '未知' }
}

export const REVIEW_OPINIONS = { accepted: '建议录取', waitlist: '建议列入候补', rejected: '建议不录取' }
export function recommendationSummary(items = []) {
  return Object.entries(REVIEW_OPINIONS).flatMap(([key,label]) => { const n=items.filter(item=>(item.decision||'accepted')===key).length; return n ? [`${n} 人${label}`] : [] })
}

export const ACTION_LABELS = {
  submitted: '提交申请', pending: '提交申请', withdrawn: '撤回申请', shortlist: '进一步沟通', waitlist: '列入候补',
  roleTransferred: '转任工作身份', participationRestored: '恢复原报名', recommendationAdded: '建议录取', recommendationUpdated: '修改录取建议', recommendationWithdrawn: '撤回录取建议',
  reopened: '重新审核', accepted: '录取', rejected: '审核未通过', resubmitted: '重新提交审核', confirmed: '确认参赛', declined: '放弃参赛', cancelled: '取消参赛', checkedIn: '现场签到', checkinUndone: '撤销签到', cancelledByOrganiser: '组织方标记放弃', note: '添加备注', noteEdited: '修改备注', noteDeleted: '删除备注', referralCorrected: '修正邀请来源',
}

// Steps still ahead of the applicant, shown greyed out after the recorded milestones.
// 赛前培训 is a planned pre-event arrangement: it is listed but never marked active or done.
export function nextSteps(status, stage, rejectionMode) {
  if (status === 'draft') return ['提交申请', '报名审核', '赛前培训', '录取与确认参赛', '现场签到']
  if (status === 'rejected') return rejectionMode === 'final' ? [] : ['修改报名资料', '报名审核']
  if (status === 'submitted') return ['审核结果', '赛前培训', '确认参赛', '现场签到']
  if (status === 'accepted') return ['确认参赛', '现场签到']
  if (status === 'confirmed') return ['现场签到']
  return []
}

export const workIdentityLabel = kind => ({ admin: '管理员', staff: '工作人员', judge: '评委' })[kind] || '工作身份'

export const canEditApplication = app => app.status === 'draft' || (app.status === 'rejected' && app.canResubmit !== false && app.rejectionMode !== 'final')
export const rejectionHistoryLabel = h => h.action === 'rejected' && h.rejectionMode === 'return' ? '退回补充资料' : ACTION_LABELS[h.action] || h.action
