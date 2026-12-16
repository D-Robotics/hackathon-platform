const assert = require('assert/strict')
const mongoose = require('mongoose')

;(async () => {
    const uri = process.env.DDC_REJECTION_TEST_URI
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_rejection_[a-z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Isolated dev database only')
    await mongoose.connect(uri)
    const db = mongoose.connection.db
    try {
        const event = new mongoose.mongo.ObjectId(), slug = 'rejection-modes-test'
        const users = ['final', 'return', 'batch1', 'batch2', 'legacy']
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', published: true, registrationStartTime: new Date(0), registrationEndTime: new Date(1) })
        await db.collection('userprofiles').insertMany(['admin', 'reviewer', ...users].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('ddc_staff').insertOne({ event, user: 'reviewer', roles: ['applicationReviewer'] })
        const records = users.map(user => ({ _id: new mongoose.mongo.ObjectId(), event, user, status: user === 'legacy' ? 'rejected' : 'pending', ddcVersion: 1, ddcApplication: { name: user }, ddcHistory: [{ action: 'submitted', at: new Date(0), actor: user }], ddcReview: { notes: [{ by: 'admin', text: '保留审核备注' }] } }))
        await db.collection('registrations').insertMany(records)
        const service = require('../../modules/ddc/service')(db, mongoose.connection.client)
        await service.init()
        let seq = 0
        const run = (user, command, data, key) => service.run(slug, user, command, data, key || 'rejection-test-' + (++seq))
        const row = user => records.find(r => r.user === user)
        const decision = (user, mode, version = 1) => ({ id: String(row(user)._id), version, decision: 'rejected', rejectionMode: mode, publicMessage: mode === 'final' ? '本次项目不符合活动方向。' : '请补充项目资料。' })
        const terms = require('../../../shared/registration-terms.json')
        const form = { schemaVersion: 2, ageGroup: '18—30 岁', name: '补充资料', phone: '13800000000', email: 'test@example.invalid', skills: ['软件开发'], experience: '负责小车导航开发。', link: 'https://example.com/demo', rdkUsage: '用开发工具做过项目', roboticsExperience: '参与完成过机器人项目', team: '寻找队友', projectBasis: '暂无项目（从零开发或现场组队）', idea: '制作巡检小车', hardwareNeeds: '开发板一台', attendance: '计划全程参加', privacyConsent: true, privacyConsentVersion: terms.version }

        await assert.rejects(run('reviewer', 'review', decision('final', 'final')), e => e.status === 403)
        await assert.rejects(run('admin', 'review', decision('final', 'bad')), e => e.status === 400)
        await assert.rejects(run('admin', 'review', { ...decision('final', 'final'), publicMessage: '' }), e => e.status === 400)
        const result = await run('admin', 'review', decision('final', 'final'), 'rejection-final-once')
        assert.deepEqual(await run('admin', 'review', decision('final', 'final'), 'rejection-final-once'), result)
        let mine = await service.mine(slug, 'final')
        assert.equal(mine.application.rejectionMode, 'final')
        assert.equal(mine.application.canResubmit, false)
        assert.equal(mine.returnRequest.message, '本次项目不符合活动方向。')
        assert.equal(mine.application.timeline.at(-1).rejectionMode, 'final')
        assert.equal((await service.detail(slug, 'admin', String(row('final')._id))).rejectionMode, 'final')
        assert.equal((await service.players(slug, 'admin')).players.find(p => p.user === 'final').rejectionMode, 'final')
        let notices = await service.notifications(slug, 'final')
        assert.equal(notices.notifications.length, 1)
        assert.equal(notices.notifications[0].title, 'Hackathon Platform｜报名结果通知')
        assert(!notices.notifications[0].body.includes('重新提交'))
        for (const command of ['draft', 'submit']) await assert.rejects(run('final', command, { ...form, version: mine.version, rejectionMode: 'return', canResubmit: true }), e => e.status === 409 && e.apiCode === 'APPLICATION_REJECTED_FINAL')
        await assert.rejects(run('final', 'withdraw', { version: mine.version }), e => e.status === 409)
        assert.equal((await service.mine(slug, 'final')).version, mine.version)

        await assert.rejects(run('reviewer', 'reopenReview', { id: mine.registrationId, version: mine.version, reason: '重开' }), e => e.status === 403)
        await assert.rejects(run('admin', 'reopenReview', { id: mine.registrationId, version: 1, reason: '重开' }), e => e.apiCode === 'VERSION_CONFLICT')
        await run('admin', 'reopenReview', { id: mine.registrationId, version: mine.version, reason: '重新评估' })
        mine = await service.mine(slug, 'final')
        assert.equal(mine.application.status, 'submitted')
        assert.equal(mine.application.rejectionMode, null)
        assert.equal(mine.returnRequest, null)
        await run('admin', 'review', decision('final', 'return', mine.version))
        mine = await service.mine(slug, 'final')
        assert.equal(mine.application.canResubmit, true)
        await run('final', 'submit', { ...form, version: mine.version })
        assert.equal((await service.mine(slug, 'final')).application.status, 'submitted')
        const stored = await db.collection('registrations').findOne({ _id: row('final')._id })
        assert.equal(stored.ddcReview.notes[0].text, '保留审核备注')
        assert.deepEqual(stored.ddcHistory.filter(h => h.action === 'rejected').map(h => h.rejectionMode), ['final', 'return'])

        await run('admin', 'review', decision('return', 'return'))
        mine = await service.mine(slug, 'return')
        assert.equal(mine.application.canResubmit, true)
        notices = await service.notifications(slug, 'return')
        assert.equal(notices.notifications[0].title, '报名已退回，请修改资料后重新提交')
        await assert.rejects(run('return', 'draft', { ...form, version: 1 }), e => e.apiCode === 'VERSION_CONFLICT')
        mine = await run('return', 'draft', { ...form, version: mine.version })
        await run('return', 'submit', { ...form, version: mine.version })
        assert.equal((await service.mine(slug, 'return')).application.status, 'submitted')
        mine = await service.mine(slug, 'legacy')
        assert.equal(mine.application.canResubmit, true)
        await run('legacy', 'submit', { ...form, version: mine.version })

        const batch = { decision: 'rejected', rejectionMode: 'final', publicMessage: '本次报名未通过。', items: ['batch1', 'batch2'].map(user => ({ id: String(row(user)._id), version: 1 })) }
        await assert.rejects(run('admin', 'reviewBatch', { ...batch, rejectionMode: 'bad' }), e => e.status === 400)
        await assert.rejects(run('reviewer', 'reviewBatch', batch), e => e.status === 403)
        await assert.rejects(run('admin', 'reviewBatch', { ...batch, items: [batch.items[0], { ...batch.items[1], version: 99 }] }), e => e.apiCode === 'VERSION_CONFLICT')
        assert.equal((await service.mine(slug, 'batch1')).application.status, 'submitted')
        assert.equal((await service.notifications(slug, 'batch1')).notifications.length, 0)
        await run('admin', 'reviewBatch', batch)
        for (const user of ['batch1', 'batch2']) {
            mine = await service.mine(slug, user)
            assert.equal(mine.application.canResubmit, false)
            await assert.rejects(run(user, 'submit', { ...form, version: mine.version }), e => e.apiCode === 'APPLICATION_REJECTED_FINAL')
        }
        console.log('PASS rejection modes: final/return, API blocking, notifications, admin reopening, versions, legacy compatibility and atomic batch')
    } finally { await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exit(1) })
