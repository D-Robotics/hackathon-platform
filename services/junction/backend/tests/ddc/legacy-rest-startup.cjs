const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net')
const { spawn } = require('node:child_process')
const { MongoClient } = require('mongoose').mongo

// Boot the real entry point and all migrations in a fresh process. Route-only
// tests miss models that migrations previously obtained as router side effects.
;(async () => {
    const uri = process.env.DDC_TEST_MONGODB_URI
    if (!uri || !uri.includes('127.0.0.1:27181/ddc_api_test_')) throw Error('Refuse non-test database')
    const client = await MongoClient.connect(uri, {   })
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ddc-startup-'))
    let child
    try {
        await client.db().dropDatabase()
        const reservation = net.createServer()
        await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
        const port = reservation.address().port
        await new Promise(resolve => reservation.close(resolve))
        const env = {
            PATH: process.env.PATH, NODE_ENV: 'production', ENVIRONMENT_TAG: 'dev', WEB_CONCURRENCY: '1', PORT: String(port), MONGODB_URI: uri,
        }
        // An empty working directory prevents dotenv from reading a deployment's .env.
        child = spawn(process.execPath, [path.resolve(__dirname, '../../index.js')], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
        let output = ''
        for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output = (output + bytes).slice(-12000) })
        let ready = false
        const deadline = Date.now() + 20000
        while (Date.now() < deadline && child.exitCode === null) {
            try { ready = (await fetch('http://127.0.0.1:' + port + '/api')).status === 200 } catch (_) {}
            if (ready) break
            await new Promise(resolve => setTimeout(resolve, 150))
        }
        if (!ready) throw Error('Backend did not finish startup: ' + output)
        for (const route of ['/api/project-scores/event/fixture', '/api/upload/files/000000000000000000000000', '/api/organization/fixture', '/api/banner/fixture', '/api/hackerpack/fixture', '/graphql']) assert.equal((await fetch('http://127.0.0.1:' + port + route)).status, 404)
        assert.equal((await fetch('http://127.0.0.1:' + port + '/api/user-profiles/search/fixture')).status, 404)
        console.log('PASS full backend startup, historical migrations, retired APIs and retired search endpoint')
    } finally {
        if (child && child.exitCode === null) {
            const exit = new Promise(resolve => child.once('exit', resolve))
            try { process.kill(-child.pid, 'SIGTERM') } catch (_) {}
            await exit
        }
        await client.db().dropDatabase()
        await client.close()
        fs.rmSync(cwd, { recursive: true, force: true })
    }
})().catch(e => { console.error(e.message); process.exitCode = 1 })
