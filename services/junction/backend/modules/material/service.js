const { loanResolution } = require('../ddc/read-model')
const {displayName: profileName}=require('../ddc/display-name')
const { CATEGORIES, categoryFor } = require('./categories')
const teamQuota = require('./team-quota')
const outcomes = require('./outcomes')
const { ObjectId } = require('mongoose').mongo
const crypto = require('crypto')
const fail = require('../ddc/http').fail
const { participantToken, badgeFor, badgeFromCode } = require('./badges')
const id = value => {
    if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) fail(400, '编号格式不正确')
    return new ObjectId(value)
}
const text = (value, max = 300, required = true) => {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, '请填写有效内容')
    return value.trim()
}
const token = () => crypto.randomBytes(24).toString('hex')
// A 30-digit value fits on 60 mm labels in Code 128 C at two dots per module.
// It is reversible from the existing asset ID and requires no new inventory fields.
const assetBarcode = assetId => '9' + BigInt('0x' + assetId).toString().padStart(29, '0')
const matchesAssetCode = (asset, code) => code === asset.code || code === 'DDC:A:' + asset.token || code === assetBarcode(asset._id)
function assetIdFromBarcode(code) {
    if (!/^9[0-9]{29}$/.test(code)) return null
    const hex = BigInt(code.slice(1)).toString(16)
    return hex.length <= 24 ? new ObjectId(hex.padStart(24, '0')) : null
}
const canonical = value => {
    if (Array.isArray(value)) return value.map(canonical)
    if (value && typeof value === 'object') return Object.keys(value).sort().reduce((o, k) => { o[k] = canonical(value[k]); return o }, {})
    return value
}
const json = value => JSON.parse(JSON.stringify(value))
// Audit copies never keep scan tokens, at any nesting depth (batch items too).
const redact = value => Array.isArray(value) ? value.map(redact)
    : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).filter(([k]) => !['participantCode', 'assetCode', 'accessCode'].includes(k)).map(([k, v]) => [k, redact(v)]))
        : value
// 名称 + 型号 make up the displayed name, which stays unique per event.
const modelFields = data => {
    const title = text(data.title ?? data.name, 100), variant = text(data.variant ?? '', 60, false)
    const displayCapacity = data.displayCapacity === undefined ? 10 : data.displayCapacity
    if (!Number.isInteger(displayCapacity) || displayCapacity < 1 || displayCapacity > 10000) fail(400, '展示容量须为 1–10000')
    return { title, variant, name: [title, variant].filter(Boolean).join(' '), displayCapacity, description: text(data.description || '', 1000, false), accessories: text(data.accessories || '', 300, false) }
}
const validLimit = value => { if (!Number.isInteger(value) || value < 1 || value > 50) fail(400, '常规申请上限须为 1–50 的整数'); return value }

