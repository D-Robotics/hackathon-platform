// Event-scoped staff grants are always read from Mongo, never trusted from a JWT.
const { fail } = require('./ddc/http')
const { text } = require('./event-flow/common')
// checkin: the check-in desk. hardwareOperator: lending and returns at the hardware desk.
// hardwareManager: the operator's work plus approvals, stock and quotas.
const ROLES = ['applicationReviewer', 'checkin', 'hardwareOperator', 'hardwareManager']
// Grants saved before the hardware split held one 'material' role with manager powers;
// read them as managers until deploy/scripts/migrate-staff-roles.cjs has rewritten them.
const LEGACY = { material: 'hardwareManager' }
// Registrations still taking part in the event; drafts and closed ones do not block a grant.
const ACTIVE_REGISTRATION = ['pending', 'accepted', 'confirmed', 'checkedIn']
// A manager already holds every lending permission, so the pair collapses to the manager role.
const normalize = roles => ROLES.filter(r => roles.includes(r) && !(r === 'hardwareOperator' && roles.includes('hardwareManager')))
async function resolve(db, event, user, session) {
    const admin = !!user && (event.owner === user || (event.organisers || []).includes(user))
    const grant = user ? await db.collection('ddc_staff').findOne({ event: event._id, user }, { session }) : null
    const roles = admin ? [] : normalize((grant?.roles || []).map(r => LEGACY[r] || r))
    const manager = roles.includes('hardwareManager')
    // material: may work the hardware desk (lending staff and up); materialManage: manager actions.
    return { admin, owner: !!user && event.owner === user, roles, worker: !admin && roles.length > 0, review: admin || roles.includes('applicationReviewer'), checkin: admin || roles.includes('checkin'), material: admin || manager || roles.includes('hardwareOperator'), materialManage: admin || manager }
}
function validRoles(roles) {
    if (!Array.isArray(roles) || roles.length > ROLES.length || new Set(roles).size !== roles.length || roles.some(r => !ROLES.includes(r))) fail(400, '工作人员权限无效')
    return normalize(roles)
}
// Staff and judging roles can coexist. Existing applications are retained on transfer;
async function conflict(db, event, user, session) {
    const state = await require('./ddc/role-transfer').inspect(db, event, user, session)
    return state.blockers[0] || (state.needsTransfer ? '该账号已有报名，请确认转任工作身份' : null)
}
// Writes one versioned grant; `by` is recorded in its history. Shared by the staff command
// and accepted invitations.
async function grant(db, event, user, roles, version, by, session) {
    const grants = db.collection('ddc_staff'), previous = await grants.findOne({ event: event._id, user }, { session })
    if (!Number.isInteger(version) || version !== (previous?.version || 0)) fail(409, '权限已变化，请刷新后重试', 'VERSION_CONFLICT')
    const now = new Date(), next = version + 1
    await grants.updateOne({ event: event._id, user }, { $set: { roles, version: next, updatedAt: now, updatedBy: by }, $push: { history: { roles, by, at: now } } }, { upsert: true, session })
    return { user, roles, version: next }
}
async function save(db, c, data, session) {
    const user = text(data.user, 200), roles = validRoles(data.roles)
    if (!await db.collection('userprofiles').findOne({ userId: user }, { session })) fail(404, '账号不存在，请先登录平台')
    if (user === c.event.owner || (c.event.organisers || []).includes(user)) fail(409, '该账号已是活动管理员，无需重复授权')
    // A stale form is reported as stale before any rule about the account itself.
    const previous = await db.collection('ddc_staff').findOne({ event: c.event._id, user }, { session })
    if (!Number.isInteger(data.version) || data.version !== (previous?.version || 0)) fail(409, '权限已变化，请刷新后重试', 'VERSION_CONFLICT')
    if (roles.length) await require('./ddc/role-transfer').apply(db, c.event, user, 'staff', c.user, data.transfer, session)
    return grant(db, c.event, user, roles, data.version, c.user, session)
}
async function assertLegacyAccess(db, user) {
    if (!user) return
    if (!db) fail(503, '数据库连接中')
    const event = await db.collection('events').findOne({ slug: require('../misc/ddc-event').ddcEventSlug() })
    if (event && (await resolve(db, event, user)).worker) fail(403, '工作人员请使用已授权的工作台模块')
}
async function legacyGate(req, res, next) {
    // Formal APIs enforce their own per-event permissions. Older Junction APIs do not
    // understand the new scoped roles and must not be used as an alternative route.
    if (/^\/api\/(ddc|material|event-flow)(\/|$)/.test(req.path)) return next()
    try { await assertLegacyAccess(require('mongoose').connection.db, req.user?.sub); next() }
    catch (e) { res.status(e.status || 503).json({ error: e.message, code: e.apiCode || 'FORBIDDEN' }) }
}
module.exports = { ROLES, LEGACY, ACTIVE_REGISTRATION, resolve, validRoles, conflict, grant, save, assertLegacyAccess, legacyGate }
