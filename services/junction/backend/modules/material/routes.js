const express = require('express')
const mongoose = require('mongoose')
const createService = require('./service')
// Shared by the authenticated Junction routes and the demo-only session adapter.
module.exports = function materialRouter(resolveActor) {
    const router = express.Router({ mergeParams: true })
    let service, ready
    const { fail, guard, errorsFor } = require('../ddc/http')
    router.use(guard())
    router.use(async (req, res, next) => {
        try {
            const actor = await resolveActor(req)
            if (!actor?.userId) fail(401, '请先登录')
            req.materialActor = actor
            if (!mongoose.connection.db) fail(503, '数据库连接中，请稍后重试')
            await require('../participant-access').requireAccess(mongoose.connection.db, actor.eventId, actor.userId, 'material')
            if (!service) {
                service = createService(mongoose.connection.db, mongoose.connection.client)
                ready = service.init().catch(e => { service = null; throw e })
            }
            await ready
            next()
        } catch (e) { next(e) }
    })
    const { rateLimit, SCAN_LIMIT } = require('../ddc/http'), scan = req => req.method === 'POST' && req.path === '/scan'
    router.use(rateLimit('material-write', 60, 60000, { except: scan }))
    router.use(rateLimit('material-scan', SCAN_LIMIT, 60000, { only: scan }))
    const handle = fn => async (req, res, next) => { try { res.json(await fn(req)) } catch (e) { next(e) } }
    router.get('/state', handle(req => service.snapshot(req.materialActor.eventId, req.materialActor.userId, req.baseUrl.startsWith('/api/') ? req.query : undefined)))
    for (const [path, name] of Object.entries({ models: 'models', availability: 'availability', assets: 'assets', requests: 'requests', applications: 'applications', loans: 'loans', operations: 'operations', people: 'people', 'identity-checks': 'identityChecks', 'planning-resources': 'planningResources' })) router.get('/' + path, handle(req => service.list(req.materialActor.eventId, req.materialActor.userId, name, req.query)))
    router.post('/scan', handle(req => service.scan(req.materialActor.eventId, req.materialActor.userId, req.body.code)))
    router.post('/actions/:command', handle(req => service.mutate(req.materialActor.eventId, req.materialActor.userId, req.params.command, req.body, req.get('Idempotency-Key'))))
    router.use(errorsFor('material-api', { messages: { 500: '硬件实验室服务暂不可用，请重试；操作结果请刷新确认', 503: '数据库连接中，请稍后重试' } }))
    return router
}
