const { ObjectId } = require('mongoose').mongo
const { fail, page, meta } = require('./http')
const { text, json } = require('../event-flow/common')
const { displayName } = require('./display-name')
const TYPE = 'message.direct'

module.exports = (db, context) => {
 const messages = db.collection('ddc_notifications')
 async function history(slug, actor, query = {}) {
  const c = await context(slug, actor)
  if (!c.permissions.review) fail(403, '仅组织方和报名审核人员可查看发送记录')
  const user = text(query.user, 200), p = page(query), filter = { event: c.event._id, user, type: TYPE }
  const [rows, total] = await Promise.all([messages.find(filter).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit).toArray(), messages.countDocuments(filter)])
  return json({ messages: rows.map(r => ({ _id: r._id, body: r.body, senderName: r.senderName || '组织方', createdAt: r.createdAt, read: r.read === true, ...(r.readAt ? { readAt: r.readAt } : {}) })), pagination: meta(p, total) })
 }
 // Called inside service.run's authenticated administrator transaction.
 async function send(c, data, session) {
  if (!c.staff) fail(403, '仅活动管理员可以发送私信')
  const user = text(data.user, 200), body = text(data.body, 2000), event = c.event._id, opts = { session, projection: { _id: 1 } }
  const profile = await db.collection('userprofiles').findOne({ userId: user }, opts)
  let belongs = user === c.event.owner || (c.event.organisers || []).includes(user)
  if (profile && !belongs) belongs = (await Promise.all(['registrations', 'ddc_login_users', 'ddc_staff', 'ddc_judges'].map(name => db.collection(name).findOne({ event, user }, opts)))).some(Boolean)
  if (!profile || !belongs) fail(404, '收件人不在本届活动中')
  const row = { _id: new ObjectId(), event, user, type: TYPE, title: '组织方私信', body, sender: c.user, senderName: displayName(c.profile) || '组织方', read: false, createdAt: new Date() }
  await messages.insertOne(row, { session })
  return { id: String(row._id), createdAt: row.createdAt }
 }
 return { history, send }
}
