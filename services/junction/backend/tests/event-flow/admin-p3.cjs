const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/event-flow/service')

// 批量分配 (many prelim assignments in one transaction), team rows with their project summary,
// and unteamed participants linked to their application.
;(async () => {
    const uri = process.env.FLOW_ADMIN_P3_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_flow_test_')) throw Error('Refuse non-test database')
    const client = await MongoClient.connect(uri, {   })
    const db = client.db()
    try {
        await db.dropDatabase()
        const service = create(db, client); await service.init()
        const event = new ObjectId(), eid = String(event)
        await db.collection('events').insertOne({ _id: event, name: 'p3', slug: 'flow-admin-p3', owner: 'owner', organisers: ['org'] })
        await db.collection('userprofiles').insertMany(['owner', 'org'].map(userId => ({ userId, firstName: userId })))
        await db.collection('ddc_judges').insertMany(['A', 'B', 'C'].flatMap(group => [1, 2, 3, 4].map(n => ({ event, user: `judge-${group}${n}`, group }))))
        const projects = []
        for (let i = 0; i < 4; i++) {
            const team = new ObjectId(), project = new ObjectId()
            projects.push(String(project))
            await db.collection('teams').insertOne({ _id: team, event, name: `队伍${i}`, owner: `captain-${i}`, members: [], createdAt: new Date(Date.now() + i) })
            await db.collection('projects').insertOne({ _id: project, event, team, name: `作品${i}`, ddcPublicationStatus: i < 3 ? 'published' : 'draft', punchline: '一句话', description: '介绍', technologies: ['开发工具'], ddcEvidence: { priorWork: 'a', onsiteWork: 'b', rdkPlan: 'c', aiNativePlan: 'd' }, ddcRevision: 1 })
            await db.collection('ddc_project_files').insertOne({ event, project, active: true, name: 'demo.zip', size: 1, sha256: 'x' })
        }
        let seq = 0
        const act = (cmd, data, user = 'org') => service.mutate(eid, user, cmd, data, `flow-admin-p3-${++seq}`)
        const status = code => e => e.status === code
        const prelim = () => db.collection('ddc_judging_assignments').find({ event, round: 'prelim' }).toArray()

        await assert.rejects(act('judge.assignProjects', { round: 'prelim', items: [] }), status(400))
        await assert.rejects(act('judge.assignProjects', { round: 'prelim', items: [{ projectId: projects[0], groups: ['A', 'B'] }, { projectId: projects[0], groups: ['A', 'C'] }] }), status(400), 'no project twice')
        await assert.rejects(act('judge.assignProjects', { round: 'prelim', items: [{ projectId: projects[0], groups: ['A', 'B'] }, { projectId: projects[3], groups: ['A', 'C'] }] }), status(404), 'a draft cannot be assigned')
        assert.equal((await prelim()).length, 0, 'a refused batch assigns nothing')
        await assert.rejects(act('judge.assignProjects', { round: 'prelim', items: [{ projectId: projects[0], groups: ['A', 'B'] }] }, 'captain-0'), status(403))
        assert.deepEqual(await act('judge.assignProjects', { round: 'prelim', items: [{ projectId: projects[0], groups: ['A', 'B'] }, { projectId: projects[1], groups: ['A', 'C'] }, { projectId: projects[2], groups: ['B', 'C'] }] }), { count: 3, round: 'prelim' })
        const cards = await prelim()
        assert.equal(cards.length, 3)
        for (const a of cards) for (const g of a.groups) assert.equal(a.reviewers.filter(r => r.group === g).length, 4)
        // Each A judge sits on both A projects; the load each project saw included the ones before it.
        const load = u => cards.reduce((n, a) => n + a.reviewers.filter(r => r.user === u).length, 0)
        assert.equal(load('judge-A1'), 2); assert.equal(load('judge-C4'), 2)
        await assert.rejects(act('judge.assignProjects', { round: 'prelim', items: [{ projectId: projects[0], groups: ['A', 'B'] }] }), status(409), 'already assigned')

        // Team rows with their project, in one read.
        const teams = (await service.list(eid, 'org', 'teams', { withProject: 'true', limit: 20 })).items
        assert.equal(teams.find(t => t.name === '队伍0').project.name, '作品0')
        assert.equal(teams.find(t => t.name === '队伍3').project.ddcPublicationStatus, 'draft')
        await assert.rejects(service.list(eid, 'org', 'teams', { withProject: 'yes' }), status(400))

        // Unteamed participants carry their application id for the 报名审核 page.
        const reg = new ObjectId()
        await db.collection('registrations').insertOne({ _id: reg, event, user: 'loner', status: 'confirmed', ddcApplication: { name: '单人', phone: '1' }, createdAt: new Date() })
        const unteamed = (await service.list(eid, 'org', 'unteamed', { limit: 20 })).items
        assert.equal(unteamed.find(r => r.user === 'loner').application, String(reg))
        console.log('PASS flow admin P3: batch prelim assignment (all or none, balanced picks), teams with project summaries, unteamed linked to applications')
    } finally {
        await db.dropDatabase()
        await client.close()
    }
})().catch(e => { console.error(e); process.exit(1) })
