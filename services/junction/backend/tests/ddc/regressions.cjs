const assert = require('assert/strict')
const { ObjectId } = require('mongoose').mongo

module.exports = async ({ db, client, service, request, event, other }) => {
    const eid = new ObjectId(), slug = 'api-fixes', now = new Date()
    await db.collection('events').insertOne({ _id: eid, slug, owner: 'admin', organisers: ['organiser'], published: true })
    await db.collection('userprofiles').insertOne({ userId: 'fixes-applicant', email: 'fixes@test.invalid', registrations: [] })
    let seq = 0
    const run = (user, command, body, key) => service.run(slug, user, command, body, key || 'fix-regression-' + (++seq))
    // Missing unrelated submission dates must not block partial settings changes.
    await run('admin', 'settings', { version: 0, registrationStartTime: '2020-01-01T00:00:00Z', registrationEndTime: '2099-01-01T00:00:00Z' })
    await run('admin', 'settings', { version: 1, galleryOpen: true })
    await assert.rejects(() => run('admin', 'settings', { version: 2, submissionsStartTime: '2030-01-01T00:00:00Z' }), e => e.status === 400)
    await assert.rejects(() => run('admin', 'settings', { version: 2, submissionsStartTime: '2030-02-01T00:00:00Z', submissionsEndTime: '2030-01-01T00:00:00Z' }), e => e.status === 400)
    await run('admin', 'settings', { version: 2, submissionsStartTime: '2030-01-01T00:00:00Z', submissionsEndTime: '2030-02-01T00:00:00Z' })
    await run('admin', 'settings', { version: 3, submissionsEndTime: '2030-03-01T00:00:00Z' })
    const form = { name: '回归选手', phone: '13800138000', experience: '经验', idea: '作品', priorWork: '基础', onsiteWork: '现场', rdkPlan: '开发工具', aiNativePlan: 'AI', hardwareNeeds: '设备', skills: ['开发工具'], team: '寻找队友', attendance: '计划全程参加', consent: true, privacyConsent: true, privacyConsentVersion: require('../../../shared/registration-terms.json').version }
    let r = await run('fixes-applicant', 'draft', { ...form, version: 0 })
    const reg = () => db.collection('registrations').findOne({ event: eid, user: 'fixes-applicant' })
    const first = await reg()
    assert.deepEqual(first.tags, []); assert.equal(first.travelGrantStatus, 'not_submitted'); assert.equal(first.checklist.items.length, 4)
    const noop = await run('fixes-applicant', 'draft', { ...form, version: r.version }, 'fix-same-draft')
    assert.deepEqual(noop, r); assert.deepEqual(await reg(), first)
    assert.deepEqual(await run('fixes-applicant', 'draft', { ...form, version: r.version }, 'fix-same-draft'), noop)
    r = await run('fixes-applicant', 'submit', { ...form, version: r.version })
    const version = r.version, noteBody = { id: r.registrationId, text: '同一版本的备注', version }
    await Promise.all([run('admin', 'note', noteBody, 'fix-note-admin'), run('organiser', 'note', noteBody, 'fix-note-organiser')])
    await run('admin', 'note', noteBody, 'fix-note-admin')
    assert.equal((await reg()).ddcReview.notes.length, 2); assert.equal((await reg()).ddcVersion, version)
    const afterNotes = JSON.parse(JSON.stringify(await service.mine(slug, 'fixes-applicant')))
    assert.equal(afterNotes.registrationId, r.registrationId)
    assert.equal(afterNotes.version, r.version)
    assert.deepEqual(afterNotes.application, r.application)
    assert.equal(afterNotes.registrationWindow.open, true)
    const staffView = (await service.list(slug, 'admin')).applications.find(a => a.id === r.registrationId)
    assert.equal(staffView.notes.length, 2); assert.equal(staffView.history.filter(h => h.action === 'note').length, 2)
    // Explicitly identify this synthetic legacy applicant as an adult before final admission.
    await db.collection('registrations').updateOne({ _id: new ObjectId(r.registrationId) }, { $set: { 'ddcApplication.ageGroup': '18—30 岁' } })
    const [decision] = await Promise.all([
        run('organiser', 'review', { id: r.registrationId, decision: 'accepted', version }),
        run('admin', 'note', { ...noteBody, text: '与审核同时追加' }),
    ])
    assert.equal(decision.version, version + 1); assert.equal((await reg()).ddcReview.notes.length, 3)
    // Authors edit and delete their own notes; others are refused and the registration version is untouched.
    const adminNote = (await service.list(slug, 'admin')).applications.find(a => a.id === r.registrationId).notes.find(n => n.by === 'admin')
    await assert.rejects(() => run('organiser', 'editNote', { id: r.registrationId, noteId: adminNote.id, text: '越权修改' }), e => e.status === 403)
    await assert.rejects(() => run('admin', 'editNote', { id: r.registrationId, noteId: 'missing', text: 'x' }), e => e.status === 404)
    const edited = await run('admin', 'editNote', { id: r.registrationId, noteId: adminNote.id, text: '修改后的备注' })
    assert.equal(edited.notes.find(n => n.id === adminNote.id).text, '修改后的备注'); assert.ok(edited.notes.find(n => n.id === adminNote.id).editedAt)
    assert.equal(edited.version, decision.version)
    const removed = await run('admin', 'deleteNote', { id: r.registrationId, noteId: adminNote.id })
    assert.equal(removed.notes.length, 2); assert.ok(!removed.notes.some(n => n.id === adminNote.id))
    const audit = (await service.detail(slug, 'admin', r.registrationId)).history.map(h => h.action)
    assert.ok(audit.includes('noteEdited') && audit.includes('noteDeleted'))
    await run('admin', 'note', { ...noteBody, text: '补回一条备注' }); assert.equal((await reg()).ddcReview.notes.length, 3)
    await assert.rejects(() => run('admin', 'review', { id: r.registrationId, decision: 'rejected', version }), e => e.apiCode === 'VERSION_CONFLICT')
    const confirmation = await run('fixes-applicant', 'confirm', { version: decision.version }, 'fix-public-confirm')
    assert.deepEqual(confirmation.application.timeline.map(h => h.action), ['submitted', 'accepted', 'confirmed'])
    assert.ok(confirmation.application.timeline.every(h => Object.keys(h).every(k => ['action', 'at'].includes(k))))
    // Simulate an old persisted replay response; filtering must also apply on retries.
    await db.collection('ddc_api_operations').updateOne({ event: eid, key: 'fix-public-confirm' }, { $push: { 'result.application.timeline': { action: 'note', at: now, actor: 'admin' } } })
    assert.deepEqual(await run('fixes-applicant', 'confirm', { version: decision.version }, 'fix-public-confirm'), confirmation)
    const publicTimeline = require('../../modules/ddc/application').timeline
    assert.deepEqual(publicTimeline([{ action: 'draftSaved' }, { action: 'note' }, { action: 'internalAudit' }, { action: 'submitted', at: now, actor: 'admin' }]), [{ action: 'submitted', at: now }])
    // Migration only fills absent fields and removes autosave milestones, without altering replay responses.
    const legacyId = new ObjectId(), unrelated = new ObjectId()
    await db.collection('registrations').insertMany([
        { _id: legacyId, event: eid, user: 'legacy-fixes', ddcApplication: {}, tags: ['keep'], checklist: { items: [{ name: 'custom', checked: true }] }, ddcHistory: [{ action: 'draftSaved' }, { action: 'submitted' }] },
        { _id: unrelated, event: other, user: 'legacy-fixes', ddcApplication: {}, ddcHistory: [{ action: 'draftSaved' }] },
    ])
    await db.collection('ddc_api_operations').insertOne({ event: eid, actor: 'legacy-fixes', key: 'fix-legacy-operation', command: 'draft', createdAt: now, result: { original: true } })
    const migrate = require('../../modules/ddc/migrate-registrations')
    const migrated = await migrate(db, slug); assert.equal(migrated.expiry, 1); assert.equal(migrated.draftHistory, 1)
    const legacy = await db.collection('registrations').findOne({ _id: legacyId })
    assert.deepEqual(legacy.tags, ['keep']); assert.equal(legacy.checklist.items[0].name, 'custom'); assert.equal(legacy.travelGrantStatus, 'not_submitted'); assert.deepEqual(legacy.ddcHistory, [{ action: 'submitted' }])
    assert.equal((await db.collection('registrations').findOne({ _id: unrelated })).travelGrantStatus, undefined)
    const op = await db.collection('ddc_api_operations').findOne({ key: 'fix-legacy-operation' }); assert.equal(+op.expiresAt, +now + 7 * 86400000); assert.deepEqual(op.result, { original: true })
    assert.ok(Object.values(await migrate(db, slug)).every(n => n === 0))
    // Formal state never paginates lists; list endpoints isolate pages and retain role/event boundaries.
    const flow = require('../../modules/event-flow/service')(db, client)
    const teams = Array.from({ length: 3 }, (_, i) => ({ _id: new ObjectId(), event, name: 'Paging team ' + i, owner: i === 0 ? 'p' : 'page-owner-' + i, members: [], candidates: [{ userId: 'private', message: 'private' }], createdAt: now }))
    await db.collection('teams').insertMany(teams)
    const model = new ObjectId()
    await db.collection('material_models').insertOne({ _id: model, event, name: 'Page model', displayCapacity: 10 })
    await db.collection('material_assets').insertMany(Array.from({ length: 3 }, (_, i) => ({ event, modelId: model, code: 'PAGE-' + i, token: 'page-token-' + i, state: 'available', version: 0 })))
    await db.collection('material_requests').insertMany([{ event, user: 'p', modelId: model, status: 'pending', internalSecret: 'hidden' }, { event, user: 'q', modelId: model, status: 'pending' }, { event: other, user: 'p', modelId: model, status: 'pending' }])
    const root = module => '/api/' + module + '/events/hackathon-demo'
    for (const module of ['event-flow', 'material']) {
        const summary = await request(root(module) + '/state', 'admin'); assert.equal(summary.status, 200); assert.equal(summary.body.pagination, undefined)
        assert.equal((await request(root(module) + '/state?page=2', 'admin')).body.code, 'LIST_ENDPOINT_REQUIRED')
    }
    const state = await request(root('event-flow') + '/state', 'p'); assert.equal(state.body.teams, undefined); assert.equal(state.body.myTeam._id, String(teams[0]._id))
    const teamPage = await request(root('event-flow') + '/teams?page=2&limit=1', 'admin'); assert.equal(teamPage.status, 200); assert.equal(teamPage.body.items.length, 1); assert.equal(teamPage.body.pagination.page, 2); assert.equal(teamPage.body.scores, undefined)
    const scorePage = await request(root('event-flow') + '/scores?limit=1', 'admin'); assert.equal(scorePage.body.pagination.page, 1); assert.equal(scorePage.body.items.length, 1)
    assert.equal((await request(root('event-flow') + '/scores', 'p')).status, 403)
    assert.equal((await request(root('event-flow') + '/projects', 'j')).status, 403)
    const publicTeamPage = await request(root('event-flow') + '/teams?limit=200', 'p'); assert.ok(publicTeamPage.body.items.filter(t => !t.isMember).every(t => !t.candidates && !t.members))
    assert.ok((await flow.list(String(event), 'reserve', 'assignments')).items.every(a => a.reviewers.some(r => r.user === 'reserve')))
    assert.ok((await flow.list(String(event), 'reserve', 'scores')).items.every(s => s.judge === 'reserve'))
    const assets = await request(root('material') + '/assets?page=2&limit=1', 'admin'); assert.equal(assets.body.items.length, 1); assert.equal(assets.body.pagination.page, 2)
    const models = await request(root('material') + '/models?limit=1', 'p'); assert.equal(models.body.pagination.page, 1); assert.equal(models.body.items[0].available, 3)
    assert.equal((await request(root('material') + '/assets', 'p')).status, 403)
    const requests = await request(root('material') + '/requests', 'p'); assert.equal(requests.body.items.length, 1); assert.equal(requests.body.items[0].internalSecret, undefined)
    for (const [module, paths] of Object.entries({ 'event-flow': ['teams', 'projects', 'project-files', 'assignments', 'scores', 'judges', 'results/prelim', 'audit'], material: ['models', 'assets', 'requests', 'loans', 'operations', 'people', 'identity-checks', 'planning-resources'] })) {
        for (const path of paths) {
            const response = await request(root(module) + '/' + path + '?limit=1', 'admin')
            assert.equal(response.status, 200, module + '/' + path + JSON.stringify(response.body)); assert.ok(Array.isArray(response.body.items)); assert.equal(response.body.pagination.limit, 1)
            assert.equal((await request(root(module) + '/' + path + '?limit=0', 'admin')).status, 400)
            assert.equal((await request(root(module) + '/' + path)).status, 401)
        }
    }
    // The organiser's team page narrows lists to one team and its project.
    const allTeams = (await request(root('event-flow') + '/teams?limit=200', 'admin')).body.items
    if (allTeams.length) {
        const t = allTeams[0], oneTeam = await request(root('event-flow') + '/teams?team=' + t._id, 'admin')
        assert.deepEqual(oneTeam.body.items.map(x => x._id), [t._id])
        const itsProjects = (await request(root('event-flow') + '/projects?team=' + t._id, 'admin')).body.items
        assert.ok(itsProjects.every(x => x.team === t._id))
        if (itsProjects[0]) assert.ok((await request(root('event-flow') + '/project-files?project=' + itsProjects[0]._id, 'admin')).body.items.every(f => f.project === itsProjects[0]._id))
    }
    assert.equal((await request(root('event-flow') + '/teams?team=bad', 'admin')).status, 400)
    const p = await service.mine('hackathon-demo', 'p')
    assert.equal((await request('/api/ddc/events/hackathon-demo/review/' + p.registrationId + '/notes', 'admin', { text: '无需报名版本' })).status, 200)
    const afterAdminNote = (await request('/api/ddc/events/hackathon-demo/application', 'p')).body
    assert.equal(afterAdminNote.registrationId, p.registrationId)
    assert.equal(afterAdminNote.version, p.version)
    assert.deepEqual(afterAdminNote.application, JSON.parse(JSON.stringify(p.application)))
    assert.equal(afterAdminNote.registrationWindow.open, p.registrationWindow.open)
    const adminList = await request('/api/ddc/events/hackathon-demo/applications', 'admin')
    const adminApplication = adminList.body.applications.find(a => a.id === p.registrationId)
    assert.ok(adminApplication.notes.some(n => n.text === '无需报名版本')); assert.ok(adminApplication.history.some(h => h.action === 'note'))
    const httpNote = adminApplication.notes.find(n => n.text === '无需报名版本'), notePath = '/api/ddc/events/hackathon-demo/review/' + p.registrationId + '/notes/' + httpNote.id
    const httpEdit = await request(notePath, 'admin', { text: '经接口修改' }, 'PUT'); assert.equal(httpEdit.status, 200); assert.ok(httpEdit.body.notes.some(n => n.text === '经接口修改'))
    assert.equal((await request(notePath, 'p', { text: '选手不能改' }, 'PUT')).status, 403)
    const httpDelete = await request(notePath, 'admin', {}, 'DELETE'); assert.equal(httpDelete.status, 200); assert.ok(!httpDelete.body.notes.some(n => n.id === httpNote.id))
    const detailed = (await request('/api/ddc/events/hackathon-demo/applications/' + p.registrationId, 'admin')).body
    assert.ok(detailed.history.every(h => 'actorName' in h))
    console.log('PASS API regressions: independent lists/permissions, registration defaults, unchanged drafts, partial settings, concurrent notes/review, idempotent migration')
}
