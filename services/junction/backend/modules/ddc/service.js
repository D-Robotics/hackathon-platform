const { visibility, publicResults } = require('./result-fields')
const admissionTemplate = require('./admission-template')
const {displayName: profileName}=require('./display-name')
const { ObjectId } = require('mongoose').mongo
const crypto = require('crypto')
const { fail, page, meta, pick } = require('./http')
const { hash, json, id, text } = require('../event-flow/common')
const application = require('./application')
const registrationDefaults = require('./registration-defaults')
const { participantToken, badgeFor, badgeFromCode } = require('../material/badges')
const permissions = require('../event-permissions')
const roleTransfer = require('./role-transfer')
const checkin = c => { if (!c.permissions.checkin) fail(403, '仅签到工作人员或管理员可以操作') }
// Check-in staff see the phone masked; organisers, who already read the full application, see it whole.
const maskPhone = v => { const s = String(v || ''); return s.length > 7 ? s.slice(0, 3) + '****' + s.slice(-4) : s ? '****' : '' }
const checkinView = (r, full) => ({ id: String(r._id), user: r.user, status: r.status, version: r.ddcVersion || 0, details: { ...pick(r.ddcApplication || {}, ['name', 'org']), phone: full ? r.ddcApplication?.phone || '' : maskPhone(r.ddcApplication?.phone) }, history: (r.ddcHistory || []).filter(h => h.action === 'checkedIn').map(h => pick(h, ['action', 'at'])) })
// Labels describe the intended recipient; they never authenticate the claimant.
function invitationRecipient(data) {
    if (data.recipientLabel !== undefined) {
        if (typeof data.recipientLabel !== 'string' || !data.recipientLabel.trim() || data.recipientLabel.trim().length > 100) fail(400, '请填写姓名或备注（最多 100 字）')
        return { recipientLabel: data.recipientLabel.trim() }
    }
    // Compatibility for already-open older clients. Existing email invitations remain valid.
    const email = text(data.email, 254).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, '请填写姓名或备注')
    return { recipientLabel: email, email }
}
const staff = c => { if (!c.staff) fail(403, '仅活动管理员可以操作') }
const review = c => { if (!c.permissions.review) fail(403, '仅报名审核工作人员或管理员可以操作') }
// Invitations are never rewritten when they lapse: accepting one already checks expiresAt, so the
// lists report a lapsed pending link as expired, and ?status=pending returns only links that still work.
const invitationStatus = r => (r.status === 'pending' && r.expiresAt && new Date(r.expiresAt) <= new Date() ? 'expired' : r.status)
function invitationFilter(c, query) {
    if (query.status === undefined || query.status === '') return { event: c.event._id }
    if (query.status !== 'pending') fail(400, '邀请状态筛选无效')
    return { event: c.event._id, status: 'pending', expiresAt: { $gt: new Date() } }
}
const personName = p => profileName(p)
const settingFields = ['registrationStartTime', 'registrationEndTime', 'submissionsStartTime', 'submissionsEndTime', 'published', 'galleryOpen', ...admissionTemplate.fields]
// Draft saves and referral claims can repeat every few seconds; their operation rows only
// serve idempotent retries, so they expire. Other commands keep theirs as the audit trail.
const shortLived = ['draft', 'readNotification', 'referralClaim'], shortLivedMs = 7 * 86400000
// Notes written before edit/delete existed have no id; derive a stable one from author and time.
const noteId = n => n.id || 'legacy-' + hash({ by: n.by, at: n.at }).slice(0, 24)
const registrationView = r => ({ roleTransfer: roleTransfer.summary(r), attribution: r.ddcAttribution || null, id: String(r._id), user: r.user, status: r.status, ...require('./rejection').state(r), details: r.ddcApplication, history: r.ddcHistory || [], stage: r.ddcReview?.stage || null, notes: (r.ddcReview?.notes || []).map(n => ({ ...n, id: noteId(n) })), recommendations: (r.ddcReview?.recommendations || []).map(n => ({ ...pick(n, ['user', 'name', 'at', 'reason']), decision: n.decision || 'accepted' })), createdAt: r.createdAt, updatedAt: r.updatedAt, version: r.ddcVersion || 0 })
module.exports = function create(db, client) {
    const events = db.collection('events'), regs = db.collection('registrations'), profiles = db.collection('userprofiles')
    const operations = db.collection('ddc_api_operations'), messages = db.collection('ddc_notifications'), invites = db.collection('ddc_judge_invitations'), staffInvites = db.collection('ddc_staff_invitations'), locks = db.collection('ddc_locks')
    const resources = require('../resources/service')(db, client, context)
    const guardian = require('./guardians')(db, context)
    const referral = require('./referrals')(db, context)
    const traffic = require('./traffic')(db, context)
    const privateMessages = require('./messages')(db, context)
    async function init() {
        // Create the lock collection up front rather than inside concurrent transactions.
        await db.createCollection('ddc_locks').catch(e => { if (e.code !== 48) throw e })
        await Promise.all([
            regs.createIndex({ event: 1, user: 1 }, { unique: true }),
            guardian.init(),
            referral.init(),
            traffic.init(),
            db.collection('ddc_staff').createIndex({ event: 1, user: 1 }, { unique: true }),
            staffInvites.createIndex({ tokenHash: 1 }, { unique: true }),
            operations.createIndex({ event: 1, actor: 1, key: 1 }, { unique: true }),
            operations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
            messages.createIndex({ event: 1, user: 1, createdAt: -1 }),
            invites.createIndex({ tokenHash: 1 }, { unique: true }),
            db.collection('ddc_rate_limits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
            db.collection('ddc_revoked_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        ])
    }
    async function context(slug, user, session) {
        const event = await events.findOne({ slug }, { session })
        if (!event) fail(404, '活动不存在')
        const profile = user ? await profiles.findOne({ userId: user }, { session }) : null
        const access = await permissions.resolve(db, event, user, session)
        const judge = user ? await db.collection('ddc_judges').findOne({ event: event._id, user }, { session }) : null
        return { event, user, profile: profile || {}, staff: access.admin, permissions: access, worker: access.worker, judge: !!judge }
    }
    function registrationWindow(event, now = new Date()) {
        const start = event.registrationStartTime, end = event.registrationEndTime
        return { open: !!event.published && !!start && !!end && +now >= +new Date(start) && +now <= +new Date(end), entryVisible: !!event.published && !!start && !!end && Number.isFinite(+new Date(start)) && Number.isFinite(+new Date(end)) && +now <= +new Date(end), start, end, serverTime: now }
    }
    async function publicRegistrationWindow(slug) { const c = await context(slug); return { ...registrationWindow(c.event), galleryOpen: c.event.published === true && c.event.galleryOpen === true } }
    async function mine(slug, user) {
        const c = await context(slug, user), r = await regs.findOne({ event: c.event._id, user })
        return { ...application.view(c.profile, r), ...(r ? { guardianAdmission: await guardian.admissionState(c.event._id, r) } : {}), readOnly: !!(c.staff || c.worker || c.judge || r?.ddcRoleTransfer?.active), roleTransfer: roleTransfer.summary(r), registrationWindow: registrationWindow(c.event) }
    }
    async function confirmedGroup(slug, user) {
        const c = await context(slug, user)
        const a = await require('../participant-access').access(db, String(c.event._id), user)
        if (!a.approved || !['confirmed', 'checkedIn'].includes(a.status)) fail(403, '确认参赛后可查看正式选手通知群', 'CONFIRMED_GROUP_UNAVAILABLE')
        return { ...require('./confirmed-group'), link: admissionTemplate.defaults(c.event).ddcAdmissionGroupLink }
    }
    async function transferPreview(slug, actor, target) {
        const c = await context(slug, actor), user = text(target || actor, 200)
        if (actor !== user) staff(c)
        if (!await profiles.findOne({ userId: user })) fail(404, '账号不存在')
        return json(await roleTransfer.preview(db, c.event, user))
    }
    const APPLICATION_SEARCH_FIELDS = ['ddcApplication.name', 'ddcApplication.phone', 'ddcApplication.email', 'ddcApplication.org', 'ddcApplication.position', 'ddcApplication.city', 'ddcApplication.departureCity', 'ddcApplication.skills', 'ddcApplication.source', 'ddcApplication.teamInfo', 'ddcApplication.projectPlan', 'ddcApplication.idea', 'ddcApplication.hardwareNeeds', 'user']
    const CHECKIN_SEARCH_FIELDS = ['ddcApplication.name', 'ddcApplication.phone', 'ddcApplication.org', 'ddcApplication.position', 'ddcApplication.city', 'ddcApplication.email']
    const PLAYER_SEARCH_FIELDS = ['user', 'ddcApplication.name', 'ddcApplication.email', 'ddcApplication.org', 'ddcApplication.position']
    function searchFilter(raw, fields) {
        const terms = text(raw, 100).split(/\s+/).filter(Boolean).slice(0, 6)
        if (!terms.length) return null
        const clauses = terms.map(term => {
            const rx = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
            return { $or: fields.map(k => ({ [k]: rx })) }
        })
        return clauses.length === 1 ? clauses[0] : { $and: clauses }
    }
    function filters(c, query, fields = APPLICATION_SEARCH_FIELDS) {
        const filter = { event: c.event._id, ddcApplication: { $exists: true }, status: { $ne: 'incomplete' }, ...roleTransfer.submittedFilter }
        if (query.status) { if (!['incomplete', 'pending', 'accepted', 'rejected', 'confirmed', 'checkedIn', 'cancelled'].includes(query.status)) fail(400, '报名状态无效'); filter.status = query.status }
        if (query.stage) {
            if (!['review', 'initial', 'interview', 'waitlist'].includes(query.stage)) fail(400, '筛选阶段无效')
            if (query.status && query.status !== 'pending') fail(400, '审核阶段仅适用于待审核报名')
            filter.status = 'pending'
            filter['ddcReview.stage'] = query.stage === 'review' ? { $ne: 'waitlist' } : query.stage === 'initial' ? null : query.stage
        }
        if (query.referral) { const referralCode = referral.normalize(query.referral); if (!referralCode) fail(400, '来源筛选无效'); filter['ddcAttribution.partner.code'] = referralCode }
        if (query.myReview !== undefined && query.myReview !== '') {
            if (!['reviewed', 'unreviewed'].includes(query.myReview)) fail(400, '我的审核筛选无效')
            // Use the authenticated actor and this round's active suggestions, before paging.
            filter['ddcReview.recommendations.user'] = query.myReview === 'reviewed' ? c.user : { $ne: c.user }
        }
        if (query.q) { const match = searchFilter(query.q, fields); if (match) Object.assign(filter, match) }
        return filter
    }
    // The review queue runs on the applicant's submission time, the same time the list and the CSV
    // show. A draft has no submission time yet, so it waits behind every submitted row, ordered by
    // its last save. Rows older than the submission time fall back to their creation date, never to
    // the last edit: a review or a check-in moves a row through the tabs without reordering it. The
    // list, the export and the detail page's prev/next share this order, so paging and a row's
    // neighbours always agree.
    const reviewAt = { $addFields: {
        ddcHasSubmit: { $cond: [{ $and: [{ $ne: ['$status', 'incomplete'] }, { $ifNull: ['$ddcApplication.sentAt', false] }] }, 1, 0] },
        ddcSortTime: { $cond: [{ $eq: ['$status', 'incomplete'] }, { $ifNull: ['$updatedAt', '$createdAt'] }, { $ifNull: [
            { $convert: { input: '$ddcApplication.sentAt', to: 'date', onError: null, onNull: null } },
            { $ifNull: ['$createdAt', new Date(0)] },
        ] }] },
    } }
    const reviewOrder = { $sort: { ddcHasSubmit: -1, ddcSortTime: -1, _id: -1 } }
    // The opinions on one application in three layers: what the board leans to (verdict), how
    // settled it is (agreement), and how many votes there are. The list, the CSV, the tab counts and
    // the detail page's neighbours all read this one classification, so a filter describes the same
    // rows everywhere.
    const VERDICTS = ['none', 'single', 'accepted', 'waitlist', 'rejected', 'split']
    const AGREEMENTS = ['unanimous', 'majority', 'tie']
    // The older one-dimensional filter stays valid for clients that still send it.
    const LEGACY_OPINIONS = { none: { verdict: 'none' }, single: { verdict: 'single' }, split: { verdict: 'split' }, unanimous: { agreement: 'unanimous' }, majority: { agreement: 'majority' } }
    const opinionKind = query => {
        const chosen = {}
        if (query.opinion !== undefined && query.opinion !== '') {
            if (!Object.hasOwn(LEGACY_OPINIONS, query.opinion)) fail(400, '建议筛选无效')
            Object.assign(chosen, LEGACY_OPINIONS[query.opinion])
        }
        if (query.verdict !== undefined && query.verdict !== '') {
            if (!VERDICTS.includes(query.verdict)) fail(400, '建议结论无效')
            chosen.verdict = query.verdict
        }
        if (query.agreement !== undefined && query.agreement !== '') {
            if (!AGREEMENTS.includes(query.agreement)) fail(400, '建议一致度无效')
            chosen.agreement = query.agreement
        }
        if (query.suggestion) {
            if (!['none','accepted','waitlist','rejected'].includes(query.suggestion)) fail(400, '建议类型无效')
            chosen.suggestion = query.suggestion
        }
        if (query.consensus) {
            if (!['single','unanimous','mixed'].includes(query.consensus)) fail(400, '建议情况无效')
            chosen.consensus = query.consensus
        }
        return Object.keys(chosen).length ? chosen : null
    }
    // Votes lead when the queue is browsed by opinion; every other list keeps the submission order.
    const reviewVoteField = query => ({ accepted:'ddcAcceptedVotes', waitlist:'ddcWaitlistVotes', rejected:'ddcRejectedVotes' }[query.suggestion] || 'ddcVotes')
    const reviewSort = query => query.sort === 'votes'
        ? { $sort: { ddcHasSubmit: -1, [reviewVoteField(query)]: -1, ddcSortTime: -1, _id: -1 } }
        : reviewOrder
    const voteCount = decision => ({ $size: { $filter: {
        input: { $ifNull: ['$ddcReview.recommendations', []] }, as: 'vote',
        cond: { $eq: [{ $ifNull: ['$$vote.decision', 'accepted'] }, decision] },
    } } })
    const opinionAt = { $addFields: {
        ddcVotes: { $size: { $ifNull: ['$ddcReview.recommendations', []] } },
        ddcAcceptedVotes: voteCount('accepted'),
        ddcWaitlistVotes: voteCount('waitlist'),
        ddcRejectedVotes: voteCount('rejected'),
    } }
    // A tie at the top means no verdict yet; otherwise the verdict is whichever decision leads.
    const opinionKindAt = { $addFields: {
        ddcTop: { $max: ['$ddcAcceptedVotes', '$ddcWaitlistVotes', '$ddcRejectedVotes'] },
        ddcTopCount: { $add: [
            { $cond: [{ $eq: ['$ddcAcceptedVotes', { $max: ['$ddcAcceptedVotes', '$ddcWaitlistVotes', '$ddcRejectedVotes'] }] }, 1, 0] },
            { $cond: [{ $eq: ['$ddcWaitlistVotes', { $max: ['$ddcAcceptedVotes', '$ddcWaitlistVotes', '$ddcRejectedVotes'] }] }, 1, 0] },
            { $cond: [{ $eq: ['$ddcRejectedVotes', { $max: ['$ddcAcceptedVotes', '$ddcWaitlistVotes', '$ddcRejectedVotes'] }] }, 1, 0] },
        ] },
    } }
    const opinionFieldsAt = { $addFields: {
        ddcVerdict: { $switch: { branches: [
            { case: { $eq: ['$ddcVotes', 0] }, then: 'none' },
            { case: { $eq: ['$ddcVotes', 1] }, then: 'single' },
            { case: { $gte: ['$ddcTopCount', 2] }, then: 'split' },
            { case: { $eq: ['$ddcAcceptedVotes', '$ddcTop'] }, then: 'accepted' },
            { case: { $eq: ['$ddcWaitlistVotes', '$ddcTop'] }, then: 'waitlist' },
        ], default: 'rejected' } },
        ddcAgreement: { $switch: { branches: [
            { case: { $lt: ['$ddcVotes', 2] }, then: null },
            { case: { $gte: ['$ddcTopCount', 2] }, then: 'tie' },
            { case: { $eq: ['$ddcTop', '$ddcVotes'] }, then: 'unanimous' },
        ], default: 'majority' } },
    } }
    const reviewPipeline = (filter, kind) => {
        const stages = [{ $match: filter }, reviewAt, opinionAt, opinionKindAt, opinionFieldsAt]
        if (kind?.verdict) stages.push({ $match: { ddcVerdict: kind.verdict } })
        if (kind?.agreement) stages.push({ $match: { ddcAgreement: kind.agreement } })
        if (kind?.suggestion) stages.push({ $match: kind.suggestion === 'none' ? {ddcVotes:0} : {[reviewVoteField(kind)]:{$gt:0}} })
        if (kind?.consensus === 'single') stages.push({$match:{ddcVotes:1}})
        if (kind?.consensus === 'unanimous') stages.push({$match:{ddcVotes:{$gte:2},$expr:{$eq:['$ddcTop','$ddcVotes']}}})
        if (kind?.consensus === 'mixed') stages.push({$match:{ddcVotes:{$gte:2},$expr:{$lt:['$ddcTop','$ddcVotes']}}})
        return stages
    }
    async function reviewViews(event, rows) {
        const views = rows.map(registrationView)
        const users = [...new Set(views.flatMap(r => r.recommendations.map(n => n.user)).filter(Boolean))]
        if (!users.length) return views
        const filter = { event, status: 'accepted', acceptedBy: { $in: users } }
        const projection = { acceptedBy: 1, recipientLabel: 1 }
        const [eventNames, judgeRows, staffRows, people] = await Promise.all([
            events.findOne({ _id: event }, { projection: { ddcReviewerNames: 1 } }),
            invites.find(filter).project(projection).sort({ acceptedAt: -1, createdAt: -1, _id: -1 }).toArray(),
            staffInvites.find(filter).project(projection).sort({ acceptedAt: -1, createdAt: -1, _id: -1 }).toArray(),
            profiles.find({ userId: { $in: users } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1 }).toArray(),
        ])
        const labels = new Map(Object.entries(eventNames?.ddcReviewerNames || {}).filter(([, name]) => typeof name === 'string' && name.trim()).map(([user, name]) => [user, name.trim()])), nicknames = new Map(people.map(p => [p.userId, profileName(p)]))
        // A claimed judge invitation takes precedence over a staff invitation. For each
        // kind use the latest nonempty label, including when permissions were later removed.
        for (const invite of [...judgeRows, ...staffRows]) {
            const label = typeof invite.recipientLabel === 'string' ? invite.recipientLabel.trim() : ''
            if (label && !labels.has(invite.acceptedBy)) labels.set(invite.acceptedBy, label)
        }
        return views.map(r => ({ ...r, recommendations: r.recommendations.map(n => ({ ...n,
            name: labels.get(n.user) || nicknames.get(n.user) || n.name || n.user,
        })) }))
    }
    async function list(slug, user, query = {}) {
        const c = await context(slug, user); review(c)
        const p = page(query), filter = filters(c, query), opinion = opinionKind(query)
        const counted = () => regs.aggregate([...reviewPipeline(filter, opinion), { $count: 'n' }]).toArray().then(r => r[0]?.n || 0)
        const [rows, total] = await Promise.all([
            regs.aggregate([...reviewPipeline(filter, opinion), reviewSort(query), { $skip: p.skip }, { $limit: p.limit }]).toArray(),
            opinion ? counted() : regs.countDocuments(filter),
        ])
        const [views, admissions] = await Promise.all([reviewViews(c.event._id, rows), guardian.admissionStates(c.event._id, rows)])
        return json({ applications: views.map((view, i) => ({ ...view, guardianAdmission: admissions[i] })), pagination: meta(p, total) })
    }
    // Find neighbours relative to the application itself. Removing a reviewed row from a
    // filtered queue may change page numbers, but never the anchor's position in the order.
    async function neighbors(slug, user, regId, query = {}) {
        const c = await context(slug, user); review(c)
        const anchor = await regs.findOne({ _id: id(regId), event: c.event._id, ddcApplication: { $exists: true } })
        if (!anchor) fail(404, '报名不存在')
        const filter = filters(c, query), p = page(query), opinion = opinionKind(query)
        // The list order, read back for the anchor: submitted rows first by submission time,
        // then drafts by last save. Every row has a time (the oldest possible one as a last
        // resort), so range filters alone find both neighbours and never skip a tie.
        // Votes lead when the queue is browsed by opinion; the submission time is the other order.
        const byVotes = query.sort === 'votes', voteField = reviewVoteField(query)
        const [key] = await regs.aggregate([{ $match: { _id: anchor._id } }, reviewAt, opinionAt, { $project: { ddcHasSubmit: 1, ddcSortTime: 1, [voteField]: 1 } }]).toArray()
        const later = { $or: [
            ...(byVotes ? [
                { [voteField]: { $gt: key[voteField] } },
                { [voteField]: key[voteField], ddcSortTime: { $gt: key.ddcSortTime } },
                { [voteField]: key[voteField], ddcSortTime: key.ddcSortTime, _id: { $gt: anchor._id } },
            ] : [{ ddcSortTime: { $gt: key.ddcSortTime } }, { ddcSortTime: key.ddcSortTime, _id: { $gt: anchor._id } }]),
        ] }
        const earlier = { $or: [
            ...(byVotes ? [
                { [voteField]: { $lt: key[voteField] } },
                { [voteField]: key[voteField], ddcSortTime: { $lt: key.ddcSortTime } },
                { [voteField]: key[voteField], ddcSortTime: key.ddcSortTime, _id: { $lt: anchor._id } },
            ] : [{ ddcSortTime: { $lt: key.ddcSortTime } }, { ddcSortTime: key.ddcSortTime, _id: { $lt: anchor._id } }]),
        ] }
        const before = key.ddcHasSubmit === 1 ? { ddcHasSubmit: 1, ...later } : { $or: [{ ddcHasSubmit: 1 }, { ddcHasSubmit: 0, ...later }] }
        const after = key.ddcHasSubmit === 1 ? { $or: [{ ddcHasSubmit: 1, ...earlier }, { ddcHasSubmit: 0 }] } : { ddcHasSubmit: 0, ...earlier }
        // Walking the queue forwards is the list order; walking back is the same order reversed.
        const order = (dir, extra = {}) => byVotes
            ? { ddcHasSubmit: -dir, [voteField]: -dir, ddcSortTime: -dir, _id: -dir, ...extra }
            : { ddcHasSubmit: -dir, ddcSortTime: -dir, _id: -dir, ...extra }
        const scan = (range, dir) => regs.aggregate([
            ...reviewPipeline(filter, opinion), { $match: range }, { $sort: order(dir) }, { $limit: 1 },
        ]).toArray()
        const count = async (range, extra) => (await regs.aggregate([
            ...reviewPipeline(filter, opinion), ...(range ? [{ $match: range }] : []), ...(extra ? [{ $match: extra }] : []), { $count: 'n' },
        ]).toArray())[0]?.n || 0
        const [prev, next, countBefore, total, included] = await Promise.all([
            scan(before, -1),
            scan(after, 1),
            count(before),
            opinion ? count(null) : regs.countDocuments(filter),
            opinion ? count(null, { _id: anchor._id }) : regs.countDocuments({ $and: [filter, { _id: anchor._id }] }),
        ])
        const atPage = n => Math.floor(n / p.limit) + 1
        return { prev: prev[0] ? { id: String(prev[0]._id), page: atPage(Math.max(0, countBefore - 1)) } : null,
            next: next[0] ? { id: String(next[0]._id), page: atPage(countBefore + included) } : null,
            position: included ? countBefore + 1 : null, total,
            page: Math.min(atPage(countBefore), Math.max(1, Math.ceil(total / p.limit))) }
    }
    async function staffInvitationPreview(slug, user, token) {
        const c = await context(slug, user), now = new Date()
        const invitation = await staffInvites.findOne({ event: c.event._id, tokenHash: hash(text(token, 64)), status: 'pending', expiresAt: { $gt: now } })
        if (!invitation) fail(404, '邀请已被使用、已撤销或已过期', 'INVITATION_INVALID')
        return { kind: invitation.kind || 'staff', roles: invitation.roles || [], recipientLabel: invitation.recipientLabel || invitation.email || '', expiresAt: invitation.expiresAt }
    }
    // What a judge invitation link offers, before accepting it: the group and who it was made for.
    // Only a live link answers; a used, revoked or expired one reads INVITATION_INVALID like accepting would.
    async function invitationPreview(slug, user, token) {
        const c = await context(slug, user), now = new Date()
        const invitation = await invites.findOne({ event: c.event._id, tokenHash: hash(text(token, 64)), status: 'pending', expiresAt: { $gt: now } })
        if (!invitation) fail(404, '邀请无效或已过期', 'INVITATION_INVALID')
        return { group: invitation.group, recipientLabel: invitation.recipientLabel || '', expiresAt: invitation.expiresAt }
    }
    // Tab totals in one read: per status, and per review stage for pending ones, under the search.
    // scope 'checkin' counts only confirmed and checked-in applicants, for check-in staff.
    async function counts(slug, user, query = {}, scope = 'applications') {
        const c = await context(slug, user); if (scope === 'checkin') checkin(c); else review(c)
        const filter = filters(c, { q: query.q, referral: query.referral, myReview: query.myReview }, scope === 'checkin' ? CHECKIN_SEARCH_FIELDS : APPLICATION_SEARCH_FIELDS)
        if (scope === 'checkin') filter.status = { $in: ['confirmed', 'checkedIn'] }
        const [rows, drafts] = await Promise.all([
            regs.aggregate([{ $match: filter }, { $group: { _id: { status: '$status', stage: '$ddcReview.stage' }, n: { $sum: 1 } } }]).toArray(),
            scope === 'checkin' ? 0 : regs.countDocuments(filters(c, { q: query.q, referral: query.referral, myReview: query.myReview, status: 'incomplete' })),
        ])
        const out = { total: 0, status: {}, stage: { review: 0, initial: 0, interview: 0, waitlist: 0 } }
        for (const { _id: k, n } of rows) {
            out.total += n; out.status[k.status] = (out.status[k.status] || 0) + n
            if (k.status === 'pending') { const stage = k.stage || 'initial'; if (stage in out.stage) out.stage[stage] += n; if(stage !== 'waitlist') out.stage.review += n }
        }
        if (scope !== 'checkin') out.status.incomplete = drafts
        // The pending queue's opinion breakdown, for the same search and review stage the tabs show.
        if (scope !== 'checkin') {
            const pendingFilter = { ...filters(c, { q: query.q, referral: query.referral, myReview: query.myReview }), status: 'pending' }
            if (query.stage) pendingFilter['ddcReview.stage'] = query.stage === 'review' ? {$ne:'waitlist'} : query.stage === 'interview' || query.stage === 'waitlist' ? query.stage : null
            const opinions = await regs.aggregate([{ $match: pendingFilter }, opinionAt, opinionKindAt, opinionFieldsAt, { $group: { _id: { v: '$ddcVerdict', a: '$ddcAgreement' }, n: { $sum: 1 } } }]).toArray()
            out.verdict = { none: 0, single: 0, accepted: 0, waitlist: 0, rejected: 0, split: 0 }
            out.breakdown = {}
            for (const { _id: k, n } of opinions) {
                if (k.v in out.verdict) out.verdict[k.v] += n
                if (k.a) out.breakdown[`${k.v}|${k.a}`] = n
            }
            // Legacy one-dimensional totals, still read by older clients.
            const sumAgreement = a => ['accepted', 'waitlist', 'rejected'].reduce((t, v) => t + (out.breakdown[`${v}|${a}`] || 0), 0)
            out.opinion = { none: out.verdict.none, single: out.verdict.single, split: out.verdict.split, unanimous: sumAgreement('unanimous'), majority: sumAgreement('majority') }
            // Categories overlap: a mixed application belongs to every suggestion it received.
            const facets = {}
            for (const suggestion of ['none','accepted','waitlist','rejected']) facets[suggestion] = [...reviewPipeline(pendingFilter, {suggestion}), {$count:'n'}]
            const [totals] = await regs.aggregate([{$match:pendingFilter},{$facet:facets}]).toArray()
            out.suggestion = Object.fromEntries(Object.entries(totals).map(([key, rows])=>[key,rows[0]?.n || 0]))
            const chosen = opinionKind({suggestion:query.suggestion})
            const [cases] = await regs.aggregate([{$match:pendingFilter},{$facet:Object.fromEntries(['single','unanimous','mixed'].map(consensus=>[consensus,[...reviewPipeline(pendingFilter,{...chosen,consensus}),{$count:'n'}]]))}]).toArray()
            out.consensus = Object.fromEntries(Object.entries(cases).map(([key,rows])=>[key,rows[0]?.n || 0]))
        }
        return out
    }
    async function checkInList(slug, user, query = {}) {
        const c = await context(slug, user); checkin(c)
        if (query.status && !['confirmed', 'checkedIn'].includes(query.status)) fail(400, '签到仅支持已确认和已签到状态')
        const p = page(query), filter = { event: c.event._id, status: query.status || { $in: ['confirmed', 'checkedIn'] }, ddcApplication: { $exists: true } }
        if (query.q) { const match = searchFilter(query.q, CHECKIN_SEARCH_FIELDS); if (match) Object.assign(filter, match) }
        const [rows, total] = await Promise.all([regs.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), regs.countDocuments(filter)])
        return json({ applications: rows.map(r => checkinView(r, c.staff)), pagination: meta(p, total) })
    }
    async function registrationLinks(event, users) {
        const rows = await regs.find({ event, user: { $in: users }, ddcApplication: { $exists: true } }).project({ user: 1, status: 1, ddcRoleTransfer: 1 }).toArray()
        return new Map(rows.map(r => [r.user, { registrationId: String(r._id), registrationStatus: r.status, roleTransfer: roleTransfer.summary(r) }]))
    }
    async function staffList(slug, user, query = {}) {
        const c = await context(slug, user); staff(c)
        const p = page(query), filter = { event: c.event._id }
        if (query.group !== undefined) { if (query.group !== 'staff') fail(400, '成员分类无效'); filter.roles = { $ne: 'applicationReviewer' } }
        const [rows, total] = await Promise.all([db.collection('ddc_staff').find(filter).sort({ updatedAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), db.collection('ddc_staff').countDocuments(filter)])
        const people = await profiles.find({ userId: { $in: rows.map(r => r.user) } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1, email: 1 }).toArray()
        const judges = await db.collection('ddc_judges').find({ event: c.event._id, user: { $in: rows.map(r => r.user) } }).toArray()
        const links = await registrationLinks(c.event._id, rows.map(r => r.user))
        return json({ items: rows.map(r => { const p = people.find(p => p.userId === r.user), judge = judges.find(j => j.user === r.user); return { user: r.user, roles: r.roles, version: r.version, updatedAt: r.updatedAt, name: profileName(p), email: p?.email || '', ...(links.get(r.user) || {}), ...(judge ? { judgeGroup: judge.group } : {}) } }), pagination: meta(p, total) })
    }
    async function staffAccounts(slug, user, query = {}) {
        const c = await context(slug, user); staff(c)
        const q = text(query.q || '', 100).trim()
        if (q.length < 2) fail(400, '至少输入两个字符搜索账号')
        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const rows = await profiles.find({ $or: ['userId', 'firstName', 'lastName', 'ddcDisplayName'].map(k => ({ [k]: { $regex: escaped, $options: 'i' } })) }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1, email: 1 }).sort({ userId: 1 }).limit(20).toArray()
        const grants = await db.collection('ddc_staff').find({ event: c.event._id, user: { $in: rows.map(r => r.userId) } }).toArray()
        return json({ items: rows.map(p => { const g = grants.find(g => g.user === p.userId); return { user: p.userId, name: profileName(p), email: p.email || '', roles: g?.roles || [], version: g?.version || 0 } }) })
    }
    async function members(slug, user) {
        const c = await context(slug, user); staff(c)
        const judges = await db.collection('ddc_judges').find({ event: c.event._id }).toArray()
        const reviewGrants = await db.collection('ddc_staff').find({ event: c.event._id, roles: 'applicationReviewer' }).toArray()
        const reviewers = reviewGrants.map(g => g.user)
        const admins = new Set([c.event.owner, ...(c.event.organisers || [])])
        const ids = [...new Set([...admins, ...reviewers, ...judges.map(j => j.user)].filter(Boolean))]
        const people = await profiles.find({ userId: { $in: ids } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1, email: 1 }).toArray()
        const links = await registrationLinks(c.event._id, ids)
        const person = u => { const p = people.find(x => x.userId === u); return { user: u, name: personName(p), email: p?.email || '', ...(links.get(u) || {}) } }
        return json({ owner: person(c.event.owner), organisers: (c.event.organisers || []).filter(u => u !== c.event.owner).map(person), reviewStaff: reviewGrants.filter(g => !admins.has(g.user)).map(g => ({ ...person(g.user), roles: g.roles, version: g.version || 0, updatedAt: g.updatedAt })), judges: (await Promise.all(judges.map(async j => ({ ...person(j.user), group: j.group, hasTasks: !!(await db.collection('ddc_judging_assignments').findOne({ event: c.event._id, 'reviewers.user': j.user }) || await db.collection('ddc_scores').findOne({ event: c.event._id, judge: j.user })) })))).sort((a, b) => a.group.localeCompare(b.group) || a.user.localeCompare(b.user)), canManageOrganisers: c.event.owner === user, settingsVersion: c.event.ddcSettingsVersion || 0 })
    }
    // Every account that has started an application, for the members page. Contact details stay
    // with 报名审核; this lists the account, its status and team.
    async function players(slug, user, query = {}) {
        const c = await context(slug, user); staff(c)
        const p = page(query), filter = { event: c.event._id, ddcApplication: { $exists: true } }
        if (query.transfer) { if (query.transfer !== 'active') fail(400, '报名类型无效'); filter['ddcRoleTransfer.active'] = true }
        if (query.q) { const match = searchFilter(query.q, PLAYER_SEARCH_FIELDS); if (match) Object.assign(filter, match) }
        const [rows, total] = await Promise.all([regs.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), regs.countDocuments(filter)])
        const users = rows.map(r => r.user)
        const teams = await db.collection('teams').find({ event: c.event._id, $or: [{ owner: { $in: users } }, { members: { $in: users } }] }).project({ name: 1, owner: 1, members: 1 }).toArray()
        return json({ players: rows.map(r => { const t = teams.find(t => t.owner === r.user || (t.members || []).includes(r.user)); return { id: String(r._id), user: r.user, name: r.ddcApplication?.name || '', email: r.ddcApplication?.email || '', status: r.status, ...require('./rejection').state(r), roleTransfer: roleTransfer.summary(r), team: t ? { name: t.name || '', captain: t.owner === r.user } : null, createdAt: r.createdAt, version: r.ddcVersion || 0 } }), pagination: meta(p, total) })
    }
    // Organiser dashboard: one count per thing that needs attention, across every module.
    async function overview(slug, user) {
        const c = await context(slug, user); staff(c)
        const event = c.event._id, count = (name, filter = {}) => db.collection(name).countDocuments({ event, ...filter })
        const group = async (name, field, filter = {}) => Object.fromEntries((await db.collection(name).aggregate([{ $match: { event, ...filter } }, { $group: { _id: '$' + field, n: { $sum: 1 } } }]).toArray()).map(r => [r._id, r.n]))
        // Every application count shares one base, so 待初筛 = pending − interview − waitlist never drifts.
        const submitted = { ddcApplication: { $exists: true }, status: { $ne: 'incomplete' }, ...roleTransfer.submittedFilter }
        const [statuses, interview, waitlist, teams, lockedTeams, works, requests, assets, rounds, assignments, staffCount, judges, staffInvites, judgeInvites, teamRows, staleReservations, reviewUsers] = await Promise.all([
            group('registrations', 'status', submitted),
            count('registrations', { ...submitted, status: 'pending', 'ddcReview.stage': 'interview' }),
            count('registrations', { ...submitted, status: 'pending', 'ddcReview.stage': 'waitlist' }),
            count('teams'), count('teams', { $or: [{ complete: true }, { ddcLockedAt: { $exists: true } }] }),
            group('projects', 'ddcPublicationStatus'),
            // Applications, as the hardware page counts them: rows submitted together are one batch.
            db.collection('material_requests').distinct('batch', { event, status: 'pending', batch: { $exists: true } }).then(async batches => batches.length + await count('material_requests', { status: 'pending', batch: { $exists: false } })),
            group('material_assets', 'state'),
            db.collection('ddc_judging_rounds').find({ event, round: 'prelim' }).project({ _id: 0, round: 1, status: 1 }).toArray(),
            group('ddc_judging_assignments', 'round'),
            count('ddc_staff', { 'roles.0': { $exists: true } }), count('ddc_judges'),
            count('ddc_staff_invitations', { status: 'pending', expiresAt: { $gt: new Date() } }), count('ddc_judge_invitations', { status: 'pending', expiresAt: { $gt: new Date() } }),
            db.collection('teams').find({ event }).project({ owner: 1, members: 1 }).toArray(),
            // Reserved for a day without being collected; older rows fall back to their last update.
            count('material_assets', require('../material/asset-filter').overdueReservation()),
            db.collection('ddc_staff').distinct('user', { event, roles: 'applicationReviewer' }),
        ])
        const inTeams = teamRows.flatMap(t => [t.owner, ...(t.members || [])])
        const unteamed = await count('registrations', { ...submitted, status: { $in: ['confirmed', 'checkedIn'] }, user: { $nin: inTeams } })
        const round = r => ({ status: rounds.find(x => x.round === r)?.status || 'open', projects: assignments[r] || 0 })
        return json({
            applications: { total: Object.values(statuses).reduce((a, b) => a + b, 0), pending: statuses.pending || 0, interview, waitlist, accepted: statuses.accepted || 0, confirmed: statuses.confirmed || 0, checkedIn: statuses.checkedIn || 0, rejected: statuses.rejected || 0, cancelled: statuses.cancelled || 0 },
            teams: { total: teams, locked: lockedTeams, submitted: works.published || 0, drafts: Object.entries(works).filter(([k]) => k !== 'published').reduce((a, [, n]) => a + n, 0), unteamed },
            hardware: { pendingRequests: requests, reserved: assets.reserved || 0, staleReservations, loaned: assets.loaned || 0, maintenance: assets.maintenance || 0, lost: assets.lost || 0, available: assets.available || 0 },
            judging: { prelim: round('prelim'), published: !!c.event.ddcResults?.published },
            members: { organisers: new Set([c.event.owner, ...(c.event.organisers || []), ...reviewUsers].filter(Boolean)).size, staff: staffCount, judges, pendingInvitations: staffInvites + judgeInvites },
        })
    }
    async function invitationViews(rows) {
        const people = await profiles.find({ userId: { $in: [...new Set(rows.map(r => r.acceptedBy).filter(Boolean))] } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1 }).toArray()
        return rows.map(r => ({ ...pick(r, ['_id', 'kind', 'recipientLabel', 'email', 'roles', 'group', 'expiresAt', 'acceptedBy', 'acceptedAt', 'createdAt']), status: invitationStatus(r), acceptedName: profileName(people.find(p => p.userId === r.acceptedBy)) }))
    }
    async function staffInvitations(slug, user, query = {}) {
        const c = await context(slug, user); staff(c)
        const p = page(query), filter = invitationFilter(c, query)
        const rows = await staffInvites.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray()
        return json({ invitations: (await invitationViews(rows)).map(r => ({ kind: 'staff', ...r })), pagination: meta(p, await staffInvites.countDocuments(filter)) })
    }
    async function detail(slug, user, regId) {
        const c = await context(slug, user); review(c)
        const r = await regs.findOne({ _id: id(regId), event: c.event._id, ddcApplication: { $exists: true } })
        if (!r) fail(404, '报名不存在')
        // Show who acted by name rather than by account id.
        const actors = [...new Set((r.ddcHistory || []).map(h => h.actor).filter(Boolean))]
        const names = Object.fromEntries((await profiles.find({ userId: { $in: actors } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1 }).toArray()).map(p => [p.userId, profileName(p, '', '')]))
        const [view] = await reviewViews(c.event._id, [r])
        const work = await permissions.resolve(db, c.event, r.user)
        const judge = await db.collection('ddc_judges').findOne({ event: c.event._id, user: r.user })
        return json({ ...view, guardianAdmission: await guardian.admissionState(c.event._id, r), canRestoreParticipation: !!r.ddcRoleTransfer?.active && !work.admin && !work.worker && !judge, history: view.history.map(h => ({ ...h, actorName: names[h.actor] || '' })) })
    }
    // Resolves a participant's personal code (DDC:U:…, issued by the material module) to their
    // application so the check-in desk can scan instead of search. Read-only; check-in itself
    // still goes through the versioned checkin command.
    async function byCode(slug, user, raw) {
        const c = await context(slug, user); checkin(c)
        const token = participantToken(text(raw, 200))
        if (!token) fail(400, '这不是选手个人码', 'WRONG_CODE')
        const badge = await badgeFromCode(db.collection('material_badges'), c.event._id, raw)
        if (!badge) fail(404, '个人码已过期、无效或不属于本活动，请刷新后重新扫码')
        const r = await regs.findOne({ event: c.event._id, user: badge.user, ddcApplication: { $exists: true }, status: { $ne: 'incomplete' } })
        if (!r || !['confirmed', 'checkedIn'].includes(r.status)) fail(404, '这位选手尚未确认参赛，不能签到')
        return json(checkinView(r, c.staff))
    }
    // Lets organisers show or reissue a participant's personal code (e.g. a phone left behind).
    // Same badge record as the material module; created on first use like there. Check-in staff
    // may not: a live code also checks out hardware in the participant's name.
    async function personalCode(slug, user, regId) {
        const c = await context(slug, user); staff(c)
        const r = await regs.findOne({ _id: id(regId), event: c.event._id, ddcApplication: { $exists: true } })
        if (!r) fail(404, '报名不存在')
        if (!['confirmed', 'checkedIn'].includes(r.status)) fail(409, '确认参赛后才有个人码')
        await require('../participant-access').requirePersonalCodeAccess(db, String(c.event._id), r.user)
        return badgeFor(db.collection('material_badges'), c.event._id, r.user)
    }
    async function exportRows(slug, user, query) { const c = await context(slug, user); review(c); return regs.aggregate([...reviewPipeline(filters(c, query), opinionKind(query)), reviewSort(query)]) }
    async function settings(slug, user) { const c = await context(slug, user); staff(c); return json({ ...pick(c.event, settingFields), ...admissionTemplate.defaults(c.event), version: c.event.ddcSettingsVersion || 0, owner: c.event.owner, organisers: c.event.organisers || [], serverTime: new Date() }) }
    function recordReturn(r, actor, message, now, rejectionMode) {
        const review = r.ddcReview || {}
        r.ddcReview = { ...review, rejectionMode, returnRequest: { message, at: now },
            returnHistory: [...(review.returnHistory || []), { at: now, actor, message, rejectionMode, version: r.ddcVersion, application: r.ddcApplication }],
        }
    }
    const publicProjectView = p => (p.ddcGallerySnapshot && typeof p.ddcGallerySnapshot === 'object') ? { ...p, ...p.ddcGallerySnapshot, _id: p._id, team: p.team, status: p.status } : p
    async function gallery(slug, query = {}) {
        const c = await context(slug), p = page(query)
        if (!c.event.published || !c.event.galleryOpen) return { projects: [], pagination: meta(p, 0) }
        const filter = { event: c.event._id, ddcPublicationStatus: 'published', ddcGalleryApproved: true }
        const clauses = []
        if (query.track) { const track = text(query.track, 100); clauses.push({ $or: [{ 'ddcGallerySnapshot.track': track }, { ddcGallerySnapshot: { $exists: false }, track }] }) }
        if (query.q) {
            const q = text(query.q, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const teams = await db.collection('teams').find({ event: c.event._id, name: { $regex: q, $options: 'i' } }).project({ _id: 1 }).toArray()
            const match = { $regex: q, $options: 'i' }
            clauses.push({ $or: [...['name', 'summary', 'technologies'].map(key => ({ ['ddcGallerySnapshot.' + key]: match })), { ddcGallerySnapshot: { $exists: false }, $or: ['name', 'summary', 'technologies'].map(key => ({ [key]: match })) }, { team: { $in: teams.map(t => t._id) } }] })
        }
        if (clauses.length) filter.$and = clauses
        const [rows, total] = await Promise.all([db.collection('projects').find(filter).sort({ updatedAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), db.collection('projects').countDocuments(filter)])
        const teams = await db.collection('teams').find({ event: c.event._id, _id: { $in: rows.map(r => r.team) } }).project({ name: 1, ddcBooth: 1 }).toArray()
        return json({ projects: rows.map(r => { const pub = publicProjectView(r), t = teams.find(x => String(x._id) === String(r.team)); const booth = t?.ddcBooth?.code ? { code: t.ddcBooth.code, zone: t.ddcBooth.zone || '' } : null; return { ...require('../project/publication').serialize(pub), platforms: Array.isArray(pub.platforms) ? pub.platforms : [], hasCover: !!pub.coverFileId, teamName: t?.name || '', booth } }), pagination: meta(p, total) })
    }
    async function galleryProject(slug, projectId) {
        const c = await context(slug)
        if (!c.event.published || !c.event.galleryOpen || !/^[a-f\d]{24}$/i.test(projectId || '')) fail(404, '作品未公开')
        const project = await db.collection('projects').findOne({ _id: new ObjectId(projectId), event: c.event._id, ddcPublicationStatus: 'published', ddcGalleryApproved: true })
        if (!project) fail(404, '作品未公开')
        const team = await db.collection('teams').findOne({ _id: project.team, event: c.event._id }, { projection: { name: 1, ddcBooth: 1 } })
        const pub = publicProjectView(project)
        const booth = team?.ddcBooth?.code ? { code: team.ddcBooth.code, zone: team.ddcBooth.zone || '' } : null
        return json({ project: { ...require('../project/publication').serialize(pub), platforms: Array.isArray(pub.platforms) ? pub.platforms : [], hasCover: !!pub.coverFileId, teamName: team?.name || '', booth } })
    }
    async function projectCover(slug, projectId) {
        const c = await context(slug)
        if (!c.event.published || !c.event.galleryOpen || !/^[a-f\d]{24}$/i.test(projectId || '')) fail(404, '作品未公开')
        const p = await db.collection('projects').findOne({ _id: new ObjectId(projectId), event: c.event._id, ddcPublicationStatus: 'published', ddcGalleryApproved: true })
        const coverFileId = p && publicProjectView(p).coverFileId
        if (!p || !/^[a-f\d]{24}$/i.test(coverFileId || '')) fail(404, '作品没有封面')
        const file = await db.collection('ddc_project_files').findOne({ _id: new ObjectId(coverFileId), event: c.event._id, project: p._id, active: true })
        if (!file || !/\.(png|jpe?g|webp)$/i.test(file.name)) fail(404, '封面不存在')
        const bytes = await require('./storage')(db).read(file)
        const type = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png' : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' : bytes.length >= 12 && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP' ? 'image/webp' : null
        if (!type) fail(404, '封面格式无效')
        return { bytes, type }
    }
    async function projectReadme(slug, projectId) {
        const c = await context(slug)
        if (!c.event.published || !c.event.galleryOpen) fail(404, '作品未公开')
        if (typeof projectId !== 'string' || !/^[a-f\d]{24}$/i.test(projectId)) fail(404, '作品不存在')
        const p = await db.collection('projects').findOne({ _id: new ObjectId(projectId), event: c.event._id, ddcPublicationStatus: 'published', ddcGalleryApproved: true })
        if (!p) fail(404, '作品未公开')
        return require('../event-flow/readme').readReadme(publicProjectView(p).source)
    }
    async function results(slug, query = {}) {
        const c = await context(slug)
        return publicResults(c.event, query)
    }
    async function notifications(slug, user, query = {}) {
        const c = await context(slug, user), p = page(query), filter = { event: c.event._id, user }
        if (query.unread !== undefined) { if (!['true', 'false'].includes(query.unread)) fail(400, 'unread 参数无效'); filter.read = query.unread === 'false' }
        const [rows, total, unread] = await Promise.all([messages.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), messages.countDocuments(filter), messages.countDocuments({ event: c.event._id, user, read: false })])
        return json({ notifications: rows.map(r => pick(r, ['_id', 'type', 'title', 'body', 'image', 'link', 'qrLink', 'senderName', 'conversationId', 'teamMessageSeq', 'read', 'createdAt', 'readAt'])), unread, pagination: meta(p, total) })
    }
    async function invitations(slug, user, query = {}) {
        const c = await context(slug, user); staff(c)
        const p = page(query), filter = invitationFilter(c, query)
        const rows = await invites.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray()
        return json({ invitations: await invitationViews(rows), pagination: meta(p, await invites.countDocuments(filter)) })
    }
    const sync = (r, session) => roleTransfer.sync(db, r, session)
    async function notify(c, r, action, session, publicMessage = '') {
        const labels = { confirmed: '参赛已确认，请加入正式选手通知群', accepted: '报名已录取，请确认参赛', rejected: r.ddcReview?.rejectionMode === 'final' ? '报名审核未通过' : '报名已退回，请修改资料后重新提交', resubmitted: '报名已重新提交，等待审核', shortlist: '报名审核中，请留意后续沟通安排', waitlist: '报名已进入候补名单', reopened: '报名已重新进入审核，请等待新的审核结果', checkedIn: '签到成功', cancelledByOrganiser: '组织方已将你标记为放弃参赛' }
        if (action === 'accepted') { labels.accepted = admissionTemplate.defaults(c.event).ddcAdmissionTitle; if (!publicMessage.trim()) publicMessage = admissionTemplate.render(c.event, r.ddcApplication?.name) }
        if (action === 'rejected' && r.ddcReview?.rejectionMode === 'final') { const t = admissionTemplate.defaults(c.event); labels.rejected = t.ddcRejectionTitle; if (!publicMessage.trim()) publicMessage = t.ddcRejectionBody.replaceAll('{姓名}', () => r.ddcApplication?.name || '选手') }
        if (action === 'waitlist') { const t = admissionTemplate.defaults(c.event); labels.waitlist = t.ddcWaitlistTitle; if (!publicMessage.trim()) publicMessage = t.ddcWaitlistBody.replaceAll('{姓名}', () => r.ddcApplication?.name || '选手') }
        if (action === 'confirmed') publicMessage = require('./confirmed-group').description
        if (labels[action]) await messages.insertOne({ event: c.event._id, user: r.user, type: 'application.' + action, ...(action === 'accepted' ? { qrLink: admissionTemplate.defaults(c.event).ddcAdmissionGroupLink, link: admissionTemplate.defaults(c.event).ddcAdmissionGroupLink } : {}), title: labels[action], body: [labels[action], publicMessage].filter(Boolean).join('\n\n'), read: false, createdAt: new Date() }, { session })
    }
    async function run(slug, actor, command, data, key) {
        const user = typeof actor === 'string' ? actor : actor?.sub
        if (!user) fail(401, '请先登录')
        if (!/^[a-zA-Z0-9_-]{12,100}$/.test(key || '')) fail(400, '缺少有效 Idempotency-Key', 'IDEMPOTENCY_KEY_REQUIRED')
        if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, '请求内容无效')
        const session = client.startSession(), fingerprint = hash({ command, data }); let result
        try {
            await session.withTransaction(async () => {
                const c = await context(slug, user, session), event = c.event._id
                // Deleting members and inviting organisers are for the event owner alone.
                const ownerCommands = ['removeStaff', 'deletePlayer', 'inviteOrganiser']
                if (ownerCommands.includes(command) && c.event.owner !== user) fail(403, '仅活动所有者可以操作')
                const adminCommands = ['staff', 'inviteStaff', 'revokeStaffInvite', ...ownerCommands, 'cancelParticipation', 'restoreParticipation', 'settings', 'organisers', 'invite', 'revokeInvite', 'publishResults', 'referralCreate', 'referralSetStatus', 'referralSetCategory', 'referralCorrect', 'review', 'reviewBatch', 'reopenReview', 'sendPrivateMessage']
                if (adminCommands.includes(command)) staff(c)
                if (['recommendation', 'note', 'editNote', 'deleteNote'].includes(command)) review(c)
                if (['checkin', 'scanCheckin', 'undoCheckin'].includes(command)) checkin(c)
                if (['draft', 'submit', 'confirm', 'withdraw', 'decline', 'referralClaim'].includes(command) && (c.staff || c.worker || c.judge)) fail(403, '当前为工作身份，原报名可在个人中心查看')
                if (command === 'organisers' && c.event.owner !== user) fail(403, '仅活动所有者可以维护组织者')
                // Drafts, submissions and referral claims only write the applicant's own
                // registration, profile or claim row, so they lock per applicant and many
                // applicants can act at once; a claim cannot race the submit that locks it.
                // A submission racing a settings change that closes registration may still
                // land; it read the window that was open when it started.
                // Every other command shares the event lock with team/project commands, so
                // withdrawal, role changes and event windows cannot race those mutations.
                if (['draft', 'submit', 'referralClaim'].includes(command)) await locks.updateOne({ _id: `registration:${event}:${user}` }, { $inc: { revision: 1 } }, { upsert: true, session })
                else await events.updateOne({ _id: event }, { $inc: { ddcFlowRevision: 1 } }, { session })
                const old = await operations.findOne({ event, actor: user, key }, { session })
                if (old) {
                    if (old.fingerprint !== fingerprint) fail(409, '操作编号已用于其他内容', 'IDEMPOTENCY_CONFLICT')
                    result = command === 'checkin' ? pick(old.result, ['ok', 'status', 'version']) : old.result
                    // Stored responses from before the visibility fix may include staff-only events.
                    if (result.application) result = { ...result, application: { ...result.application, timeline: application.timeline(result.application.timeline || []) } }
                    return
                }
                result = json(await execute(c, command, data, session, actor))
                const createdAt = new Date()
                await operations.insertOne({ event, actor: user, key, command, fingerprint, result: ['invite', 'inviteStaff', 'inviteOrganiser'].includes(command) ? { ...result, token: undefined } : result, createdAt, ...(shortLived.includes(command) ? { expiresAt: new Date(+createdAt + shortLivedMs) } : {}) }, { session })
            }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } })
            return result
        } finally { session.endSession() }
    }
    async function execute(c, command, data, session, actor) {
        if (command === 'sendPrivateMessage') return privateMessages.send(c, data, session)
        if (command === 'referralCreate') return referral.create(c, data, session)
        if (command === 'referralSetStatus') return referral.setStatus(c, data, session)
        if (command === 'referralSetCategory') return referral.setCategory(c, data, session)
        if (command === 'referralCorrect') return referral.correct(c, data, session)
        if (command === 'referralClaim') return referral.claim(c, data, session)
        const event = c.event._id, now = new Date(), user = c.user
        if (command === 'recommendation') {
            if (typeof data.recommended !== 'boolean' || Object.keys(data).some(k => !['id', 'recommended', 'reason', 'decision'].includes(k))) fail(400, '审核建议格式无效')
            const decision = data.decision === undefined ? 'accepted' : data.decision
            if (!['accepted', 'rejected', 'waitlist'].includes(decision)) fail(400, '审核建议类型无效')
            if (data.reason !== undefined && (typeof data.reason !== 'string' || data.reason.length > 1000)) fail(400, '建议理由须为 1000 字以内的文字')
            const reason = data.reason?.trim()
            const r = await regs.findOne({ _id: id(data.id), event, ddcApplication: { $exists: true } }, { session })
            if (!r) fail(404, '报名不存在')
            if (!['pending', 'rejected'].includes(r.status)) fail(409, '当前报名状态不能调整录取建议', 'STATE_CONFLICT')
            const old = r.ddcReview?.recommendations || [], current = old.find(item => item.user === user)
            const editing = !!current && data.recommended && (decision !== (current.decision || 'accepted') || (reason !== undefined && reason !== (current.reason || '')))
            if (!!current === data.recommended && !editing) return { ok: true, recommended: !!current, version: r.ddcVersion || 0 }
            const recommendation = { user, name: profileName(c.profile, user, ''), at: now, reason: reason || '', decision }
            const recommendations = !data.recommended ? old.filter(item => item.user !== user) : current ? old.map(item => item.user === user ? recommendation : item) : [...old, recommendation]
            r.ddcReview = { ...(r.ddcReview || {}), recommendations }
            r.ddcVersion = (r.ddcVersion || 0) + 1; r.updatedAt = now
            r.ddcHistory = [...(r.ddcHistory || []), { action: editing ? 'recommendationUpdated' : data.recommended ? 'recommendationAdded' : 'recommendationWithdrawn', actor: user, at: now, decision: data.recommended ? decision : current?.decision || 'accepted', ...(editing ? { fromDecision: current.decision || 'accepted' } : {}), reason: data.recommended ? recommendation.reason : current?.reason || '' }]
            await regs.replaceOne({ _id: r._id, event }, r, { session })
            return { ok: true, recommended: data.recommended, version: r.ddcVersion }
        }
        if (command === 'staff') return permissions.save(db, c, data, session)
        if (command === 'restoreParticipation') {
            const r = await regs.findOne({ _id: id(data.id), event }, { session })
            if (!r) fail(404, '报名不存在')
            return roleTransfer.restore(db, c.event, r, data, user, session)
        }
        if (command === 'inviteStaff') {
            const recipient = invitationRecipient(data), roles = permissions.validRoles(data.roles)
            if (!roles.length) fail(400, '请选择工作人员权限')
            if (recipient.email) await staffInvites.updateMany({ event, email: recipient.email, status: 'pending' }, { $set: { status: 'revoked' } }, { session })
            const token = crypto.randomBytes(32).toString('hex'), row = { _id: new ObjectId(), event, ...recipient, roles, tokenHash: hash(token), status: 'pending', createdAt: now, createdBy: user, expiresAt: new Date(+now + 7 * 86400000) }
            await staffInvites.insertOne(row, { session }); return { id: String(row._id), token, ...recipient, roles, expiresAt: row.expiresAt }
        }
        if (command === 'inviteOrganiser') {
            const recipient = invitationRecipient(data)
            if (recipient.email) await staffInvites.updateMany({ event, email: recipient.email, kind: 'organiser', status: 'pending' }, { $set: { status: 'revoked' } }, { session })
            const token = crypto.randomBytes(32).toString('hex'), row = { _id: new ObjectId(), event, kind: 'organiser', ...recipient, roles: [], tokenHash: hash(token), status: 'pending', createdAt: now, createdBy: user, expiresAt: new Date(+now + 7 * 86400000) }
            await staffInvites.insertOne(row, { session }); return { id: String(row._id), kind: 'organiser', token, ...recipient, expiresAt: row.expiresAt }
        }
        if (command === 'revokeStaffInvite') {
            const invitation = await staffInvites.findOne({ _id: id(data.id), event, status: 'pending' }, { session })
            if (!invitation) fail(409, '邀请不存在或已处理')
            if (invitation.kind === 'organiser' && c.event.owner !== user) fail(403, '仅活动所有者可以撤销组织者邀请')
            await staffInvites.updateOne({ _id: invitation._id }, { $set: { status: 'revoked' } }, { session }); return { ok: true }
        }
        if (command === 'removeStaff') {
            const target = text(data.user, 200), row = await db.collection('ddc_staff').findOne({ event, user: target }, { session })
            if (!row) fail(404, '工作人员不存在')
            if (data.version !== (row.version || 0)) fail(409, '权限已变化，请刷新后重试', 'VERSION_CONFLICT')
            const publicMessage = text(data.publicMessage || '', 1000, true)
            await db.collection('ddc_staff').deleteOne({ _id: row._id }, { session })
            await messages.insertOne({ event, user: target, type: 'permissions.removed', title: '活动工作权限已移除', body: publicMessage || '你在本届活动中的工作权限已移除，如有疑问请联系组织方。', read: false, createdAt: now }, { session })
            return { user: target, removed: true }
        }
        // Removes the application only; the account stays and may apply again. Anything the
        // participant still holds in the event has to be settled first.
        if (command === 'deletePlayer') {
            const r = await regs.findOne({ _id: id(data.id), event }, { session })
            if (!r) fail(404, '报名不存在')
            if (data.version !== (r.ddcVersion || 0)) fail(409, '报名版本已变化，请刷新', 'VERSION_CONFLICT')
            if (await db.collection('teams').findOne({ event, $or: [{ owner: r.user }, { members: r.user }] }, { session })) fail(409, '该选手仍在团队中，请先让其退出团队', 'ACTIVE_OBLIGATIONS')
            if (await db.collection('material_assets').findOne({ event, holder: r.user, state: { $in: ['reserved', 'loaned'] } }, { session }) || await db.collection('material_requests').findOne({ event, user: r.user, active: true }, { session })) fail(409, '请先处理该选手的物料申请和借用设备', 'ACTIVE_OBLIGATIONS')
            await db.collection('teams').updateMany({ event }, { $pull: { candidates: { userId: r.user } } }, { session })
            await regs.deleteOne({ _id: r._id }, { session })
            await profiles.updateOne({ userId: r.user }, { $pull: { registrations: { event } } }, { session })
            return { id: String(r._id), user: r.user, deleted: true }
        }
        // An invitation is a single-use link: whoever opens it
        // while logged in receives the role on their own account ID. The email only records who
        // the link was sent to. Accepting adds the invited roles to any the account already holds.
        if (command === 'acceptStaffInvite') {
            const token = text(data.token, 64), invitation = await staffInvites.findOne({ event, tokenHash: hash(token), status: 'pending', expiresAt: { $gt: now } }, { session })
            if (!invitation) fail(404, '邀请无效或已过期', 'INVITATION_INVALID')
            if (!c.profile.userId) fail(409, '请先完善账号资料', 'PROFILE_INCOMPLETE')
            if (invitation.kind === 'organiser') {
                if (user === c.event.owner || (c.event.organisers || []).includes(user)) fail(409, '该账号已是活动管理员')
                if (await db.collection('ddc_judges').findOne({ event, user }, { session }) || await db.collection('teams').findOne({ event, $or: [{ owner: user }, { members: user }] }, { session })) fail(409, '评委或团队成员不能兼任组织者')
                if ((await permissions.resolve(db, c.event, user, session)).worker) fail(409, '请先撤销该账号的工作人员权限，再设为组织者')
                if (await regs.findOne({ event, user, status: { $in: ['pending', 'accepted', 'confirmed', 'checkedIn'] } }, { session })) fail(409, '已报名的选手不能兼任组织者')
                if ((c.event.organisers || []).length >= 50) fail(409, '组织者已达 50 人上限')
                await events.updateOne({ _id: event }, { $addToSet: { organisers: user }, $inc: { ddcSettingsVersion: 1 } }, { session })
                await staffInvites.updateOne({ _id: invitation._id }, { $set: { status: 'accepted', acceptedBy: user, acceptedAt: now } }, { session })
                return { ok: true, organiser: true, roles: [] }
            }
            await roleTransfer.apply(db, c.event, user, 'staff', user, data.transfer, session)
            const current = await db.collection('ddc_staff').findOne({ event, user }, { session })
            const saved = await permissions.grant(db, c.event, user, permissions.validRoles([...new Set([...(current?.roles || []).map(r => permissions.LEGACY[r] || r), ...invitation.roles])]), current?.version || 0, invitation.createdBy, session)
            await staffInvites.updateOne({ _id: invitation._id }, { $set: { status: 'accepted', acceptedBy: user, acceptedAt: now } }, { session })
            return { ok: true, roles: saved.roles }
        }
        // A scanned personal code proves who is at the desk: it rotates every two minutes and only the
        // participant's own screen shows it, so a scan needs no manual ID check. Resolving the code
        // and checking in share one transaction, so a scan cannot straddle a code refresh. Anyone
        // already checked in is reported back unchanged.
        if (command === 'scanCheckin') {
            if (!participantToken(text(data.code, 200))) fail(400, '这不是选手个人码', 'WRONG_CODE')
            const badge = await badgeFromCode(db.collection('material_badges'), event, text(data.code, 200), { session })
            if (!badge) fail(404, '个人码已过期、无效或不属于本活动，请刷新后重新扫码')
            const r = await regs.findOne({ event, user: badge.user, ddcApplication: { $exists: true }, status: { $ne: 'incomplete' } }, { session })
            if (!r || !['confirmed', 'checkedIn'].includes(r.status)) fail(404, '这位选手尚未确认参赛，不能签到')
            const reply = () => ({ ok: r.status === 'checkedIn', id: String(r._id), name: r.ddcApplication?.name || '', status: r.status, version: r.ddcVersion || 0, checkedInAt: [...(r.ddcHistory || [])].reverse().find(h => h.action === 'checkedIn')?.at || null })
            if (r.status === 'checkedIn') return { ...reply(), ok: false }
            r.status = 'checkedIn'; r.ddcVersion = (r.ddcVersion || 0) + 1; r.updatedAt = now
            r.ddcHistory = [...(r.ddcHistory || []), { action: 'checkedIn', actor: user, at: now, method: 'scan' }]
            await regs.replaceOne({ _id: r._id }, r, { session }); await sync(r, session); await notify(c, r, 'checkedIn', session)
            return reply()
        }
        // One decision for many pending applications (报名审核 batch), all or none: each is checked
        // against the version it was read at and recorded and notified exactly as a single review.
        if (command === 'reviewBatch') {
            const rejectionMode = require('./rejection').mode(data)
            if (!['waitlist', 'accepted', 'rejected'].includes(data.decision)) fail(400, '审核决定无效')
            if (!Array.isArray(data.items) || !data.items.length || data.items.length > 100) fail(400, '请选择 1–100 份报名')
            if (new Set(data.items.map(i => String(i?.id))).size !== data.items.length) fail(400, '报名不能重复')
            const publicRequired = ['rejected', 'waitlist'].includes(data.decision)
            if (data.personalizeNames !== undefined && typeof data.personalizeNames !== 'boolean') fail(400, '通知称呼格式无效')
            const reason = text(data.reason ?? '', 1000, data.decision !== 'waitlist'), messageTemplate = text(data.publicMessage ?? '', 1000, !publicRequired)
            const stage = data.decision === 'waitlist' ? 'waitlist' : undefined
            for (const item of data.items) {
                if (!Number.isInteger(item?.version)) fail(400, '请提交读取时的 version', 'VERSION_REQUIRED')
                const r = await regs.findOne({ _id: id(item.id), event, ddcApplication: { $exists: true } }, { session })
                if (!r) fail(404, '报名不存在')
                if (item.version !== (r.ddcVersion || 0)) fail(409, `${r.ddcApplication?.name || '有一份报名'}刚被更新，请刷新后重新选择`, 'VERSION_CONFLICT')
                if (r.status !== 'pending') fail(409, `${r.ddcApplication?.name || '有一份报名'}已不是待审核状态`, 'STATE_CONFLICT')
                if (data.decision === 'accepted') await guardian.assertAdmission(event, r, session)
                const name = typeof r.ddcApplication?.name === 'string' && r.ddcApplication.name.trim() ? r.ddcApplication.name.trim() : '选手'
                const publicMessage = text(data.personalizeNames === true ? messageTemplate.replaceAll('{姓名}', () => name) : messageTemplate, 1000, !publicRequired)
                const details = { reason, publicMessage, fromStatus: r.status, fromStage: r.ddcReview?.stage || null, ...(data.decision === 'rejected' ? { rejectionMode } : {}) }
                if (data.decision === 'rejected') recordReturn(r, user, publicMessage, now, rejectionMode)
                r.ddcReview = { ...(r.ddcReview || {}), stage: stage || null }
                if (!stage) r.status = data.decision
                r.ddcVersion = (r.ddcVersion || 0) + 1; r.updatedAt = now
                r.ddcHistory = [...(r.ddcHistory || []), { action: data.decision, actor: user, at: now, batch: true, ...details, toStatus: r.status, toStage: r.ddcReview.stage }]
                await regs.replaceOne({ _id: r._id }, r, { session }); await sync(r, session); await notify(c, r, data.decision, session, publicMessage)
            }
            return { ok: true, count: data.items.length, decision: data.decision }
        }
        const noteCommands = ['note', 'editNote', 'deleteNote']
        const organiserEdits = ['review', 'reopenReview', 'checkin', 'undoCheckin', 'cancelParticipation']
        if (['draft', 'submit', 'confirm', 'withdraw', 'decline', ...organiserEdits, ...noteCommands].includes(command)) {
            let r = await regs.findOne([...organiserEdits, ...noteCommands].includes(command) ? { _id: id(data.id), event, ddcApplication: { $exists: true } } : { event, user }, { session })
            // Notes change independently; only decisions/form changes use the registration version.
            if (!noteCommands.includes(command) && data.version !== undefined && (!Number.isInteger(data.version) || data.version !== (r?.ddcVersion || 0))) fail(409, '报名版本已变化，请刷新', 'VERSION_CONFLICT')
            if (noteCommands.includes(command)) {
                if (!r) fail(404, '报名不存在')
                if (r.status === 'incomplete') fail(409, '报名尚未提交')
                let update
                if (command === 'note') {
                    const note = { id: String(new ObjectId()), by: user, name: profileName(c.profile, '', ''), at: now, text: text(data.text, 1000) }
                    update = { $push: { 'ddcReview.notes': note, ddcHistory: { action: 'note', actor: user, at: now } }, $set: { updatedAt: now } }
                } else {
                    // Only the author may change a note. The event lock above serialises these writes.
                    const notes = r.ddcReview?.notes || [], i = notes.findIndex(n => noteId(n) === data.noteId)
                    if (i < 0) fail(404, '备注不存在')
                    if (notes[i].by !== user) fail(403, '只能修改或删除自己写的备注')
                    const next = command === 'deleteNote' ? notes.filter((_, j) => j !== i) : notes.map((n, j) => (j === i ? { ...n, id: noteId(n), text: text(data.text, 1000), editedAt: now } : n))
                    update = { $set: { 'ddcReview.notes': next, updatedAt: now }, $push: { ddcHistory: { action: command === 'editNote' ? 'noteEdited' : 'noteDeleted', actor: user, at: now } } }
                }
                const updated = (await regs.findOneAndUpdate({ _id: r._id }, update, { session, returnDocument: 'after', includeResultMetadata: true })).value
                return { ok: true, status: updated.status, stage: updated.ddcReview?.stage || null, notes: registrationView(updated).notes, version: updated.ddcVersion || 0 }
            }
            let action = command, decisionDetails = null
            if (['draft', 'submit'].includes(command)) {
                if (!c.profile.userId) fail(409, '请先完善账号资料', 'PROFILE_INCOMPLETE')
                if (r?.status === 'rejected' && !require('./rejection').state(r).canResubmit) fail(409, '本次报名审核未通过，不能修改或重新提交。如需调整，请联系组织方。', 'APPLICATION_REJECTED_FINAL')
                if (r && !['incomplete', 'rejected'].includes(r.status)) fail(409, '报名已提交，不能覆盖草稿')
                if (!registrationWindow(c.event, now).open && r?.status !== 'rejected') fail(409, '不在报名开放期', 'REGISTRATION_CLOSED')
                if (r?.ddcApplication?.schemaVersion === 2 && data.schemaVersion !== 2) fail(409, '报名表已升级，请刷新页面后继续填写', 'FORM_VERSION_CHANGED')
                // Older under-14 forms stored the phone in the guardian record, not the application.
                // Keep those drafts submittable without making staff confirmation a prerequisite.
                const fields = application.checkFields(data)
                let input = data
                if (command === 'draft' && r?.ddcApplication && r.ddcApplication.schemaVersion === data.schemaVersion) {
                    const saved = Object.entries(r.ddcApplication).filter(([k]) => fields.has(k))
                    input = { ...Object.fromEntries(saved), ...data }
                    // A new consent decision must carry the version the applicant actually saw.
                    if (!Object.hasOwn(data, 'privacyConsent')) input.privacyConsentVersion = r.ddcApplication.privacyConsentVersion
                }
                if (['未满 14 岁', '14—17 岁'].includes(input.ageGroup) && !input.guardianPhone) {
                    const prior = await db.collection('ddc_guardian_confirmations').findOne({ event, user }, { session })
                    if (prior?.phone) input = { ...input, guardianPhone: prior.phone }
                }
                const d = application.validate(input, c.profile, command === 'submit')
                if (command === 'submit') await guardian.recordSubmission(event, user, d, session)
                // Preserve old travel answers, the retired combined 开发工具-experience question and the
                // retired three confirmations (with their own confirmedAt) without asking applicants
                // to re-enter them; only values already in the database carry over, never client input.
                if (data.schemaVersion === 2 && r?.ddcApplication) for (const key of ['city','travel','departureCity','travelCost','specialNeeds','rdkExperience','truthConsent','dataConsent','publicityConsent','confirmedAt']) if (Object.hasOwn(r.ddcApplication, key)) d[key] = r.ddcApplication[key]
                if (command === 'draft' && r && hash(d) === hash(r.ddcApplication)) return application.view(c.profile, r)
                const resubmitting = r?.status === 'rejected'
                let previousReview = r?.ddcReview || {}
                if (command === 'submit' && resubmitting) previousReview = { ...previousReview, stage: null,
                    recommendationRounds: [...(previousReview.recommendationRounds || []), { at: now, version: r.ddcVersion, recommendations: previousReview.recommendations || [] }],
                    recommendations: [], returnRequest: null, rejectionMode: null,
                }
                const previousAttribution = r?.ddcAttribution
                const submittedBefore = (r?.ddcHistory || []).some(h => h.action === 'submitted')
                const attribution = command === 'submit' && !previousAttribution ? (submittedBefore ? { partner: null, conference: false, historical: true, recordedAt: now } : await referral.resolve(event, user, data, session)) : previousAttribution
                r = { ...registrationDefaults(), ...(r || { _id: new ObjectId(), event, user, createdAt: now }), status: command === 'submit' ? 'pending' : resubmitting ? 'rejected' : 'incomplete', ddcApplication: d, answers: application.answers(d), ddcReview: previousReview, ddcHistory: r?.ddcHistory || [], ddcVersion: r?.ddcVersion || 0 }
                if (attribution) r.ddcAttribution = attribution
                action = command === 'submit' ? (resubmitting ? 'resubmitted' : 'submitted') : null
            } else {
                if (!r) fail(404, '报名不存在')
                if (command === 'confirm') { if (r.status !== 'accepted') fail(409, '只有已录取报名可以确认'); await guardian.assertAdmission(event, r, session, '确认参赛'); r.status = 'confirmed'; action = 'confirmed' }
                if (command === 'withdraw') { if (r.status !== 'pending') fail(409, '仅待审核报名可以撤回'); r.status = 'incomplete'; r.ddcReview = { ...(r.ddcReview || {}), stage: null }; action = 'withdrawn' }
                if (command === 'decline') {
                    if (!['accepted', 'confirmed'].includes(r.status)) fail(409, '仅已录取或已确认报名可以放弃')
                    if (await db.collection('teams').findOne({ event, $or: [{ owner: user }, { members: user }] }, { session })) fail(409, '请先退出团队', 'ACTIVE_OBLIGATIONS')
                    if (await db.collection('material_assets').findOne({ event, holder: user, state: { $in: ['reserved', 'loaned'] } }, { session }) || await db.collection('material_requests').findOne({ event, user, active: true }, { session })) fail(409, '请先处理物料申请和借用的设备', 'ACTIVE_OBLIGATIONS')
                    await db.collection('teams').updateMany({ event }, { $pull: { candidates: { userId: user } } }, { session })
                    r.status = 'cancelled'; r.ddcReview = { ...(r.ddcReview || {}), stage: null }; action = 'declined'
                }
                if (command === 'review' || command === 'reopenReview') {
                    const publicRequired = command === 'review' && ['rejected', 'waitlist'].includes(data.decision)
                    const required = command === 'reopenReview' || (command === 'review' && data.decision === 'waitlist')
                    const reason = text(data.reason ?? '', 1000, !required)
                    const publicMessage = text(data.publicMessage ?? '', 1000, !publicRequired)
                    const rejectionMode = command === 'review' ? require('./rejection').mode(data) : null
                    decisionDetails = { reason, publicMessage, fromStatus: r.status, fromStage: r.ddcReview?.stage || null, ...(data.decision === 'rejected' ? { rejectionMode } : {}) }
                }
                if (command === 'reopenReview') {
                    if (!Number.isInteger(data.version)) fail(400, '请提交读取时的 version', 'VERSION_REQUIRED')
                    if (!['accepted', 'rejected'].includes(r.status)) fail(409, '仅已录取但未确认或未通过的报名可以重新审核', 'STATE_CONFLICT')
                    if (await db.collection('teams').findOne({ event, $or: [{ owner: r.user }, { members: r.user }] }, { session }) ||
                        await db.collection('material_assets').findOne({ event, holder: r.user, state: { $in: ['reserved', 'loaned'] } }, { session }) ||
                        await db.collection('material_requests').findOne({ event, user: r.user, active: true }, { session })) fail(409, '请先处理该选手的团队和物料事项', 'ACTIVE_OBLIGATIONS')
                    r.status = 'pending'; r.ddcReview = { ...(r.ddcReview || {}), stage: null, rejectionMode: null, returnRequest: null }; action = 'reopened'
                }
                if (command === 'review') {
                    if (!['waitlist', 'accepted', 'rejected'].includes(data.decision)) fail(400, '审核决定无效')
                    if (r.status !== 'pending') fail(409, '仅待审核申请可以处理')
                    if (data.decision === 'accepted') await guardian.assertAdmission(event, r, session)
                    const stage = data.decision === 'waitlist' ? 'waitlist' : undefined
                    if (data.decision === 'rejected') recordReturn(r, user, decisionDetails.publicMessage, now, decisionDetails.rejectionMode)
                    r.ddcReview = { ...(r.ddcReview || {}), stage: stage || null }
                    if (!stage) r.status = data.decision
                    action = data.decision
                }
                if (command === 'checkin') { if (data.identityChecked !== true) fail(400, '请现场核验本人身份'); if (r.status !== 'confirmed') fail(409, '仅已确认参赛者可以签到'); r.status = 'checkedIn'; action = 'checkedIn' }
                // A check-in made by mistake goes back to 已确认参赛; the reason stays in the history.
                if (command === 'undoCheckin') {
                    if (!Number.isInteger(data.version)) fail(400, '请提交读取时的 version', 'VERSION_REQUIRED')
                    if (r.status !== 'checkedIn') fail(409, '仅已签到的选手可以撤销签到', 'STATE_CONFLICT')
                    decisionDetails = { reason: text(data.reason ?? '', 1000), publicMessage: '', fromStatus: r.status, fromStage: null }
                    r.status = 'confirmed'; action = 'checkinUndone'
                }
                // Organisers withdraw a no-show (accepted or confirmed, not checked in) on their behalf,
                // with the same conditions as the participant's own 放弃参赛.
                if (command === 'cancelParticipation') {
                    if (!Number.isInteger(data.version)) fail(400, '请提交读取时的 version', 'VERSION_REQUIRED')
                    if (!['accepted', 'confirmed'].includes(r.status)) fail(409, '仅已录取或已确认参赛、尚未签到的选手可以标记放弃', 'STATE_CONFLICT')
                    if (await db.collection('teams').findOne({ event, $or: [{ owner: r.user }, { members: r.user }] }, { session })) fail(409, '该选手仍在团队中，请先在团队页把其移出', 'ACTIVE_OBLIGATIONS')
                    if (await db.collection('material_assets').findOne({ event, holder: r.user, state: { $in: ['reserved', 'loaned'] } }, { session }) || await db.collection('material_requests').findOne({ event, user: r.user, active: true }, { session })) fail(409, '该选手还有设备申请或借用的设备，请先处理', 'ACTIVE_OBLIGATIONS')
                    decisionDetails = { reason: text(data.reason ?? '', 1000), publicMessage: text(data.publicMessage ?? '', 1000, true), fromStatus: r.status, fromStage: null }
                    await db.collection('teams').updateMany({ event }, { $pull: { candidates: { userId: r.user } } }, { session })
                    r.status = 'cancelled'; r.ddcReview = { ...(r.ddcReview || {}), stage: null }; action = 'cancelledByOrganiser'
                }
            }
            r.ddcVersion = (r.ddcVersion || 0) + 1; r.updatedAt = now
            // Draft saves are not milestones; recording them would grow the history on every autosave.
            if (action) r.ddcHistory = [...(r.ddcHistory || []), { action, actor: user, at: now, ...(decisionDetails ? { ...decisionDetails, toStatus: r.status, toStage: r.ddcReview?.stage || null } : {}) }]
            await regs.replaceOne({ _id: r._id }, r, { upsert: true, session }); await sync(r, session); await notify(c, r, action, session, decisionDetails?.publicMessage)
            if (['checkin', 'undoCheckin', 'cancelParticipation'].includes(command)) return { ok: true, status: r.status, version: r.ddcVersion }
            return ['review', 'reopenReview', 'note'].includes(command) ? { ok: true, status: r.status, stage: r.ddcReview?.stage || null, notes: r.ddcReview?.notes || [], version: r.ddcVersion } : application.view(c.profile, r)
        }
        if (command === 'settings' || command === 'organisers') {
            if (!Number.isInteger(data.version) || data.version !== (c.event.ddcSettingsVersion || 0)) fail(409, '设置版本已变化，请刷新', 'VERSION_CONFLICT')
            const update = {}
            if (command === 'settings') {
                if (Object.keys(data).some(k => k !== 'version' && !settingFields.includes(k))) fail(400, '未知设置字段')
                for (const k of settingFields) if (data[k] !== undefined) { if (admissionTemplate.fields.includes(k)) { update[k] = admissionTemplate.validate(k, data[k]) } else if (['published', 'galleryOpen'].includes(k)) { if (typeof data[k] !== 'boolean') fail(400, '开关必须为布尔值'); update[k] = data[k] } else { if (typeof data[k] !== 'string' || !Number.isFinite(Date.parse(data[k]))) fail(400, '时间格式无效'); update[k] = new Date(data[k]) } }
                const merged = { ...c.event, ...update }
                if (admissionTemplate.fields.some(k => k in update) && admissionTemplate.render(merged, '选' .repeat(100)).length > 1000) fail(400, '替换姓名和入群链接后通知超过 1000 字，请缩短正文')
                for (const [start, end] of [['registrationStartTime', 'registrationEndTime'], ['submissionsStartTime', 'submissionsEndTime']]) {
                    if (update[start] === undefined && update[end] === undefined) continue
                    if (merged[start] == null || merged[end] == null || !(+new Date(merged[start]) < +new Date(merged[end]))) fail(400, '请提供完整时间段，且开始时间须早于结束时间')
                }
            } else {
                if (!Array.isArray(data.organisers) || data.organisers.length > 50 || data.organisers.some(x => typeof x !== 'string' || !x || x.length > 200) || new Set(data.organisers).size !== data.organisers.length) fail(400, '组织者名单无效')
                for (const target of data.organisers) {
                    if (!await profiles.findOne({ userId: target }, { session })) fail(404, '组织者账号不存在')
                    if (await db.collection('ddc_judges').findOne({ event, user: target }, { session }) || await db.collection('teams').findOne({ event, $or: [{ owner: target }, { members: target }] }, { session })) fail(409, '评委或团队成员不能兼任组织者')
                    if (!(c.event.organisers || []).includes(target) && (await permissions.resolve(db, { ...c.event, organisers: [] }, target, session)).worker) fail(409, '请先撤销该账号的工作人员权限，再设为组织者')
                }
                update.organisers = data.organisers
            }
            await events.updateOne({ _id: event }, { $set: update, $inc: { ddcSettingsVersion: 1 } }, { session })
            return { ...pick({ ...c.event, ...update }, settingFields), organisers: update.organisers || c.event.organisers || [], owner: c.event.owner, version: data.version + 1 }
        }
        if (command === 'readNotification') {
            const filter = { _id: id(data.id), event, user }
            const change = await messages.updateOne({ ...filter, read: { $ne: true } }, { $set: { read: true, readAt: now } }, { session })
            if (!change.matchedCount && !await messages.findOne(filter, { session, projection: { _id: 1 } })) fail(404, '通知不存在')
            return { ok: true }
        }
        if (command === 'invite') {
            const recipient = invitationRecipient(data), group = text(data.group, 1)
            if (!/^[A-F]$/.test(group)) fail(400, '评委组无效')
            if (recipient.email) await invites.updateMany({ event, email: recipient.email, status: 'pending' }, { $set: { status: 'revoked' } }, { session })
            const token = crypto.randomBytes(32).toString('hex'), row = { _id: new ObjectId(), event, ...recipient, group, tokenHash: hash(token), status: 'pending', createdAt: now, createdBy: user, expiresAt: new Date(+now + 7 * 86400000) }
            await invites.insertOne(row, { session }); return { id: String(row._id), token, ...recipient, group, expiresAt: row.expiresAt }
        }
        if (command === 'revokeInvite') { const changed = await invites.updateOne({ _id: id(data.id), event, status: 'pending' }, { $set: { status: 'revoked' } }, { session }); if (!changed.matchedCount) fail(409, '邀请不存在或已处理'); return { ok: true } }
        // Judge invitations follow the same single-use link rule as staff invitations above.
        if (command === 'acceptInvite') {
            const token = text(data.token, 64), invitation = await invites.findOne({ event, tokenHash: hash(token), status: 'pending', expiresAt: { $gt: now } }, { session })
            if (!invitation) fail(404, '邀请无效或已过期', 'INVITATION_INVALID')
            await require('../event-flow/judging')(db).run({ event: c.event, user, staff: true }, 'judge.assignRole', { user, group: invitation.group, transfer: data.transfer }, session)
            await invites.updateOne({ _id: invitation._id }, { $set: { status: 'accepted', acceptedBy: user, acceptedAt: now } }, { session })
            return { ok: true, group: invitation.group }
        }
        if (command === 'publishResults') {
            if (typeof data.published !== 'boolean' || data.round !== 'prelim') fail(400, '公示参数无效')
            const publicFields = visibility(data.publicFields)
            if (!Number.isInteger(data.version) || data.version !== (c.event.ddcResults?.version || 0)) fail(409, '公示版本已变化', 'VERSION_CONFLICT')
            let rows = []
            if (data.published) {
                if (!await db.collection('ddc_judging_rounds').findOne({ event, round: data.round, status: 'closed' }, { session })) fail(409, '请先锁定本轮评审')
                const results = (await require('../event-flow/judging')(db).results(event, session))[data.round]
                if (!results.length || results.some(r => !r.complete)) fail(409, '本轮结果不完整')
                rows = results.map(r => pick(r, ['project', 'name', 'total', 'rank']))
            }
            const publication = { publicFields, round: 'prelim', published: data.published, rows, version: data.version + 1, publishedAt: now, publishedBy: user }
            await events.updateOne({ _id: event }, { $set: { ddcResults: publication } }, { session })
            return { ...pick(publication, ['publicFields', 'round', 'published', 'version', 'publishedAt']), count: rows.length }
        }
        fail(404, '未知操作')
    }
    return { init, context, resources, guardian, referral, traffic, privateMessages, publicRegistrationWindow, mine, confirmedGroup, transferPreview, list, counts, staffInvitationPreview, invitationPreview, neighbors, checkInList, staffList, staffAccounts, members, players, overview, staffInvitations, detail, byCode, personalCode, exportRows, settings, gallery, galleryProject, projectCover, projectReadme, results, notifications, invitations, run }
}
