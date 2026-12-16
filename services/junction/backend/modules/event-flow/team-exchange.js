const { ObjectId, fail } = require('./common')

// Called by team.apply and team.accept inside the shared event transaction.
module.exports = (db, { lockedIds, hardwareHeld, notify, nameOf, retireProjectId }) => {
 const teams = db.collection('teams'), projects = db.collection('projects')
 async function validate(event, source, user, session) {
  if ((await lockedIds(event, [source._id], session)).has(String(source._id)) || source.ddcLockedAt) fail(409, '原团队已提交作品，不能换队')
  if (source.complete) fail(409, '请先解锁原团队，再申请换队')
  if (source.owner === user && (source.members || []).length) fail(409, '队长换队前请先移交队长')
  if (await hardwareHeld(event, [user], source.owner === user ? source._id : null, session)) fail(409, '请先处理预留、借用中的设备和进行中的物料申请', 'ACTIVE_OBLIGATIONS')
  if (source.owner === user && await projects.findOne({ event, team: source._id }, { session })) fail(409, '原团队已有作品，请先联系组织方处理，不能自动解散')
 }
 async function move(event, source, user, target, session) {
  await validate(event, source, user, session)
  const now = new Date()
  if (source.owner === user) {
   await db.collection('ddc_team_archives').insertOne({ _id: new ObjectId(), event, teamId: source._id, team: source, archivedAt: now, archivedBy: user, reason: 'team.exchange', targetTeamId: target._id }, { session })
   await retireProjectId(event, source, 'team.exchange', null, session)
   await teams.deleteOne({ _id: source._id, event }, { session })
   await notify(event, (source.candidates || []).map(a => a.userId), 'team.disbanded', `团队「${source.name}」已解散`, '这条入队申请已结束，可以继续查看其他队伍。', session)
  } else {
   await teams.updateOne({ _id: source._id, event }, { $pull: { members: user, ddcMemberRoles: { user } }, $set: { updatedAt: now } }, { session })
   const name = await nameOf(user, session)
   await notify(event, [source.owner, ...(source.members || [])].filter(u => u !== user), 'team.memberLeft', `${name} 已退出团队「${source.name}」`, `${name} 已加入「${target.name}」，团队名额已更新。`, session)
  }
 }
 return { validate, move }
}
