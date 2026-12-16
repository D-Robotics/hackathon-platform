const { loanResolution } = require('../ddc/read-model')
const {displayName: profileName}=require('../ddc/display-name')
const { fail } = require('../ddc/http')
const { ObjectId } = require('mongoose').mongo
const { reader, material } = require('../ddc/read-model')

const { overdueReservation } = require('./asset-filter')
const outcomes = require('./outcomes')
const ASSET_STATES = ['available', 'reserved', 'loaned', 'maintenance', 'lost', 'retired']
const { escapeSearch: escape } = require('../ddc/security')
// The log's ?kind= groups commands as the page's filter names them.
const OPERATION_KINDS = {
    requests: ['apply', 'request', 'cancel', 'approve', 'reject'],
    lending: ['reserve', 'release', 'checkout', 'return', 'checkoutBatch', 'returnBatch', 'restore', 'markAsset', 'verifyEntry'],
    stock: ['createModel', 'updateModel', 'addAssets', 'setArchived', 'setCategory', 'setRequestLimit'],
}
const personName = r => r.ddcApplication?.name || [r.answers?.lastName, r.answers?.firstName].filter(Boolean).join(' ') || r.user

// Devices matching ?state= (a state, inUse for everything not retired, or lending for reserved and
// loaned), ?modelId= (one model, for printing its labels) and ?q= (code, model, holder).
async function assetFilter(db, event, query) {
    const filter = { event }
    if (query.modelId !== undefined) {
        if (typeof query.modelId !== 'string' || !ObjectId.isValid(query.modelId)) fail(400, '型号无效')
        filter.modelId = new ObjectId(query.modelId)
    }
    if (query.state === 'overdue') Object.assign(filter, overdueReservation())
    else if (query.state === 'inUse') filter.state = { $ne: 'retired' }
    else if (query.state === 'lending') filter.state = { $in: ['reserved', 'loaned'] }
    else if (query.state !== undefined && query.state !== '') {
        if (!ASSET_STATES.includes(query.state)) fail(400, '设备状态无效')
        filter.state = query.state
    }
    if (typeof query.q === 'string' && query.q.trim()) {
        if (query.q.length > 100) fail(400, '搜索内容过长')
        const re = new RegExp(escape(query.q.trim()), 'i')
        const [models, people, aliases, namedTeams] = await Promise.all([
            db.collection('material_models').find({ event, name: re }).project({ _id: 1 }).toArray(),
            db.collection('registrations').find({ event, $or: [{ user: re }, { 'ddcApplication.name': re }, { 'answers.firstName': re }, { 'answers.lastName': re }] }).project({ user: 1 }).toArray(),
            db.collection('userprofiles').find({ddcDisplayName:re}).project({userId:1}).toArray(),
            // 借还台: a team name finds every device its members hold.
            db.collection('teams').find({ event, name: re }).project({ owner: 1, members: 1 }).toArray(),
        ])
        const holders = new Set([...people.map(p => p.user), ...aliases.map(p => p.userId)])
        const teams = [...namedTeams]
        // ?team=1 (the lending desk): a person's name also brings up what their teammates hold,
        // since any team member may return the team's devices.
        if (query.team === '1' && holders.size) {
            const known = new Set(teams.map(t => String(t._id)))
            for (const t of await db.collection('teams').find({ event, $or: [{ owner: { $in: [...holders] } }, { members: { $in: [...holders] } }] }).project({ owner: 1, members: 1 }).toArray()) if (!known.has(String(t._id))) teams.push(t)
        }
        for (const t of teams) for (const u of [t.owner, ...(t.members || [])]) if (u) holders.add(u)
        const teamIds = teams.flatMap(t => [t._id, String(t._id)])
        if (filter.$or) { filter.$and = [{ $or: filter.$or }]; delete filter.$or }
        filter.$or = [{ code: re }, { note: re }, { modelId: { $in: models.map(m => m._id) } }, { holder: { $in: [...holders] } }, ...(teamIds.length ? [{ quotaTeamId: { $in: teamIds } }] : [])]
    }
    return filter
}

