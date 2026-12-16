// Hardware split, check-in masking, reverse exclusions, the members page, staff invitations and
// the migration of grants saved with the old single 'material' role.
const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.STAFF_TEST_MONGODB_URI
    if (!uri || !uri.includes('/ddc_api_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri, {   })
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const s = require('../../modules/ddc/service')(db, client); await s.init()
        const m = require('../../modules/material/service')(db, client); await m.init()
        const access = require('../../modules/participant-access')
        const e = new ObjectId(), eventId = String(e), slug = 'staff-demo'
        await db.collection('events').insertOne({ _id: e, slug, owner: 'owner', organisers: ['org'], published: true })
        const people = ['owner', 'org', 'chk', 'hw', 'hm', 'judge', 'player', 'applicant', 'invitee', 'other', 'old']
        await db.collection('userprofiles').insertMany(people.map(userId => ({ userId, firstName: userId, lastName: '测', email: userId + '@test.invalid', emailVerified: userId === 'invitee', registrations: [] })))
        const form = { name: '参赛选手', phone: '13800138000', email: 'player@test.invalid', org: '某大学' }
        const reg = { _id: new ObjectId(), event: e, user: 'player', status: 'confirmed', ddcApplication: form, ddcVersion: 3, ddcHistory: [], createdAt: new Date() }
        await db.collection('registrations').insertMany([reg, { _id: new ObjectId(), event: e, user: 'applicant', status: 'pending', ddcApplication: { ...form, name: '待审核' }, ddcVersion: 1, createdAt: new Date() }])
        await db.collection('teams').insertOne({ _id: new ObjectId(), event: e, owner: 'player', members: [], candidates: [], name: '测试队' })
        await db.collection('ddc_judges').insertOne({ event: e, user: 'judge', group: 'A' })
        let n = 0
        const run = (u, cmd, body) => s.run(slug, u, cmd, body, 'staff-roles-' + (++n))
        const act = (u, cmd, data) => m.mutate(eventId, u, cmd, data, 'staff-roles-material-' + (++n))
        const denied = e => e.status === 403, conflict = e => e.status === 409

        // Roles: the manager role absorbs the operator role; 'material' is no longer accepted.
        assert.deepEqual((await run('org', 'staff', { user: 'chk', roles: ['checkin'], version: 0 })).roles, ['checkin'])
        assert.deepEqual((await run('org', 'staff', { user: 'hw', roles: ['hardwareOperator'], version: 0 })).roles, ['hardwareOperator'])
        assert.deepEqual((await run('org', 'staff', { user: 'hm', roles: ['hardwareOperator', 'hardwareManager'], version: 0 })).roles, ['hardwareManager'])
        await assert.rejects(run('org', 'staff', { user: 'other', roles: ['material'], version: 0 }), e => e.status === 400)
        assert.deepEqual((await access.access(db, eventId, 'hw')).permissions, { review: false, checkin: false, material: true, materialManage: false })
        assert.deepEqual((await access.access(db, eventId, 'hm')).permissions, { review: false, checkin: false, material: true, materialManage: true })

        // Reverse exclusions: staff never become organisers; active applicants never become staff.
        await assert.rejects(run('org', 'staff', { user: 'applicant', roles: ['checkin'], version: 0 }), conflict)
        await assert.rejects(run('owner', 'organisers', { organisers: ['org', 'hw'], version: 0 }), conflict)
        await run('owner', 'organisers', { organisers: ['org'], version: 0 })

        // Check-in staff get the phone masked; organisers see it in full.
        assert.deepEqual((await s.checkInList(slug, 'chk', {})).applications[0].details, { name: '参赛选手', org: '某大学', phone: '138****8000' })
        assert.equal((await s.checkInList(slug, 'org', {})).applications[0].details.phone, '13800138000')
        const badge = await require('../../modules/material/badges').badgeFor(db.collection('material_badges'), e, 'player')
        assert.equal((await s.byCode(slug, 'chk', badge.code)).details.phone, '138****8000')

        // Hardware: the manager runs stock and approvals, the operator lends and takes back.
        await assert.rejects(act('hw', 'createModel', { name: 'Robotics' }), denied)
        const model = await act('hm', 'createModel', { name: 'Robotics' })
        await act('hm', 'addAssets', { modelId: model.id, prefix: 'B1', quantity: 2 })
        const batch = await act('player', 'apply', { purpose: '比赛开发', items: [{ modelId: model.id, quantity: 1 }] })
        await assert.rejects(act('hw', 'approve', { batchId: batch.id }), denied)
        const approved = await act('hm', 'approve', { batchId: batch.id })
        for (const name of ['operations', 'planningResources']) { await assert.rejects(m.list(eventId, 'hw', name, {}), denied); await m.list(eventId, 'hm', name, {}) }
        assert.ok((await m.list(eventId, 'hw', 'requests', {})).items.length >= 1)
        const operator = await m.snapshot(eventId, 'hw')
        assert.equal(operator.role, 'operator'); assert.equal(operator.operations, undefined); assert.equal(operator.planningResources, undefined); assert.equal(operator.assets.length, 2)
        assert.equal((await m.snapshot(eventId, 'hm')).role, 'admin')
        let asset = (await m.list(eventId, 'hw', 'assets', {})).items.find(a => a.id === approved.assetIds[0])
        await assert.rejects(act('hw', 'release', { assetId: asset.id, version: asset.version, note: '不需要了' }), denied)
        const code = (await require('../../modules/material/badges').badgeFor(db.collection('material_badges'), e, 'player')).code
        await act('hw', 'checkout', { assetId: asset.id, version: asset.version, assetCode: asset.qr, participantCode: code, accessoriesChecked: true })
        asset = (await m.list(eventId, 'hw', 'assets', {})).items.find(a => a.id === asset.id)
        assert.equal((await act('hw', 'return', { assetId: asset.id, version: asset.version, condition: 'normal', accessoriesChecked: true })).status, 'available')

        const dir = await s.members(slug, 'org')
        assert.equal(dir.owner.user, 'owner'); assert.deepEqual(dir.organisers.map(r => r.user), ['org']); assert.deepEqual(dir.judges.map(r => [r.user, r.group, r.hasTasks]), [['judge', 'A', false]])
        assert.equal(dir.canManageOrganisers, false); assert.equal((await s.members(slug, 'owner')).canManageOrganisers, true)
        for (const user of ['chk', 'hm']) { await assert.rejects(s.members(slug, user), denied); await assert.rejects(s.staffInvitations(slug, user), denied) }

        // Invitations are single-use links and add to the roles the accepting account already holds.
        await assert.rejects(run('hm', 'inviteStaff', { email: 'x@test.invalid', roles: ['checkin'] }), denied)
        await assert.rejects(run('org', 'inviteStaff', { email: 'x@test.invalid', roles: [] }), e => e.status === 400)
        await run('org', 'staff', { user: 'invitee', roles: ['hardwareOperator'], version: 0 })
        const invite = await run('org', 'inviteStaff', { email: 'INVITEE@test.invalid', roles: ['checkin'] })
        assert.equal(invite.token.length, 64)
        assert.ok(!(await db.collection('ddc_api_operations').findOne({ command: 'inviteStaff' })).result.token)
        assert.deepEqual((await run('invitee', 'acceptStaffInvite', { token: invite.token })).roles, ['checkin', 'hardwareOperator'])
        const grant = await db.collection('ddc_staff').findOne({ event: e, user: 'invitee' })
        assert.equal(grant.version, 2); assert.equal(grant.history.at(-1).by, 'org')
        await assert.rejects(s.staffInvitationPreview(slug, 'other', invite.token), e => e.apiCode === 'INVITATION_INVALID')
        await assert.rejects(run('other', 'acceptStaffInvite', { token: invite.token }), e => e.apiCode === 'INVITATION_INVALID')
        await assert.rejects(run('invitee', 'acceptStaffInvite', { token: invite.token }), e => e.apiCode === 'INVITATION_INVALID')
        const toJudge = await run('org', 'inviteStaff', { email: 'judge@test.invalid', roles: ['checkin'] })
        await run('org', 'revokeStaffInvite', { id: toJudge.id })
        await assert.rejects(run('org', 'revokeStaffInvite', { id: toJudge.id }), conflict)
        assert.deepEqual((await s.staffInvitations(slug, 'org')).invitations.map(i => i.status), ['revoked', 'accepted'])
        // A lapsed link reads as expired and drops out of ?status=pending, like the overview count.
        const lapsed = await run('org', 'inviteStaff', { email: 'late@test.invalid', roles: ['checkin'] }), live = await run('org', 'inviteStaff', { email: 'live@test.invalid', roles: ['checkin'] })
        await db.collection('ddc_staff_invitations').updateOne({ _id: new ObjectId(lapsed.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
        assert.equal((await s.staffInvitations(slug, 'org')).invitations.find(i => String(i._id) === lapsed.id).status, 'expired')
        assert.deepEqual((await s.staffInvitations(slug, 'org', { status: 'pending' })).invitations.map(i => String(i._id)), [live.id])
        await assert.rejects(s.staffInvitations(slug, 'org', { status: 'accepted' }), e => e.status === 400)
        await assert.rejects(run('invitee', 'acceptStaffInvite', { token: lapsed.token }), e => e.apiCode === 'INVITATION_INVALID')
        await run('org', 'revokeStaffInvite', { id: live.id })

        // Grants from before the split read as managers, and the migration rewrites them once.
        await db.collection('ddc_staff').insertOne({ event: e, user: 'old', roles: ['checkin', 'material'], version: 4, history: [] })
        assert.deepEqual((await access.access(db, eventId, 'old')).permissions, { review: false, checkin: true, material: true, materialManage: true })
        const migrate = require('../../modules/ddc/migrate-staff-roles')
        assert.deepEqual(await migrate(db), { migrated: 1, remaining: 0 })
        const old = await db.collection('ddc_staff').findOne({ event: e, user: 'old' })
        assert.deepEqual(old.roles, ['checkin', 'hardwareManager']); assert.equal(old.version, 5)
        assert.deepEqual(await migrate(db), { migrated: 0, remaining: 0 })
        // Players: organisers list every application; only the owner deletes one, and only once
        // the participant holds nothing in the event.
        const listed = await s.players(slug, 'org', {})
        assert.deepEqual(listed.players.map(r => [r.user, r.status, r.team?.name || null]).sort(), [['applicant', 'pending', null], ['player', 'confirmed', '测试队']])
        assert.equal(listed.players[0].phone, undefined)
        assert.equal((await s.players(slug, 'org', { q: '待审' })).players.length, 1)
        // Search matches account ids and names, not email addresses.
        assert.equal((await s.players(slug, 'org', { q: 'player@test' })).players.length, 0)
        assert.equal((await s.players(slug, 'org', { q: 'player' })).players.length, 1)
        assert.deepEqual((await s.staffAccounts(slug, 'org', { q: '@test.invalid' })).items, [])
        assert.ok((await s.staffAccounts(slug, 'org', { q: 'invitee' })).items.some(r => r.user === 'invitee'))
        await assert.rejects(s.players(slug, 'chk', {}), denied)
        const applicantReg = await db.collection('registrations').findOne({ event: e, user: 'applicant' })
        await assert.rejects(run('org', 'deletePlayer', { id: String(applicantReg._id), version: 1 }), denied)
        await assert.rejects(run('owner', 'deletePlayer', { id: String(reg._id), version: 3 }), e => e.apiCode === 'ACTIVE_OBLIGATIONS')
        await assert.rejects(run('owner', 'deletePlayer', { id: String(applicantReg._id), version: 0 }), e => e.apiCode === 'VERSION_CONFLICT')
        await db.collection('userprofiles').updateOne({ userId: 'applicant' }, { $set: { registrations: [{ registration: applicantReg._id, event: e, status: 'pending' }] } })
        await run('owner', 'deletePlayer', { id: String(applicantReg._id), version: 1 })
        assert.equal(await db.collection('registrations').findOne({ _id: applicantReg._id }), null)
        assert.deepEqual((await db.collection('userprofiles').findOne({ userId: 'applicant' })).registrations, [])
        // Freed from the active application, the account may now be staff.
        await run('org', 'staff', { user: 'applicant', roles: ['checkin'], version: 0 })

        // Staff deletion: owner only. Judges: organisers too, never other staff.
        const chkGrant = await db.collection('ddc_staff').findOne({ event: e, user: 'chk' })
        await assert.rejects(run('org', 'removeStaff', { user: 'chk', version: chkGrant.version }), denied)
        const removalData = { user: 'chk', version: chkGrant.version, reason: 'PRIVATE_INTERNAL_REASON', publicMessage: '现场分工调整，请联系服务台。' }, removalKey = 'staff-removal-notification-retry'
        await s.run(slug, 'owner', 'removeStaff', removalData, removalKey)
        await s.run(slug, 'owner', 'removeStaff', removalData, removalKey)
        assert.equal(await db.collection('ddc_staff').findOne({ event: e, user: 'chk' }), null)
        const notices = await s.notifications(slug, 'chk')
        assert.equal(notices.notifications.filter(n => n.type === 'permissions.removed').length, 1)
        assert.ok(notices.notifications[0].body.includes(removalData.publicMessage)); assert.ok(!JSON.stringify(notices).includes('PRIVATE_INTERNAL_REASON'))
        assert.equal(notices.unread, 1)
        await run('chk', 'readNotification', { id: String(notices.notifications[0]._id) })
        assert.equal((await s.notifications(slug, 'chk')).unread, 0)
        const flow = require('../../modules/event-flow/service')(db, client); await flow.init()
        await assert.rejects(flow.mutate(eventId, 'applicant', 'judge.removeRole', { user: 'judge' }, 'staff-roles-judge-' + (++n)), denied)
        await flow.mutate(eventId, 'org', 'judge.removeRole', { user: 'judge' }, 'staff-roles-judge-' + (++n))
        assert.equal(await db.collection('ddc_judges').findOne({ event: e, user: 'judge' }), null)

        // Organiser invitations: owner only, accepted into the organiser list with the same exclusions.
        await assert.rejects(run('org', 'inviteOrganiser', { email: 'other@test.invalid' }), denied)
        const orgInvite = await run('owner', 'inviteOrganiser', { email: 'other@test.invalid' })
        assert.equal((await s.staffInvitations(slug, 'org')).invitations[0].kind, 'organiser')
        await assert.rejects(run('org', 'revokeStaffInvite', { id: orgInvite.id }), denied)
        const before = (await db.collection('events').findOne({ _id: e })).ddcSettingsVersion || 0
        assert.equal((await run('other', 'acceptStaffInvite', { token: orgInvite.token })).organiser, true)
        const after = await db.collection('events').findOne({ _id: e })
        assert.deepEqual(after.organisers, ['org', 'other']); assert.equal(after.ddcSettingsVersion, before + 1)
        assert.equal((await access.access(db, eventId, 'other')).admin, true)
        const toStaff = await run('owner', 'inviteOrganiser', { email: 'invitee@test.invalid' })
        await assert.rejects(run('invitee', 'acceptStaffInvite', { token: toStaff.token }), conflict)
        // New invitations use a human label, independent of email or registration.
        await db.collection('userprofiles').insertMany(['label-staff','label-judge','label-org'].map(userId => ({userId, firstName:userId, registrations:[]})))
        for (const recipientLabel of ['', '   ', '名'.repeat(101), 123]) {
            await assert.rejects(run('org','inviteStaff',{recipientLabel,roles:['checkin']}), e => e.status === 400)
        }
        const labelStaff = await run('org','inviteStaff',{recipientLabel:'  张同学 / 前台  ',roles:['checkin']})
        const sameLabel = await run('org','inviteStaff',{recipientLabel:'张同学 / 前台',roles:['checkin']})
        assert.equal(labelStaff.recipientLabel,'张同学 / 前台'); assert.equal(labelStaff.email,undefined)
        assert.equal((await db.collection('ddc_staff_invitations').findOne({_id:new ObjectId(labelStaff.id)})).status,'pending')
        assert.ok((await s.staffInvitations(slug,'org')).invitations.some(i => i.recipientLabel === '张同学 / 前台'))
        await run('label-staff','acceptStaffInvite',{token:labelStaff.token})
        await assert.rejects(run('label-staff','acceptStaffInvite',{token:labelStaff.token}), e => e.apiCode === 'INVITATION_INVALID')
        await run('org','revokeStaffInvite',{id:sameLabel.id})
        await assert.rejects(run('label-staff','acceptStaffInvite',{token:sameLabel.token}), e => e.apiCode === 'INVITATION_INVALID')
        const labelJudge=await run('org','invite',{recipientLabel:'李老师 / B 组',group:'B'})
        assert.ok((await s.invitations(slug,'org')).invitations.some(i=>i.recipientLabel==='李老师 / B 组'))
        await run('label-judge','acceptInvite',{token:labelJudge.token})
        assert.equal((await db.collection('ddc_judges').findOne({event:e,user:'label-judge'})).group,'B')
        const labelOrg=await run('owner','inviteOrganiser',{recipientLabel:'组织方联系人'})
        await run('label-org','acceptStaffInvite',{token:labelOrg.token})
        assert.equal((await access.access(db,eventId,'label-org')).admin,true)
        assert.equal(await db.collection('registrations').countDocuments({user:{$in:['label-staff','label-judge','label-org']}}),0)
        await db.collection('userprofiles').insertMany(['race-a', 'race-b'].map(userId => ({ userId, firstName: userId, registrations: [] })))
        const raceInvite = await run('org', 'inviteStaff', { recipientLabel: '一次性并发邀请', roles: ['checkin'] })
        assert.equal((await s.staffInvitationPreview(slug, 'race-a', raceInvite.token)).recipientLabel, '一次性并发邀请')
        const racing = await Promise.allSettled(['race-a', 'race-b'].map(user => run(user, 'acceptStaffInvite', { token: raceInvite.token })))
        assert.equal(racing.filter(r => r.status === 'fulfilled').length, 1)
        assert.equal(await db.collection('ddc_staff').countDocuments({ event: e, user: { $in: ['race-a', 'race-b'] } }), 1)
        await assert.rejects(s.staffInvitationPreview(slug, 'race-b', raceInvite.token), e => e.apiCode === 'INVITATION_INVALID')
        console.log('PASS recipient labels: staff, judge, organiser, validation, duplicate names, revoke, one-use acceptance without email or registration')
        console.log('PASS staff roles: hardware split, masked check-in, reverse exclusions, members page, invitations, legacy grant migration, players, owner-only deletion and organiser invitations')
    } finally { await mongoose.disconnect() }
})().catch(e => { console.error(e); process.exitCode = 1 })
