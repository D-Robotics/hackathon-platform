const assert = require('assert/strict')
const mongoose = require('mongoose'), express = require('express'), { ObjectId } = mongoose.mongo

;(async () => {
    const uri = process.env.DDC_OPINION_TEST_URI
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_opinions_[a-zA-Z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Refuse non-isolated dev/test database')
    await mongoose.connect(uri)
    const db = mongoose.connection.db, client = mongoose.connection.client
    let server
    try {
        const event = new ObjectId(), other = new ObjectId(), reg = new ObjectId(), separate = new ObjectId(), reject = new ObjectId(), http = new ObjectId(), slug = 'opinion-test'
        await db.collection('events').insertMany([{ _id: event, slug, owner: 'admin', organisers: [] }, { _id: other, slug: 'other', owner: 'admin', organisers: [] }])
        await db.collection('userprofiles').insertMany(['admin', 'reviewer-a', 'reviewer-b', 'checkin', 'player', 'other-player', 'reject-player', 'http-player'].map(userId => ({ userId, firstName: userId, registrations: [] })))
        await db.collection('ddc_staff').insertMany([{ event, user: 'reviewer-a', roles: ['applicationReviewer'] }, { event, user: 'reviewer-b', roles: ['applicationReviewer'] }, { event, user: 'checkin', roles: ['checkin'] }])
        await db.collection('registrations').insertMany([{ _id: reg, event, user: 'player', status: 'pending', ddcVersion: 1, ddcApplication: { name: '选手甲', ageGroup: '18—30 岁' }, ddcHistory: [] }, { _id: separate, event, user: 'other-player', status: 'pending', ddcVersion: 1, ddcApplication: { name: '选手乙' }, ddcHistory: [] }, { _id: reject, event, user: 'reject-player', status: 'pending', ddcVersion: 1, ddcApplication: { name: '选手丙' }, ddcHistory: [] }, { _id: http, event, user: 'http-player', status: 'pending', ddcVersion: 1, ddcApplication: { name: '接口测试选手', ageGroup: '18—30 岁' }, ddcHistory: [] }])
        const service = require('../../modules/ddc/service')(db, client)
        await service.init()
        let sequence = 0
        const run = (actor, command, data, key = `opinion-test-${++sequence}`) => service.run(slug, actor, command, data, key)
        const id = String(reg)

        await assert.rejects(run('reviewer-a', 'review', { id, version: 1, decision: 'accepted' }), e => e.status === 403)
        await assert.rejects(run('reviewer-a', 'reviewBatch', { items: [{ id, version: 1 }], decision: 'accepted' }), e => e.status === 403)
        for (const decision of ['shortlist','waitlist','rejected']) {
            await assert.rejects(run('reviewer-a','review',{id,version:1,decision,reason:'审核理由',publicMessage:'通知'}),e=>e.status===403)
            await assert.rejects(run('reviewer-a','reviewBatch',{items:[{id,version:1}],decision,reason:'审核理由',publicMessage:'通知'}),e=>e.status===403)
        }
        await assert.rejects(run('reviewer-a','reopenReview',{id,version:1,reason:'不能修改状态'}),e=>e.status===403)
        await assert.rejects(run('reviewer-a','sendPrivateMessage',{user:'player',body:'不能发送正式通知'}),e=>e.status===403)
        await assert.rejects(run('player', 'recommendation', { id, recommended: true }), e => e.status === 403)
        await assert.rejects(run('checkin', 'recommendation', { id, recommended: true }), e => e.status === 403)
        await assert.rejects(run('reviewer-a', 'recommendation', { id, recommended: true, user: 'reviewer-b' }), e => e.status === 400)
        await assert.rejects(run('reviewer-a', 'recommendation', { id, recommended: 'true' }), e => e.status === 400)
        await assert.rejects(run('reviewer-a', 'recommendation', { id, recommended: true,decision:'unknown' }), e=>e.status===400)
        for (const reason of [null, {}, [], 42, 'x'.repeat(1001)]) await assert.rejects(run('reviewer-a', 'recommendation', { id, recommended: true, reason }), e => e.status === 400)
        await assert.rejects(service.run('other', 'admin', 'recommendation', { id, recommended: true }, 'other-event-opinion'), e => e.status === 404)

        const reason = '机器人项目经验完整，开发计划清楚。'
        await Promise.all([run('reviewer-a', 'recommendation', { id, recommended: true, reason: `  ${reason}  ` }), run('reviewer-b', 'recommendation', { id, recommended: true })])
        let row = await db.collection('registrations').findOne({ _id: reg })
        assert.equal(row.status, 'pending'); assert.equal(row.ddcVersion, 3)
        assert.deepEqual(row.ddcReview.recommendations.map(r => r.user).sort(), ['reviewer-a', 'reviewer-b'])
        assert.equal(row.ddcReview.recommendations.find(r => r.user === 'reviewer-a').reason, reason)
        assert.equal(row.ddcHistory.find(h => h.actor === 'reviewer-a').reason, reason)
        await run('reviewer-a', 'recommendation', { id, recommended: true, reason })
        await run('reviewer-a', 'recommendation', { id, recommended: true })
        assert.equal((await db.collection('registrations').findOne({ _id: reg })).ddcVersion, 3)
        assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'player' }), 0)
        const mine = await service.mine(slug, 'player')
        assert(!JSON.stringify(mine).includes('reviewer-a')); assert(!JSON.stringify(mine).includes('recommendationAdded'))
        assert(!JSON.stringify(mine).includes(reason))
        let detail = await service.detail(slug, 'admin', id)
        assert.deepEqual(detail.recommendations.map(r => r.name).sort(), ['reviewer-a', 'reviewer-b'])
        assert.equal(detail.recommendations.find(r => r.user === 'reviewer-a').reason, reason)
        assert.equal((await service.list(slug, 'admin', {})).applications.find(r => r.id === id).recommendations.length, 2)

        const stale = row.ddcVersion
        // Resolve old opinions at read time without rewriting their author or content.
        const judgeInvites = db.collection('ddc_judge_invitations')
        await judgeInvites.insertMany([
            { event, acceptedBy: 'reviewer-a', status: 'accepted', recipientLabel: '  邀请备注甲  ', acceptedAt: new Date('2030-01-02'), tokenHash: 'display-accepted' },
            { event, acceptedBy: 'reviewer-a', status: 'accepted', recipientLabel: '旧备注', acceptedAt: new Date('2030-01-01'), tokenHash: 'display-old' },
            { event: other, acceptedBy: 'reviewer-a', status: 'accepted', recipientLabel: '其他活动备注', acceptedAt: new Date('2030-02-01'), tokenHash: 'display-other' },
            { event, acceptedBy: 'reviewer-b', status: 'pending', recipientLabel: '未接受备注', tokenHash: 'display-pending' },
        ])
        let named = await service.detail(slug, 'admin', id)
        assert.equal(named.recommendations.find(r => r.user === 'reviewer-a').name, '邀请备注甲')
        assert.equal(named.recommendations.find(r => r.user === 'reviewer-b').name, 'reviewer-b')
        await db.collection('ddc_staff_invitations').insertOne({ event, acceptedBy: 'reviewer-b', status: 'accepted', recipientLabel: '审核邀请乙', tokenHash: 'display-staff' })
        named = (await service.list(slug, 'reviewer-a', {})).applications.find(r => r.id === id)
        assert.equal(named.recommendations.find(r => r.user === 'reviewer-a').name, '邀请备注甲')
        assert.equal(named.recommendations.find(r => r.user === 'reviewer-b').name, '审核邀请乙')
        await db.collection('events').updateOne({ _id: event }, { $set: { ddcReviewerNames: { 'reviewer-a': '指定署名' } } })
        assert.equal((await service.detail(slug, 'admin', id)).recommendations.find(r => r.user === 'reviewer-a').name, '指定署名')
        await db.collection('events').updateOne({ _id: event }, { $unset: { ddcReviewerNames: '' } })
        const stored = await db.collection('registrations').findOne({ _id: reg })
        assert.equal(stored.ddcReview.recommendations.find(r => r.user === 'reviewer-a').name, 'reviewer-a')
        assert.equal(stored.ddcReview.recommendations.find(r => r.user === 'reviewer-a').reason, reason)
        await judgeInvites.deleteMany({ tokenHash: /^display-/ })
        await db.collection('ddc_staff_invitations').deleteOne({ tokenHash: 'display-staff' })

        await run('reviewer-a', 'recommendation', { id, recommended: false }, 'withdraw-opinion-a')
        await run('reviewer-a', 'recommendation', { id, recommended: false }, 'withdraw-opinion-a')
        row = await db.collection('registrations').findOne({ _id: reg })
        assert.equal(row.ddcVersion, stale + 1)
        assert.deepEqual(row.ddcReview.recommendations.map(r => r.user), ['reviewer-b'])
        assert.equal(row.ddcHistory.filter(h => h.action === 'recommendationWithdrawn').length, 1)
        assert.equal(row.ddcHistory.find(h => h.action === 'recommendationWithdrawn').reason, reason)
        await assert.rejects(run('admin', 'review', { id, version: stale, decision: 'accepted' }), e => e.apiCode === 'VERSION_CONFLICT')
        await assert.rejects(run('admin', 'review', { id: String(separate), version: 1, decision: 'shortlist' }), e => e.status === 400)
        await run('admin', 'review', { id: String(separate), version: 1, decision: 'waitlist', reason: '候补原因', publicMessage: '候补通知' })
        assert.equal((await db.collection('registrations').findOne({ _id: separate })).ddcReview.stage, 'waitlist')
        await run('admin', 'review', { id: String(reject), version: 1, decision: 'rejected', reason: '审核原因', publicMessage: '审核通知' })
        assert.equal((await db.collection('registrations').findOne({ _id: reject })).status, 'rejected')
        const rejectedNotices = await db.collection('ddc_notifications').countDocuments({ event, user: 'reject-player' })
        await run('reviewer-b', 'recommendation', { id: String(reject), recommended: true })
        const rejectedRow = await db.collection('registrations').findOne({ _id: reject })
        assert.equal(rejectedRow.status, 'rejected'); assert.equal(rejectedRow.ddcReview.recommendations[0].user, 'reviewer-b')
        assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'reject-player' }), rejectedNotices)
        const tri=new ObjectId()
        await db.collection('registrations').insertOne({_id:tri,event,user:'tri-player',status:'pending',ddcVersion:1,ddcApplication:{name:'三类建议测试'},ddcHistory:[]})
        await Promise.all([['reviewer-a','accepted'],['reviewer-b','waitlist'],['admin','rejected']].map(([actor,decision])=>run(actor,'recommendation',{id:String(tri),recommended:true,decision,reason:'仅为建议'})))
        let triView=await service.detail(slug,'admin',String(tri))
        assert.deepEqual(triView.recommendations.map(r=>r.decision).sort(),['accepted','rejected','waitlist'])
        await run('reviewer-a','recommendation',{id:String(tri),recommended:true,decision:'rejected',reason:'调整意见'})
        triView=await service.detail(slug,'admin',String(tri))
        assert.equal(triView.recommendations.length,3);assert.equal(triView.recommendations.filter(r=>r.decision==='rejected').length,2)
        await run('reviewer-b','recommendation',{id:String(tri),recommended:false})
        triView=await service.detail(slug,'admin',String(tri))
        assert.equal(triView.status,'pending');assert.deepEqual(triView.recommendations.map(r=>r.user).sort(),['admin','reviewer-a'])
        assert.equal(await db.collection('ddc_notifications').countDocuments({event,user:'tri-player'}),0)
        assert(!JSON.stringify(await service.mine(slug,'tri-player')).includes('调整意见'))

        // Exercise the actual Express routes against the same isolated database.
        const app = express(); app.use(express.json()); app.use((req, res, next) => { if (req.get('x-test-user')) req.user = { sub: req.get('x-test-user') }; next() })
        app.use('/api/ddc/events/:slug', require('../../modules/ddc/routes')())
        server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
        const url = `http://127.0.0.1:${server.address().port}/api/ddc/events/${slug}`
        const request = async (actor, method, path, body) => {
            const response = await fetch(url + path, { method, headers: { 'x-test-user': actor, 'Content-Type': 'application/json', 'Idempotency-Key': `opinion-http-${++sequence}` }, ...(body ? { body: JSON.stringify(body) } : {}) })
            return { status: response.status, body: await response.json() }
        }
        const path = `/review/${http}`
        assert.equal((await request('reviewer-a', 'PUT', path + '/recommendation', { recommended: true, reason: '理'.repeat(1000) })).status, 200)
        assert.equal((await request('reviewer-b', 'PUT', path + '/recommendation', { recommended: true, reason: '' })).status, 200)
        assert.equal((await request('player', 'PUT', path + '/recommendation', { recommended: true })).status, 403)
        assert.equal((await request('reviewer-a', 'PUT', path + '/recommendation', { recommended: true, reason: '更新后的理由' })).status, 200)
        assert.equal((await request('reviewer-a', 'POST', path, { version: 4, decision: 'accepted' })).status, 403)
        const httpDetail = await request('admin', 'GET', `/applications/${http}`)
        assert.equal(httpDetail.status, 200); assert.deepEqual(httpDetail.body.recommendations.map(item => item.user).sort(), ['reviewer-a', 'reviewer-b'])
        assert.equal(httpDetail.body.recommendations.find(item => item.user === 'reviewer-a').reason, '更新后的理由')
        assert.equal(httpDetail.body.history.filter(item => item.action === 'recommendationUpdated').length, 1)
        assert.equal(httpDetail.body.recommendations.length, 2)
        const publicView = await request('http-player', 'GET', '/application')
        assert.equal(publicView.status, 200)
        assert(!JSON.stringify(publicView.body).includes('更新后的理由')); assert(!JSON.stringify(publicView.body).includes('recommendationUpdated'))
        assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'http-player' }), 0)
        assert.equal((await request('admin', 'POST', path, { version: 4, decision: 'accepted' })).status, 200)
        await run('admin', 'review', { id, version: row.ddcVersion, decision: 'accepted' })
        assert.equal((await db.collection('registrations').findOne({ _id: reg })).status, 'accepted')
        assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'player', type: 'application.accepted' }), 1)
        await assert.rejects(run('reviewer-b', 'recommendation', { id, recommended: false }), e => e.status === 409)
        // Use the real maintenance CLI on explicit, hidden historical admissions only.
        const fs = require('fs'), os = require('os'), paths = require('path'), { spawnSync } = require('child_process')
        const imported = new ObjectId(), directory = fs.mkdtempSync(paths.join(os.tmpdir(), 'ddc-opinion-import-'))
        try {
            const historicalAt = new Date('2030-11-03T04:00:00Z')
            await db.collection('registrations').insertOne({ _id: imported, event, user: 'import-player', status: 'pending', ddcVersion: 1, ddcApplication: { name: '历史意见测试' }, ddcHistory: [{ action: 'accepted', actor: 'reviewer-a', at: historicalAt, participantHidden: true }, { action: 'accepted', actor: 'reviewer-b', at: historicalAt, participantHidden: true }] })
            const manifest = paths.join(directory, 'manifest.json'), backup = paths.join(directory, 'backup')
            fs.writeFileSync(manifest, JSON.stringify({ event: slug, items: ['reviewer-a', 'reviewer-b'].map(user => ({ registration: String(imported), user, name: user, at: historicalAt.toISOString() })) }))
            const cli = paths.resolve(__dirname, '../../../../../deploy/scripts/import-review-recommendations.cjs')
            const invoke = extra => {
                const result = spawnSync(process.execPath, [cli, '--event', slug, '--manifest', manifest, ...extra], { env: { ...process.env, MONGODB_URI: uri }, encoding: 'utf8' })
                assert.equal(result.status, 0, result.stderr)
                return JSON.parse(result.stdout)
            }
            assert.equal(invoke([]).recommendations, 2)
            assert.equal((await db.collection('registrations').findOne({ _id: imported })).ddcReview, undefined)
            assert.equal(invoke(['--apply', '--backup-dir', backup]).recommendations, 2)
            const converted = await db.collection('registrations').findOne({ _id: imported })
            assert.equal(converted.status, 'pending'); assert.equal(converted.ddcReview.recommendations.length, 2)
            assert(converted.ddcHistory.every(h => h.action === 'accepted' && h.participantHidden && h.convertedToRecommendation))
            assert.equal(await db.collection('ddc_notifications').countDocuments({ event, user: 'import-player' }), 0)
            const publicApplication = await service.mine(slug, 'import-player')
            assert(!JSON.stringify(publicApplication).includes('reviewer-a'))
            assert.equal(invoke(['--apply', '--backup-dir', paths.join(directory, 'retry')]).recommendations, 0)
            assert.equal((await db.collection('registrations').findOne({ _id: imported })).ddcVersion, converted.ddcVersion)
            const bad = JSON.parse(fs.readFileSync(manifest)); bad.items[0].at = '2030-11-03T03:00:00Z'; fs.writeFileSync(manifest, JSON.stringify(bad))
            const refused = spawnSync(process.execPath, [cli, '--event', slug, '--manifest', manifest], { env: { ...process.env, MONGODB_URI: uri }, encoding: 'utf8' })
            assert.notEqual(refused.status, 0)
        } finally { fs.rmSync(directory, { recursive: true, force: true }) }
        console.log('PASS independent reviewer opinions, optional reasons, validation, role enforcement, stale final decision, audit and participant privacy')
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(error => { console.error(error); process.exitCode = 1 })
