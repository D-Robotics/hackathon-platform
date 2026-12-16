const {displayName: profileName}=require('../ddc/display-name')
const { fail, staff, json, id, ObjectId } = require('./common')
const { reader, flow } = require('../ddc/read-model')

module.exports = (db, context, judging, teamViews, teamCommands) => async (eventId, user, name, query = {}) => {
    const c = await context(eventId, user), event = c.event._id
    const read = reader(db, query)
    let rows
    // Optional narrowing for the organiser's team page: ?team= (teams, projects) and ?project= (files).
    const one = (key, field) => (query[key] !== undefined ? { [field]: id(query[key]) } : {})
    // Flags arrive as query strings; anything but a literal true/false is rejected, never coerced.
    const flag = (v, label) => { if (v === undefined) return false; if (typeof v !== 'string' || !['true', 'false'].includes(v)) fail(400, label + ' 只支持 true/false'); return v === 'true' }
    if (name === 'teams') {
        const filter = { event, ...one('team', '_id') }
        if (query.q !== undefined) {
            if (typeof query.q !== 'string' || query.q.length > 100) fail(400, '搜索词须为 100 字以内的文本')
            const terms = query.q.trim().split(/\s+/).filter(Boolean).slice(0, 6)
            if (terms.length) {
                // Match team details plus captain/member name, school/org, position, or phone.
                const clauses = []
                for (const term of terms) {
                    const match = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
                    const people = [...new Set([
                        ...(await db.collection('registrations').find({ event, $or: ['ddcApplication.name', 'ddcApplication.org', 'ddcApplication.position', 'ddcApplication.phone'].map(k => ({ [k]: match })) }, { projection: { user: 1 } }).toArray()).map(r => r.user),
                        ...(await db.collection('userprofiles').find({ $or: [{ firstName: match }, { lastName: match }, { ddcDisplayName: match }] }, { projection: { userId: 1 } }).limit(500).toArray()).map(p => p.userId),
                    ])]
                    clauses.push({ $or: [...['name', 'description', 'recruitment'].map(k => ({ [k]: match })), ...(people.length ? [{ owner: { $in: people } }, { members: { $in: people } }] : [])] })
                }
                Object.assign(filter, clauses.length === 1 ? clauses[0] : { $and: clauses })
            }
        }
        if (flag(query.onlyOpen, 'onlyOpen')) {
            filter.$expr = { $lt: [{ $add: [1, { $size: { $ifNull: ['$members', []] } }] }, 4] }
            filter.ddcLockedAt = { $exists: false }
            // Manually completed teams are not open either.
            filter.complete = { $ne: true }
            const locked = await teamCommands.lockedIds(event, (await db.collection('teams').find({ event }, { projection: { _id: 1 } }).toArray()).map(r => r._id))
            if (locked.size) {
                // ?team= already put an ObjectId (not a plain object) in _id; combine with $eq.
                const eq = filter._id
                filter._id = { ...(eq !== undefined ? { $eq: eq } : {}), $nin: [...locked].map(v => new ObjectId(v)) }
            }
        }
        // Organiser filters: ?stage=open|locked|manual|permanent and ?work=none|draft|submitted.
        // locked is either kind: manual (an organiser or captain lock) or permanent (a submit went through).
        const { stage, work } = query
        if (stage !== undefined && !['open', 'locked', 'manual', 'permanent'].includes(stage)) fail(400, '团队状态筛选无效')
        if (work !== undefined && !['none', 'draft', 'submitted', 'pendingGallery', 'galleryApproved'].includes(work)) fail(400, '作品状态筛选无效')
        if (stage || work) {
            staff(c)
            const all = await db.collection('teams').find(filter, { projection: { _id: 1, complete: 1, ddcLockedAt: 1 } }).toArray(), ids = all.map(t => t._id)
            const locked = stage ? await teamCommands.lockedIds(event, ids) : null
            const works = work ? await db.collection('projects').find({ event, team: { $in: ids } }, { projection: { team: 1, ddcPublicationStatus: 1, ddcGalleryApproved: 1, ddcGalleryApprovedRevision: 1, ddcRevision: 1 } }).toArray() : []
            const keep = all.filter(t => {
                if (stage) {
                    const permanent = !!t.ddcLockedAt || locked.has(String(t._id)), manual = t.complete === true && !permanent
                    if (!{ open: !permanent && !manual, locked: permanent || manual, manual, permanent }[stage]) return false
                }
                if (work) { const own = works.filter(p => String(p.team) === String(t._id)); if (work === 'pendingGallery' ? !own.some(p => p.ddcPublicationStatus === 'published' && (!p.ddcGalleryApproved || (p.ddcRevision || 0) > (p.ddcGalleryApprovedRevision || 0))) : work === 'galleryApproved' ? !own.some(p => p.ddcPublicationStatus === 'published' && p.ddcGalleryApproved === true) : (!own.length ? 'none' : own.some(p => p.ddcPublicationStatus === 'published') ? 'submitted' : 'draft') !== work) return false }
                return true
            }).map(t => t._id)
            const prior = filter._id
            filter._id = prior instanceof ObjectId ? { $eq: prior, $in: keep } : { ...(prior || {}), $in: keep }
        }
        if (flag(query.applied, 'applied')) filter['candidates.userId'] = c.user
        rows = await teamViews(c, await read.list(name, 'teams', filter, { createdAt: 1, _id: 1 }))
        // ?withProject=true (organisers): each team's project summary, so the list needs no second read.
        if (flag(query.withProject, 'withProject')) {
            staff(c)
            const projects = await db.collection('projects').find({ event, team: { $in: rows.map(t => new ObjectId(String(t._id))) } }, { projection: { team: 1, name: 1, ddcPublicationStatus: 1, ddcExcluded: 1, ddcRevision: 1, ddcGalleryApproved: 1, ddcGalleryApprovedRevision: 1, ddcGalleryApprovedAt: 1, createdAt: 1, updatedAt: 1 } }).toArray()
            for (const t of rows) { const p = projects.find(x => String(x.team) === String(t._id)); t.project = p ? { _id: String(p._id), name: p.name, ddcPublicationStatus: p.ddcPublicationStatus, ddcExcluded: !!p.ddcExcluded, ddcRevision: p.ddcRevision, ddcGalleryApproved: !!p.ddcGalleryApproved, ddcGalleryApprovedRevision: p.ddcGalleryApprovedRevision ?? null, ddcGalleryApprovedAt: p.ddcGalleryApprovedAt || null, ddcGalleryHasUnapprovedChanges: Boolean(p.ddcPublicationStatus === 'published' && p.ddcGalleryApproved && Number.isInteger(p.ddcGalleryApprovedRevision) && (p.ddcRevision || 0) > p.ddcGalleryApprovedRevision), createdAt: p.createdAt, updatedAt: p.updatedAt } : null }
        }
    } else if (name === 'unteamed') {
        // Confirmed participants in no team yet, with a phone number for organisers to follow up.
        staff(c)
        const inTeams = (await db.collection('teams').find({ event }, { projection: { owner: 1, members: 1 } }).toArray()).flatMap(t => [t.owner, ...(t.members || [])])
        const regs = await read.list(name, 'registrations', { event, status: { $in: ['confirmed', 'checkedIn'] }, ddcApplication: { $exists: true }, user: { $nin: inTeams } }, { createdAt: 1, _id: 1 }, { user: 1, status: 1, ddcApplication: 1 })
        const applied = await db.collection('teams').find({ event, 'candidates.userId': { $in: regs.map(r => r.user) } }, { projection: { name: 1, candidates: 1 } }).toArray()
        rows = regs.map(r => ({ user: r.user, application: String(r._id), status: r.status, name: r.ddcApplication?.name || '', org: r.ddcApplication?.org || '', phone: r.ddcApplication?.phone || '', appliedTo: applied.filter(t => (t.candidates || []).some(a => a.userId === r.user)).map(t => t.name) }))
    } else if (name === 'assignments' || name === 'scores') {
        if (!c.staff && !c.judge) fail(403, '仅评委和活动管理员可以查看')
        const filter = { event, round: 'prelim' }
        if (!c.staff) Object.assign(filter, name === 'assignments' ? { 'reviewers.user': user } : { judge: user })
        rows = await read.list(name, name === 'assignments' ? 'ddc_judging_assignments' : 'ddc_scores', filter)
        if (name === 'assignments') { const booths = await teamCommands.booths(event, rows.map(a => a.project)); for (const a of rows) { if (a.round === 'prelim') a.reviewers = await judging.tasks.reviewers(a); a.booth = booths.get(String(a.project)) || null } }
    } else {
        staff(c)
        if (name === 'results.prelim') {
            rows = read.array(name, (await judging.results(event)).prelim)
        } else {
            const specs = {
                projects: ['projects', { event, ...one('team', 'team') }],
                projectFiles: ['ddc_project_files', { event, active: true, ...one('project', 'project') }, { _id: 1 }, { bytes: 0, storageKey: 0 }],
                judges: ['ddc_judges', { event }, { _id: 1 }, { user: 1, group: 1, name: 1, ddcGroupOrder: 1 }],
                audit: ['ddc_flow_operations', { event }, { createdAt: -1, _id: -1 }, { command: 1, actor: 1, data: 1, createdAt: 1 }],
            }
            if (!Object.hasOwn(specs, name)) fail(404, '列表不存在')
            rows = await read.list(name, ...specs[name])
            if (name === 'judges') {
                const profiles = await db.collection('userprofiles').find({userId:{$in:rows.map(r => r.user)}}).project({userId:1,firstName:1,lastName:1,ddcDisplayName:1}).toArray()
                const names = new Map(profiles.map(p => [p.userId,profileName(p,p.userId)]))
                rows = rows.map(r => ({ ...r, name:names.get(r.user) || r.user }))
            }
        }
    }
    return json({ items: flow({ [name]: rows })[name], pagination: read.pagination[name] })
}
