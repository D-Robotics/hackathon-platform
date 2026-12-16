const { fail, page, pick } = require('../ddc/http')
const { id, text, staff } = require('../event-flow/common')

const defaults = {
    category: '', badges: [], summary: '', instructions: '', sharedCode: '', validUntil: '', kind: 'link',
    showVerifyInfo: false, requireCheckedIn: false, enabled: true, sortOrder: 0,
}
const limits = { provider: 160, title: 200, category: 100, summary: 2000, instructions: 6000, sharedCode: 512, validUntil: 200, redeemUrl: 2048 }
const required = ['provider', 'title', 'redeemUrl']
const fields = [...new Set([...Object.keys(defaults), ...Object.keys(limits)])]
const claimFields = ['firstOpenedAt', 'lastOpenedAt', 'openCount']
const order = { sortOrder: 1, _id: 1 }
const after = { returnDocument: 'after', includeResultMetadata: false }
function changes(data, creating) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length ||
        Object.keys(data).some(key => !fields.includes(key))) fail(400, '资源字段无效')
    if (creating && required.some(key => !Object.hasOwn(data, key))) fail(400, '请填写资源标题、提供方及领取链接')
    const result = creating ? { ...defaults } : {}
    for (const [key, value] of Object.entries(data)) {
        if (Object.hasOwn(limits, key)) result[key] = text(value, limits[key], !required.includes(key))
        else if (key === 'badges') {
            if (!Array.isArray(value) || value.length > 8) fail(400, '资源标签最多 8 个')
            result.badges = value.map(badge => text(badge, 120))
        } else if (key === 'sortOrder') {
            if (!Number.isSafeInteger(value) || Math.abs(value) > 1000000) fail(400, '排序值无效')
            result.sortOrder = value
        } else if (key === 'kind') {
            if (value !== 'link') fail(400, '资源类型无效')
            result.kind = value
        } else {
            if (typeof value !== 'boolean') fail(400, '开关字段须为布尔值')
            result[key] = value
        }
    }
    if (result.redeemUrl) {
        let url
        try { url = new URL(result.redeemUrl) } catch (_) { fail(400, '领取链接无效') }
        if (!/^https?:\/\//i.test(result.redeemUrl) || /[\s\\]/u.test(result.redeemUrl) ||
            !['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail(400, '领取链接须为不含账号密码的 HTTP(S) 地址')
    }
    return result
}
function view(row) {
    return { _id: String(row._id), id: String(row._id), ...pick(row, ['slugKey', ...fields]) }
}
const adminView = row => ({ ...view(row), ...pick(row, ['createdAt', 'updatedAt', 'updatedBy']) })

module.exports = function createService(db, client, context) {
    const resources = db.collection('ddc_resources'), claims = db.collection('ddc_resource_claims')
    const regs = db.collection('registrations'), teams = db.collection('teams')
    let indexes
    async function transaction(fn) {
        const session = client.startSession()
        try { return await session.withTransaction(() => fn(session)) }
        finally { await session.endSession() }
    }
    async function init() {
        if (!indexes) indexes = Promise.all([
            resources.createIndex({ event: 1, sortOrder: 1, _id: 1 }),
            resources.createIndex({ event: 1, slugKey: 1 }, { unique: true, partialFilterExpression: { slugKey: { $type: 'string' } } }),
            claims.createIndex({ event: 1, resourceId: 1, user: 1 }, { unique: true }),
        ]).catch(error => { indexes = null; throw error })
        await indexes
    }
    async function admin(slug, user) {
        const c = await context(slug, user)
        staff(c)
        await init()
        return c.event._id
    }
    async function participant(slug, user, session) {
        const c = await context(slug, user, session)
        const reg = await regs.findOne({ event: c.event._id, user }, { session, projection: {
            status: 1, 'ddcRoleTransfer.active': 1, 'ddcApplication.phone': 1, 'ddcApplication.email': 1,
        } })
        if (c.staff || c.worker || c.judge || reg?.ddcRoleTransfer?.active ||
            !['confirmed', 'checkedIn'].includes(reg?.status)) fail(403, '确认参赛后才可查看参赛资源')
        return { event: c.event._id, reg }
    }
    async function teamFor(event, user, session) {
        return teams.findOne({ event, $or: [{ owner: user }, { members: user }] }, { session, projection: { _id: 1 } })
    }
    function teamView(resource, team) {
        const slot = team && resource.teamSlots.find(s => s.team === String(team._id))
        return { teamResource: true, sharedCode: slot?.code || '', needsTeam: !team,
            exhausted: !resource.teamSlots.some(s => !s.team), claim: slot ? { firstOpenedAt: slot.at } : null }
    }
    async function list(slug, user) {
        const { event, reg } = await participant(slug, user)
        await init()
        const [rows, history] = await Promise.all([
            resources.find({ event, enabled: true }).sort(order).toArray(),
            claims.find({ event, user }).project({ resourceId: 1, firstOpenedAt: 1, lastOpenedAt: 1, openCount: 1 }).toArray(),
        ])
        const team = rows.some(r => r.teamSlots) ? await teamFor(event, user) : null
        const own = new Map(history.map(row => [String(row.resourceId), pick(row, claimFields)]))
        return { resources: rows.map(row => {
            if (row.teamSlots) return { ...view(row), ...teamView(row, team) }
            const locked = row.requireCheckedIn && reg.status !== 'checkedIn'
            return { ...view(row), ...(locked ? { redeemUrl: '', sharedCode: '' } : {}), locked, claim: own.get(String(row._id)) || null }
        }), verifyInfo: { phone: reg.ddcApplication?.phone || '', email: reg.ddcApplication?.email || '' } }
    }
    async function open(slug, user, resourceId) {
        const { event } = await participant(slug, user)
        await init()
        const _id = id(resourceId)
        return transaction(async session => {
            const { reg } = await participant(slug, user, session)
            // All opens write the parent so a concurrent disable/delete conflicts and retries.
            const resource = await resources.findOneAndUpdate({ _id, event, enabled: true }, { $inc: { claimRevision: 1 } }, { ...after, session })
            if (!resource) fail(404, '资源不存在或已停用')
            if (resource.requireCheckedIn && reg.status !== 'checkedIn') fail(403, '现场签到后解锁领取')
            const now = new Date()
            if (resource.teamSlots) {
                const team = await teamFor(event, user, session)
                if (!team) fail(403, '请先创建或加入队伍')
                const teamId = String(team._id)
                let slot = resource.teamSlots.find(s => s.team === teamId)
                if (!slot) {
                    const index = resource.teamSlots.findIndex(s => !s.team)
                    if (index < 0) fail(409, '已领完')
                    slot = { ...resource.teamSlots[index], team: teamId, at: now }
                    await resources.updateOne({ _id, event }, { $set: { [`teamSlots.${index}`]: slot } }, { session })
                    await claims.updateOne({ event, resourceId: _id, user }, { $setOnInsert: { firstOpenedAt: now }, $set: { teamId, lastOpenedAt: now }, $inc: { openCount: 1 } }, { upsert: true, session })
                }
                return { opened: true, sharedCode: slot.code, claim: { firstOpenedAt: slot.at } }
            }
            const claim = await claims.findOneAndUpdate({ event, resourceId: _id, user }, {
                $setOnInsert: { event, resourceId: _id, user, firstOpenedAt: now }, $set: { lastOpenedAt: now }, $inc: { openCount: 1 },
            }, { ...after, upsert: true, session })
            return { opened: true, claim: pick(claim, claimFields), redeemUrl: resource.redeemUrl }
        })
    }
    async function adminList(slug, user) {
        const event = await admin(slug, user)
        const [rows, counts] = await Promise.all([
            resources.find({ event }).sort(order).toArray(),
            claims.aggregate([{ $match: { event } }, { $group: { _id: '$resourceId', uniqueUsers: { $sum: 1 }, totalOpens: { $sum: '$openCount' } } }]).toArray(),
        ])
        const stats = new Map(counts.map(row => [String(row._id), pick(row, ['uniqueUsers', 'totalOpens'])]))
        return { resources: rows.map(row => ({ ...adminView(row), ...(stats.get(String(row._id)) || { uniqueUsers: 0, totalOpens: 0 }) })) }
    }
    async function create(slug, user, data) {
        const event = await admin(slug, user), now = new Date()
        const row = { ...changes(data, true), event, createdAt: now, updatedAt: now, updatedBy: user }
        const { insertedId } = await resources.insertOne(row)
        return { resource: adminView({ ...row, _id: insertedId }) }
    }
    async function update(slug, user, resourceId, data) {
        const event = await admin(slug, user)
        const row = await resources.findOneAndUpdate({ event, _id: id(resourceId) },
            { $set: { ...changes(data, false), updatedAt: new Date(), updatedBy: user } }, after)
        if (!row) fail(404, '资源不存在')
        return { resource: adminView(row) }
    }
    async function remove(slug, user, resourceId) {
        const event = await admin(slug, user), _id = id(resourceId)
        return transaction(async session => {
            if (!(await resources.deleteOne({ event, _id }, { session })).deletedCount) fail(404, '资源不存在')
            if (await claims.findOne({ event, resourceId: _id }, { session, projection: { _id: 1 } })) fail(409, '已有领取记录，请改为下架以保留统计记录')
            return { deleted: true }
        })
    }
    async function claimList(slug, user, query = {}) {
        const event = await admin(slug, user), filter = { event }, p = page(query)
        if (query.resourceId !== undefined && query.resourceId !== '') filter.resourceId = id(query.resourceId)
        const [rows, total] = await Promise.all([
            claims.find(filter).sort({ lastOpenedAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(),
            claims.countDocuments(filter),
        ])
        const users = rows.map(r => r.user)
        const [cards, registrations, memberships] = await Promise.all([
            resources.find({ event, _id: { $in: rows.map(r => r.resourceId) } }).project({ title: 1, provider: 1 }).toArray(),
            regs.find({ event, user: { $in: users } }).project({ user: 1, 'ddcApplication.name': 1, 'ddcApplication.phone': 1, 'ddcApplication.email': 1 }).toArray(),
            teams.find({ event, $or: [{ owner: { $in: users } }, { members: { $in: users } }] }).project({ owner: 1, members: 1, name: 1 }).toArray(),
        ])
        const cardById = new Map(cards.map(r => [String(r._id), r]))
        const applicationByUser = new Map(registrations.map(r => [r.user, r.ddcApplication]))
        const teamByUser = new Map()
        for (const team of memberships) for (const member of [team.owner, ...(team.members || [])]) teamByUser.set(member, team.name)
        return { claims: rows.map(r => {
            const card = cardById.get(String(r.resourceId)), app = applicationByUser.get(r.user)
            return { _id: String(r._id), resourceId: String(r.resourceId), resourceTitle: card?.title || '', provider: card?.provider || '',
                user: r.user, name: app?.name || '', phone: app?.phone || '', email: app?.email || '',
                teamName: teamByUser.get(r.user) || '', ...pick(r, claimFields) }
        }), total, page: p.page, limit: p.limit }
    }
    return { init, list, open, adminList, create, update, remove, claimList }
}
