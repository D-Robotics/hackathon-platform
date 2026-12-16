// Rewrites staff grants saved before the hardware split: 'material' becomes 'hardwareManager',
// which keeps exactly the permissions it had. Each change bumps the grant version, so an
// organiser editing the grant at the same time gets a version conflict instead of a lost write.
const { LEGACY, validRoles } = require('../event-permissions')
module.exports = async function migrateStaffRoles(db) {
    const grants = db.collection('ddc_staff'), legacy = Object.keys(LEGACY)
    let migrated = 0
    for (const g of await grants.find({ roles: { $in: legacy } }).toArray()) {
        const roles = validRoles([...new Set(g.roles.map(r => LEGACY[r] || r))]), now = new Date()
        const r = await grants.updateOne({ _id: g._id, version: g.version }, { $set: { roles, version: (g.version || 0) + 1, updatedAt: now, updatedBy: 'migration:staff-roles' }, $push: { history: { roles, by: 'migration:staff-roles', at: now } } })
        migrated += r.modifiedCount
    }
    return { migrated, remaining: await grants.countDocuments({ roles: { $in: legacy } }) }
}
