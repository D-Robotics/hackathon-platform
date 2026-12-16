const { ObjectId } = require('mongoose').mongo
const { fail, page } = require('./http')
const MINOR_AGES = ['18 岁以下', '未满 14 岁', '14—17 岁']
const validPhone = v => typeof v === 'string' && /^\+?[0-9 ()-]{6,25}$/.test(v.trim())
const normalizePhone = v => {
  if (!validPhone(v)) fail(400, '请填写有效的监护人联系电话')
  return v.trim()
}
module.exports = function guardianService(db, context) {
  const records = db.collection('ddc_guardian_confirmations')
  const view = r => r ? { id: String(r._id), ageGroup: r.ageGroup, status: r.status, version: r.version, phone: r.phone, updatedAt: r.updatedAt } : null
  const requireAdmin = c => { if (!c.staff) fail(403, '仅活动管理员可以操作') }
  async function own(slug, user) {
    const c = await context(slug, user)
    return view(await records.findOne({ event: c.event._id, user }))
  }
  // Compatibility for the old contact-first form; it no longer blocks submission.
  async function start(slug, user, input) {
    const c = await context(slug, user)
    if (c.staff || c.worker || c.judge) fail(403, '请切换到选手账号')
    if (!MINOR_AGES.includes(input.ageGroup)) fail(400, '年龄段无效')
    await recordSubmission(c.event._id, user, { ageGroup: input.ageGroup, guardianPhone: input.phone })
    return own(slug, user)
  }
  async function recordSubmission(event, user, application, session) {
    if (!MINOR_AGES.includes(application.ageGroup)) return
    const phone = normalizePhone(application.guardianPhone), q = { event, user }, opts = { session }
    const previous = await records.findOne(q, opts)
    // Equivalent age labels do not invalidate a recorded consent; a changed contact does.
    if (previous && MINOR_AGES.includes(previous.ageGroup) && previous.phone === phone) return
    const now = new Date()
    await records.updateOne(q, {
      $set: { ageGroup: application.ageGroup, phone, status: 'pending', updatedAt: now },
      $setOnInsert: { event, user, createdAt: now }, $inc: { version: 1 },
      $unset: { confirmedAt: '', confirmedBy: '', consentVersion: '', checks: '' },
      ...(previous ? { $push: { history: { status: previous.status, phone: previous.phone, ageGroup: previous.ageGroup, confirmedAt: previous.confirmedAt, confirmedBy: previous.confirmedBy, consentVersion: previous.consentVersion, checks: previous.checks, at: now, action: 'contactUpdated' } } } : {}),
    }, { ...opts, upsert: true })
  }
  async function backfill() {
    let inserted = 0
    const cursor = db.collection('registrations').find({ status: { $ne: 'incomplete' }, 'ddcApplication.ageGroup': { $in: MINOR_AGES } }, { projection: { event: 1, user: 1, ddcApplication: 1 } })
    for await (const r of cursor) {
      const a = r.ddcApplication
      if (!validPhone(a.guardianPhone)) continue
      const now = new Date()
      // Existing consent outcomes, versions and contacts are deliberately untouched.
      const result = await records.updateOne({ event: r.event, user: r.user }, { $setOnInsert: { event: r.event, user: r.user, ageGroup: a.ageGroup, phone: a.guardianPhone.trim(), status: 'pending', version: 1, createdAt: now, updatedAt: now } }, { upsert: true })
      inserted += result.upsertedCount || 0
    }
    return { inserted }
  }
  function admissionView(registration, record) {
    const a = registration.ddcApplication || {}, age = a.ageGroup || record?.ageGroup
    if (['18—30 岁', '30 岁以上'].includes(age)) return { blocked: false, required: false, status: 'notRequired' }
    if (!MINOR_AGES.includes(age)) return { blocked: true, required: false, status: 'ageMissing', code: 'AGE_GROUP_REQUIRED', reason: '年龄段未填写，请先补充报名资料。' }
    const phone = a.guardianPhone || record?.phone
    if (!validPhone(phone)) return { blocked: true, required: true, status: 'contactMissing', code: 'GUARDIAN_CONFIRMATION_REQUIRED', reason: '监护人联系电话未填写。' }
    const confirmed = record?.status === 'confirmed' && MINOR_AGES.includes(record.ageGroup) && record.phone === phone.trim()
    if (confirmed) return { blocked: false, required: true, status: 'confirmed' }
    return { blocked: true, required: true, status: record?.status === 'declined' ? 'declined' : 'pending', code: 'GUARDIAN_CONFIRMATION_REQUIRED', reason: record?.status === 'declined' ? '监护人未同意参赛。' : '监护人尚未确认。' }
  }
  async function admissionStates(event, registrations, session) {
    const users = registrations.filter(r => !['18—30 岁', '30 岁以上'].includes(r.ddcApplication?.ageGroup)).map(r => r.user)
    const rows = users.length ? await records.find({ event, user: { $in: users } }, { session, projection: { user: 1, ageGroup: 1, phone: 1, status: 1 } }).toArray() : []
    const byUser = new Map(rows.map(r => [r.user, r]))
    return registrations.map(r => admissionView(r, byUser.get(r.user)))
  }
  async function admissionState(event, registration, session) { return (await admissionStates(event, [registration], session))[0] }
  async function assertAdmission(event, registration, session, action = '录取') {
    const state = await admissionState(event, registration, session)
    if (state.blocked) fail(409, `${registration.ddcApplication?.name || '该选手'}：${state.reason}完成核对后才能${action}。`, state.code)
    return state
  }
  async function list(slug, user, query = {}) {
    const c = await context(slug, user); requireAdmin(c)
    const p = page(query), match = { event: c.event._id }
    if (query.status) { if (!['pending', 'confirmed', 'declined'].includes(query.status)) fail(400, '监护人确认状态无效'); match.status = query.status }
    if (query.q && (typeof query.q !== 'string' || query.q.length > 100)) fail(400, '搜索内容无效')
    const pipeline = [
      { $match: match },
      { $lookup: { from: 'registrations', let: { event: '$event', user: '$user' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$event', '$$event'] }, { $eq: ['$user', '$$user'] }] } } }, { $project: { ddcApplication: 1, status: 1, ddcReview: 1 } }], as: 'applications' } },
      { $lookup: { from: 'userprofiles', localField: 'user', foreignField: 'userId', as: 'profiles' } },
      { $set: { application: { $first: '$applications' }, profile: { $first: '$profiles' } } },
      { $set: { name: { $ifNull: ['$application.ddcApplication.name', { $trim: { input: { $concat: [{ $ifNull: ['$profile.lastName', ''] }, ' ', { $ifNull: ['$profile.firstName', ''] }] } } }] } } },
    ]
    if (query.q) { const q = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); pipeline.push({ $match: { $or: ['name', 'phone', 'user'].map(key => ({ [key]: { $regex: q, $options: 'i' } })) } }) }
    pipeline.push({ $facet: { items: [{ $sort: { updatedAt: -1, _id: -1 } }, { $skip: p.skip }, { $limit: p.limit }], total: [{ $count: 'count' }] } })
    const [result] = await records.aggregate(pipeline).toArray()
    return { items: (result?.items || []).map(r => ({ ...view(r), user: r.user, name: r.name || r.user, registrationId: r.application ? String(r.application._id) : null, applicationStatus: r.application?.status || null, applicationStage: r.application?.ddcReview?.stage || null })), total: result?.total?.[0]?.count || 0, page: p.page, limit: p.limit }
  }
  async function decide(slug, user, id, body) {
    const c = await context(slug, user); requireAdmin(c)
    if (!ObjectId.isValid(id) || !Number.isInteger(body.version) || !['confirmed', 'declined'].includes(body.status)) fail(400, '确认信息无效')
    if (body.status === 'confirmed' && (body.guardianIdentityConfirmed !== true || body.participationConfirmed !== true || body.informationConfirmed !== true)) fail(400, '请确认监护人身份、参赛和信息使用同意')
    const now = new Date(), checks = { guardianIdentityConfirmed: body.guardianIdentityConfirmed === true, participationConfirmed: body.participationConfirmed === true, informationConfirmed: body.informationConfirmed === true }
    const result = await records.findOneAndUpdate({ _id: new ObjectId(id), event: c.event._id, version: body.version, status: 'pending' }, {
      $set: { status: body.status, updatedAt: now, confirmedAt: now, confirmedBy: user, consentVersion: require('../../../shared/registration-terms.json').version, checks },
      $inc: { version: 1 }, $push: { history: { action: 'decision', status: body.status, by: user, at: now, checks } },
    }, { returnDocument: 'after', includeResultMetadata: true })
    if (!result.value) fail(409, '记录已更新，请刷新后重试', 'VERSION_CONFLICT')
    return view(result.value)
  }
  async function init() { await records.createIndex({ event: 1, user: 1 }, { unique: true }); await backfill() }
  return { own, start, list, decide, recordSubmission, backfill, admissionState, admissionStates, assertAdmission, normalizePhone, init }
}
