const retired = require('./retired-route')
// Old Junction endpoints are not used by the DDC site or workspace.
// Keep explicit 404s so no legacy router is reachable through an API fallback.
const retiredPrefixes = [
    'email', 'newsletter', 'upload', 'winner-votes', 'voting-token',
    'rankings', 'events', 'filter-groups', 'registrations', 'teams', 'projects',
    'user-profiles', 'recruitment', 'project-scores', 'hackerpack', 'banner',
    'organization', 'reviewing', 'admin', 'devtools', 'printing',
]

module.exports = app => {
    const auth = require('./auth-adapter')
    app.use('/api/auth', auth.routes())
    for (const prefix of retiredPrefixes) app.use('/api/' + prefix, retired)
    app.use(['/api/ddc', '/api/material', '/api/event-flow'], auth.authenticate, require('./ddc/identity').revoked)
    app.get('/api', (req, res) => res.status(200).json({ message: 'Hello!' }))
    app.use('/api/ddc/events/:slug', require('./ddc/routes')())
    app.use('/api/ddc', require('./ddc/identity').routes())
    app.use('/api/material/events/:slug', require('./material/routes')(async req => {
        if (!req.user) return null
        const event = await require('./event/model').findOne({ slug: req.params.slug })
        if (!event) { const err = new Error('活动不存在'); err.status = 404; throw err }
        return { userId: req.user.sub, eventId: String(event._id) }
    }))
    app.use('/api/event-flow/events/:slug', require('./event-flow/routes')(async req => {
        if (!req.user) return null
        const event = await require('./event/model').findOne({ slug: req.params.slug })
        if (!event) { const err = new Error('活动不存在'); err.status = 404; throw err }
        return { userId: req.user.sub, eventId: String(event._id) }
    }))
}
