const fs = require('fs/promises')
const path = require('path')
const crypto = require('crypto')
// The namespace is the Mongo database, preventing prod/dev/test collisions.
module.exports = function storage(db) {
    const root = path.resolve(process.env.DDC_FILE_ROOT || path.join(__dirname, '../../var/files'), db.databaseName)
    function location(key) { if (typeof key !== 'string' || !/^[a-f0-9]{2}\/[a-f0-9]{64}$/.test(key)) throw new Error('Invalid stored file key'); return path.join(root, key) }
    async function put(bytes) {
        const digest = crypto.createHash('sha256').update(bytes).digest('hex'), key = digest.slice(0, 2) + '/' + digest, target = location(key)
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 })
        const tmp = target + '.' + crypto.randomBytes(12).toString('hex') + '.tmp'
        let handle
        try { handle = await fs.open(tmp, 'wx', 0o600); await handle.writeFile(bytes); await handle.sync(); await handle.close(); handle = null; await fs.rename(tmp, target) }
        finally { if (handle) await handle.close(); await fs.rm(tmp, { force: true }) }
        return { storageKey: key, sha256: digest }
    }
    async function read(row) {
        if (row.storageKey) return fs.readFile(location(row.storageKey))
        if (row.bytes) {
            if (Buffer.isBuffer(row.bytes)) return row.bytes
            if (typeof row.bytes.value === 'function') return Buffer.from(row.bytes.value())
            if (ArrayBuffer.isView(row.bytes)) return Buffer.from(row.bytes.buffer, row.bytes.byteOffset, row.bytes.byteLength)
            if (row.bytes.buffer) return Buffer.from(row.bytes.buffer)
        }
        throw new Error('File content missing')
    }
    async function putPath(source) {
        const digest = crypto.createHash('sha256')
        for await (const chunk of require('fs').createReadStream(source)) digest.update(chunk)
        const sha256 = digest.digest('hex'), storageKey = sha256.slice(0, 2) + '/' + sha256
        const target = location(storageKey), tmp = target + '.' + crypto.randomUUID() + '.tmp'
        await fs.mkdir(path.dirname(target), {recursive:true,mode:0o700})
        try {
            await fs.copyFile(source, tmp)
            await fs.chmod(tmp, 0o600)
            await fs.rename(tmp, target)
        } finally { await fs.rm(tmp, {force:true}) }
        return {storageKey, sha256}
    }
    return { put, putPath, read, openStream:row=>require('fs').createReadStream(location(row.storageKey)), root }
}
