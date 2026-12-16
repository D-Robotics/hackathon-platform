const crypto = require('crypto')
const { fail, page, meta } = require('./http')
const { displayName } = require('./display-name')
const digest = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const loginId = (event, user) => digest(String(event), user)
const RETENTION_DAYS = 180, RETENTION_MS = RETENTION_DAYS * 86400000
const PAGES = { '/': '活动首页', '/apply': '报名填写', '/me': '我的报名', '/team': '团队', '/devices': '硬件实验室', '/project': '我的作品', '/gallery': '作品展厅', '/results': '结果公示', '/account': '个人中心' }

function dateRange(query) {
    const parse = value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, '日期格式无效')
        const utc = new Date(value + 'T00:00:00.000Z')
        if (!Number.isFinite(+utc) || utc.toISOString().slice(0, 10) !== value) fail(400, '日期无效')
        return new Date(+utc - 8 * 3600000)
    }
    const from = query.from === undefined ? null : parse(query.from), to = query.to === undefined ? null : parse(query.to)
    if (from && to && from > to) fail(400, '开始日期不能晚于结束日期')
    return { ...(from ? { $gte: from } : {}), ...(to ? { $lt: new Date(+to + 86400000) } : {}) }
}

// Called only after the platform has authenticated the account. Reading /me also
// includes sessions issued before this feature, without starting a registration.
async function recordLogin(db, slug, user, { login = true } = {}) {
    const event = await db.collection('events').findOne({ slug }, { projection: { _id: 1 } })
    if (!event || !user) return
    const now = new Date()
    await db.collection('ddc_login_users').updateOne({ _id: loginId(event._id, user) }, {
        $setOnInsert: { event: event._id, user, firstSeenAt: now },
        $set: { lastSeenAt: now, ...(login ? { lastLoginAt: now } : {}) },
    }, { upsert: true })
}

