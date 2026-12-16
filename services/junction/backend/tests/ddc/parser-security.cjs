const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net')
const { spawn } = require('node:child_process'), { MongoClient, ObjectId } = require('mongoose').mongo
;(async () => {
    const uri = process.env.DDC_TEST_MONGODB_URI
    if (!uri?.includes('127.0.0.1:27181/ddc_api_test_wave1_')) throw Error('isolated test database required')
    const client = await MongoClient.connect(uri, {   })
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddc-parser-'))
    let child, failed = 0
    const check = async (name, fn) => { try { await fn(); console.log('PASS ' + name) } catch (e) { failed++; console.error('FAIL ' + name + ': ' + e.message) } }
    try {
        await client.db().dropDatabase()
        const socket = net.createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve)); const port = socket.address().port; await new Promise(resolve => socket.close(resolve))
        const origin = 'http://127.0.0.1:' + port
        const env = { PATH: process.env.PATH, NODE_ENV: 'test', ENVIRONMENT_TAG: 'dev', WEB_CONCURRENCY: '1', PORT: String(port), MONGODB_URI: uri, DDC_EVENT_SLUG: 'parser-fixture', DDC_FILE_ROOT: dir }
        const token = require('crypto').randomBytes(32).toString('hex')
        const bootstrap = `
            require(${JSON.stringify(require.resolve('../../modules/auth-adapter'))}).setTestAuthenticator(req =>
                req.get('authorization') === 'Bearer ' + process.env.FIXTURE_TOKEN ? { sub: 'demo|flow-lead' } : undefined)
            require(${JSON.stringify(require.resolve('../../index'))})
        `
        env.FIXTURE_TOKEN = token
        child = spawn(process.execPath, ['-e', bootstrap], { cwd: path.resolve(__dirname, "../.."), env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
        let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { output = (output + b).slice(-6000) })
        const deadline = Date.now() + 20000; let ready = false
        while (Date.now() < deadline && child.exitCode === null) { try { ready = (await fetch(origin + '/api')).status === 200 } catch (_) {} if (ready) break; await new Promise(r => setTimeout(r, 100)) }
        if (!ready) throw Error('Startup failed: ' + output)
        const db = client.db(), event = new ObjectId(), team = new ObjectId(), project = new ObjectId()
        await db.collection('events').insertOne({ _id: event, slug: 'parser-fixture', owner: 'demo|admin', organisers: [], published: true, submissionsStartTime: new Date(0), submissionsEndTime: new Date(Date.now() + 86400000) })
        await db.collection('registrations').insertOne({ event, user: 'demo|flow-lead', status: 'confirmed' })
        await db.collection('teams').insertOne({ _id: team, event, owner: 'demo|flow-lead', members: [] })
        await db.collection('projects').insertOne({ _id: project, event, team, name: 'Parser fixture', ddcRevision: 0, ddcPublicationStatus: 'draft' })
        const endpoint = origin + '/api/event-flow/events/parser-fixture/files', headers = { Authorization: 'Bearer ' + token, 'Idempotency-Key': 'parser-fixture-operation-1' }
        await check('active parser versions have moved past the audited vulnerable releases', async () => {
            assert.equal(require('multer/package.json').version, '2.5.0'); assert.equal(require('express/package.json').version, '4.22.3'); assert.equal(require('body-parser/package.json').version, '1.20.9')
        })
        for (const [name, type, body] of [['missing multipart boundary', 'multipart/form-data', 'invalid'], ['incomplete multipart stream', 'multipart/form-data; boundary=audit', '--audit\r\nContent-Disposition: form-data; name="file"; filename="file.zip"\r\n\r\nPK']]) await check(name + ' returns a client error and leaves the worker alive', async () => {
            const z = await fetch(endpoint, { method: 'POST', headers: { ...headers, 'Content-Type': type }, body }); assert.equal(z.status, 400, await z.text()); assert.equal(child.exitCode, null); assert.equal((await fetch(origin + '/api')).status, 200)
        })
        await check('a good upload after malformed requests still persists its file', async () => {
            const form = new FormData(); form.set('projectId', String(project)); form.set('revision', '0'); form.set('file', new Blob(['%PDF-1.4\n%%EOF']), 'fixture.pdf')
            const z = await fetch(endpoint, { method: 'POST', headers, body: form }); assert.equal(z.status, 200, await z.text()); assert.equal(await db.collection('ddc_project_files').countDocuments({ event, active: true }), 1)
        })
        await check('JSON profile requests work; unsupported urlencoded input is refused', async () => {
            const h = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
            assert.equal((await fetch(origin + '/api/ddc/me/display-name', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Parser participant' }) })).status, 200)
            assert.equal((await fetch(origin + '/api/ddc/me/display-name', { method: 'POST', headers: { ...h, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=Unexpected' })).status, 415)
        })
    } finally {
        if (child && child.exitCode === null) { const exit = new Promise(resolve => child.once('exit', resolve)); try { process.kill(-child.pid, 'SIGTERM') } catch (_) {} await exit }
        await client.db().dropDatabase(); await client.close(); fs.rmSync(dir, { recursive: true, force: true })
    }
    if (failed) process.exitCode = 1
})().catch(e => { console.error(e); process.exitCode = 1 })
