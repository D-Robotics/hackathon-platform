const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.DDC_REVIEW_TEST_MONGODB_URI
    if (!uri || !/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_review_workflow(?:_[a-zA-Z0-9]+)?\?replicaSet=ddcDev$/.test(uri)) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    let server
    try {
        await db.dropDatabase()
        const s = require('../../modules/ddc/service')(db, client); await s.init()
        const event = new ObjectId(), other = new ObjectId(), slug = 'review-test', now = new Date()
        await db.collection('events').insertMany([{ _id: event, slug, owner: 'admin', organisers: ['org'] }, { _id: other, slug: 'other', owner: 'admin' }])
        // Adults need no guardian confirmation; the fixture states its age so admission can proceed.
        const rows = Array.from({ length: 22 }, (_, i) => ({ _id: new ObjectId(), event, user: 'p' + i, status: 'pending', ddcVersion: 1, createdAt: new Date(+now - i * 1000), ddcApplication: { name: '申请' + i, ageGroup: '18—30 岁', phone: '13800138000', email: i + '@test.invalid' } }))
        await db.collection('registrations').insertMany(rows)
        await db.collection('userprofiles').insertMany(['admin', 'org', 'desk', ...rows.map(r => r.user)].map(userId => ({ userId, firstName: userId, email: userId + '@test.invalid', registrations: [] })))
        await db.collection('ddc_staff').insertOne({ event, user: 'desk', roles: ['checkin'] })
        let seq = 0
        const run = (command, data, actor = 'admin', key) => s.run(slug, actor, command, data, key || 'review-workflow-' + (++seq))
        const target = String(rows[19]._id), nextId = String(rows[20]._id)
        const filters = { status: 'pending', stage: 'initial', limit: 20 }
        let nav = await s.neighbors(slug, 'admin', target, filters)
        assert.equal(nav.position, 20); assert.equal(nav.next.id, nextId); assert.equal(nav.next.page, 2)
        await assert.rejects(s.neighbors(slug, 'desk', target, filters), e => e.status === 403)
        await assert.rejects(s.neighbors('other', 'admin', target, filters), e => e.status === 404)
        await run('review', { id: target, version: 1, decision: 'accepted', reason: '满足要求', publicMessage: '欢迎参赛' })
        nav = await s.neighbors(slug, 'admin', target, filters)
        assert.equal(nav.position, null); assert.equal(nav.total, 21); assert.deepEqual(nav.next, { id: nextId, page: 1 })
        nav = await s.neighbors(slug, 'admin', nextId, { ...filters, page: 2 })
        assert.equal(nav.position, 20); assert.equal(nav.page, 1); assert.equal(nav.next.id, String(rows[21]._id))
        // Deterministic ID ordering when submission timestamps tie.
        const tie1 = new ObjectId(), tie2 = new ObjectId()
        await db.collection('registrations').insertMany([tie1, tie2].map(_id => ({ _id, event, user: String(_id), status: 'pending', createdAt: now, ddcApplication: { name: '同名' } })))
        assert.equal((await s.neighbors(slug, 'admin', String(tie2), { ...filters, q: '同名' })).next.id, String(tie1))
        assert.equal((await s.neighbors(slug, 'admin', String(tie1), { ...filters, q: '同名' })).prev.id, String(tie2))
        await assert.rejects(run('review', { id: String(rows[0]._id), version: 1, decision: 'shortlist' }), e=>e.status===400)
        await db.collection('registrations').updateOne({_id:rows[0]._id},{$set:{'ddcReview.stage':'interview'}})
        // A return requires its public request; waitlist still requires both fields.
        for (const decision of ['rejected', 'waitlist']) {
            for (const fields of [{}, { reason: '内部理由' }, { reason: '内部理由', publicMessage: '   ' }, ...(decision === 'waitlist' ? [{ publicMessage: '选手说明' }, { reason: '  ', publicMessage: '选手说明' }] : [])]) {
                await assert.rejects(run('review', { id: String(rows[1]._id), version: 1, decision, ...fields }), e => e.status === 400)
            }
        }
        assert.equal((await db.collection('registrations').findOne({ _id: rows[1]._id })).ddcVersion, 1)
        assert.equal((await s.notifications(slug, 'p1')).notifications.length, 0)
        await run('review', { id: String(rows[1]._id), version: 1, decision: 'waitlist', reason: 'PRIVATE_WAITLIST', publicMessage: 'PUBLIC_WAITLIST' })
        const waitlistMessages = JSON.stringify(await s.notifications(slug, 'p1'))
        assert.ok(waitlistMessages.includes('PUBLIC_WAITLIST')); assert.ok(!waitlistMessages.includes('PRIVATE_WAITLIST'))
        assert.equal((await s.list(slug, 'admin', { status: 'pending', stage: 'interview' })).pagination.total, 1)
        assert.equal((await s.list(slug, 'admin', { status: 'pending', stage: 'waitlist' })).pagination.total, 1)
        assert.equal((await s.list(slug, 'admin', filters)).pagination.total, 21)
        await assert.rejects(s.list(slug, 'admin', { status: 'accepted', stage: 'interview' }), e => e.status === 400)
        assert.equal((await s.list(slug,'admin',{status:'pending',stage:'review'})).pagination.total,22)
        assert.equal((await s.counts(slug,'admin')).stage.review,22)
        // Old registrations with missing/null creation dates remain navigable, in list order.
        const legacy1 = new ObjectId(), legacy2 = new ObjectId()
        await db.collection('registrations').insertMany([
            { _id: legacy1, event, user: 'legacy1', status: 'pending', ddcApplication: { name: '旧报名' } },
            { _id: legacy2, event, user: 'legacy2', status: 'pending', createdAt: null, ddcApplication: { name: '旧报名' } },
        ])
        assert.equal((await s.neighbors(slug, 'admin', String(rows[21]._id), filters)).next.id, String(legacy2))
        nav = await s.neighbors(slug, 'admin', String(legacy2), filters)
        assert.equal(nav.prev.id, String(rows[21]._id)); assert.equal(nav.next.id, String(legacy1))
        assert.equal((await s.neighbors(slug, 'admin', String(legacy1), filters)).next, null)
        // Internal reason never appears in participant payloads or notifications.
        const rejectId = String(rows[2]._id)
        await assert.rejects(run('review', { id: rejectId, version: 1, decision: 'rejected' }), e => e.status === 400)
        await run('review', { id: rejectId, version: 1, decision: 'rejected', reason: 'PRIVATE_REASON', publicMessage: 'PUBLIC_MESSAGE' })
        const detail = await s.detail(slug, 'org', rejectId)
        assert.equal(detail.history.at(-1).reason, 'PRIVATE_REASON'); assert.equal(detail.history.at(-1).fromStatus, 'pending'); assert.equal(detail.history.at(-1).toStatus, 'rejected')
        const publicData = JSON.stringify({ mine: await s.mine(slug, 'p2'), notifications: await s.notifications(slug, 'p2') })
        assert.ok(!publicData.includes('PRIVATE_REASON')); assert.ok(publicData.includes('PUBLIC_MESSAGE'))
        const reopen = { id: rejectId, version: 2, reason: 'CORRECTION_REASON', publicMessage: '重新审核说明' }
        await assert.rejects(run('reopenReview', reopen, 'p2'), e => e.status === 403)
        await assert.rejects(run('reopenReview', reopen, 'desk'), e => e.status === 403)
        await assert.rejects(run('reopenReview', { ...reopen, reason: '' }), e => e.status === 400)
        await assert.rejects(run('reopenReview', { ...reopen, version: 1 }), e => e.apiCode === 'VERSION_CONFLICT')
        await assert.rejects(s.run('other', 'admin', 'reopenReview', reopen, 'review-cross-event'), e => e.status === 404 || e.apiCode === 'VERSION_CONFLICT')
        const reopened = await run('reopenReview', reopen, 'org', 'review-reopen-retry')
        assert.equal(reopened.status, 'pending'); assert.equal(reopened.stage, null); assert.equal(reopened.version, 3)
        assert.deepEqual(await run('reopenReview', reopen, 'org', 'review-reopen-retry'), reopened)
        assert.equal((await s.detail(slug, 'admin', rejectId)).history.filter(h => h.action === 'reopened').length, 1)
        assert.equal((await db.collection('userprofiles').findOne({ userId: 'p2' })).registrations[0].status, 'pending')
        assert.ok(!JSON.stringify(await s.mine(slug, 'p2')).includes('CORRECTION_REASON'))
        const current = await s.detail(slug, 'admin', target)
        await run('reopenReview', { id: target, version: current.version, reason: '撤销误录取' })
        await assert.rejects(run('reopenReview', { id: target, version: current.version + 1, reason: '重复纠正' }), e => e.apiCode === 'STATE_CONFLICT')
        // A participant confirmation racing reopening must win or lose atomically.
        const raceId = String(rows[3]._id)
        await run('review', { id: raceId, version: 1, decision: 'accepted' })
        const race = await Promise.allSettled([run('reopenReview', { id: raceId, version: 2, reason: '误操作' }), run('confirm', { version: 2 }, 'p3')])
        assert.equal(race.filter(r => r.status === 'fulfilled').length, 1)
        for (const status of ['confirmed', 'checkedIn', 'cancelled']) {
            await db.collection('registrations').updateOne({ _id: rows[4]._id }, { $set: { status } })
            await assert.rejects(run('reopenReview', { id: String(rows[4]._id), version: 1, reason: '不能回退' }), e => e.apiCode === 'STATE_CONFLICT')
        }
        await db.collection('registrations').updateOne({ _id: rows[4]._id }, { $set: { status: 'accepted' } })
        await db.collection('teams').insertOne({ event, owner: 'p4', members: [] })
        await assert.rejects(run('reopenReview', { id: String(rows[4]._id), version: 1, reason: '有后续业务' }), e => e.apiCode === 'ACTIVE_OBLIGATIONS')
        // Unsubmitted applications have a read-only category without entering submitted totals.
        const submittedTotal = (await s.counts(slug, 'admin')).total
        const draftRows = ['草稿甲', '草稿乙'].map((name, i) => ({ _id: new ObjectId(), event, user: 'draft' + i, status: 'incomplete', ddcVersion: 1, createdAt: new Date(+now + i * 1000), ddcApplication: { name, idea: '已保存的想法' } }))
        await db.collection('registrations').insertMany(draftRows)
        const draftFilter = { status: 'incomplete', q: '草稿', limit: 1 }
        let drafts = await s.list(slug, 'admin', draftFilter)
        assert.equal(drafts.pagination.total, 2); assert.equal(drafts.applications[0].id, String(draftRows[1]._id))
        assert.equal((await s.list(slug, 'admin', { ...draftFilter, page: 2 })).applications[0].id, String(draftRows[0]._id))
        let draftCounts = await s.counts(slug, 'admin')
        assert.equal(draftCounts.total, submittedTotal); assert.equal(draftCounts.status.incomplete, 2)
        assert.equal((await s.counts(slug, 'admin', { q: '草稿甲' })).status.incomplete, 1)
        assert.equal((await s.detail(slug, 'org', String(draftRows[0]._id))).details.idea, '已保存的想法')
        assert.equal((await s.neighbors(slug, 'admin', String(draftRows[1]._id), draftFilter)).next.id, String(draftRows[0]._id))
        await assert.rejects(s.detail(slug, 'desk', String(draftRows[0]._id)), e => e.status === 403)
        await assert.rejects(s.detail('other', 'admin', String(draftRows[0]._id)), e => e.status === 404)
        await assert.rejects(run('review', { id: String(draftRows[0]._id), version: 1, decision: 'accepted' }), e => e.status === 409)
        assert.equal((await db.collection('registrations').findOne({ _id: draftRows[0]._id })).status, 'incomplete')
        assert.equal((await s.overview(slug, 'admin')).applications.total, submittedTotal)
        // A real submission changes category immediately; its other draft remains visible.
        await db.collection('registrations').updateOne({ _id: draftRows[0]._id }, { $set: { status: 'pending' } })
        draftCounts = await s.counts(slug, 'admin')
        assert.equal(draftCounts.status.incomplete, 1); assert.equal(draftCounts.total, submittedTotal + 1)
        // Exercise the actual HTTP routes and required version guard.
        const express = require('express'), app = express()
        app.use(express.json()); app.use((req, res, next) => { req.user = { sub: req.get('x-test-user') || 'admin' }; next() })
        app.use('/events/:slug', require('../../modules/ddc/routes')())
        server = await new Promise(resolve => { const server = app.listen(0, '127.0.0.1', () => resolve(server)) })
        const root = `http://127.0.0.1:${server.address().port}/events/${slug}`
        assert.equal((await fetch(root + '/applications/' + nextId + '/neighbors?status=pending&stage=initial&limit=20')).status, 200)
        const resp = await fetch(root + '/review/' + nextId + '/reopen', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'review-http-version' }, body: JSON.stringify({ reason: '无版本' }) })
        assert.equal(resp.status, 400); assert.equal((await resp.json()).code, 'VERSION_REQUIRED')
        // The queue is ordered by when the applicant finally submitted, not by when the draft was
        // started: a late submission outranks an earlier one that began first. Drafts have no
        // submission time and wait behind every submitted row, newest save first.
        const earlyDraft = new ObjectId(), lateDraft = new ObjectId(), submittedLate = new ObjectId(), submittedEarly = new ObjectId()
        await db.collection('registrations').insertMany([
            { _id: submittedEarly, event, user: 'submit-early', status: 'pending', createdAt: new Date(+now - 7200e3), updatedAt: new Date(+now - 7100e3), ddcApplication: { name: '提交甲', sentAt: new Date(+now - 3600e3).toISOString() } },
            { _id: submittedLate, event, user: 'submit-late', status: 'pending', createdAt: new Date(+now - 10800e3), updatedAt: new Date(+now - 3500e3), ddcApplication: { name: '提交乙', sentAt: new Date(+now - 300e3).toISOString() } },
            { _id: earlyDraft, event, user: 'draft-early', status: 'incomplete', createdAt: new Date(+now - 60e3), updatedAt: new Date(+now - 50e3), ddcApplication: { name: '草稿甲' } },
            { _id: lateDraft, event, user: 'draft-late', status: 'incomplete', createdAt: new Date(+now - 240e3), updatedAt: new Date(+now - 40e3), ddcApplication: { name: '草稿乙' } },
        ])
        // Started first, submitted last: the submission time decides, not the draft's age.
        const bySubmission = { status: 'pending', q: '提交', limit: 20 }
        assert.deepEqual((await s.list(slug, 'admin', bySubmission)).applications.map(a => a.id), [String(submittedLate), String(submittedEarly)])
        // Drafts wait behind every submitted row, newest save first; an older draft never leads.
        // The 全部 tab leaves drafts out, so a row with no submission time is what shows the tail.
        const pendingQueue = await s.list(slug, 'admin', { status: 'pending', limit: 100 })
        const pendingAt = rowId => pendingQueue.applications.findIndex(a => a.id === rowId)
        assert.ok(pendingAt(String(submittedEarly)) < pendingAt(String(legacy1)), 'rows without a submission time trail the queue')
        assert.deepEqual((await s.list(slug, 'admin', { status: 'incomplete', limit: 5 })).applications.map(a => a.id), [String(draftRows[1]._id), String(lateDraft), String(earlyDraft)])
        // Prev/next walk that same order rather than a stale creation order.
        const lateNav = await s.neighbors(slug, 'admin', String(submittedLate), bySubmission)
        assert.equal(lateNav.position, 1); assert.equal(lateNav.prev, null); assert.equal(lateNav.next.id, String(submittedEarly))
        const earlyNav = await s.neighbors(slug, 'admin', String(submittedEarly), bySubmission)
        assert.equal(earlyNav.position, 2); assert.equal(earlyNav.prev.id, String(submittedLate)); assert.equal(earlyNav.next, null)
        const draftNav = await s.neighbors(slug, 'admin', String(earlyDraft), { status: 'incomplete', limit: 5 })
        assert.equal(draftNav.position, 3); assert.equal(draftNav.prev.id, String(lateDraft)); assert.equal(draftNav.next, null)
        // The export carries the same order, so the CSV matches the list it was taken from.
        const csv = await s.exportRows(slug, 'admin', bySubmission), order = []
        for await (const row of csv) order.push(String(row._id))
        assert.deepEqual(order, [String(submittedLate), String(submittedEarly)])
        // The pending queue can be browsed by how the reviewers' opinions stack up: no vote yet, one
        // vote, a unanimous verdict, a majority, or a split board.
        const voters = [{ user: 'community|v1', name: '评委一' }, { user: 'community|v2', name: '评委二' }, { user: 'community|v3', name: '评委三' }]
        const opinionRows = [
            ['意见甲', []],
            ['意见乙', ['accepted']],
            ['意见丙', ['accepted', 'accepted']],
            ['意见丁', ['accepted', 'accepted', 'waitlist']],
            ['意见戊', ['accepted', 'waitlist']],
            ['意见己', ['rejected', 'waitlist']],
        ].map(([name, decisions], i) => ({
            _id: new ObjectId(), event, user: 'opinion' + i, status: 'pending', ddcVersion: 1,
            createdAt: new Date(+now + i * 1000), ddcApplication: { name, sentAt: new Date(+now + i * 1000).toISOString() },
            ddcReview: { stage: null, recommendations: decisions.map((decision, j) => ({ ...voters[j], decision, at: now, reason: '' })) },
        }))
        await db.collection('registrations').insertMany(opinionRows)
        const byOpinion = async opinion => (await s.list(slug, 'admin', { status: 'pending', q: '意见', opinion, limit: 20 })).applications.map(a => a.details.name).sort()
        assert.deepEqual(await byOpinion('none'), ['意见甲'])
        assert.deepEqual(await byOpinion('single'), ['意见乙'])
        assert.deepEqual(await byOpinion('unanimous'), ['意见丙'])
        assert.deepEqual(await byOpinion('majority'), ['意见丁'])
        const splitNames = await byOpinion('split')
        assert.equal(splitNames.length, 2)
        assert.deepEqual([...splitNames].sort(), ['意见戊', '意见己'].sort())
        const opinionCounts = (await s.counts(slug, 'admin', { q: '意见' })).opinion
        assert.deepEqual(opinionCounts, { none: 1, single: 1, unanimous: 1, majority: 1, split: 2 })
        // Paging and neighbours stay inside the chosen category.
        const splitNav = await s.neighbors(slug, 'admin', String(opinionRows[4]._id), { status: 'pending', q: '意见', opinion: 'split', limit: 20 })
        assert.equal(splitNav.total, 2); assert.equal(splitNav.position, 2); assert.equal(splitNav.page, 1)
        const csvRows = []
        for await (const row of await s.exportRows(slug, 'admin', { status: 'pending', q: '意见', opinion: 'single' })) csvRows.push(row.ddcApplication.name)
        assert.deepEqual(csvRows, ['意见乙'])
        await assert.rejects(s.list(slug, 'admin', { opinion: 'bogus' }), e => e.status === 400)
        // Three layers: the verdict, how settled it is, and the vote count that orders the rows.
        const countsV2 = await s.counts(slug, 'admin', { q: '意见' })
        assert.deepEqual(countsV2.verdict, { none: 1, single: 1, accepted: 2, waitlist: 0, rejected: 0, split: 2 })
        assert.equal(countsV2.breakdown['accepted|unanimous'], 1)
        assert.equal(countsV2.breakdown['accepted|majority'], 1)
        const byVerdict = async (verdict, agreement) => (await s.list(slug, 'admin', { status: 'pending', q: '意见', verdict, ...(agreement ? { agreement } : {}), limit: 20 })).applications.map(a => a.details.name).sort()
        assert.deepEqual(await byVerdict('accepted'), ['意见丁', '意见丙'].sort())
        assert.deepEqual(await byVerdict('accepted', 'unanimous'), ['意见丙'])
        assert.deepEqual(await byVerdict('accepted', 'majority'), ['意见丁'])
        assert.deepEqual(await byVerdict('split'), ['意见戊', '意见己'].sort())
        // Votes lead the order unless the submission time is asked for: 丁 carries three votes but
        // was not the latest submission, 己 carries two and was.
        const voted = (await s.list(slug, 'admin', { status: 'pending', q: '意见', sort: 'votes', limit: 20 })).applications.map(a => a.details.name)
        assert.equal(voted[0], '意见丁')
        const byTime = (await s.list(slug, 'admin', { status: 'pending', q: '意见', limit: 20 })).applications.map(a => a.details.name)
        assert.equal(byTime[0], '意见己')
        await assert.rejects(s.list(slug, 'admin', { verdict: 'bogus' }), e => e.status === 400)
        await assert.rejects(s.list(slug, 'admin', { agreement: 'bogus' }), e => e.status === 400)
        const suggested = async (suggestion, consensus) => (await s.list(slug, 'admin', {status:'pending', stage:'review', q:'意见', suggestion, ...(consensus ? {consensus} : {}), limit:20})).applications.map(a => a.details.name).sort()
        assert.deepEqual(await suggested('accepted'), ['意见乙','意见丙','意见丁','意见戊'].sort())
        assert.deepEqual(await suggested('accepted','single'), ['意见乙'])
        assert.deepEqual(await suggested('accepted','unanimous'), ['意见丙'])
        assert.deepEqual(await suggested('accepted','mixed'), ['意见丁','意见戊'].sort())
        assert.deepEqual(await suggested('waitlist','mixed'), ['意见丁','意见戊','意见己'].sort())
        assert.deepEqual(await suggested('none'), ['意见甲'])
        const mixedCounts = await s.counts(slug,'admin',{q:'意见',stage:'review',suggestion:'accepted'})
        assert.equal(mixedCounts.suggestion.accepted,4)
        assert.equal(mixedCounts.suggestion.waitlist,3)
        assert.deepEqual(mixedCounts.consensus,{single:1,unanimous:1,mixed:2})
        const selectedSort={status:'pending',stage:'review',q:'意见',suggestion:'waitlist',sort:'votes',limit:20}
        const ranked=(await s.list(slug,'admin',selectedSort)).applications
        assert.deepEqual(ranked.map(a=>a.details.name),['意见己','意见戊','意见丁'])
        const rankedCsv=[];for await(const row of await s.exportRows(slug,'admin',selectedSort))rankedCsv.push(String(row._id))
        assert.deepEqual(rankedCsv,ranked.map(a=>a.id))
        const middle=await s.neighbors(slug,'admin',ranked[1].id,selectedSort)
        assert.equal(middle.prev.id,ranked[0].id);assert.equal(middle.next.id,ranked[2].id)
        await assert.rejects(s.list(slug,'admin',{suggestion:'invalid'}),e=>e.status===400)
        await assert.rejects(s.list(slug,'admin',{consensus:'invalid'}),e=>e.status===400)
        console.log('PASS review workflow: submission-time queue order, opinion categories, stage counts, ID-anchored pagination, private reasons/public messages, reopen permission/state/version/idempotency/race, profile sync, HTTP routes')
    } finally { if (server) await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
