const { test } = require('node:test')
const assert = require('assert/strict')
const { materialIssues } = require('../../modules/event-flow/submission-checklist')
const judging = require('../../modules/event-flow/judging')

test('submission checklist requires an HTTP(S) public video without credentials', () => {
    const missing = video => materialIssues({ video }, []).some(x => x.label === '演示视频链接')
    for (const video of ['', null, 'media.example.org/a', 'ftp://media.example.org/a', 'https://',
        'javascript:example', 'https://u:p@www.video.example.com/a']) assert.ok(missing(video), video)
    for (const host of ['video.example.com', 'www.video.example.com', 'media.example.org', 'm.media.example.org']) {
        assert.equal(missing('http://' + host + '/a'), false)
        assert.equal(missing('https://' + host + '/a?id=1'), false)
    }
})

test('reopening needs a reason and returns the score to its judge', async () => {
    const projectId = '123456789012345678901234', session = {}
    const card = { project: projectId, event: 'event', round: 'prelim', groups: ['A'], snapshot: { name: '作品', members: [] },
        reviewers: ['a', 'b', 'c', 'd'].map(user => ({ user, group: 'A' })) }
    const rows = card.reviewers.slice(1).map(({ user }) => ({ project: projectId, judge: user, group: 'A', status: 'submitted', scores: [20, 20, 20, 10, 10] }))
    let locked = false
    const collections = {
        ddc_judges: { findOne: async () => ({ user: 'reserve', group: 'A' }) },
        ddc_judging_assignments: {
            findOne: async q => String(q.project) === projectId ? card : null,
            find: q => ({ toArray: async () => q.round === 'prelim' ? [card] : [] }),
        },
        ddc_judging_rounds: { findOne: async () => locked ? { status: 'closed' } : null },
        ddc_scores: {
            findOne: async q => rows.find(r => r.judge === q.judge),
            find: q => ({ toArray: async () => q.round === 'prelim' ? rows.filter(r => r.status === q.status) : [] }),
            updateOne: async (q, update, options) => {
                assert.equal(options.session, session)
                let row = rows.find(r => r.judge === q.judge)
                if (!row) { row = { ...q, history: [] }; rows.push(row) }
                Object.assign(row, update.$set)
                if (update.$inc) row.version += update.$inc.version
                row.history.push(update.$push.history)
            },
        },
    }
    const service = judging({ collection: name => collections[name] || {} })
    const staff = { staff: true, user: 'staff', event: { _id: 'event' } }
    const judge = { event: staff.event, user: 'a', judge: { group: 'A' } }
    const data = { projectId, round: 'prelim', scores: [0,0,0,0,0], submit: true, version: 0 }
    const reopen = { projectId, round: 'prelim', user: 'a' }
    await assert.rejects(service.run(staff, 'judge.score', data, session), { status: 403 })
    await service.run(judge, 'judge.score', data, session)
    assert.equal((await service.results('event', session)).prelim[0].total, 80)
    await assert.rejects(service.run(staff, 'judge.reopen', reopen, session), { status: 400 })
    await service.run(staff, 'judge.reopen', { ...reopen, reason: '核实' }, session)
    assert.equal(rows.at(-1).reopenReason, '核实')
    await assert.rejects(service.run(staff, 'judge.replace', { ...reopen, replacement: 'reserve', reason: 'test' }, session), { status: 409 })
    await assert.rejects(service.run({ ...judge, user: 'outsider' }, 'judge.score', { ...data, user: 'a', version: 2 }, session), { status: 403 })
    assert.equal(rows.at(-1).history.at(-1).reason, '核实')
    assert.equal((await service.results('event', session)).prelim[0].total, null)
    await service.run(judge, 'judge.score', { ...data, version: 2 }, session)
    assert.equal((await service.results('event', session)).prelim[0].total, 80)
    assert.equal(rows.at(-1).reopenReason, null)
    locked = true
    await assert.rejects(service.run(judge, 'judge.score', data, session), { status: 409 })
})
