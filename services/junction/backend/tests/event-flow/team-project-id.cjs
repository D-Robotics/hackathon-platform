const assert = require('node:assert/strict')
const { MongoClient, ObjectId } = require('mongoose').mongo
const createService = require('../../modules/event-flow/service')
const { PDF, PNG } = require('../fixtures/files.cjs')

async function main() {
  const uri = process.env.FLOW_TEST_MONGODB_URI
  assert.match(uri || '', /^mongodb:\/\/127\.0\.0\.1:27181\/ddc_flow_test_team_project_id_[0-9]+\?replicaSet=ddcDev$/)
  const client = await MongoClient.connect(uri)
  const db = client.db(), event = new ObjectId(), eid = String(event)
  const teams = db.collection('teams'), projects = db.collection('projects')
  const reservations = db.collection('ddc_project_id_reservations')
  const flow = createService(db, client, { verifyGithub: async () => {} })
  let seq = 0
  const act = (user, command, data) => flow.mutate(eid, user, command, data, 'project-id-test-' + ++seq)
  const lookup = (collection, id) => collection.findOne({ _id: new ObjectId(id) })
  try {
    await db.dropDatabase()
    await flow.init()
    await db.collection('events').insertOne({ _id: event, owner: 'admin', published: true, submissionsStartTime: new Date(0), submissionsEndTime: new Date(Date.now() + 86400000) })
    const players = ['captain', 'solo', 'legacy', 'switcher']
    await db.collection('registrations').insertMany(players.map(user => ({ event, user, status: 'confirmed' })))
    const fixed = await act('captain', 'team.create', { name: 'Alpha' })
    assert.match(fixed.projectId, /^[0-9a-f]{24}$/)
    const team = await lookup(teams, fixed.id), reservation = await lookup(reservations, fixed.projectId)
    assert.ok(team.ddcProjectId.equals(reservation._id))
    assert.ok(reservation.teamId.equals(team._id) && reservation.event.equals(event))
    assert.equal(reservation.teamName, 'Alpha')
    assert.equal(reservation.status, 'active')
    assert.equal(await projects.countDocuments(), 0)
    assert.equal((await flow.state(eid, 'captain')).myTeam.projectId, fixed.projectId)
    const draft = { name: 'Robot', punchline: 'Real demo', summary: '巡检摘要', description: 'Built on 开发工具', track: '具身智能', technologies: ['开发工具'], source: 'https://github.com/ddc-labs/inspection-robot', sourcePublic: true, platforms: ['Robotics'], caseConsent: true, video: 'https://media.example.org/a/demo', priorWork: '之前基础', onsiteWork: '现场完成', rdkPlan: 'Robotics', aiNativePlan: 'AI 编程证据', revision: 0 }
    const saved = (await act('captain', 'project.save', draft)).project
    assert.equal(saved._id, fixed.projectId)
    await act('captain', 'team.edit', { teamId: fixed.id, name: 'Beta' })
    assert.equal((await lookup(reservations, fixed.projectId)).teamName, 'Beta')
    const upload = (name, bytes, revision) => flow.upload(eid, 'captain', { projectId: fixed.projectId, revision }, { name, bytes }, 'project-id-upload-' + ++seq)
    await upload('report.pdf', PDF, saved.ddcRevision)
    const cover = await upload('cover.png', PNG, saved.ddcRevision + 1)
    const renamed = (await act('captain', 'project.save', { ...draft, name: 'Robot II', coverFileId: cover.id, revision: saved.ddcRevision + 2 })).project
    assert.equal(renamed._id, fixed.projectId)
    assert.equal((await act('captain', 'project.submit', { revision: renamed.ddcRevision })).project._id, fixed.projectId)
    assert.equal(String((await lookup(teams, fixed.id)).ddcProjectId), fixed.projectId)

    const retained = []
    async function checkRetired(team, reason) {
      assert.equal(await lookup(teams, team.id), null)
      const row = await lookup(reservations, team.projectId)
      assert.equal(row.status, 'disbanded')
      assert.equal(row.reason, reason)
      assert.ok(row.disbandedAt instanceof Date)
      assert.equal(String(row.teamId), team.id)
      retained.push(row)
    }
    const solo = await act('solo', 'team.create', { name: 'Solo' })
    await act('solo', 'team.leave', { teamId: solo.id })
    await checkRetired(solo, 'team.leave')
    const old = { _id: new ObjectId(), owner: 'legacy', name: 'Legacy', event, members: [] }
    await teams.insertOne(old)
    const legacyDraft = (await act('legacy', 'project.save', draft)).project
    assert.equal(String((await lookup(teams, old._id)).ddcProjectId), legacyDraft._id)
    assert.equal((await lookup(reservations, legacyDraft._id)).status, 'active')
    await act('admin', 'team.disband', { teamId: String(old._id) })
    await checkRetired({ id: String(old._id), projectId: legacyDraft._id }, 'team.disband')
    const source = await act('switcher', 'team.create', { name: 'Source' })
    const target = await act('solo', 'team.create', { name: 'Target' })
    await act('switcher', 'team.apply', { teamId: target.id, message: 'Join', confirmSwitch: true, switchFromTeamId: source.id })
    await act('solo', 'team.accept', { teamId: target.id, user: 'switcher' })
    await checkRetired(source, 'team.exchange')
    const fresh = await act('legacy', 'team.create', { name: 'Legacy' })
    for (const row of retained) assert.notEqual(String(row._id), fresh.projectId)

    const empty = { _id: new ObjectId(), event, name: 'Empty' }
    const historical = { _id: new ObjectId(), event, name: 'Historical' }
    await teams.insertMany([empty, historical])
    const earliest = new ObjectId()
    await projects.insertMany([
      { event, team: historical._id, createdAt: new Date(2000) },
      { _id: earliest, event, team: historical._id, createdAt: new Date(1000) },
    ])
    await flow.init()
    assert.ok((await lookup(teams, historical._id)).ddcProjectId.equals(earliest))
    const assigned = (await lookup(teams, empty._id)).ddcProjectId
    assert.ok(assigned instanceof ObjectId)
    assert.equal(await projects.countDocuments({ team: empty._id }), 0)
    for (const id of [earliest, assigned]) assert.equal((await lookup(reservations, id)).status, 'active')
    const snapshot = () => reservations.find().sort({ _id: 1 }).toArray()
    const before = await snapshot()
    await flow.init()
    assert.deepEqual(await snapshot(), before)
    assert.ok((await lookup(teams, empty._id)).ddcProjectId.equals(assigned))
    for (const row of retained) assert.deepEqual(await lookup(reservations, row._id), row)
    console.log('PASS team-project-id: fixed identity, submission, all retirements, legacy save and idempotent backfill')
  } finally {
    await client.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
