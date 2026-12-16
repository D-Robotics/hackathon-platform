const {displayName: profileName}=require('../ddc/display-name')
const { ObjectId } = require('mongoose').mongo
// The log stores account and device ids; resolve them when it is read, so older rows read the same way.
// actorName: the account's profile name (organisers and staff have no registration), else the applicant name.
// refs.assets: id → code or name for the devices a row names.
const nameOf = p => profileName(p)
const oid = v => (/^[a-f0-9]{24}$/i.test(String(v || '')) ? new ObjectId(String(v)) : null)
module.exports = async function operationRefs(db, event, rows) {
    const actors = [...new Set(rows.map(r => r.actor).filter(Boolean))]
    const assetIds = new Set()
    for (const r of rows) {
        const d = r.data || {}
        for (const v of [d.assetId, r.result?.assetId, ...(d.items || []).map(i => i.assetId)]) if (oid(v)) assetIds.add(String(v))
    }
    const [profiles, regs, assets] = await Promise.all([
        actors.length ? db.collection('userprofiles').find({ userId: { $in: actors } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1 }).toArray() : [],
        actors.length ? db.collection('registrations').find({ event, user: { $in: actors } }).project({ user: 1, 'ddcApplication.name': 1 }).toArray() : [],
        assetIds.size ? db.collection('material_assets').find({ event, _id: { $in: [...assetIds].map(oid) } }).project({ code: 1 }).toArray() : [],
    ])
    const names = new Map(profiles.map(p => [p.userId, nameOf(p)]))
    for (const r of regs) if (!names.get(r.user) && r.ddcApplication?.name) names.set(r.user, r.ddcApplication.name)
    const codes = Object.fromEntries(assets.map(a => [String(a._id), a.code]))
    return rows.map(r => {
        const d = r.data || {}, own = [d.assetId, r.result?.assetId, ...(d.items || []).map(i => i.assetId)].filter(v => codes[v])
        return { ...r, actorName: names.get(r.actor) || '', refs: { assets: Object.fromEntries(own.map(v => [v, codes[v]])) } }
    })
}