// Requests submitted together. Older single requests are a batch of one.
// Staff review queues sort pending applications oldest-first (FIFO) so earlier submissions are approved first.
async function applications(db, c, own, query) {
    const sort = query.sort === undefined || query.sort === '' ? '' : String(query.sort)
    if (sort && !['oldest', 'newest'].includes(sort)) fail(400, '排序方式无效')
    const rows = await db.collection('material_requests').find(own).sort({ createdAt: -1, _id: -1 }).toArray()
    const resolved = new Map((await outcomes.views(db, c.event, rows)).map(r => [r.id, r]))
    const groups = new Map()
    for (const r of rows) {
        const key = String(r.batch || r._id)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(r)
    }
    let apps = [...groups].map(([id, rs]) => {
        const ordered = [...rs].sort((a, b) => String(a._id).localeCompare(String(b._id)))
        const createdAt = ordered.reduce((t, r) => (r.createdAt < t ? r.createdAt : t), ordered[0].createdAt)
        const updatedAt = ordered.reduce((t, r) => (r.updatedAt > t ? r.updatedAt : t), createdAt)
        return { id, user: ordered[0].user, purpose: ordered[0].purpose || '', createdAt, updatedAt, ...outcomes.summarize(ordered.map(r => resolved.get(String(r._id)))), items: ordered.map(r => resolved.get(String(r._id))) }
    })
    // pending, or a group of outcomes: active (devices reserved or out), done (all handled), declined.
    const statusGroups = { pending: ['pending'], active: ['approved', 'partiallyLoaned', 'loaned', 'partiallyReturned'], done: ['returned', 'released', 'damaged', 'lost', 'mixedOutcome'], declined: ['rejected', 'cancelled'] }
    if (query.status !== undefined && query.status !== '') {
        if (!Object.hasOwn(statusGroups, query.status)) fail(400, '申请状态无效')
        apps = query.status === 'pending'
            ? apps.filter(a => a.status === 'pending' || a.hasPending)
            : apps.filter(a => statusGroups[query.status].includes(a.status))
    }
    const cmpAsc = (a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || a.id.localeCompare(b.id)
    const cmpDesc = (a, b) => -cmpAsc(a, b)
    if (sort === 'oldest') apps.sort(cmpAsc)
    else if (sort === 'newest') apps.sort(cmpDesc)
    else if (c.staff && query.status === 'pending') apps.sort(cmpAsc)
    else if (c.staff && (!query.status || query.status === '')) {
        apps.sort((a, b) => {
            const ap = (a.status === 'pending' || a.hasPending) ? 0 : 1, bp = (b.status === 'pending' || b.hasPending) ? 0 : 1
            if (ap !== bp) return ap - bp
            return ap === 0 ? cmpAsc(a, b) : cmpDesc(a, b)
        })
    } else apps.sort(cmpDesc)
    return apps
}

module.exports = (db, context, assetView, modelViews, applicationBlock) => async (eventId, user, name, query = {}) => {
    const c = await context(eventId, user), event = c.event, read = reader(db, query)
    const availability = name === 'availability'
    if (availability) name = 'models'
    const own = { event, ...(c.staff ? {} : { user }) }
    const specs = {
        models: ['material_models', { event }, { name: 1, _id: 1 }],
        requests: ['material_requests', own, { createdAt: -1, _id: -1 }],
        loans: ['material_loans', own, { createdAt: -1, _id: -1 }],
        identityChecks: ['material_identity_checks', own, { createdAt: -1, _id: -1 }],
        assets: ['material_assets', { event }, { code: 1, _id: 1 }],
        planningResources: ['material_plans', { event }, { _id: 1 }, { name: 1, quantityText: 1, category: 1, note: 1 }],
        operations: ['material_operations', { event }, { createdAt: -1, _id: -1 }, { actor: 1, command: 1, data: 1, createdAt: 1, result: 1 }],
        people: ['registrations', { event }, { _id: 1 }, { user: 1, status: 1, 'ddcApplication.name': 1, 'answers.firstName': 1, 'answers.lastName': 1 }],
    }
    if (name === 'applications') {
        let apps = await applications(db, c, own, query)
        if (c.staff) {
            const users = [...new Set(apps.map(a => a.user))]
            const [teams, regs, aliases] = await Promise.all([
                db.collection('teams').find({ event, $or: [{ owner: { $in: users } }, { members: { $in: users } }] }).project({ name: 1, owner: 1, members: 1 }).toArray(),
                db.collection('registrations').find({ event, user: { $in: users } }).project({ user: 1, 'ddcApplication.name': 1, 'answers.firstName': 1, 'answers.lastName': 1 }).toArray(),
                db.collection('userprofiles').find({userId:{$in:users}}).project({userId:1,ddcDisplayName:1}).toArray(),
            ])
            for (const a of apps) {
                a.teamName = a.items[0]?.quotaTeamName || teams.find(t => t.owner === a.user || (t.members || []).includes(a.user))?.name || ''
                const reg = regs.find(r => r.user === a.user)
                a.name = profileName(aliases.find(p=>p.userId===a.user),reg ? personName(reg) : a.user)
            }
            // ?q= matches the applicant, their team or a requested model.
            if (typeof query.q === 'string' && query.q.trim()) {
                if (query.q.length > 100) fail(400, '搜索内容过长')
                const re = new RegExp(escape(query.q.trim()), 'i')
                const models = new Set((await db.collection('material_models').find({ event, name: re }).project({ _id: 1 }).toArray()).map(m => String(m._id)))
                apps = apps.filter(a => re.test(a.name) || re.test(personName(regs.find(r=>r.user===a.user)||{user:a.user})) || re.test(a.teamName) || a.items.some(i => models.has(String(i.modelId))))
            }
        }
        apps = read.array(name, apps)
        return JSON.parse(JSON.stringify({ items: apps, pagination: read.pagination[name] }))
    }
    if (!Object.hasOwn(specs, name)) fail(404, '列表不存在')
    if (!c.staff && !['models', 'requests', 'loans', 'identityChecks'].includes(name)) fail(403, '仅活动管理员可以查看')
    if (!c.manager && ['operations', 'planningResources'].includes(name)) fail(403, '仅硬件管理员或活动管理员可以查看')
    if (name === 'assets') specs.assets[1] = await assetFilter(db, event, query)
    // A desk search lists each holder's devices together.
    if (name === 'assets' && query.team === '1' && typeof query.q === 'string' && query.q.trim()) specs.assets[2] = { holder: 1, code: 1, _id: 1 }
    // ?q= on the log: a person (by name or account) acting or named, or a device by code.
    if (name === 'operations' && typeof query.q === 'string' && query.q.trim()) {
        if (query.q.length > 100) fail(400, '搜索内容过长')
        const re = new RegExp(escape(query.q.trim()), 'i')
        const [people, devices] = await Promise.all([
            db.collection('registrations').find({ event, $or: [{ user: re }, { 'ddcApplication.name': re }] }).project({ user: 1 }).toArray(),
            db.collection('material_assets').find({ event, code: re }).project({ _id: 1 }).toArray(),
        ])
        const users = [...new Set([...people.map(p => p.user), ...(await db.collection('userprofiles').find({ $or: [{ userId: re }, { firstName: re }, { lastName: re }] }).project({ userId: 1 }).limit(500).toArray()).map(p => p.userId)])]
        const ids = devices.map(d => String(d._id))
        specs.operations[1] = { event, $or: [{ actor: { $in: users } }, { 'data.userId': { $in: users } }, { 'data.assetId': { $in: ids } }, { 'data.items.assetId': { $in: ids } }] }
    }
    if (name === 'operations' && query.kind !== undefined && query.kind !== '') {
        if (!['requests', 'lending', 'stock'].includes(query.kind)) fail(400, '记录类型无效')
        const command = { $in: OPERATION_KINDS[query.kind] }
        specs.operations[1] = { ...specs.operations[1], command }
    }
    let requested = 1
    if (availability && query.quantity !== undefined) {
        if (!/^(?:[1-9]|[1-4][0-9]|50)$/.test(String(query.quantity)) || Array.isArray(query.quantity)) fail(400, '申请数量须为 1–50 的整数')
        requested = Number(query.quantity)
    }
    if (name === 'models' && query.q !== undefined) {
        if (typeof query.q !== 'string' || !query.q.trim() || query.q.length > 100) fail(400, '请输入设备型号或名称')
        // Separate hardware IDs such as KIT1 and KIT10 even when surrounded by Chinese text.
        const normalized = query.q.normalize('NFKC').trim()
        if (normalized.length > 100) fail(400, '搜索内容过长')
        const words = normalized.split(/\s+/)
        specs.models[1].$and = words.map(word => {
            const pattern = (/^[a-z0-9]/i.test(word) ? '(?<![a-z0-9])' : '') + escape(word) + (/[a-z0-9]$/i.test(word) ? '(?![a-z0-9])' : '')
            const re = new RegExp(pattern, 'i')
            return { $or: [{ name: re }, { title: re }, { variant: re }] }
        })
    }
    let rows = await read.list(name, ...specs[name])
    if (availability) {
        const active = await db.collection('material_requests').distinct('modelId', { event, user, active: true, modelId: { $in: rows.map(row => row._id) } })
        const pending = new Set(active.map(String))
        const block = applicationBlock(c)
        const items = (await modelViews(event, rows, c.staff, user)).map(model => {
            let status = 'available', advice = '可以申请，需等待审批'
            if (model.archived) { status = 'archived'; advice = '已下架' }
            else if (block) { status = 'ineligible'; advice = block.message }
            else if (model.available < requested) { status = 'insufficient_stock'; advice = '当前可借余量不足' }
            else if (model.quotaRemaining < requested) { status = 'reason_required'; advice = '超过本队常规配额，申请时需填写理由' }
            return { id: model.id, name: model.name, available: model.available, quotaRemaining: model.quotaRemaining, status, advice }
        })
        return { items, quantity: requested, pagination: read.pagination.models }
    }
    if (name === 'models') rows = await modelViews(event, rows, c.staff, c.user)
    if (name === 'assets') rows = rows.map(assetView)
    if (name === 'operations') rows = await require('./operation-refs')(db, event, rows)
    if (name === 'people') {
        const teams = await db.collection('teams').find({ event }).project({ name: 1, owner: 1, members: 1 }).toArray()
        const teamOf = u => teams.find(t => t.owner === u || (t.members || []).includes(u))?.name || ''
        const aliases = new Map((await db.collection('userprofiles').find({userId:{$in:rows.map(r=>r.user)}}).project({userId:1,ddcDisplayName:1}).toArray()).map(p=>[p.userId,p]))
        rows = rows.map(r => ({ id: r.user, name: profileName(aliases.get(r.user),personName(r)), status: r.status, teamName: teamOf(r.user) }))
    }
    if (name === 'requests') {
        const resolved = await outcomes.views(db, event, rows)
        rows = c.staff ? rows.map((r, i) => ({ ...r, ...resolved[i] })) : resolved
    }
    if (!c.staff && name === 'loans') rows = rows.map(l => ({ id: String(l._id), modelId: String(l.modelId), assetCode: l.assetCode, teamName: l.teamName || '', active: l.active, condition: l.condition, returnNote: l.active ? '' : (l.note || ''), resolution: loanResolution(l), createdAt: l.createdAt, returnedAt: l.returnedAt }))
    rows = material({ role: c.manager ? 'admin' : c.staff ? 'operator' : 'participant', [name]: rows })[name]
    return JSON.parse(JSON.stringify({ items: rows, pagination: read.pagination[name] }))
}