module.exports = function createMaterialService(db, client, hooks = {}) {
    const models = db.collection('material_models')
    const assets = db.collection('material_assets')
    const requests = db.collection('material_requests')
    const loans = db.collection('material_loans')
    const operations = db.collection('material_operations')
    const badges = db.collection('material_badges')
    const identityChecks = db.collection('material_identity_checks')
    const events = db.collection('events')
    const registrations = db.collection('registrations')
    const profiles = db.collection('userprofiles')
    // A desk visit: scanning a participant's personal code issues a short-lived token for that staff
    // member and participant, so a checkout or batch is not refused when the 30-second code rotates
    // while devices and accessories are being checked.
    const visits = db.collection('material_visits')
    const sha = value => crypto.createHash('sha256').update(value).digest('hex')
    // Participants hear about decisions on their devices through their 站内通知.
    const notify = (event, user, type, title, body, session) => db.collection('ddc_notifications').insertOne({ event, user, type, title, body, read: false, createdAt: new Date() }, { session })
    async function init() {
        await Promise.all([
            requests.dropIndex('event_1_user_1_modelId_1').catch(() => {}),
            visits.dropIndex('expiresAt_1').catch(() => {}),
        ])
        await Promise.all([
            models.createIndex({ event: 1, name: 1 }, { unique: true }),
            assets.createIndex({ event: 1, code: 1 }, { unique: true }),
            assets.createIndex({ token: 1 }, { unique: true }),
            assets.createIndex({ event: 1, modelId: 1, state: 1 }),
            requests.createIndex({ event: 1, user: 1, modelId: 1, active: 1 }),
            loans.createIndex({ event: 1, assetId: 1 }, { unique: true, partialFilterExpression: { active: true } }),
            operations.createIndex({ event: 1, actor: 1, key: 1 }, { unique: true }),
            badges.createIndex({ event: 1, user: 1 }, { unique: true }),
            badges.createIndex({ token: 1 }, { unique: true }),
            identityChecks.createIndex({ event: 1, user: 1, createdAt: -1 }),
        ])
    }
    async function context(eventId, user, session) {
        if (!user || typeof user !== 'string') fail(401, '请先登录')
        const event = await events.findOne({ _id: id(eventId) }, { session })
        if (!event) fail(404, '活动不存在')
        const access = await require('../event-permissions').resolve(db, event, user, session)
        if (access.worker && !access.material) fail(403, '无物料管理权限')
        // staff: works the lending desk (借还员 and up) and sees every request and loan;
        const reg = await registrations.findOne({ event: event._id, user }, { session })
        const team = await db.collection('teams').findOne({ event: event._id, $or: [{ owner: user }, { members: user }] }, { session })
        return { event: event._id, user, staff: access.material, manager: access.materialManage, worker: access.worker, team, eligible: !!reg && ['confirmed', 'checkedIn'].includes(reg.status) }
    }
    function staffOnly(ctx) { if (!ctx.staff) fail(403, '仅活动管理员可执行此操作') }
    function managerOnly(ctx) { if (!ctx.manager) fail(403, '仅硬件管理员或活动管理员可执行此操作') }
    const role = ctx => ctx.manager ? 'admin' : ctx.staff ? 'operator' : 'participant'
    function applicationBlock(ctx) {
        if (ctx.staff || ctx.worker) return { message: '请使用选手身份申请设备' }
        if (!ctx.eligible) return { message: '请先完成参赛确认后申请设备' }
        if (!ctx.team) return { message: '请先创建或正式加入队伍后申请设备', code: 'TEAM_REQUIRED' }
        return null
    }
    function eligible(ctx) {
        const block = applicationBlock(ctx)
        if (block) fail(403, block.message, block.code)
    }
    async function beneficiary(ctx, user, session, mustConfirm = false) {
        user = text(user, 200)
        const reg = await registrations.findOne({ event: ctx.event, user }, { session })
        if (!reg) fail(404, '该用户未报名本活动')
        if (mustConfirm && !['confirmed', 'checkedIn'].includes(reg.status)) fail(403, '领取人尚未确认参赛')
        return user
    }
    const assetView = a => ({ id: String(a._id), modelId: String(a.modelId), code: a.code, barcode: assetBarcode(a._id), qr: 'DDC:A:' + a.token, state: a.state, version: a.version, holder: a.holder || '', quotaTeamId: a.quotaTeamId ? String(a.quotaTeamId) : null, note: a.note || '', requestId: a.requestId ? String(a.requestId) : null,
        // Older rows have no explicit times; their last update is when they entered the state.
        reservedAt: a.state === 'reserved' ? a.reservedAt || a.updatedAt || null : null, loanedAt: a.state === 'loaned' ? a.loanedAt || a.updatedAt || null : null })
    async function activeAndHistory(collection, filter) {
        const [active, history] = await Promise.all([collection.find({ ...filter, active: true }).sort({ createdAt: -1 }).toArray(), collection.find({ ...filter, active: false }).sort({ createdAt: -1 }).limit(100).toArray()])
        return [...active, ...history]
    }
    async function modelViews(event, rows, staff = false, user) {
        const who = !staff && user ? await teamQuota.scope(db, event, user) : null
        const quota = who ? await teamQuota.usage(db, event, who, rows.map(m => m._id)) : null
        const counts = await assets.aggregate([{ $match: { event, modelId: { $in: rows.map(m => m._id) } } }, { $group: { _id: { model: '$modelId', state: '$state' }, count: { $sum: 1 } } }]).toArray()
        return rows.map(m => {
            // Public scale is configured independently; never disclose physical total.
            const total = m.displayCapacity || 10
            const mine = counts.filter(c => String(c._id.model) === String(m._id))
            const available = mine.find(c => c._id.state === 'available')?.count || 0
            const view = { id: String(m._id), name: m.name, title: m.title ?? m.name, variant: m.variant || '', version: m.version || 0, archived: !!m.archived, category: categoryFor(m), categoryVersion: m.categoryVersion || 0, requestLimit: m.requestLimit ?? 1, quotaVersion: m.quotaVersion || 0, description: m.description, accessories: m.accessories, available, displayCapacity: total }
            // Staff alone see the physical stock behind the public scale.
            if (who) Object.assign(view, { quotaScope: who.type, quotaTeamId: who.teamId, quotaTeamName: who.teamName, quotaUsed: quota.get(String(m._id)) || 0, quotaRemaining: who.type === 'team' ? Math.max(0, view.requestLimit - (quota.get(String(m._id)) || 0)) : 0 })
            if (staff) view.stock = Object.fromEntries(mine.map(c => [c._id.state, c.count]))
            return view
        })
    }
    async function badgeCode(event, user) {
        // Same eligibility as the personal-code endpoint, so lab state cannot hand out a badge
        // otherwise; an ineligible viewer still gets their snapshot, just without a badge.
        try { await require('../participant-access').requirePersonalCodeAccess(db, String(event), user) }
        catch (e) { if (e.apiCode === 'PERSONAL_CODE_UNAVAILABLE') return undefined; throw e }
        return badgeFor(badges, event, user)
    }
    const list = require('./lists')(db, context, assetView, modelViews, applicationBlock)
    async function snapshot(eventId, user, query) {
        require('../ddc/read-model').summaryQuery(query)
        const ctx = await context(eventId, user)
        if (query !== undefined) return json({ role: role(ctx), user, eligible: ctx.eligible, canApply: !applicationBlock(ctx), team: ctx.team ? { id: String(ctx.team._id), name: ctx.team.name || '' } : null, serverTime: new Date(), ...(!ctx.staff ? { badge: await badgeCode(ctx.event, user) } : {}) })
        const read = require('../ddc/read-model').reader(db)
        const modelRows = await read.list('models', 'material_models', { event: ctx.event }, { name: 1, _id: 1 })
        const publicModels = await modelViews(ctx.event, modelRows, ctx.staff, user)
        const result = { role: role(ctx), user, eligible: ctx.eligible, canApply: !applicationBlock(ctx), team: ctx.team ? { id: String(ctx.team._id), name: ctx.team.name || '' } : null, models: publicModels, serverTime: new Date().toISOString() }
        result.identityChecks = read.p ? await read.list('identityChecks', 'material_identity_checks', { event: ctx.event, ...(ctx.staff ? {} : { user }) }, { createdAt: -1, _id: -1 }) : await identityChecks.find({ event: ctx.event, ...(ctx.staff ? {} : { user }) }).sort({ createdAt: -1 }).limit(100).toArray()
        if (ctx.staff) {
            if (ctx.manager) result.planningResources = await read.list('planningResources', 'material_plans', { event: ctx.event }, { _id: 1 }, { name: 1, quantityText: 1, category: 1, note: 1 })
            result.assets = (read.p ? await read.list('assets', 'material_assets', { event: ctx.event }, { code: 1, _id: 1 }) : await assets.find({ event: ctx.event }).sort({ code: 1 }).limit(2000).toArray()).map(assetView)
            result.requests = (read.p ? await read.list('requests', 'material_requests', { event: ctx.event }, { createdAt: -1, _id: -1 }) : await activeAndHistory(requests, { event: ctx.event }))
            result.loans = (read.p ? await read.list('loans', 'material_loans', { event: ctx.event }, { createdAt: -1, _id: -1 }) : await activeAndHistory(loans, { event: ctx.event }))
            if (ctx.manager) result.operations = read.p ? await read.list('operations', 'material_operations', { event: ctx.event }, { createdAt: -1, _id: -1 }, { actor: 1, command: 1, data: 1, createdAt: 1, result: 1 }) : await operations.find({ event: ctx.event }).project({ actor: 1, command: 1, data: 1, createdAt: 1, result: 1 }).sort({ createdAt: -1 }).limit(200).toArray()
            const regs = await read.list('people', 'registrations', { event: ctx.event }, { _id: 1 }, { user: 1, status: 1, 'ddcApplication.name': 1, 'answers.firstName': 1, 'answers.lastName': 1 })
            const aliases = new Map((await profiles.find({userId:{$in:regs.map(r=>r.user)}}).project({userId:1,ddcDisplayName:1}).toArray()).map(p=>[p.userId,p]))
            result.people = regs.map(r => ({ id: r.user, name: profileName(aliases.get(r.user), r.ddcApplication?.name || [r.answers?.lastName, r.answers?.firstName].filter(Boolean).join(' ') || r.user), status: r.status }))
        } else {
            result.badge = await badgeCode(ctx.event, user)
            // Deliberate whitelist: never expose staff preallocation records or private notes.
            result.requests = ((read.p ? await read.list('requests', 'material_requests', { event: ctx.event, user }, { createdAt: -1, _id: -1 }) : await activeAndHistory(requests, { event: ctx.event, user })))
            result.loans = ((read.p ? await read.list('loans', 'material_loans', { event: ctx.event, user }, { createdAt: -1, _id: -1 }) : await activeAndHistory(loans, { event: ctx.event, user }))).map(l => ({ id: String(l._id), modelId: String(l.modelId), assetCode: l.assetCode, teamName: l.teamName || '', active: l.active, condition: l.condition, returnNote: l.active ? '' : (l.note || ''), resolution: loanResolution(l), createdAt: l.createdAt, returnedAt: l.returnedAt }))
        }
        const resolved = await outcomes.views(db, ctx.event, result.requests)
        result.requests = ctx.staff ? result.requests.map((r, i) => ({ ...r, ...resolved[i] })) : resolved
        if (read.p) result.pagination = read.pagination
        return json(require('../ddc/read-model').material(result))
    }
    async function scan(eventId, user, raw) {
        const ctx = await context(eventId, user); staffOnly(ctx)
        const code = text(raw, 200)
        // A bare 12-character code is tried as a personal code first, then as a device code.
        const participant = participantToken(code)
        const b = participant && await badgeFromCode(badges, ctx.event, code)
        if (code.startsWith('DDC:U:') && !b) fail(404, '个人码已过期、无效或不属于本活动，请刷新后重新扫码')
        if (b) {
            const p = await profiles.findOne({ userId: b.user })
            const c = await context(eventId, b.user)
            const visit = crypto.randomBytes(32).toString('base64url')
            await visits.insertOne({ _id: sha(visit), event: ctx.event, staff: user, user: b.user, createdAt: new Date() })
            const team = await db.collection('teams').findOne({ event: ctx.event, $or: [{ owner: b.user }, { members: b.user }] })
            const teamMembers = team ? [...new Set([team.owner, ...(team.members || [])].filter(Boolean))] : [b.user]
            const holderFilter = team
                ? {
                    $or: [
                        { holder: b.user },
                        { quotaTeamId: { $in: [String(team._id), team._id] } },
                        { quotaTeamId: { $in: [null, ''] }, holder: { $in: teamMembers } },
                    ],
                }
                : { holder: b.user }
            const safeHolderFilter = { $and: [holderFilter, { holder: { $not: /^internal-custody:/ } }] }
            const [rawReserved, rawLoaned] = await Promise.all([
                assets.find({ event: ctx.event, state: 'reserved', ...safeHolderFilter }).sort({ _id: 1 }).toArray(),
                assets.find({ event: ctx.event, state: 'loaned', ...safeHolderFilter }).sort({ _id: 1 }).toArray(),
            ])
            const preferUser = list => [...list].sort((x, y) => (x.holder === b.user ? 0 : 1) - (y.holder === b.user ? 0 : 1))
            const reservedAssets = preferUser(rawReserved)
            const loanedAssets = preferUser(rawLoaned)
            const byModel = new Map()
            for (const ra of reservedAssets) {
                const mid = String(ra.modelId)
                byModel.set(mid, (byModel.get(mid) || 0) + 1)
            }
            const loanedByModel = new Map()
            for (const la of loanedAssets) {
                const mid = String(la.modelId)
                loanedByModel.set(mid, (loanedByModel.get(mid) || 0) + 1)
            }
            const reservedModels = [...byModel.entries()].map(([modelId, count]) => ({ modelId, count }))
            const loanedModels = [...loanedByModel.entries()].map(([modelId, count]) => ({ modelId, count }))
            return { type: 'participant', user: b.user, name: profileName(p, b.user), teamId: team ? String(team._id) : null, teamName: team ? team.name : '', teamMembers, reservedModels, loanedModels, reservedAssets: reservedAssets.map(assetView), loanedAssets: loanedAssets.map(assetView), pinnedAssets: [], eligible: c.eligible, visit: 'DDC:V:' + visit }
        }
        let a = await assets.findOne({ event: ctx.event, ...(code.startsWith('DDC:A:') ? { token: code.slice(6) } : { code }) })
        if (!a) {
            const assetId = assetIdFromBarcode(code)
            if (assetId) a = await assets.findOne({ event: ctx.event, _id: assetId })
        }
        if (!a) fail(404, participant ? '个人码已过期、无效或不属于本活动，请刷新后重新扫码' : '设备码无效或不属于本活动')
        return { type: 'asset', ...assetView(a) }
    }
    async function reconcileRequest(requestId, event, session, now, returnedDelta = 0) {
        if (!requestId) return
        const r = await requests.findOne({ _id: requestId, event }, { session })
        if (!r) fail(409, '设备关联的申请不存在')
        const remaining = await assets.find({ event, requestId }, { session }).toArray()
        const reservedQuantity = remaining.filter(a => a.state === 'reserved').length
        const loanedQuantity = remaining.filter(a => a.state === 'loaned').length
        // Increment only when this request's currently loaned asset is returned in this transaction.
        // A later independent reservation of the same asset must never count towards this request.
        const returnedQuantity = (r.returnedQuantity || 0) + returnedDelta
        const quantity = r.quantity || 1
        const releasedQuantity = Math.max(0, quantity - reservedQuantity - loanedQuantity - returnedQuantity)
        const active = reservedQuantity + loanedQuantity > 0
        const status = loanedQuantity ? (loanedQuantity === quantity ? 'loaned' : 'partiallyLoaned') : reservedQuantity ? (reservedQuantity === quantity ? 'approved' : 'partiallyReturned') : returnedQuantity ? 'returned' : 'released'
        await requests.updateOne({ _id: requestId, event }, { $set: { status, active, quantity, reservedQuantity, loanedQuantity, returnedQuantity, releasedQuantity, updatedAt: now } }, { session })
    }
    const PARTICIPANT = ['request', 'apply', 'cancel']
    // Lending-desk work; every other staff command changes approvals, stock or configuration.
    const LENDING = ['checkout', 'return', 'checkoutBatch', 'returnBatch', 'verifyEntry']
    const authorize = (ctx, command) => { if (!PARTICIPANT.includes(command)) (LENDING.includes(command) ? staffOnly : managerOnly)(ctx) }
    async function mutate(eventId, user, command, data, key) {
        if (!data || Array.isArray(data) || typeof data !== 'object') fail(400, '请求数据无效')
        if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{12,100}$/.test(key)) fail(400,'缺少有效操作编号，请刷新重试','IDEMPOTENCY_KEY_REQUIRED')
        const event = id(eventId)
        const fingerprint = crypto.createHash('sha256').update(JSON.stringify(canonical({ command, data }))).digest('hex')
        const replay = async () => {
            const old = await operations.findOne({ event, actor: user, key })
            if (!old) return null
            if (old.fingerprint !== fingerprint) fail(409,'同一操作编号不能用于不同内容','IDEMPOTENCY_CONFLICT')
            return old.result
        }
        // Authorize even replays. Current staff privileges are never cached in an operation.
        const initial = await context(eventId, user)
        authorize(initial, command)
        const prior = await replay(); if (prior) return prior
        const session = client.startSession()
        let result
        try {
            await session.withTransaction(async () => {
                const ctx = await context(eventId, user, session)
                await events.updateOne({ _id: event }, { $inc: { ddcFlowRevision: 1 } }, { session })
                authorize(ctx, command)
                const old = await operations.findOne({ event, actor: user, key }, { session })
                if (old) { if (old.fingerprint !== fingerprint) fail(409,'操作编号已使用','IDEMPOTENCY_CONFLICT'); result = old.result; return }
                const now = new Date()
                const changedAsset = async (a, expected, set) => {
                    if (!Number.isInteger(expected) || expected !== a.version) fail(409,'设备状态已变化，请刷新后重试','VERSION_CONFLICT')
                    const r = await assets.updateOne({ _id: a._id, event, version: expected, state: a.state }, { $set: { ...set, updatedAt: now }, $inc: { version: 1 } }, { session })
                    if (r.modifiedCount !== 1) fail(409, '设备已被其他操作处理')
                }
                // The participant at the desk: a live personal code, or the visit token issued to this
                // staff member when they scanned it.
                const participantAt = async raw => {
                    const code = text(raw, 100)
                    if (code.startsWith('DDC:V:')) {
                        const v = await visits.findOne({ _id: sha(code.slice(6)), event, staff: user }, { session })
                        if (!v) fail(409, '选手扫码记录无效，请重新扫描选手个人码')
                        return { user: v.user }
                    }
                    const badge = await badgeFromCode(badges, event, code, { session })
                    if (!badge) fail(409, '个人码已过期或无效，请刷新后重新扫码')
                    return badge
                }
                const uniqueName = async (name, except) => {
                    if (await models.findOne({ event, name, ...(except ? { _id: { $ne: except } } : {}) }, { session })) fail(409, `已有名为「${name}」的型号`)
                }
                const teamInfoFor = async (uid, sess) => {
                    const t = await db.collection('teams').findOne({ event, $or: [{ owner: uid }, { members: uid }] }, { session: sess })
                    const members = t ? new Set([t.owner, ...(t.members || [])].filter(Boolean)) : new Set([uid])
                    return { team: t, members }
                }
                const isInternalCustody = asset => typeof asset?.holder === 'string' && asset.holder.startsWith('internal-custody:')
                const belongsToTeamOrHolder = (asset, team, members, uid) => {
                    if (asset.holder === uid) return true
                    if (!team) return false
                    if (asset.quotaTeamId) return String(asset.quotaTeamId) === String(team._id)
                    return members.has(asset.holder)
                }
                // Shared by the single commands and the batches; singles keep their own scan ordering.
                // Supports swap-on-scan across same-model unloaned stock and same-team pickup.
                const checkoutOne = async (a, item, badge, batchAssetIds = null) => {
                    if (isInternalCustody(a)) fail(409, '该设备为内部领用托管，不可用于选手扫码借出', 'ASSET_INTERNAL_CUSTODY')
                    if (!['reserved', 'available'].includes(a.state)) fail(409, '请先批准申请或预留设备')
                    if (item.accessoriesChecked !== true) fail(400, '请确认设备与附件已核对')
                    if (!matchesAssetCode(a, item.assetCode)) fail(409, '扫描的设备不匹配')
                    if (!badge) badge = await participantAt(item.participantCode)
                    await beneficiary(ctx, badge.user, session, true)
                    const { team: collectorTeam, members: teamMembers } = await teamInfoFor(badge.user, session)
                    const belongsToCollector = asset =>
                        asset.state === 'reserved' && belongsToTeamOrHolder(asset, collectorTeam, teamMembers, badge.user)

                    let effectiveRequestId = a.requestId || null
                    let effectiveQuotaTeamId = a.quotaTeamId ? String(a.quotaTeamId) : (collectorTeam ? String(collectorTeam._id) : null)
                    let effectiveNote = a.note || ''
                    let swapMeta = null
                    let peerRequestId = null

                    if (!belongsToCollector(a)) {
                        const excludeIds = batchAssetIds ? [...batchAssetIds] : [a._id]
                        const holderOrTeam = collectorTeam
                            ? {
                                $or: [
                                    { holder: badge.user },
                                    { quotaTeamId: { $in: [String(collectorTeam._id), collectorTeam._id] } },
                                    { quotaTeamId: { $in: [null, ''] }, holder: { $in: [...teamMembers] } },
                                ],
                            }
                            : { holder: badge.user }
                        const candidates = await assets.find({
                            event,
                            modelId: a.modelId,
                            state: 'reserved',
                            _id: { $nin: excludeIds },
                            $and: [holderOrTeam, { holder: { $not: /^internal-custody:/ } }],
                        }, { session }).sort({ _id: 1 }).toArray()
                        // Prefer exact holder's slot first, then a teammate's slot.
                        const donor = candidates.find(c => c.holder === badge.user) || candidates[0]
                        if (!donor) {
                            if (a.state === 'available') fail(409, '请先批准申请或预留设备')
                            fail(409, '选手码与预留领取人不匹配', 'ASSET_RESERVED_OTHER')
                        }

                        if (donor.requestId) {
                            const donorReq = await requests.findOne({ _id: donor.requestId, event }, { session })
                            if (!donorReq) fail(409, '设备关联的申请不存在')
                        }

                        effectiveRequestId = donor.requestId || null
                        effectiveQuotaTeamId = donor.quotaTeamId ? String(donor.quotaTeamId) : (collectorTeam ? String(collectorTeam._id) : null)
                        effectiveNote = donor.note || ''
                        swapMeta = { swappedFromAssetId: String(donor._id), swapKind: a.state === 'available' ? 'available' : 'reserved' }

                        if (a.state === 'available') {
                            const rel = await assets.updateOne(
                                { _id: donor._id, event, version: donor.version, state: 'reserved' },
                                { $set: { state: 'available', holder: null, requestId: null, quotaTeamId: null, note: '', reservedAt: null, updatedAt: now }, $inc: { version: 1 } },
                                { session }
                            )
                            if (rel.modifiedCount !== 1) fail(409, '预留状态已变化，请刷新后重试')
                            if (donor.requestId) {
                                await requests.updateOne({ _id: donor.requestId, event }, { $pull: { assetIds: donor._id } }, { session })
                                await requests.updateOne({ _id: donor.requestId, event }, { $addToSet: { assetIds: a._id } }, { session })
                            }
                        } else {
                            // Transfer a's reservation (request-backed or manual) onto donor.
                            if (a.requestId) {
                                const peerReq = await requests.findOne({ _id: a.requestId, event }, { session })
                                if (!peerReq) fail(409, '被调换设备关联的申请不存在')
                                peerRequestId = a.requestId
                            }
                            const sw = await assets.updateOne(
                                { _id: donor._id, event, version: donor.version, state: 'reserved' },
                                { $set: { state: 'reserved', holder: a.holder, requestId: a.requestId || null, quotaTeamId: a.quotaTeamId ? String(a.quotaTeamId) : null, note: a.note || (a.requestId ? '申请批准' : ''), reservedAt: a.reservedAt || now, updatedAt: now }, $inc: { version: 1 } },
                                { session }
                            )
                            if (sw.modifiedCount !== 1) fail(409, '预留状态已变化，请刷新后重试')
                            if (a.requestId) {
                                await requests.updateOne({ _id: a.requestId, event }, { $pull: { assetIds: a._id } }, { session })
                                await requests.updateOne({ _id: a.requestId, event }, { $addToSet: { assetIds: donor._id } }, { session })
                            }
                            if (donor.requestId) {
                                await requests.updateOne({ _id: donor.requestId, event }, { $pull: { assetIds: donor._id } }, { session })
                                await requests.updateOne({ _id: donor.requestId, event }, { $addToSet: { assetIds: a._id } }, { session })
                            }
                        }
                    }

                    await changedAsset(a, item.version, {
                        state: 'loaned',
                        holder: badge.user,
                        requestId: effectiveRequestId,
                        quotaTeamId: effectiveQuotaTeamId,
                        note: effectiveNote,
                        reservedAt: null,
                        loanedAt: now,
                    })
                    const l = { _id: new ObjectId(), event, requestId: effectiveRequestId, user: badge.user, teamId: collectorTeam ? collectorTeam._id : null, teamName: collectorTeam ? collectorTeam.name : '', assetId: a._id, modelId: a.modelId, assetCode: a.code, active: true, accessoriesChecked: true, issuedBy: user, createdAt: now }
                    await loans.insertOne(l, { session })
                    const affectedRequests = [...new Map([effectiveRequestId, peerRequestId].filter(Boolean).map(rid => [String(rid), rid])).values()]
                    for (const rid of affectedRequests) await reconcileRequest(rid, event, session, now)
                    return { assetId: String(a._id), loanId: String(l._id), status: 'loaned', ...(swapMeta || {}) }
                }
                const returnOne = async (a, item, holderFromCode, freeState, batchAssetIds = null) => {
                    if (holderFromCode && isInternalCustody(a)) fail(409, '该设备为内部领用托管，不可用于选手扫码归还', 'ASSET_INTERNAL_CUSTODY')
                    if (item.assetCode !== undefined && !matchesAssetCode(a, item.assetCode)) fail(409, '扫描的设备不匹配')
                    if (item.accessoriesChecked !== true) fail(400, '请确认已完成归还验收')
                    if (!['normal', 'damaged', 'lost'].includes(item.condition)) fail(400, '请选择归还结果')
                    if (!holderFromCode && a.state !== 'loaned') fail(409, '该设备当前未借出')
                    if (holderFromCode && !['loaned', 'available', 'reserved'].includes(a.state)) fail(409, '该设备当前未借出')

                    const note = text(item.note || '', 500, item.condition !== 'normal')
                    if (!freeState) {
                        const assetModel = await models.findOne({ _id: a.modelId, event }, { session })
                        freeState = assetModel?.archived || a.retireOnReturn ? 'retired' : 'available'
                    }
                    const state = { normal: freeState, damaged: 'maintenance', lost: 'lost' }[item.condition]

                    if (holderFromCode) {
                        await beneficiary(ctx, holderFromCode, session, true)
                        const { team: rTeam, members } = await teamInfoFor(holderFromCode, session)
                        const isOwnLoan = a.state === 'loaned' && belongsToTeamOrHolder(a, rTeam, members, holderFromCode)
                        if (!isOwnLoan) {
                            const excludeIds = batchAssetIds ? [...batchAssetIds] : [a._id]
                            const holderOrTeam = rTeam
                                ? {
                                    $or: [
                                        { holder: holderFromCode },
                                        { quotaTeamId: { $in: [String(rTeam._id), rTeam._id] } },
                                        { quotaTeamId: { $in: [null, ''] }, holder: { $in: [...members] } },
                                    ],
                                }
                                : { holder: holderFromCode }
                            const candidates = await assets.find({
                                event,
                                modelId: a.modelId,
                                state: 'loaned',
                                _id: { $nin: excludeIds },
                                $and: [holderOrTeam, { holder: { $not: /^internal-custody:/ } }],
                            }, { session }).sort({ _id: 1 }).toArray()
                            const donor = candidates.find(c => c.holder === holderFromCode) || candidates[0]
                            if (!donor) {
                                if (a.state !== 'loaned') fail(409, '该设备当前未借出')
                                fail(409, '选手码与领取人不匹配', 'ASSET_HOLDER_MISMATCH')
                            }
                            const donorLoan = await loans.findOne({ event, assetId: donor._id, active: true }, { session })
                            if (!donorLoan) fail(409, '借用记录不一致，请联系管理员')
                            let peerLoan = null
                            let peerRequestId = null
                            if (a.state === 'loaned') {
                                peerLoan = await loans.findOne({ event, assetId: a._id, active: true }, { session })
                                if (!peerLoan) fail(409, '借用记录不一致，请联系管理员')
                            }
                            if (a.requestId) {
                                const peerReq = await requests.findOne({ _id: a.requestId, event }, { session })
                                if (!peerReq) fail(409, '被调换设备关联的申请不存在')
                                peerRequestId = a.requestId
                            }

                            // Close donorLoan first (active: false) so unique active index { event, assetId } stays conflict-free if peerLoan moves onto donor.
                            const lr = await loans.updateOne(
                                { _id: donorLoan._id, event, active: true },
                                { $set: { assetId: a._id, assetCode: a.code, swappedFromAssetId: donor._id, active: false, condition: item.condition, note, returnedAt: now, returnedBy: user, returnedByParticipant: holderFromCode } },
                                { session }
                            )
                            if (lr.modifiedCount !== 1) fail(409, '借用记录不一致，请联系管理员')

                            if (a.state === 'available') {
                                const sw = await assets.updateOne(
                                    { _id: donor._id, event, version: donor.version, state: 'loaned' },
                                    { $set: { state: 'available', holder: null, requestId: null, quotaTeamId: null, note: '', reservedAt: null, loanedAt: null, lastReturnLoanId: null, updatedAt: now }, $inc: { version: 1 } },
                                    { session }
                                )
                                if (sw.modifiedCount !== 1) fail(409, '借用状态已变化，请刷新后重试')
                            } else if (a.state === 'reserved') {
                                const sw = await assets.updateOne(
                                    { _id: donor._id, event, version: donor.version, state: 'loaned' },
                                    { $set: { state: 'reserved', holder: a.holder, requestId: a.requestId || null, quotaTeamId: a.quotaTeamId ? String(a.quotaTeamId) : null, note: a.note || '', reservedAt: a.reservedAt || now, loanedAt: null, lastReturnLoanId: null, updatedAt: now }, $inc: { version: 1 } },
                                    { session }
                                )
                                if (sw.modifiedCount !== 1) fail(409, '借用状态已变化，请刷新后重试')
                                if (a.requestId) {
                                    await requests.updateOne({ _id: a.requestId, event }, { $pull: { assetIds: a._id } }, { session })
                                    await requests.updateOne({ _id: a.requestId, event }, { $addToSet: { assetIds: donor._id } }, { session })
                                }
                            } else {
                                // a was loaned to another participant/team: move their active loan onto donor.
                                const sw = await assets.updateOne(
                                    { _id: donor._id, event, version: donor.version, state: 'loaned' },
                                    { $set: { state: 'loaned', holder: a.holder, requestId: a.requestId || null, quotaTeamId: a.quotaTeamId ? String(a.quotaTeamId) : null, note: a.note || '', reservedAt: null, loanedAt: a.loanedAt || now, updatedAt: now }, $inc: { version: 1 } },
                                    { session }
                                )
                                if (sw.modifiedCount !== 1) fail(409, '借用状态已变化，请刷新后重试')
                                await loans.updateOne(
                                    { _id: peerLoan._id, event, active: true },
                                    { $set: { assetId: donor._id, assetCode: donor.code } },
                                    { session }
                                )
                                if (a.requestId) {
                                    await requests.updateOne({ _id: a.requestId, event }, { $pull: { assetIds: a._id } }, { session })
                                    await requests.updateOne({ _id: a.requestId, event }, { $addToSet: { assetIds: donor._id } }, { session })
                                }
                            }

                            if (donor.requestId) {
                                await requests.updateOne({ _id: donor.requestId, event }, { $pull: { assetIds: donor._id } }, { session })
                                await requests.updateOne({ _id: donor.requestId, event }, { $addToSet: { assetIds: a._id } }, { session })
                            }

                            await changedAsset(a, item.version, { state, holder: null, requestId: null, quotaTeamId: null, note, reservedAt: null, loanedAt: null, lastReturnLoanId: item.condition === 'normal' ? null : donorLoan._id })
                            await reconcileRequest(donor.requestId, event, session, now, 1)
                            if (peerRequestId && String(peerRequestId) !== String(donor.requestId || '')) {
                                await reconcileRequest(peerRequestId, event, session, now, 0)
                            }
                            if (item.condition !== 'normal') {
                                const label = { damaged: '损坏', lost: '丢失' }[item.condition], m = await models.findOne({ _id: a.modelId, event }, { session })
                                await notify(event, donor.holder, 'material.' + item.condition, `设备归还登记为${label}`, [`${m?.name || '设备'}（${a.code}）在归还时登记为${label}。`, note && `说明：${note}`].filter(Boolean).join('\n'), session)
                            }
                            return { assetId: String(a._id), status: state, returnedByParticipant: holderFromCode, swappedFromAssetId: String(donor._id) }
                        }
                    }

                    const closingLoan = await loans.findOne({ event, assetId: a._id, active: true }, { session })
                    if (!closingLoan) fail(409, '借用记录不一致，请联系管理员')
                    await changedAsset(a, item.version, { state, holder: null, requestId: null, quotaTeamId: null, note, lastReturnLoanId: item.condition === 'normal' ? null : closingLoan._id })
                    const lr = await loans.updateOne({ event, assetId: a._id, active: true }, { $set: { active: false, condition: item.condition, note, returnedAt: now, returnedBy: user, returnedByParticipant: holderFromCode || null } }, { session })
                    if (lr.modifiedCount !== 1) fail(409, '借用记录不一致，请联系管理员')
                    await reconcileRequest(a.requestId, event, session, now, 1)
                    if (item.condition !== 'normal') {
                        const label = { damaged: '损坏', lost: '丢失' }[item.condition], m = await models.findOne({ _id: a.modelId, event }, { session })
                        await notify(event, a.holder, 'material.' + item.condition, `设备归还登记为${label}`, [`${m?.name || '设备'}（${a.code}）在归还时登记为${label}。`, note && `说明：${note}`].filter(Boolean).join('\n'), session)
                    }
                    return { assetId: String(a._id), status: state, ...(holderFromCode ? { returnedByParticipant: holderFromCode } : {}) }
                }
                // One request row per model; rows submitted together share a batch and its purpose.
                const requestRow = async (modelId, rawQuantity, rawReason, extra = {}) => {
                    const quantity = rawQuantity === undefined ? 1 : rawQuantity
                    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) fail(400, '申请数量须为 1–50 的整数')
                    const model = await models.findOne({ _id: modelId, event, archived: { $ne: true } }, { session })
                    if (!model) fail(404, '型号不存在')
                    const who = await teamQuota.scope(db, event, user, session)
                    const used = await teamQuota.usage(db, event, who, [modelId], session)
                    const quotaUsed = used.get(String(modelId)) || 0
                    const requestLimit = model.requestLimit ?? 1, exceedsQuota = quantity + quotaUsed > requestLimit
                    const excessReason = text(rawReason ?? '', 1000, false).trim()
                    if (exceedsQuota && !excessReason) fail(400, `「${model.name}」${who.type === 'team' ? '本队' : '当前'}已占用 ${quotaUsed} 件，常规配额 ${requestLimit} 件，请填写超额申请理由`)
                    if (await assets.countDocuments({ event, modelId, state: 'available' }, { session }) < quantity) fail(409, `「${model.name}」当前可借余量不足，请调整申请数量`)
                    return { _id: new ObjectId(), event, user, modelId, quantity, requestLimit, exceedsQuota, excessReason, quotaScope: who.type, quotaTeamId: who.teamId, quotaTeamName: who.teamName, quotaUsed, reservedQuantity: 0, loanedQuantity: 0, returnedQuantity: 0, releasedQuantity: 0, status: 'pending', active: true, createdAt: now, ...extra }
                }
                const getAsset = async () => {
                    const a = await assets.findOne({ _id: id(data.assetId), event }, { session })
                    if (!a) fail(404, '设备不存在'); return a
                }
                if (command === 'verifyEntry') {
                    if (data.identityChecked !== true) fail(400, '请现场确认持码人与显示身份一致')
                    if (!['entry', 'exit'].includes(data.direction)) fail(400, '请选择入场或离场')
                    const checkpoint = text(data.checkpoint, 80)
                    const code = text(data.participantCode, 100)
                    const badge = await badgeFromCode(badges, event, code, { session })
                    if (!badge) fail(404, '个人码已过期、无效或不属于本活动，请刷新后重新扫码')
                    const person = await context(eventId, badge.user, session)
                    const allowed = data.direction === 'exit' || person.eligible
                    const check = { _id: new ObjectId(), event, user: badge.user, actor: user, checkpoint, direction: data.direction, allowed, reason: allowed ? (data.direction === 'exit' ? '离场登记' : '参赛资格有效') : '尚未确认参赛或资格已撤销', createdAt: now }
                    await identityChecks.insertOne(check, { session })
                    result = { id: String(check._id), user: badge.user, allowed, reason: check.reason }
                } else if (command === 'setCategory') {
                    if (!CATEGORIES.includes(data.category)) fail(400, '请选择有效的设备分类')
                    const m = await models.findOne({ _id: id(data.modelId), event, archived: { $ne: true } }, { session })
                    if (!m) fail(404, '型号不存在')
                    if (!Number.isInteger(data.version) || data.version !== (m.categoryVersion || 0)) fail(409, '分类已被修改，请刷新后重试')
                    await models.updateOne({ _id: m._id, event }, { $set: { category: data.category, updatedAt: now }, $inc: { categoryVersion: 1 } }, { session })
                    result = { id: String(m._id), category: data.category }
                } else if (command === 'setRequestLimit') {
                    validLimit(data.requestLimit)
                    const m = await models.findOne({ _id: id(data.modelId), event, archived: { $ne: true } }, { session })
                    if (!m) fail(404, '型号不存在')
                    if (!Number.isInteger(data.version) || data.version !== (m.quotaVersion || 0)) fail(409, '配额已被修改，请刷新后重试')
                    await models.updateOne({ _id: m._id, event }, { $set: { requestLimit: data.requestLimit, updatedAt: now }, $inc: { quotaVersion: 1 } }, { session })
                    result = { id: String(m._id), requestLimit: data.requestLimit, quotaVersion: (m.quotaVersion || 0) + 1 }
                } else if (command === 'createModel') {
                    const fields = modelFields(data)
                    const category = data.category ?? categoryFor({ name: fields.name })
                    if (!CATEGORIES.includes(category)) fail(400, '请选择有效的设备分类')
                    const requestLimit = validLimit(data.requestLimit ?? 1)
                    await uniqueName(fields.name)
                    const m = { _id: new ObjectId(), event, category, categoryVersion: 0, requestLimit, quotaVersion: 0, version: 0, ...fields, createdAt: now }
                    await models.insertOne(m, { session }); result = { id: String(m._id) }
                } else if (command === 'updateModel') {
                    const m = await models.findOne({ _id: id(data.modelId), event }, { session })
                    if (!m) fail(404, '型号不存在')
                    if (!Number.isInteger(data.version) || data.version !== (m.version || 0)) fail(409, '型号已被修改，请刷新后重试', 'VERSION_CONFLICT')
                    const fields = modelFields(data)
                    if (!CATEGORIES.includes(data.category)) fail(400, '请选择有效的设备分类')
                    const requestLimit = validLimit(data.requestLimit)
                    await uniqueName(fields.name, m._id)
                    // The older single-field editors check their own versions; bump them so they cannot overwrite this edit.
                    await models.updateOne({ _id: m._id, event }, { $set: { ...fields, category: data.category, requestLimit, updatedAt: now }, $inc: { version: 1, categoryVersion: 1, quotaVersion: 1 } }, { session })
                    result = { id: String(m._id), version: (m.version || 0) + 1 }
                } else if (command === 'setArchived') {
                    if (typeof data.archived !== 'boolean') fail(400, '请选择上架或下架')
                    const m = await models.findOne({ _id: id(data.modelId), event }, { session })
                    if (!m) fail(404, '型号不存在')
                    if (!!m.archived === data.archived) fail(409, data.archived ? '该型号已下架' : '该型号已在架上')
                    if (data.archived) {
                        if (await requests.countDocuments({ event, modelId: m._id, status: 'pending' }, { session })) fail(409, '该型号还有待审批的申请，请先处理')
                        // Idle devices are retired now and the rest when they come back; listing the model again restores only what this retired.
                        await assets.updateMany({ event, modelId: m._id, state: 'available' }, { $set: { state: 'retired', retiredAt: now, retiredByArchive: true, updatedAt: now }, $inc: { version: 1 } }, { session })
                        await assets.updateMany({ event, modelId: m._id, state: { $ne: 'retired' } }, { $set: { retireOnReturn: true } }, { session })
                    } else {
                        await assets.updateMany({ event, modelId: m._id, state: 'retired', retiredByArchive: true }, { $set: { state: 'available', updatedAt: now }, $unset: { retiredAt: '', retiredByArchive: '', retireOnReturn: '' }, $inc: { version: 1 } }, { session })
                        await assets.updateMany({ event, modelId: m._id, state: { $ne: 'retired' } }, { $unset: { retireOnReturn: '' } }, { session })
                    }
                    await models.updateOne({ _id: m._id, event }, { $set: { archived: data.archived, updatedAt: now, ...(data.archived ? { archivedAt: now } : {}) }, $inc: { version: 1 } }, { session })
                    result = { id: String(m._id), archived: data.archived }
                } else if (command === 'addAssets') {
                    const modelId = id(data.modelId)
                    if (!await models.findOne({ _id: modelId, event, archived: { $ne: true } }, { session })) fail(404, '型号不存在')
                    const prefix = text(data.prefix, 30)
                    if (!/^[A-Za-z0-9_-]+$/.test(prefix) || !Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 100) fail(400, '前缀只允许字母数字横线，数量为 1–100')
                    // Counter on model serializes imports; transaction rolls back all labels on collision.
                    const m = (await models.findOneAndUpdate({ _id: modelId, event }, { $inc: { serial: data.quantity } }, { session, returnDocument: 'after', includeResultMetadata: true })).value
                    const rows = Array.from({ length: data.quantity }, (_, i) => ({ _id: new ObjectId(), event, modelId, code: prefix + '-' + String(m.serial - data.quantity + i + 1).padStart(4, '0'), token: token(), state: 'available', version: 0, holder: null, requestId: null, createdAt: now }))
                    await assets.insertMany(rows, { session }); result = { count: rows.length, assetIds: rows.map(a => String(a._id)) }
                } else if (command === 'request') {
                    eligible(ctx)
                    const purpose = text(data.purpose ?? '', 1000, false)
                    const r = await requestRow(id(data.modelId), data.quantity, data.excessReason, purpose ? { purpose } : {})
                    await requests.insertOne(r, { session }); result = { id: String(r._id), status: r.status, quantity: r.quantity }
                } else if (command === 'apply') {
                    eligible(ctx)
                    const purpose = text(data.purpose, 1000)
                    if (!Array.isArray(data.items) || !data.items.length || data.items.length > 20) fail(400, '一次申请 1–20 种设备')
                    const batch = new ObjectId(), seen = new Set(), rows = []
                    for (const item of data.items) {
                        if (!item || typeof item !== 'object') fail(400, '申请数据无效')
                        const modelId = id(item.modelId)
                        if (seen.has(String(modelId))) fail(400, '同一种设备只需添加一次')
                        seen.add(String(modelId))
                        rows.push(await requestRow(modelId, item.quantity, item.excessReason, { batch, purpose }))
                    }
                    await requests.insertMany(rows, { session })
                    result = { id: String(batch), status: 'pending', count: rows.length }
                } else if (['approve', 'reject', 'cancel'].includes(command)) {
                    // A batch is decided as a whole. Requests made before batches existed are their own batch.
                    const byBatch = data.batchId !== undefined
                    const scope = byBatch ? { $or: [{ batch: id(data.batchId) }, { _id: id(data.batchId), batch: { $exists: false } }] } : { _id: id(data.requestId) }
                    const list = await requests.find({ event, ...scope, ...(command === 'cancel' ? { user } : {}) }, { session }).sort({ _id: 1 }).toArray()
                    if (!list.length) fail(404, '申请不存在')
                    const pendingList = list.filter(r => r.status === 'pending')
                    if (!pendingList.length) fail(409, '仅待处理申请可执行此操作')
                    const state = { approve: 'approved', reject: 'rejected', cancel: 'cancelled' }[command], allAllocated = []
                    if (command === 'approve') await beneficiary(ctx, pendingList[0].user, session, true)
                    // Reason/remark is optional for both partial approval and rejection.
                    const rejectReason = ['reject', 'approve'].includes(command) ? text(data.reason ?? '', 500, false) : ''
                    // Multi-round approval: items=[{ requestId, quantity, action? }].
                    // Rows omitted or with quantity 0 stay pending (deferred) by default unless action === 'reject'.
                    const decisions = new Map(pendingList.map(r => [String(r._id), { mode: data.items === undefined ? 'approve' : 'defer', quantity: data.items === undefined ? (r.quantity || 1) : 0, asked: r.quantity || 1 }]))
                    if (command === 'approve' && data.items !== undefined) {
                        if (!Array.isArray(data.items) || data.items.length > 20) fail(400, '批准明细无效')
                        for (const it of data.items) {
                            const key = it && typeof it.requestId === 'string' ? it.requestId : ''
                            const current = decisions.get(key)
                            if (!current) fail(400, '批准明细与申请不符')
                            if (!Number.isInteger(it.quantity) || it.quantity < 0 || it.quantity > current.asked) fail(400, '批准数量须在 0 与申请数量之间')
                            if (it.action !== undefined && !['approve', 'defer', 'reject'].includes(it.action)) fail(400, '批准操作无效')
                            const mode = it.quantity > 0 ? 'approve' : (it.action === 'reject' ? 'reject' : 'defer')
                            decisions.set(key, { ...current, mode, quantity: mode === 'approve' ? it.quantity : 0 })
                        }
                        if (![...decisions.values()].some(d => (d.mode === 'approve' && d.quantity > 0) || d.mode === 'reject')) fail(400, '请至少选择一项「批准」或「拒绝」')
                    }
                    const modelName = async modelId => (await models.findOne({ _id: modelId }, { session }))?.name || '设备'
                    const lines = { granted: [], deferred: [], cut: [] }
                    let decidedCount = 0
                    for (const r of pendingList) {
                        const asked = r.quantity || 1
                        const dec = command === 'approve' ? decisions.get(String(r._id)) : { mode: command === 'reject' ? 'reject' : 'cancel', quantity: 0 }
                        if (command === 'approve' && dec.mode === 'defer') {
                            lines.deferred.push(`${await modelName(r.modelId)} × ${asked}`)
                            continue
                        }
                        decidedCount++
                        const quantity = command === 'approve' ? dec.quantity : 0
                        let allocated = []
                        if (command === 'approve' && quantity > 0) {
                            allocated = await assets.find({ event, modelId: r.modelId, state: 'available' }, { session }).sort({ code: 1 }).limit(quantity).toArray()
                            if (allocated.length !== quantity) fail(409, `「${await modelName(r.modelId)}」可借余量不足，申请保持待处理`)
                            const changed = await assets.updateMany({ event, _id: { $in: allocated.map(a => a._id) }, state: 'available' }, { $set: { state: 'reserved', holder: r.user, requestId: r._id, quotaTeamId: r.quotaTeamId || null, note: '申请批准', reservedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session })
                            if (changed.modifiedCount !== quantity) fail(409, '库存已变化，申请保持待处理')
                            allAllocated.push(...allocated)
                        }
                        const rowState = command === 'approve' && dec.mode === 'reject' ? 'rejected' : state
                        await requests.updateOne({ _id: r._id, status: 'pending' }, { $set: { status: rowState, active: rowState === 'approved', updatedAt: now, ...((rowState === 'rejected' || (rowState === 'approved' && quantity < asked)) && rejectReason ? { rejectReason } : {}), ...(rowState === 'approved' && quantity < asked ? { quantity, requestedQuantity: asked } : {}), ...(allocated.length ? { assetIds: allocated.map(a => a._id), reservedQuantity: allocated.length } : {}) } }, { session })
                        if (command !== 'cancel') (quantity ? lines.granted : lines.cut).push(`${await modelName(r.modelId)} × ${quantity || asked}${quantity && quantity < asked ? `（申请 ${asked} 件）` : ''}`)
                    }
                    if (command === 'approve') {
                        if (lines.granted.length > 0) {
                            const partial = lines.deferred.length > 0 || lines.cut.length > 0 || pendingList.some(r => { const d = decisions.get(String(r._id)); return d.mode === 'approve' && d.quantity < (r.quantity || 1) })
                            await notify(event, pendingList[0].user, 'material.approved', partial ? '设备申请部分批准，请到物料台领取' : '设备申请已批准，请到物料台领取', [`已批准：${lines.granted.join('、')}`, lines.deferred.length && `暂留待审：${lines.deferred.join('、')}`, lines.cut.length && `未批准：${lines.cut.join('、')}`, partial && rejectReason && `原因：${rejectReason}`, '领取时请出示个人码。'].filter(Boolean).join('\n'), session)
                        } else if (lines.cut.length > 0) {
                            await notify(event, pendingList[0].user, 'material.rejected', lines.deferred.length ? '部分设备申请未通过' : '设备申请未通过', [`未批准：${lines.cut.join('、')}`, lines.deferred.length && `暂留待审：${lines.deferred.join('、')}`, rejectReason && `原因：${rejectReason}`].filter(Boolean).join('\n'), session)
                        }
                    }
                    if (command === 'reject') await notify(event, pendingList[0].user, 'material.rejected', '设备申请未通过', [`申请：${lines.cut.join('、')}`, rejectReason && `原因：${rejectReason}`].filter(Boolean).join('\n'), session)
                    result = byBatch
                        ? { id: data.batchId, status: state, count: decidedCount, deferredCount: lines.deferred.length, ...(allAllocated.length ? { assetIds: allAllocated.map(a => String(a._id)) } : {}) }
                        : { id: String(pendingList[0]._id), status: state, ...(allAllocated.length ? { assetId: String(allAllocated[0]._id), assetIds: allAllocated.map(a => String(a._id)) } : {}) }
                } else if (['checkoutBatch', 'returnBatch'].includes(command)) {
                    // One lending transaction: a single bad item rolls every device back.
                    if (!Array.isArray(data.items) || !data.items.length || data.items.length > 20) fail(400, '一次处理 1–20 台设备')
                    const seen = new Set(), batchAssetIds = []
                    for (const item of data.items) {
                        if (!item || typeof item !== 'object') fail(400, '处理数据无效')
                        const assetId = id(item.assetId)
                        if (seen.has(String(assetId))) fail(400, '同一台设备一次只需处理一件')
                        seen.add(String(assetId))
                        batchAssetIds.push(assetId)
                    }
                    // The whole batch shares one dynamic QR; every device must belong to its holder or team slot.
                    const badge = await participantAt(data.participantCode)
                    const items = []
                    for (const item of data.items) {
                        const a = await assets.findOne({ _id: id(item.assetId), event }, { session })
                        if (!a) fail(404, '设备不存在')
                        // Batch returns always scan the device; only the single legacy path may omit it.
                        if (command === 'returnBatch' && !matchesAssetCode(a, item.assetCode)) fail(409, '扫描的设备不匹配')
                        items.push(await (command === 'checkoutBatch' ? checkoutOne(a, item, badge, batchAssetIds) : returnOne(a, item, badge.user, undefined, batchAssetIds)))
                    }
                    result = { items, count: items.length }
                } else if (['reserve', 'release', 'checkout', 'return', 'restore', 'markAsset'].includes(command)) {
                    const a = await getAsset()
                    const assetModel = await models.findOne({ _id: a.modelId, event }, { session })
                    const freeState = assetModel?.archived || a.retireOnReturn ? 'retired' : 'available'
                    if (command === 'reserve') {
                        if (a.state !== 'available') fail(409, '只有可借设备才能预留')
                        // Only someone who can collect it: checkout requires a confirmed participant too.
                        const holder = await beneficiary(ctx, data.userId, session, true)
                        const quotaOwner = await teamQuota.scope(db, event, holder, session)
                        await changedAsset(a, data.version, { state: 'reserved', holder, quotaTeamId: quotaOwner.teamId, note: text(data.note, 500), requestId: null, reservedAt: now })
                        result = { assetId: String(a._id), status: 'reserved' }
                    } else if (command === 'release') {
                        if (a.state !== 'reserved') fail(409, '只有预留设备才能释放')
                        const note = text(data.note, 500)
                        await changedAsset(a, data.version, { state: freeState, holder: null, requestId: null, quotaTeamId: null, note })
                        await reconcileRequest(a.requestId, event, session, now)
                        await notify(event, a.holder, 'material.released', '预留的设备已释放', `${assetModel?.name || '设备'}（${a.code}）的预留已被释放，如仍需要请重新申请。`, session)
                        result = { assetId: String(a._id), status: freeState }
                    } else if (command === 'checkout') {
                        result = await checkoutOne(a, data)
                    } else if (command === 'return') {
                        const returner = data.participantCode !== undefined && data.participantCode !== ''
                            ? (await participantAt(data.participantCode)).user
                            : null
                        result = await returnOne(a, data, returner, freeState)
                    } else if (command === 'markAsset') {
                        // An idle device found faulty, missing or worn out, without a loan first.
                        if (a.state !== 'available') fail(409, '只有可借设备可以直接标记')
                        if (!['maintenance', 'lost', 'retired'].includes(data.state)) fail(400, '请选择维修、丢失或退役')
                        await changedAsset(a, data.version, { state: data.state, note: text(data.note, 500), lastReturnLoanId: null, ...(data.state === 'retired' ? { retiredAt: now } : {}) })
                        result = { assetId: String(a._id), status: data.state }
                    } else {
                        if (!['maintenance', 'lost'].includes(a.state)) fail(409, '只有维修或丢失设备可复检入库')
                        const note = text(data.note, 500)
                        if (a.lastReturnLoanId) {
                            const resolved = await loans.updateOne({ _id: a.lastReturnLoanId, event, assetId: a._id, active: false, condition: a.state === 'lost' ? 'lost' : 'damaged', resolution: { $exists: false } }, { $set: { resolution: { at: now, state: freeState, note } } }, { session })
                            if (resolved.modifiedCount !== 1) fail(409, '异常借用记录已变更，请刷新后重试')
                        }
                        await changedAsset(a, data.version, { state: freeState, note, lastReturnLoanId: null })
                        result = { assetId: String(a._id), status: freeState }
                    }
                } else fail(404, '未知操作')
                if (hooks.afterWrite) await hooks.afterWrite()
                result = json(result)
                // Store an audit copy without reusable scan tokens.
                const audit = redact(data)
                await operations.insertOne({ event, actor: user, key, fingerprint, command, data: audit, result: result && result.token ? { ...result, token: undefined } : result, createdAt: now }, { session })
            }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 10000 })
            return result
        } catch (e) {
            if (e.code === 11000) {
                const previous = await replay(); if (previous) return previous
                fail(409, '已有有效申请、编号重复或设备已被处理，请刷新')
            }
            throw e
        } finally { session.endSession() }
    }
    return { init, snapshot, list, scan, mutate }
}
