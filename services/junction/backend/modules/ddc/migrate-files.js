const crypto = require('crypto')
// Copy and verify before removing bytes. Re-running after interruption is safe.
module.exports = async function migrateFiles(db) {
    const storage = require('./storage')(db), counts = {}
    for (const name of ['ddc_project_files']) {
        const collection = db.collection(name), cursor = collection.find({ bytes: { $exists: true } })
        let count = 0
        try {
            while (await cursor.hasNext()) {
                const row = await cursor.next(), bytes = Buffer.isBuffer(row.bytes) ? row.bytes : row.bytes.buffer
                const stored = await storage.put(bytes), read = await storage.read(stored)
                if (!read.equals(bytes) || crypto.createHash('sha256').update(read).digest('hex') !== stored.sha256) throw new Error('File verification failed: ' + String(row._id))
                await collection.updateOne({ _id: row._id, bytes: { $exists: true } }, { $set: stored, $unset: { bytes: '' } })
                count++
            }
        } finally { await cursor.close() }
        counts[name] = count
    }
    return counts
}
