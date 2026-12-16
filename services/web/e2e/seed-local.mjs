// Resets a throwaway local database for the lifecycle e2e tests: one published event
// with open registration, owned by the fixture admin, and no applications.
// Refuses any database not named ddc_local_*, so it cannot touch the dev or production data.
import { MongoClient } from 'mongodb'

const uri = process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27181/ddc_local_web?replicaSet=ddcDev'
const slug = process.env.VITE_DDC_EVENT_SLUG || 'hackathon-demo'
const name = new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.slice(1)
if (!/^ddc_local_/.test(name) || !/127\.0\.0\.1|localhost/.test(uri)) throw new Error(`Refusing to seed ${name}: only local ddc_local_* databases`)

const client = await MongoClient.connect(uri)
try {
  const db = client.db(name), now = Date.now(), day = 86400000
  const event = await db.collection('events').findOneAndUpdate(
    { slug },
    { $set: { slug, name: 'example', owner: 'demo|admin', organisers: [], published: true, galleryOpen: false, registrationStartTime: new Date(now - day), registrationEndTime: new Date(now + 30 * day), submissionsStartTime: new Date(now - day), submissionsEndTime: new Date(now + 30 * day), ddcSettingsVersion: 0 } },
    { upsert: true, returnDocument: 'after' },
  )
  const id = event._id
  await Promise.all([
    db.collection('registrations').deleteMany({ event: id }),
    db.collection('ddc_notifications').deleteMany({ event: id }),
    db.collection('ddc_api_operations').deleteMany({ event: id }),
    db.collection('ddc_rate_limits').deleteMany({}),
    db.collection('ddc_revoked_tokens').deleteMany({}),
    db.collection('teams').deleteMany({ event: id }),
    db.collection('projects').deleteMany({ event: id }),
    db.collection('ddc_project_files').deleteMany({ event: id }),
    db.collection('ddc_flow_operations').deleteMany({ event: id }),
    db.collection('ddc_judging_rounds').deleteMany({ event: id }),
    ...['ddc_judges', 'ddc_judging_assignments', 'ddc_scores', 'ddc_judge_invitations'].map(c => db.collection(c).deleteMany({ event: id })),
    db.collection('events').updateOne({ _id: id }, { $unset: { ddcResults: '' } }),
    ...['material_models', 'material_assets', 'material_requests', 'material_loans', 'material_operations', 'material_badges', 'material_identity_checks'].map(c => db.collection(c).deleteMany({ event: id })),
    db.collection('userprofiles').updateMany({}, { $set: { registrations: [] } }),
  ])
  // Confirmed participants for the team and project tests (fixture subjects of flowLead etc.).
  // No ddcApplication, so they stay out of the review and check-in lists the lifecycle tests count.
  const confirmed = { flowLead: ['demo|flow-lead', '选手丙'], flowMember: ['demo|flow-member', '示例选手5'], flowCheckLead: ['demo|flow-check-lead', '流程验收队长'], flowCheckMember: ['demo|flow-check-member', '流程验收队员'], statusConfirmed: ['demo|status-confirmed', '已确认体验账号'] }
  for (const [account, [user, name]] of Object.entries(confirmed)) {
    await db.collection('userprofiles').updateOne({ userId: user }, { $set: { firstName: name.slice(1), lastName: name[0], email: account + '@example.invalid', registrations: [] } }, { upsert: true })
    await db.collection('registrations').insertOne({ event: id, user, status: 'confirmed', answers: { lastName: name[0], firstName: name.slice(1) }, ddcHistory: [], ddcReview: {}, ddcVersion: 3, createdAt: new Date(), updatedAt: new Date() })
  }
  // Judge accounts need a profile before judge.assignRole accepts them.
  for (let i = 1; i <= 8; i++) {
    const name = (i <= 4 ? 'A' : 'B') + ' 组评委 ' + (i <= 4 ? i : i - 4)
    await db.collection('userprofiles').updateOne({ userId: 'demo|judge-' + i }, { $set: { firstName: name, lastName: '', email: 'judge' + i + '@example.invalid', registrations: [] } }, { upsert: true })
  }
  console.log(`Seeded ${name}: event ${slug} (${id}), registration open`)
} finally {
  await client.close()
}
