const { page, meta, pick, fail } = require('./http')
function summaryQuery(query) {
    if (query && ['page', 'limit', 'status'].some(k => query[k] !== undefined)) fail(400, 'state 只返回概况，请使用各列表接口分页', 'LIST_ENDPOINT_REQUIRED')
}
function reader(db, query) {
    const p = query === undefined ? null : page(query), pagination = {}
    async function list(name, collection, filter, sort = { _id: 1 }, projection) {
        let cursor = db.collection(collection).find(filter).sort(sort)
        if (projection) cursor = cursor.project(projection)
        if (p) { pagination[name] = meta(p, await db.collection(collection).countDocuments(filter)); cursor = cursor.skip(p.skip).limit(p.limit) }
        return cursor.toArray()
    }
    function array(name, rows) { if (!p) return rows; pagination[name] = meta(p, rows.length); return rows.slice(p.skip, p.skip + p.limit) }
    return { p, pagination, list, array }
}
const project = r => r && ({ ...pick(r, ['_id', 'team', 'name', 'punchline', 'summary', 'platforms', 'coverFileId', 'ddcCaseConsent', 'ddcCaseConsentAt', 'description', 'technologies', 'track', 'source', 'sourcePublic', 'demo', 'video', 'ddcEvidence', 'ddcRevision', 'ddcPublicationStatus', 'ddcJudgingLocked', 'ddcExcluded', 'ddcExclusionReason', 'createdAt', 'updatedAt']), ddcGalleryApproved: !!r.ddcGalleryApproved, ddcGalleryApprovedRevision: Number.isInteger(r.ddcGalleryApprovedRevision) ? r.ddcGalleryApprovedRevision : null, ddcGalleryApprovedAt: r.ddcGalleryApprovedAt || null, ddcGalleryHasUnapprovedChanges: Boolean(r.ddcPublicationStatus === 'published' && r.ddcGalleryApproved && Number.isInteger(r.ddcGalleryApprovedRevision) && (r.ddcRevision || 0) > r.ddcGalleryApprovedRevision) })
const file = r => pick(r, ['_id', 'project', 'name', 'size', 'sha256', 'active', 'createdAt'])
const score = r => pick(r, ['_id', 'project', 'round', 'judge', 'group', 'scores', 'comment', 'status', 'version', 'reopenReason', 'revisedAt', 'updatedAt', 'createdAt'])
function flow(value) {
    value.project = project(value.project)
    if (value.projects) value.projects = value.projects.map(project)
    for (const key of ['files', 'projectFiles']) if (value[key]) value[key] = value[key].map(file)
    if (value.scores) value.scores = value.scores.map(score)
    if (value.assignments) value.assignments = value.assignments.map(r => ({ ...pick(r, ['_id', 'project', 'round', 'groups', 'reviewers', 'booth', 'createdAt']), replacementHistory: (r.replacementHistory || []).map(h => pick(h, ['user', 'replacement', 'name', 'reason', 'actor', 'at'])), snapshot: pick(r.snapshot, ['name', 'coverFileId', 'track', 'platforms', 'summary', 'punchline', 'description', 'technologies', 'source', 'demo', 'video', 'evidence', 'teamName', 'members', 'files', 'revision', 'registrationBaseline', 'booth']) }))
    if (value.judges) value.judges = value.judges.map(r => ({ ...pick(r, ['user', 'group', 'name']), ...(Number.isInteger(r.ddcGroupOrder) ? { groupOrder: r.ddcGroupOrder } : {}) }))
    if (value.rounds) value.rounds = value.rounds.map(r => pick(r, ['round', 'status', 'closedAt']))
    return value
}
const loanResolution = r => r.resolution ? pick(r.resolution, ['at', 'state', 'note']) : null
function material(value) {
    // Lending staff get the organiser shape of requests and loans; operations are only ever built for managers.
    if (['admin', 'operator'].includes(value.role)) {
        if (value.requests) value.requests = value.requests.map(r => ({ ...pick(r, ['_id', 'modelId', 'user', 'status', 'active', 'createdAt', 'updatedAt', 'assetId']), ...require('../material/request-view')(r), ...pick(r, ['statusLabel', 'damagedQuantity', 'lostQuantity']) }))
        if (value.loans) value.loans = value.loans.map(r => ({ ...pick(r, ['_id', 'assetId', 'modelId', 'user', 'assetCode', 'teamName', 'active', 'condition', 'createdAt', 'returnedAt']), returnNote: r.active ? '' : (r.note || ''), resolution: loanResolution(r) }))
        if (value.operations) value.operations = value.operations.map(r => pick(r, ['_id', 'actor', 'actorName', 'command', 'data', 'refs', 'createdAt', 'result']))
    }
    if (value.identityChecks) value.identityChecks = value.identityChecks.map(r => pick(r, ['_id', 'user', 'actor', 'checkpoint', 'direction', 'allowed', 'reason', 'createdAt']))
    return value
}
module.exports = { loanResolution, reader, summaryQuery, project, file, score, flow, material }
