async function scope(db, event, user, session) {
    const team = await db.collection('teams').findOne({ event, $or: [{ owner: user }, { members: user }] }, { session })
    return team ? { type: 'team', teamId: String(team._id), teamName: team.name || '', users: [...new Set([team.owner, ...(team.members || []), user])] }
        : { type: 'unassigned', teamId: null, teamName: '', users: [] }
}
async function usage(db, event, who, modelIds, session) {
    if (who.type !== 'team') return new Map()
    const modelId = { $in: modelIds }
    const ownership = field => who.type === 'team' ? { $or: [{ quotaTeamId: who.teamId }, { quotaTeamId: { $in: [null, ''] }, [field]: { $in: who.users } }] } : { quotaTeamId: { $in: [null, ''] }, [field]: { $in: who.users } }
    // Pending applications have no allocated assets yet. Once approved, count
    // physical allocations instead so approvals and manual reservations count once.
    const [pending, allocated] = await Promise.all([
        db.collection('material_requests').aggregate([{ $match: { event, ...ownership('user'), modelId, status: 'pending' } }, { $group: { _id: '$modelId', count: { $sum: { $ifNull: ['$quantity', 1] } } } }], { session }).toArray(),
        db.collection('material_assets').aggregate([{ $match: { event, ...ownership('holder'), modelId, state: { $in: ['reserved', 'loaned'] } } }, { $group: { _id: '$modelId', count: { $sum: 1 } } }], { session }).toArray(),
    ])
    const used = new Map()
    for (const row of [...pending, ...allocated]) used.set(String(row._id), (used.get(String(row._id)) || 0) + row.count)
    return used
}
module.exports = { scope, usage }
