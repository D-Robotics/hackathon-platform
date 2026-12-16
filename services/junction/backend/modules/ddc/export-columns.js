// 报名表 CSV: every answer in the order the form asks for it, then where the application stands.
// Headers match the form questions (services/registration-form.json) and the admin pages
// (services/web/src/lib/application.js LABELS); times are Beijing time.
const { retiredFields } = require('./registration-v2')
const schema = require('../../../shared/registration-form.json')
const terms = require('../../../shared/registration-terms.json')
const FIELD = Object.fromEntries(schema.fields.map(f => [f.key, f]))
const display = (key, v) => FIELD[key]?.optionLabels?.[v] || v
const STATUS = { pending: '待审核', accepted: '已录取 · 待确认', confirmed: '已确认参赛', checkedIn: '已签到', rejected: '未通过', cancelled: '已放弃', incomplete: '草稿' }
const STAGE = { interview: '精筛', waitlist: '候补' }
const beijing = v => {
    const d = v ? new Date(v) : null
    return d && !Number.isNaN(+d) ? new Date(+d + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : ''
}
const answer = key => r => display(key, (r.ddcApplication || {})[key])
// Consent columns: the retired three confirmations kept for the records filed on the old
// form — old answers never map onto the new policy.
const consent = key => r => { const v = (r.ddcApplication || {})[key]; return v === undefined ? '' : v === true ? '已确认' : '未确认' }
// r49 confirmed 个人信息保护政策 only; r50 (legacy-r50) confirms 个人信息保护协议 and
// 团队作品授权协议 in one check; terms versions after r50 stand for 个人信息保护协议 alone.
// One sheet mixes these versions, so the neutral header keeps its columns and each cell names
// the agreements that record actually agreed to.
const privacyLabel = a => a.privacyConsentVersion === 'legacy-r50' ? '个人信息保护协议与团队作品授权协议'
    : a.privacyConsentVersion === terms.version ? '个人信息保护协议' : '个人信息保护政策'
const privacyConsent = r => { const a = r.ddcApplication || {}; return a.privacyConsent === undefined ? '' : a.privacyConsent ? `已确认（${privacyLabel(a)}）` : '未确认' }
// Questions with their own column order or a computed value; the rest follow the schema labels.
const NAMED = ['name', 'phone', 'email', 'org', 'link', 'skills', 'team', 'attendance', 'attendanceReason', 'experience', 'idea', 'hardwareNeeds', 'privacyConsent']
const COLUMNS = [
    ['报名渠道', r => r.ddcAttribution?.conference ? '大会 H5' : ''], ['合作伙伴', r => r.ddcAttribution?.partner?.name || ''],
    ['报名编号', r => r._id], ['真实姓名', answer('name')], ['联系电话', answer('phone')], ['邮箱', answer('email')], ['公司 / 学校', answer('org')], ['项目或作品链接', answer('link')],
    ['你擅长哪些方面？', r => (r.ddcApplication?.skills || []).join('、')], ['目前的组队情况', answer('team')], ['能否全程参赛？', answer('attendance')], ['参赛时间说明', answer('attendanceReason')], ['你做过什么项目？', answer('experience')], ['赛前基础（旧版）', answer('priorWork')],
    ['你想在黑客松做什么？', answer('idea')], ['现场新增量（旧版）', answer('onsiteWork')], ['开发工具 使用计划（旧版）', answer('rdkPlan')], ['AI native 使用计划（旧版）', answer('aiNativePlan')], ['开发工具 / 机器人开发经验（原表单）', answer('rdkExperience')], ['你需要哪些硬件或技术支持？', answer('hardwareNeeds')],
    ...schema.fields.filter(f => !retiredFields.has(f.key) && !NAMED.includes(f.key)).map(f => [f.label, r => { const v = display(f.key, (r.ddcApplication || {})[f.key]); return typeof v === 'boolean' ? (v ? '已确认' : '未确认') : v }]),
    ['真实性与报名审核确认（原表单）', consent('truthConsent')], ['报名信息使用同意（原表单）', consent('dataConsent')], ['公开项目展示与宣传授权（原表单）', consent('publicityConsent')],
    ['报名表版本', r => r.ddcApplication?.schemaVersion],
    ['个人信息保护确认', privacyConsent],
    ['个人信息保护确认版本', r => r.ddcApplication?.privacyConsentVersion || ''],
    ['个人信息保护确认时间', r => beijing(r.ddcApplication?.privacyConsentAt)],
    ['授权确认时间（原表单）', r => beijing(r.ddcApplication?.confirmedAt)],
    ['状态', r => r.ddcRoleTransfer?.active ? '已退出参赛（转任工作身份）' : STATUS[r.status] || r.status], ['审核阶段', r => (r.status === 'pending' ? STAGE[r.ddcReview?.stage] || '初筛' : '')],
    ['提交时间', r => beijing(r.ddcApplication?.sentAt || r.createdAt)], ['平台账号', r => r.user],
]
module.exports = { headers: COLUMNS.map(([h]) => h), row: r => COLUMNS.map(([, get]) => get(r)) }
