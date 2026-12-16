const defaults = require('./registration-defaults')

// Scoped to one DDC event. Conditional updates preserve existing field values
// and concurrent edits; rerunning does not change completed rows.
module.exports = async function migrate(db, slug) {
    const event = await db.collection('events').findOne({ slug })
    if (!event) throw Error('Event not found')
    const filter = { event: event._id, ddcApplication: { $exists: true } }
    const regs = db.collection('registrations'), operations = db.collection('ddc_api_operations')
    const result = {}
    for (const [key, value] of Object.entries(defaults())) {
        result[key] = (await regs.updateMany({ ...filter, [key]: { $exists: false } }, { $set: { [key]: value } })).modifiedCount
    }
    result.draftHistory = (await regs.updateMany({ ...filter, 'ddcHistory.action': 'draftSaved' }, { $pull: { ddcHistory: { action: 'draftSaved' } } })).modifiedCount
    // Preserve original replay responses until expiry; TTL also covers old rows.
    result.expiry = (await operations.updateMany({ event: event._id, command: { $in: ['draft', 'readNotification'] }, expiresAt: { $exists: false }, createdAt: { $type: 'date' } }, [{ $set: { expiresAt: { $add: ['$createdAt', 7 * 86400000] } } }])).modifiedCount
    await operations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    return result
}
