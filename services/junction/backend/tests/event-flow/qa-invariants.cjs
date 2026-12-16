// Regression coverage: voluntary team changes must keep hardware obligations attached,
// and editing a submitted project must preserve its established publication requirements.
const assert = require('assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const create = require('../../modules/event-flow/service')
const { fail } = require('../../modules/ddc/http')
;(async () => {
    const uri = process.env.QA_INVARIANTS_TEST_MONGODB_URI
    if (!uri || !uri.includes('127.0.0.1:27181/ddc_flow_test_')) throw Error('Refuse non-dev/test database')
    const client = await MongoClient.connect(uri, {   })
    const db = client.db(), failures = []
    let passed = 0, seq = 0, fixtureSeq = 0
    const check = async (name, fn) => {
        try { await fn(); passed++; console.log('PASS ' + name) }
        catch (e) { failures.push(name); console.error('FAIL ' + name + ': ' + e.message) }
    }
    try {
        await db.dropDatabase()
        // GitHub is stubbed: repositories whose name starts with private- count as not public.
        const verifyGithub = async source => { if (/\/private-/.test(source || '')) fail(400, 'GitHub 仓库不存在或不是公开仓库', 'GITHUB_REPOSITORY_NOT_PUBLIC') }
        const service = create(db, client, { verifyGithub }); await service.init()
        const event = new ObjectId(), eid = String(event)
        await db.collection('events').insertOne({ _id: event, owner: 'owner', published: true, submissionsStartTime: new Date(0), submissionsEndTime: new Date(Date.now() + 86400000) })
        const act = (user, cmd, data) => service.mutate(eid, user, cmd, data, 'qa-invariants-' + (++seq))
        async function team(withMember = false) {
            const cap = 'cap-' + (++fixtureSeq), member = 'member-' + fixtureSeq
            await db.collection('registrations').insertMany([cap, ...(withMember ? [member] : [])].map(user => ({ event, user, status: 'confirmed' })))
            const result = await act(cap, 'team.create', { name: cap })
            if (withMember) { await act(member, 'team.apply', { teamId: result.id, message: 'join' }); await act(cap, 'team.accept', { teamId: result.id, user: member }) }
            return { id: result.id, cap, member }
        }
        for (const kind of ['loaned', 'reserved', 'request']) {
            for (const solo of [false, true]) await check(kind + ' blocks ' + (solo ? 'solo captain deletion' : 'member leaving'), async () => {
                const t = await team(!solo), user = solo ? t.cap : t.member
                const collection = kind === 'request' ? 'material_requests' : 'material_assets'
                const obligation = kind === 'request' ? { event, user, active: true, quotaTeamId: t.id } : { event, holder: user, state: kind, quotaTeamId: t.id }
                const inserted = await db.collection(collection).insertOne(obligation)
                await assert.rejects(act(user, 'team.leave', { teamId: t.id }), e => e.status === 409 && e.apiCode === 'ACTIVE_OBLIGATIONS')
                const unchanged = await db.collection('teams').findOne({ _id: new ObjectId(t.id) })
                assert.ok(unchanged && (solo || unchanged.members.includes(user)))
                await db.collection(collection).deleteOne({ _id: inserted.insertedId })
                await act(user, 'team.leave', { teamId: t.id })
                const after = await db.collection('teams').findOne({ _id: new ObjectId(t.id) })
                assert.ok(solo ? after === null : !after.members.includes(user))
            })
        }
        // A quota tied to a solo team also blocks deleting it, even when another user is holder.
        await check('solo deletion checks team quota obligations', async () => {
            const t = await team()
            await db.collection('material_requests').insertOne({ event, user: 'other-user', active: true, quotaTeamId: t.id })
            await assert.rejects(act(t.cap, 'team.leave', { teamId: t.id }), e => e.apiCode === 'ACTIVE_OBLIGATIONS')
        })
        const data = { name: 'Published', punchline: 'Intro', summary: 'Summary', description: 'Description', track: '具身智能', technologies: ['开发工具'], platforms: ['Robotics'], source: 'https://github.com/ddc-labs/qa', sourcePublic: true, caseConsent: true, priorWork: 'a', onsiteWork: 'b', rdkPlan: 'c', aiNativePlan: 'd' }
        async function published(legacy = false) {
            const t = await team(), project = new ObjectId(), cover = new ObjectId()
            const files = [{ _id: cover, event, project, active: true, name: 'cover.png' }, { _id: new ObjectId(), event, project, active: true, name: 'evidence.txt' }]
            await db.collection('ddc_project_files').insertMany(files)
            await db.collection('projects').insertOne({ _id: project, event, team: new ObjectId(t.id), ...data, ddcEvidence: { priorWork: 'a', onsiteWork: 'b', rdkPlan: 'c', aiNativePlan: 'd' }, ddcCaseConsent: !legacy, coverFileId: legacy ? '' : String(cover), ...(legacy ? { source: '', sourcePublic: false } : {}), ddcPublicationStatus: 'published', ddcRevision: 1 })
            return { t, project, cover, files, save: extra => act(t.cap, 'project.save', { ...data, coverFileId: String(cover), revision: 1, ...extra }) }
        }
        for (const [name, extra] of [['blank Github', { source: '' }], ['non-Github source', { source: 'https://example.com/source' }], ['private source', { source: 'https://github.com/ddc-labs/private-qa' }], ['consent withdrawal', { caseConsent: false }], ['blank cover', { coverFileId: '' }]]) {
            await check('published edit rejects ' + name, async () => { const p = await published(); await assert.rejects(p.save(extra), e => e.status === 400) })
        }
        for (const kind of ['missing', 'inactive', 'text', 'other-project']) await check('published edit rejects ' + kind + ' cover', async () => {
            const p = await published(), cover = new ObjectId()
            if (kind !== 'missing') await db.collection('ddc_project_files').insertOne({ _id: cover, event, project: kind === 'other-project' ? new ObjectId() : p.project, active: kind !== 'inactive', name: kind === 'text' ? 'text.txt' : 'image.png' })
            await assert.rejects(p.save({ coverFileId: String(cover) }), e => e.status === 400)
        })
        await check('published text edit preserves an omitted cover', async () => {
            const p = await published()
            const saved = (await act(p.t.cap, 'project.save', { ...data, name: 'Updated', revision: 1 })).project
            assert.equal(saved.coverFileId, String(p.cover))
        })
        await check('published cover requires replacement before removal', async () => {
            const p = await published()
            await assert.rejects(act(p.t.cap, 'project.removeFile', { fileId: String(p.cover), revision: 1 }), e => e.status === 409)
            assert.equal((await db.collection('ddc_project_files').findOne({ _id: p.cover })).active, true)
            const replacement = new ObjectId()
            await db.collection('ddc_project_files').insertOne({ _id: replacement, event, project: p.project, active: true, name: 'replacement.jpg' })
            const saved = (await p.save({ coverFileId: String(replacement) })).project
            await act(p.t.cap, 'project.removeFile', { fileId: String(p.cover), revision: saved.ddcRevision })
            assert.equal((await db.collection('ddc_project_files').findOne({ _id: p.cover })).active, false)
        })
        await check('legacy published project can edit without v0.6 fields then adopt them', async () => {
            const p = await published(true)
            const first = (await p.save({ source: '', sourcePublic: false, caseConsent: false, coverFileId: '' })).project
            assert.equal(first.ddcPublicationStatus, 'published')
            const updated = (await act(p.t.cap, 'project.save', { ...data, coverFileId: String(p.cover), revision: first.ddcRevision })).project
            assert.equal(updated.coverFileId, String(p.cover)); assert.equal(updated.ddcCaseConsent, true)
            await assert.rejects(act(p.t.cap, 'project.save', { ...data, source: '', coverFileId: String(p.cover), revision: updated.ddcRevision }), e => e.status === 400)
        })
        console.log(JSON.stringify({ passed, failed: failures.length, failures }))
        if (failures.length) process.exitCode = 1
    } finally { await db.dropDatabase(); await client.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
