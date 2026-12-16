const assert = require('assert/strict')
const mongoose = require('mongoose')

;(async () => {
    const uri = process.env.DDC_RETURN_TEST_URI
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_return_[a-z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Isolated dev database only')
    await mongoose.connect(uri)
    const db = mongoose.connection.db
    try {
        const event = new mongoose.mongo.ObjectId(), slug = 'return-test'
        const ids = [new mongoose.mongo.ObjectId(), new mongoose.mongo.ObjectId()]
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', published: true, registrationStartTime: new Date(0), registrationEndTime: new Date(1) })
        await db.collection('userprofiles').insertMany(['admin', 'reviewer', 'player', 'player2', 'new'].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('ddc_staff').insertOne({ event, user: 'reviewer', roles: ['applicationReviewer'] })
        await db.collection('registrations').insertMany(ids.map((_id, i) => ({
            _id, event, user: i ? 'player2' : 'player', status: 'pending', ddcVersion: 1,
            ddcApplication: { name: '原报名', idea: '原构思' },
            ddcHistory: [{ action: 'submitted', at: new Date(0), actor: i ? 'player2' : 'player' }],
            ddcReview: { stage: 'interview', notes: [{ by: 'admin', text: '保留备注' }], recommendations: [{ user: 'reviewer', name: '审核人', at: new Date(), decision: 'accepted', reason: '旧意见' }] },
        })))
        const service = require('../../modules/ddc/service')(db, mongoose.connection.client)
        await service.init()
        let seq = 0
        const run = (user, command, data, key) => service.run(slug, user, command, data, key || 'return-test-' + (++seq))
        const request = { id: String(ids[0]), version: 1, decision: 'rejected', publicMessage: '请补充项目运行视频及你的分工。' }
        await assert.rejects(run('reviewer', 'review', request), e => e.status === 403)
        await assert.rejects(run('admin', 'review', { ...request, publicMessage: '' }), e => e.status === 400)
        const returned = await run('admin', 'review', request, 'return-once-key')
        assert.equal(returned.status, 'rejected')
        assert.deepEqual(await run('admin', 'review', request, 'return-once-key'), returned)
        let mine = await service.mine(slug, 'player')
        assert.equal(mine.returnRequest.message, request.publicMessage)
        const notices = await service.notifications(slug, 'player')
        assert(JSON.stringify(notices).includes(request.publicMessage))
        assert(JSON.stringify(notices).includes('退回'))
        assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'player' }), 1)

        const terms = require('../../../shared/registration-terms.json')
        const legacy = {
            name: '补充后的报名', email: 'test@example.invalid', phone: '13800138000', experience: '完成机器人项目', idea: '补充后的构思',
            priorWork: '原基础', onsiteWork: '现场计划', rdkPlan: '开发工具计划', aiNativePlan: 'AI计划', hardwareNeeds: '开发板',
            skills: ['软件开发'], team: '寻找队友', attendance: '计划全程参加', privacyConsent: true, privacyConsentVersion: terms.version,
        }
        const form = { ...legacy, schemaVersion: 2, ageGroup: '18—30 岁', link: 'https://example.com/project',
            rdkUsage: '用开发工具做过项目', roboticsExperience: '参与完成过机器人项目', projectBasis: '暂无项目（从零开发或现场组队）' }
        // A targeted return may be completed after the deadline; first-time applicants may not bypass it.
        await assert.rejects(run('new', 'submit', { ...form, version: 0 }), e => e.apiCode === 'REGISTRATION_CLOSED')
        await assert.rejects(run('player', 'draft', { ...form, version: 1 }), e => e.apiCode === 'VERSION_CONFLICT')
        mine = await run('player', 'draft', { ...form, version: mine.version })
        assert.equal(mine.application.status, 'rejected')
        assert.equal((await service.detail(slug, 'admin', String(ids[0]))).status, 'rejected')
        const submitted = await run('player', 'submit', { ...form, version: mine.version }, 'resubmit-once-key')
        assert.equal(submitted.registrationId, String(ids[0]))
        assert.equal(submitted.application.status, 'submitted')
        assert.deepEqual(await run('player', 'submit', { ...form, version: mine.version }, 'resubmit-once-key'), submitted)
        const stored = await db.collection('registrations').findOne({ _id: ids[0] })
        assert.equal(stored.status, 'pending')
        assert.equal(stored.ddcReview.stage, null)
        assert.equal(stored.ddcReview.notes[0].text, '保留备注')
        assert.equal(stored.ddcReview.recommendations.length, 0)
        assert.equal(stored.ddcReview.recommendationRounds.at(-1).recommendations[0].reason, '旧意见')
        assert.equal(stored.ddcReview.returnHistory.at(-1).application.idea, '原构思')
        assert.deepEqual(stored.ddcHistory.map(h => h.action), ['submitted', 'rejected', 'resubmitted'])
        assert.equal((await service.mine(slug, 'player')).returnRequest, null)
        await run('admin', 'review', { id: String(ids[0]), version: stored.ddcVersion, decision: 'accepted' })
        await run('player', 'confirm', { version: stored.ddcVersion + 1 })
        assert.equal((await service.mine(slug, 'player')).application.status, 'confirmed')
        await assert.rejects(run('player', 'draft', { ...form, version: stored.ddcVersion + 2 }), e => e.status === 409)

        // Batch return has the same public-message rule. Older clients can also resubmit.
        await run('admin', 'reviewBatch', { decision: 'rejected', items: [{ id: String(ids[1]), version: 1 }], publicMessage: '请补充项目材料' })
        const second = await service.mine(slug, 'player2')
        assert.equal(second.returnRequest.message, '请补充项目材料')
        assert.equal((await run('player2', 'submit', { ...legacy, consent: true, version: second.version })).application.status, 'submitted')
        console.log('PASS return, notification, draft, resubmit, review, confirm, batch, deadline, legacy/current forms, version/idempotency and archived history')
    } finally {
        await db.dropDatabase()
        await mongoose.disconnect()
    }
})().catch(e => { console.error(e); process.exit(1) })
