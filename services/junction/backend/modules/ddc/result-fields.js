const { fail, page, meta, pick } = require('./http')

function visibility(fields = {}) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail(400, '公示字段无效')
    const { showRank = true, showScore = true } = fields
    if (typeof showRank !== 'boolean' || typeof showScore !== 'boolean') fail(400, '公示开关必须为布尔值')
    return { showRank, showScore }
}

const json = value => JSON.parse(JSON.stringify(value))

function publicResults(event, query = {}) {
    const p = page(query), publication = event.ddcResults
    if (query.project !== undefined && (typeof query.project !== 'string' || !/^[a-f\d]{24}$/i.test(query.project))) fail(400, '编号格式错误')
    const project = query.project?.toLowerCase()
    const publicFields = visibility(publication?.publicFields)
    const selection = project ? { project, publicFields } : { publicFields }
    if (!event.published || !publication?.published || publication.round !== 'prelim') return { ...selection, results: [], pagination: meta(p, 0) }
    const keys = ['project', 'name']
    if (publicFields.showRank) keys.push('rank')
    if (publicFields.showScore) keys.push('total')
    const rows = publication.rows.filter(row => !project || String(row.project) === project)
        .map(row => pick(row, keys))
    if (!publicFields.showRank) {
        rows.sort((a, b) => a.name.localeCompare(b.name) || String(a.project).localeCompare(String(b.project)))
    }
    return json({ ...selection, round: publication.round, publishedAt: publication.publishedAt, version: publication.version,
        results: rows.slice(p.skip, p.skip + p.limit), pagination: meta(p, rows.length) })
}

module.exports = { visibility, publicResults }
