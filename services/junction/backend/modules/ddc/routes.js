const express = require('express')
const mongoose = require('mongoose')
const { input, errors, fail, rateLimit, SCAN_LIMIT } = require('./http')
module.exports = function routes() {
    const router = express.Router({ mergeParams: true }); let service, ready
    const handle = fn => async (req, res, next) => { try { await fn(req, res) } catch (e) { next(e) } }
    router.use(input)
    router.use(async (req, res, next) => {
        try {
            if (!mongoose.connection.db) fail(503, '数据库连接中')
            if (!service) { service = require('./service')(mongoose.connection.db, mongoose.connection.client); ready = service.init().catch(e => { service = null; throw e }) }
            await ready; next()
        } catch (e) { next(e) }
    })
    router.get('/registration-window', handle(async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await service.publicRegistrationWindow(req.params.slug)) }))
    router.post('/page-views',
        rateLimit('traffic-ip-minute', 3000, 60000, { key: req => req.ip }),
        rateLimit('traffic-ip-day', 50000, 86400000, { key: req => req.ip }),
        rateLimit('traffic-visitor', 60, 60000, { key: req => req.ip + ':' + (/^[a-f0-9]{32}$/.test(req.body?.visitorId || '') ? req.body.visitorId : 'invalid') }),
        handle(async (req, res) => { await service.traffic.view(req.params.slug, req.body); res.status(204).end() }))
    router.get('/gallery', handle(async (req, res) => res.json(await service.gallery(req.params.slug, req.query))))
    router.get('/gallery/:projectId', handle(async (req, res) => res.json(await service.galleryProject(req.params.slug, req.params.projectId))))
    router.get('/gallery/:projectId/cover', handle(async (req, res) => { const cover = await service.projectCover(req.params.slug, req.params.projectId); res.set('Content-Security-Policy', "default-src 'none'; sandbox"); res.set('Content-Type', cover.type); res.set('X-Content-Type-Options', 'nosniff'); res.set('Cache-Control', 'no-store'); res.send(cover.bytes) }))
    router.get('/gallery/:projectId/readme', rateLimit('gallery-readme', 60, 60000, { includeReads: true, key: req => req.ip }), handle(async (req, res) => res.json(await service.projectReadme(req.params.slug, req.params.projectId))))
    router.get('/results', handle(async (req, res) => res.json(await service.results(req.params.slug, req.query))))
    router.use(require('../auth-adapter').verifyToken)
    const scan = req => req.method === 'POST' && req.path === '/check-in/scan'
    router.use(rateLimit('ddc-write', 60, 60000, { except: scan }))
    router.use(rateLimit('ddc-scan', SCAN_LIMIT, 60000, { only: scan }))
    const resourceRoute = (method, path, execute) => router[method](path, handle(async (req, res) => {
        res.json(await execute(service.resources, req.params.slug, req.user.sub, req))
    }))
    resourceRoute('get', '/resources', (s, slug, user) => s.list(slug, user))
    resourceRoute('post', '/resources/:id/open', (s, slug, user, req) => s.open(slug, user, req.params.id))
    resourceRoute('get', '/admin/resources', (s, slug, user) => s.adminList(slug, user))
    resourceRoute('post', '/admin/resources', (s, slug, user, req) => s.create(slug, user, req.body))
    resourceRoute('patch', '/admin/resources/:id', (s, slug, user, req) => s.update(slug, user, req.params.id, req.body))
    resourceRoute('delete', '/admin/resources/:id', (s, slug, user, req) => s.remove(slug, user, req.params.id))
    resourceRoute('get', '/admin/resources/claims', (s, slug, user, req) => s.claimList(slug, user, req.query))
    // Issue only the current authenticated user's short-lived personal code.
    router.get('/personal-code', handle(async (req, res) => {
        const c = await service.context(req.params.slug, req.user.sub)
        await require('../participant-access').requirePersonalCodeAccess(mongoose.connection.db, String(c.event._id), req.user.sub)
        res.set('Cache-Control', 'no-store').json(await require('../material/badges').badgeFor(mongoose.connection.db.collection('material_badges'), c.event._id, req.user.sub))
    }))
    router.get('/access', handle(async (req, res) => { const c = await service.context(req.params.slug, req.user.sub); res.json(await require('../participant-access').access(mongoose.connection.db, String(c.event._id), req.user.sub)) }))
    router.get('/confirmed-group', handle(async (req, res) => res.json(await service.confirmedGroup(req.params.slug, req.user.sub))))
    router.get('/guardian', handle(async (req,res) => res.json(await service.guardian.own(req.params.slug,req.user.sub))))
    router.put('/guardian', handle(async (req,res) => res.json(await service.guardian.start(req.params.slug,req.user.sub,req.body))))
    router.get('/guardians', handle(async (req,res) => res.json(await service.guardian.list(req.params.slug,req.user.sub,req.query))))
    router.post('/guardians/:id/decision', handle(async (req,res) => res.json(await service.guardian.decide(req.params.slug,req.user.sub,req.params.id,req.body))))
    router.get('/referrals', handle(async (req,res) => res.json(await service.referral.list(req.params.slug,req.user.sub))))
    // The applicant-side referral state: the code captured from a partner link,
    // claimed to the logged-in account so another device recovers it after login.
    router.get('/referrals/pending', handle(async (req,res) => res.json(await service.referral.pending(req.params.slug,req.user.sub))))
    router.get('/referrals/lookup', handle(async (req,res) => res.json(await service.referral.lookup(req.params.slug,req.user.sub,req.query.code))))
    router.get('/application', handle(async (req, res) => res.json(await service.mine(req.params.slug, req.user.sub))))
    router.get('/applications/export', handle(async (req, res) => {
        const cursor = await service.exportRows(req.params.slug, req.user.sub, req.query), columns = require('./export-columns')
        const { csvCell: cell } = require('./security')
        res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff')
        res.type('text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="applications.csv"')
        res.write('\ufeff' + columns.headers.map(cell).join(',') + '\r\n')
        try {
            while (await cursor.hasNext()) {
                if (res.destroyed) break
                if (!res.write(columns.row(await cursor.next()).map(cell).join(',') + '\r\n')) await new Promise(resolve => { const done = () => { res.off('drain', done); res.off('close', done); resolve() }; res.once('drain', done); res.once('close', done) })
            }
        } finally { await cursor.close() }
        res.end()
    }))
    router.get('/check-in/counts', handle(async (req, res) => res.json(await service.counts(req.params.slug, req.user.sub, req.query, 'checkin'))))
    router.get('/check-in/applications', handle(async (req, res) => res.json(await service.checkInList(req.params.slug, req.user.sub, req.query))))
    router.get('/staff/accounts', handle(async (req, res) => res.json(await service.staffAccounts(req.params.slug, req.user.sub, req.query))))
    router.get('/staff', handle(async (req, res) => res.json(await service.staffList(req.params.slug, req.user.sub, req.query))))
    router.get('/staff/invitations', handle(async (req, res) => res.json(await service.staffInvitations(req.params.slug, req.user.sub, req.query))))
    router.get('/members', handle(async (req, res) => res.json(await service.members(req.params.slug, req.user.sub))))
    router.get('/members/transfer-preview', handle(async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await service.transferPreview(req.params.slug, req.user.sub, req.query.user)) }))
    router.get('/members/statistics', handle(async (req, res) => res.json(await service.traffic.summary(req.params.slug, req.user.sub, req.query))))
    router.get('/traffic', handle(async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await service.traffic.analytics(req.params.slug, req.user.sub, req.query)) }))
    router.get('/members/logins', handle(async (req, res) => res.json(await service.traffic.logins(req.params.slug, req.user.sub, req.query))))
    router.get('/overview', handle(async (req, res) => res.json(await service.overview(req.params.slug, req.user.sub))))
    router.get('/members/players', handle(async (req, res) => res.json(await service.players(req.params.slug, req.user.sub, req.query))))
    router.get('/applications/counts', handle(async (req, res) => res.json(await service.counts(req.params.slug, req.user.sub, req.query))))
    router.get('/applications', handle(async (req, res) => res.json(await service.list(req.params.slug, req.user.sub, req.query))))
    router.get('/applications/:id', handle(async (req, res) => res.json(await service.detail(req.params.slug, req.user.sub, req.params.id))))
    router.get('/applications/:id/neighbors', handle(async (req, res) => res.json(await service.neighbors(req.params.slug, req.user.sub, req.params.id, req.query))))
    router.get('/applications/:id/personal-code', handle(async (req, res) => res.json(await service.personalCode(req.params.slug, req.user.sub, req.params.id))))
    // POST keeps the personal code out of URLs and access logs; it changes nothing.
    router.post('/check-in/lookup', handle(async (req, res) => res.json(await service.byCode(req.params.slug, req.user.sub, req.body?.code))))
    router.get('/settings', handle(async (req, res) => res.json(await service.settings(req.params.slug, req.user.sub))))
    router.get('/organisers', handle(async (req, res) => { const s = await service.settings(req.params.slug, req.user.sub); res.json({ owner: s.owner, organisers: s.organisers, version: s.version }) }))
    router.get('/notifications', handle(async (req, res) => res.json(await service.notifications(req.params.slug, req.user.sub, req.query))))
    router.get('/messages', handle(async (req, res) => res.json(await service.privateMessages.history(req.params.slug, req.user.sub, req.query))))
    // POST keeps the invitation token out of URLs and access logs; it changes nothing.
    router.post('/judges/invitations/preview', handle(async (req, res) => res.json(await service.invitationPreview(req.params.slug, req.user.sub, req.body?.token))))
    router.post('/staff/invitations/preview', handle(async (req, res) => res.json(await service.staffInvitationPreview(req.params.slug, req.user.sub, req.body?.token))))
    router.get('/judges/invitations', handle(async (req, res) => res.json(await service.invitations(req.params.slug, req.user.sub, req.query))))
    router.get('/results/settings', handle(async (req, res) => { const c = await service.context(req.params.slug, req.user.sub); if (!c.staff) fail(403, '仅活动管理员可以操作'); res.json({ published: false, version: 0, ...(c.event.ddcResults || {}), publicFields: require('./result-fields').visibility(c.event.ddcResults?.publicFields) }) }))
    const write = (method, path, command, version = false) => router[method](path, handle(async (req, res) => {
        if ((command === 'draft' || command === 'submit') && !Number.isInteger(req.body.version)) require('./application').checkFields(req.body)
        if (version && !Number.isInteger(req.body.version)) fail(400, '请提交读取时的 version', 'VERSION_REQUIRED')
        res.json(await service.run(req.params.slug, req.user, command, { ...req.body, ...(req.params.id ? { id: req.params.id } : {}), ...(req.params.noteId ? { noteId: req.params.noteId } : {}) }, req.get('Idempotency-Key')))
    }))
    write('post', '/referrals', 'referralCreate')
    write('post', '/referrals/status', 'referralSetStatus')
    write('post', '/referrals/category', 'referralSetCategory')
    // Claiming shares the draft/submit registration lock and transaction, so it cannot
    // race a first submission; a registration that already submitted reads back locked.
    write('put', '/referrals/claim', 'referralClaim')
    write('post', '/applications/:id/referral', 'referralCorrect', true)
    write('put', '/draft', 'draft', true); write('post', '/submit', 'submit', true)
    write('post', '/check-in/scan', 'scanCheckin')
    write('post', '/confirm', 'confirm', true); write('post', '/withdraw', 'withdraw', true); write('post', '/decline', 'decline', true)
    write('post', '/review-batch', 'reviewBatch'); write('post', '/review/:id/reopen', 'reopenReview', true); write('post', '/review/:id/cancel', 'cancelParticipation', true); write('post', '/review/:id/restore', 'restoreParticipation', true); write('post', '/applications/:id/check-in/undo', 'undoCheckin', true)
    write('post', '/review/:id', 'review', true); write('put', '/review/:id/recommendation', 'recommendation'); write('post', '/review/:id/notes', 'note'); write('put', '/review/:id/notes/:noteId', 'editNote'); write('delete', '/review/:id/notes/:noteId', 'deleteNote'); write('post', '/applications/:id/check-in', 'checkin', true)
    write('put', '/staff', 'staff', true)
    write('post', '/staff/remove', 'removeStaff', true); write('post', '/players/:id/delete', 'deletePlayer', true); write('post', '/organisers/invitations', 'inviteOrganiser')
    write('post', '/staff/invitations', 'inviteStaff'); write('post', '/staff/invitations/:id/revoke', 'revokeStaffInvite'); write('post', '/staff/invitations/accept', 'acceptStaffInvite')
    write('put', '/settings', 'settings', true); write('put', '/organisers', 'organisers', true)
    write('post', '/notifications/:id/read', 'readNotification')
    write('post', '/messages', 'sendPrivateMessage')
    write('post', '/judges/invitations', 'invite'); write('post', '/judges/invitations/:id/revoke', 'revokeInvite'); write('post', '/judges/invitations/accept', 'acceptInvite')
    write('put', '/results/publication', 'publishResults', true)
    router.use((req, res) => res.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' }))
    router.use(errors)
    return router
}
