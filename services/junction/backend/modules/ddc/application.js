const { fail } = require('./http')
const consentVersion = require('./consent-version')
const limits = { name: 80, phone: 30, org: 200, experience: 1500, link: 500, idea: 1500, priorWork: 2000, onsiteWork: 2000, rdkPlan: 2000, aiNativePlan: 2000, hardwareNeeds: 2000, team: 40, attendance: 40 }
// Participant progress contains public milestones, not the staff audit log.
// pending/cancelled also occur in historical registration status records.
const milestones = new Set(['submitted', 'resubmitted', 'pending', 'withdrawn', 'shortlist', 'waitlist', 'accepted', 'rejected', 'reopened', 'confirmed', 'declined', 'cancelled', 'checkedIn', 'checkinUndone', 'cancelledByOrganiser'])
function timeline(history = []) {
    return history.filter(h => milestones.has(h.action) && h.participantHidden !== true).map(h => ({ action: h.action, at: h.at, ...(h.action === 'rejected' && h.rejectionMode ? { rejectionMode: h.rejectionMode } : {}) }))
}
const formFields = require('../../../shared/registration-form.json').fields
const legacyFields = [...Object.keys(limits), 'email', 'skills', 'privacyConsent', 'consent']
const currentFields = new Set([...formFields.filter(f => !require('./registration-v2').retiredFields.has(f.key)).map(f => f.key),
    'priorWork', 'onsiteWork', 'rdkPlan', 'aiNativePlan', 'rdkExperience'])
const controls = new Set(['version', 'schemaVersion', 'privacyConsentVersion', 'referralCandidates', 'conferenceUid'])
const historical = new Set([...require('./registration-v2').retiredFields, 'truthConsent', 'dataConsent', 'publicityConsent', 'confirmedAt'])
function checkFields(data) {
    const writable = data.schemaVersion === 2 ? currentFields : new Set(legacyFields)
    const keys = Object.keys(data)
    const unknown = keys.filter(k => !writable.has(k) && !controls.has(k) && !(data.schemaVersion === 2 && historical.has(k)))
    if (unknown.length) fail(400, '未识别的报名字段 ' + unknown.join('、').slice(0, 100) + '。请将表单字段放在顶层。', 'INVALID_INPUT')
    if (!keys.some(k => writable.has(k))) fail(400, '未提供任何报名表单字段。', 'INVALID_INPUT')
    return writable
}
function validate(src, profile, complete) {
    if(src.schemaVersion !== undefined) {
        if(src.schemaVersion !== 2) fail(400, '报名表版本无效，请刷新页面')
        return require('./registration-v2').validate(src,complete)
    }
    // Keep already-open legacy clients compatible; all refreshed clients use schemaVersion 2.
    const out = {}
    for (const [key, max] of Object.entries(limits)) {
        if (src[key] !== undefined && typeof src[key] !== 'string') fail(400, `${key} 字段类型错误`)
        out[key] = (src[key] || '').trim()
        if (out[key].length > max) fail(400, `${key} 字段过长`)
    }
    out.skills = src.skills || []
    if (!Array.isArray(out.skills) || out.skills.length > 10 || out.skills.some(x => typeof x !== 'string' || !x.trim() || x.length > 80)) fail(400, '技能格式错误')
    if (out.link) { let u; try { u = new URL(out.link) } catch (_) {} if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password) fail(400, '作品链接须为 HTTP / HTTPS 链接') }
    if (complete && (['name', 'experience', 'idea', 'priorWork', 'onsiteWork', 'rdkPlan', 'aiNativePlan', 'hardwareNeeds'].some(k => !out[k]) || !out.skills.length || !['寻找队友', '已有意向伙伴', '暂未决定'].includes(out.team) || !['计划全程参加', '需根据正式日程确认'].includes(out.attendance) || !/^\+?[0-9 ()-]{6,25}$/.test(out.phone) || src.consent !== true)) fail(400, '请完整填写必填项，并确认报名须知。')
    // Applicants supply their own contact address.
    // Clients that omit the field keep the account email, if the account has one.
    if (src.email !== undefined && typeof src.email !== 'string') fail(400, 'email 字段类型错误')
    out.email = src.email === undefined ? profile.email || '' : src.email.trim()
    if (out.email.length > 254 || (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email))) fail(400, '请填写有效的联系邮箱')
    if (complete && !out.email) fail(400, '请填写联系邮箱')
    // The legacy client path cannot submit on the old blanket consent alone either: the
    // single privacy policy is required and version-checked on drafts as on submissions,
    // and the stored version and confirmation time are always the server's own.
    if (src.privacyConsent !== undefined && typeof src.privacyConsent !== 'boolean') fail(400, 'privacyConsent 字段类型错误')
    out.privacyConsent = src.privacyConsent === true
    out.privacyConsentVersion = consentVersion(out.privacyConsent, src.privacyConsentVersion)
    if (complete && !out.privacyConsent) fail(400, '请阅读并确认个人信息保护协议')
    if (complete) { out.consent = true; out.sentAt = new Date().toISOString(); out.privacyConsentAt = out.sentAt }
    return out
}
function answers(d) {
    const labels = { phone: '联系电话', idea: '参赛意向', priorWork: '赛前基础（旧版）', onsiteWork: '现场新增量（旧版）', rdkPlan: '开发工具 使用计划（旧版）', aiNativePlan: 'AI native 使用计划（旧版）', rdkExperience: '开发工具 / 机器人开发经验（原表单）', hardwareNeeds: '硬件需求', org: '公司 / 学校', team: '组队意向', attendance: '线下参与', truthConsent: '真实性与报名审核确认（原表单）', dataConsent: '报名信息使用同意（原表单）', publicityConsent: '公开项目展示与宣传授权（原表单）' }
    const schema = require('../../../shared/registration-form.json')
    if(d.schemaVersion===2) for(const f of schema.fields) if(!['name','email','skills','experience'].includes(f.key)) labels[f.key]=f.label
    return { firstName: d.name.slice(1) || d.name, lastName: d.name[0] || '', email: d.email, headline: d.skills.join('、'), biography: d.experience, CustomAnswers: Object.entries(labels).map(([key, label]) => ({ key: 'ddc-' + key, label, section: '活动报名', value: d[key] })) }
}
function view(profile, r) {
    // A fresh form starts empty: the applicant types their own name and picks a team
    // situation; only the contact email carries over from the account. Anything already
    // saved still wins through the ddcApplication spread below.
    const lastReturn = [...(r?.ddcHistory || [])].reverse().find(h => h.action === 'rejected')
    const returnRequest = r?.status === 'rejected' ? r.ddcReview?.returnRequest || { message: lastReturn?.publicMessage || '', at: lastReturn?.at || null } : null
    return { returnRequest, registrationId: r ? String(r._id) : null, version: r?.ddcVersion || 0, updatedAt: r?.updatedAt || null, application: { ...Object.fromEntries(Object.keys(limits).map(k => [k, ''])), name: '', email: profile.email || '', skills: [], team: '', ...(r?.ddcApplication || {}), status: ({ incomplete: 'draft', pending: 'submitted' })[r?.status] || r?.status || 'draft', stage: r?.ddcReview?.stage || null, ...require('./rejection').state(r), timeline: timeline(r?.ddcHistory || []) } }
}
module.exports = { checkFields, validate, answers, view, timeline }