module.exports = function create(db, context) {
    const logins = db.collection('ddc_login_users'), views = db.collection('ddc_page_views')
    async function init() {
        await Promise.all([
            logins.createIndex({ event: 1, lastSeenAt: -1, _id: -1 }),
            views.createIndex({ event: 1, visitor: 1 }),
            views.createIndex({ event: 1, createdAt: 1 }),
            views.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        ])
        await views.updateMany({ expiresAt: { $exists: false }, createdAt: { $type: 'date' } }, [{ $set: { expiresAt: { $add: ['$createdAt', RETENTION_MS] } } }])
    }
    async function admin(slug, user) {
        const c = await context(slug, user)
        if (!c.staff) fail(403, '仅活动管理员可以操作')
        return c
    }
    async function view(slug, data = {}) {
        for (const key of ['visitorId', 'viewId']) if (typeof data[key] !== 'string' || !/^[a-f0-9]{32}$/.test(data[key])) fail(400, '访问标识无效')
        const path = data.path === undefined ? '/' : data.path
        if (typeof path !== 'string' || !Object.prototype.hasOwnProperty.call(PAGES, path)) fail(400, '统计页面无效')
        const c = await context(slug)
        // Old bundles and direct links can still send telemetry for the closed shell.
        if (path === '/gallery' && (c.event.published !== true || c.event.galleryOpen !== true)) return
        const _id = digest(String(c.event._id), data.viewId)
        const createdAt = new Date()
        await views.updateOne({ _id }, { $setOnInsert: { event: c.event._id, visitor: digest(String(c.event._id), data.visitorId), path, createdAt, expiresAt: new Date(+createdAt + RETENTION_MS) } }, { upsert: true })
    }
    async function statistics(event, query = {}, includeDaily = false) {
        const range = dateRange(query)
        const match = { event, $or: [{ path: { $in: Object.keys(PAGES) } }, { path: { $exists: false } }], ...(Object.keys(range).length ? { createdAt: range } : {}) }
        const totals = await views.aggregate([{ $match: match }, { $facet: {
                totals: [{ $group: { _id: '$visitor', views: { $sum: 1 }, firstAt: { $min: '$createdAt' } } }, { $group: { _id: null, visitors: { $sum: 1 }, pageViews: { $sum: '$views' }, trackingStartedAt: { $min: '$firstAt' } } }],
                pages: [{ $group: { _id: { path: { $ifNull: ['$path', '/'] }, visitor: '$visitor' }, views: { $sum: 1 } } }, { $group: { _id: '$_id.path', visitors: { $sum: 1 }, pageViews: { $sum: '$views' } } }],
                ...(includeDaily ? { daily: [
                    { $group: { _id: { date: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: 'Asia/Shanghai' } }, visitor: '$visitor' }, views: { $sum: 1 } } },
                    { $group: { _id: '$_id.date', visitors: { $sum: 1 }, pageViews: { $sum: '$views' } } },
                    { $sort: { _id: 1 } },
                ] } : {}),
            } }]).toArray()
        const row = totals[0]?.totals[0], counts = new Map((totals[0]?.pages || []).map(p => [p._id, p]))
        const pages = Object.entries(PAGES).map(([path, title]) => ({ path, title, pageViews: counts.get(path)?.pageViews || 0, visitors: counts.get(path)?.visitors || 0 })).sort((a, b) => b.pageViews - a.pageViews)
        return { visitors: row?.visitors || 0, pageViews: row?.pageViews || 0, trackingStartedAt: row?.trackingStartedAt || null, pages, retentionDays: RETENTION_DAYS, updatedAt: new Date(),
            ...(includeDaily ? { daily: (totals[0]?.daily || []).map(p => ({ date: p._id, pageViews: p.pageViews, visitors: p.visitors })) } : {}) }
    }
    async function summary(slug, user, query = {}) {
        const c = await admin(slug, user), event = c.event._id
        const [loggedInUsers, data] = await Promise.all([logins.countDocuments({ event }), statistics(event, query)])
        return { loggedInUsers, ...data }
    }
    async function analytics(slug, user, query = {}) {
        const c = await context(slug, user)
        if (!c.staff && !c.permissions?.review) fail(403, '仅报名审核人员或管理员可以查看访问统计')
        dateRange(query)
        const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
        const to = query.to || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
        const from = query.from || shift(to, 1 - RETENTION_DAYS)
        const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1
        if (days < 1 || days > RETENTION_DAYS) fail(400, `单次最多查看 ${RETENTION_DAYS} 天的访问统计`)
        const data = await statistics(c.event._id, { from, to }, true), counts = new Map(data.daily.map(p => [p.date, p]))
        return { ...data, range: { from, to }, daily: Array.from({ length: days }, (_, i) => {
            const date = shift(from, i)
            return counts.get(date) || { date, pageViews: 0, visitors: 0 }
        }) }
    }
    async function list(slug, user, query = {}) {
        const c = await admin(slug, user), p = page(query), event = c.event._id
        const pipeline = [
            { $match: { event } },
            { $lookup: { from: 'userprofiles', localField: 'user', foreignField: 'userId', as: 'profile' } },
            { $unwind: { path: '$profile', preserveNullAndEmptyArrays: true } },
            { $lookup: { from: 'registrations', let: { user: '$user' }, pipeline: [
                { $match: { event, $expr: { $eq: ['$user', '$$user'] }, ddcApplication: { $exists: true } } },
                { $project: { status: 1, ddcApplication: 1, createdAt: 1, ddcVersion: 1, ddcRoleTransfer: 1 } },
            ], as: 'registration' } },
        ]
        if (query.q) {
            if (typeof query.q !== 'string' || query.q.length > 100) fail(400, '搜索内容无效')
            const q = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            pipeline.push({ $match: { $or: ['user', 'profile.firstName', 'profile.lastName', 'profile.ddcDisplayName', 'registration.ddcApplication.name'].map(k => ({ [k]: { $regex: q, $options: 'i' } })) } })
        }
        pipeline.push({ $sort: { lastSeenAt: -1, _id: -1 } }, { $facet: { items: [{ $skip: p.skip }, { $limit: p.limit }], total: [{ $count: 'n' }] } })
        const [result] = await logins.aggregate(pipeline).toArray(), users = result.items.map(r => r.user)
        const [staff, judges, teams] = await Promise.all([
            db.collection('ddc_staff').find({ event, user: { $in: users } }).toArray(),
            db.collection('ddc_judges').find({ event, user: { $in: users } }).toArray(),
            db.collection('teams').find({ event, $or: [{ owner: { $in: users } }, { members: { $in: users } }] }).project({ name: 1, owner: 1, members: 1 }).toArray(),
        ])
        return { items: result.items.map(r => {
            const a = r.registration[0], t = teams.find(t => t.owner === r.user || (t.members || []).includes(r.user))
            const isJudge = judges.some(j => j.user === r.user), isWorker = staff.some(s => s.user === r.user && s.roles?.length)
            const role = r.user === c.event.owner || (c.event.organisers || []).includes(r.user) ? '组织方' : isJudge && isWorker ? '工作人员、评委' : isJudge ? '评委' : isWorker ? '工作人员' : a ? '选手' : '普通用户'
            return { user: r.user, name: displayName(r.profile, a?.ddcApplication?.name || r.user, ''), email: r.profile?.email || '', role,
                status: a?.status || 'unregistered', roleTransfer: require('./role-transfer').summary(a), ...(a ? { id: String(a._id), version: a.ddcVersion || 0 } : {}),
                team: t ? { name: t.name, captain: t.owner === r.user } : null, lastSeenAt: r.lastSeenAt, firstSeenAt: r.firstSeenAt }
        }), pagination: meta(p, result.total[0]?.n || 0) }
    }
    return { init, view, summary, analytics, logins: list }
}
module.exports.recordLogin = recordLogin
