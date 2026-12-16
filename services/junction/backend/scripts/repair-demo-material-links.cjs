// Development-only repair for early test loans created before requestId was saved.
// Preview by default. --apply only links uniquely matched records; it never edits
// stock, loan outcomes or timestamps. Re-running is safe.
const { MongoClient } = require('mongoose').mongo
const fs = require('fs')
const apply = process.argv.includes('--apply')
;(async () => {
    const client = await MongoClient.connect('mongodb://127.0.0.1:27181/junction_ddc_demo?replicaSet=ddcDev', {  })
    try {
        const db = client.db(), collection = db.collection('material_loans')
        const loans = await collection.find({ requestId: { $exists: false }, user: /^demo\|/ }).toArray()
        const plan = []
        for (const loan of loans) {
            const timestamp = loan.active ? loan.createdAt : loan.returnedAt
            if (!timestamp) continue
            const matches = await db.collection('material_requests').find({ event: loan.event, user: loan.user, modelId: loan.modelId, status: loan.active ? 'loaned' : 'returned', updatedAt: timestamp, createdAt: { $lte: loan.createdAt } }).toArray()
            const peers = await collection.countDocuments({ event: loan.event, user: loan.user, modelId: loan.modelId, [loan.active ? 'createdAt' : 'returnedAt']: timestamp })
            if (matches.length === 0) {
                const reserve = await db.collection('material_operations').findOne({ event: loan.event, command: 'reserve', 'data.assetId': String(loan.assetId), 'data.userId': loan.user, createdAt: { $lte: loan.createdAt } }, { sort: { createdAt: -1 } })
                const requestCount = await db.collection('material_requests').countDocuments({ event: loan.event, user: loan.user, modelId: loan.modelId })
                if (reserve && requestCount === 0 && Number(loan.createdAt) - Number(reserve.createdAt) < 10000) { plan.push({ loan, requestId: null }); continue }
            }
            if (matches.length !== 1 || peers !== 1) { console.log(JSON.stringify({ skipped: String(loan._id), reason: 'ambiguous association' })); continue }
            plan.push({ loan, requestId: matches[0]._id })
        }
        console.log(JSON.stringify({ apply, repairs: plan.map(p => ({ loan: String(p.loan._id), request: p.requestId ? String(p.requestId) : null, user: p.loan.user, condition: p.loan.condition || 'in use' })) }))
        if (!apply) return
        const backup = process.env.DDC_REPAIR_BACKUP
        if (!backup) throw new Error('DDC_REPAIR_BACKUP is required for --apply')
        fs.writeFileSync(backup, JSON.stringify(plan, null, 2), { flag: 'wx', mode: 0o600 })
        for (const entry of plan) {
            const r = await collection.updateOne({ _id: entry.loan._id, requestId: { $exists: false } }, { $set: { requestId: entry.requestId } })
            if (r.modifiedCount !== 1) throw new Error('Loan changed during repair; stop and inspect')
        }
        console.log(`Linked ${plan.length} demo loans; inventory and outcomes unchanged`)
    } finally { await client.close() }
})().catch(e => { console.error(e.message); process.exitCode = 1 })
