// Role assignment and withdrawal from participation share the caller's transaction.
const { fail } = require('./http')

const summary = r => r?.ddcRoleTransfer ? {
    active: r.ddcRoleTransfer.active, kind: r.ddcRoleTransfer.kind,
    previousStatus: r.ddcRoleTransfer.previousStatus, at: r.ddcRoleTransfer.at,
    restoredAt: r.ddcRoleTransfer.restoredAt,
} : null

async function inspect(db, event, user, session, { allowAdmin = false } = {}) {
    const opts = { session }, filter = { event: event._id }
    const registration = await db.collection('registrations').findOne({ ...filter, user }, opts)
    const blockers = []
    if (!allowAdmin && (user === event.owner || (event.organisers || []).includes(user))) blockers.push('该账号已是活动管理员，无需重复授权')
    if (await db.collection('teams').findOne({ ...filter, $or: [{ owner: user }, { members: user }] }, opts)) blockers.push('请先退出或解散所在队伍，再转任工作身份')
    if (await db.collection('material_loans').findOne({ ...filter, user, active: true }, opts) || await db.collection('material_assets').findOne({ ...filter, holder: user, state: 'loaned' }, opts)) blockers.push('请先归还借用的设备，再转任工作身份')
    if (await db.collection('material_assets').findOne({ ...filter, holder: user, state: 'reserved' }, opts)) blockers.push('请先处理待领取或已预留的设备，再转任工作身份')
    if (await db.collection('material_requests').findOne({ ...filter, user, active: true }, opts)) blockers.push('请先完成或取消进行中的设备申请，再转任工作身份')
    return { registration, blockers, needsTransfer: !!registration && !registration.ddcRoleTransfer?.active }
}

async function preview(db, event, user, session) {
    const r = await inspect(db, event, user, session)
    return {
        needsTransfer: r.needsTransfer, blockers: r.blockers,
        registration: r.registration ? { id: String(r.registration._id), status: r.registration.status, version: r.registration.ddcVersion || 0 } : null,
    }
}

async function sync(db, r, session) {
    const profiles = db.collection('userprofiles'), profile = await profiles.findOne({ userId: r.user }, { session })
    if (!profile) fail(409, '账号资料不存在', 'PROFILE_INCOMPLETE')
    const registrations = (profile.registrations || []).filter(x => String(x.event) !== String(r.event))
    registrations.push({ registration: r._id, event: r.event, status: r.status })
    await profiles.updateOne({ _id: profile._id }, { $set: { registrations } }, { session })
}

async function apply(db, event, user, kind, by, consent, session, options = {}) {
    // Draft/submit uses the same per-user lock. This also serialises a first application
    // with a role assignment; team and lending mutations already share the event lock.
    await db.collection('ddc_locks').updateOne({ _id: `registration:${event._id}:${user}` }, { $inc: { revision: 1 } }, { upsert: true, session })
    const { registration: r, needsTransfer, blockers } = await inspect(db, event, user, session, options)
    if (blockers.length) fail(409, blockers.join('；'), 'ROLE_TRANSFER_BLOCKED')
    if (!needsTransfer) return
    if (consent?.confirm !== true) fail(409, '该账号已有报名，请确认退出参赛并转任工作身份；原报名会保留', 'ROLE_TRANSFER_REQUIRED')
    if (consent.registrationId !== String(r._id) || consent.version !== (r.ddcVersion || 0)) fail(409, '报名已变化，请刷新后重新确认转任', 'VERSION_CONFLICT')
    const now = new Date(), previousStatus = r.status
    r.status = 'cancelled'; r.updatedAt = now; r.ddcVersion = (r.ddcVersion || 0) + 1
    r.ddcRoleTransfer = { active: true, kind, previousStatus, at: now, by }
    r.ddcHistory = [...(r.ddcHistory || []), { action: 'roleTransferred', actor: by, at: now, kind, fromStatus: previousStatus }]
    await db.collection('registrations').replaceOne({ _id: r._id }, r, { session })
    await sync(db, r, session)
    await db.collection('teams').updateMany({ event: event._id }, { $pull: { candidates: { userId: user } } }, { session })
}

// Maintenance reconciliation only: an account already holding an administrator role
// can close its old participant application under the same team/equipment guards.
async function reconcileAdmin(db, event, user, by, consent, session) {
    if (!(await require('../event-permissions').resolve(db, event, user, session)).admin) fail(409, '该账号没有活动管理员权限', 'ADMIN_ROLE_REQUIRED')
    return apply(db, event, user, 'admin', by, consent, session, { allowAdmin: true })
}

async function restore(db, event, r, data, by, session) {
    if (!Number.isInteger(data.version) || data.version !== (r.ddcVersion || 0)) fail(409, '报名已变化，请刷新后重试', 'VERSION_CONFLICT')
    if (!r.ddcRoleTransfer?.active || r.status !== 'cancelled') fail(409, '这份报名没有待恢复的转任记录', 'STATE_CONFLICT')
    const policy = await require('../event-permissions').resolve(db, event, r.user, session)
    if (policy.admin || policy.worker || await db.collection('ddc_judges').findOne({ event: event._id, user: r.user }, { session })) fail(409, '请先撤销该账号的全部工作和评委权限，再恢复原报名', 'WORK_ROLES_ACTIVE')
    const { text } = require('../event-flow/common')
    const reason = text(data.reason, 1000), publicMessage = text(data.publicMessage ?? '', 1000, true), now = new Date()
    r.status = r.ddcRoleTransfer.previousStatus; r.updatedAt = now; r.ddcVersion = (r.ddcVersion || 0) + 1
    r.ddcRoleTransfer = { ...r.ddcRoleTransfer, active: false, restoredAt: now, restoredBy: by }
    r.ddcHistory = [...(r.ddcHistory || []), { action: 'participationRestored', actor: by, at: now, reason, publicMessage, toStatus: r.status }]
    await db.collection('registrations').replaceOne({ _id: r._id }, r, { session }); await sync(db, r, session)
    await db.collection('ddc_notifications').insertOne({ event: event._id, user: r.user, type: 'application.participationRestored', title: '原报名已恢复', body: ['原报名已恢复', publicMessage].filter(Boolean).join('\n\n'), read: false, createdAt: now }, { session })
    return { ok: true, status: r.status, version: r.ddcVersion }
}

// A transferred draft remains a draft in historical submission counts.
const submittedFilter = { $nor: [{ 'ddcRoleTransfer.active': true, 'ddcRoleTransfer.previousStatus': 'incomplete' }] }
module.exports = { inspect, preview, apply, reconcileAdmin, restore, sync, summary, submittedFilter }
