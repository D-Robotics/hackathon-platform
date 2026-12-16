const test = require('node:test')
const assert = require('node:assert/strict')
const { isIP } = require('node:net')
const { validateGithubUrl, githubRequest } = require('../../modules/event-flow/ssrf-guard')
const { escapeSearch, csvCell, attachment } = require('../../modules/ddc/security')
const { validateInput } = require('../../modules/ddc/http')
const record = address => ({ address, family: isIP(address) })
const lookup = async (_, options) => {
    assert.deepEqual(options, { all: true })
    return [record('140.82.112.3')]
}

test('GitHub allows only HTTPS, exact hosts and public DNS answers', async () => {
    for (const host of ['github.com', 'raw.githubusercontent.com', 'api.github.com']) {
        await validateGithubUrl('https://' + host + '/a/b', lookup)
    }
    for (const url of ['http://github.com', 'https://localhost', 'https://github.com:444',
        'https://a:b@github.com', 'https://github.com.example.org', 'https://example.org']) {
        await assert.rejects(validateGithubUrl(url, lookup))
    }
    for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1',
        '169.254.169.254', '0.1.2.3', '100.64.0.1', '224.0.0.1', '::1', '::',
        'fc00::1', 'fe80::2', 'ff02::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8']) {
        await assert.rejects(validateGithubUrl('https://' + (isIP(ip) === 6 ? '[' + ip + ']' : ip), lookup))
        await assert.rejects(validateGithubUrl('https://github.com', async () =>
            [record('8.8.8.8'), record(ip)]), /Unsafe address/)
    }
})

test('redirects recheck destinations, drop tokens and bound hops and bytes', async t => {
    const { EventEmitter } = require('node:events')
    const { Readable } = require('node:stream')
    t.mock.method(require('node:dns').promises, 'lookup', lookup)
    let location = 'https://localhost', count = 0
    t.mock.method(require('node:https'), 'request', (url, options) => {
        count++
        if (url.hostname !== 'api.github.com') assert.equal(options.headers.Authorization, undefined)
        const req = new EventEmitter()
        req.end = () => {
            const res = Readable.from([Buffer.alloc(524289)])
            res.statusCode = location ? 302 : 200
            res.headers = { location }
            req.emit('response', res)
        }
        return req
    })
    const run = () => githubRequest('https://api.github.com', { headers: { Authorization: 'secret' } })
    await assert.rejects(run(), /Unexpected GitHub host/)
    assert.equal(count, 1)
    location = 'https://raw.githubusercontent.com/a'
    await assert.rejects(run(), /Redirect denied/)
    assert.equal(count, 5)
    location = null
    await assert.rejects(run(), /too large/)
})

test('literal bounded searches and operator rejection', () => {
    for (const input of ['(a+)+$', '.*', '[a-z]', '\\1|^x']) {
        const re = new RegExp(escapeSearch(input))
        assert.ok(re.test(input))
        assert.ok(!re.test('a'.repeat(10000)))
    }
    for (const input of ['a'.repeat(101), {}, null, ['a']]) assert.throws(() => escapeSearch(input))
    assert.throws(() => validateInput({ user: { $ne: null } }, {}))
    assert.throws(() => validateInput({}, { rows: [{ user: { $in: [] } }] }))
    assert.throws(() => validateInput({}, { 'user.name': 'a' }))
})

test('CSV protects headers and values in server and browser exports', async () => {
    const { toCsv } = await import('../../../../web/src/lib/csv.js')
    for (const prefix of ['=', '+', '-', '@', '\t', '\r', '  =']) {
        const value = prefix + 'test'
        const cell = '"' + "'" + value + '"'
        assert.equal(csvCell(value), cell)
        assert.equal(toCsv([[value, () => value]], [{}]), '\ufeff' + cell + '\r\n' + cell + '\r\n')
    }
    assert.equal(csvCell('a"b'), '"a""b"')
})

test('attachment headers cannot contain path separators or control characters in names', () => {
    const headers = {}
    attachment({ set: (k, v) => { headers[k] = v } }, '../bad\r\n"\\file.pdf')
    assert.doesNotMatch(headers['Content-Disposition'], /%0[ad]|%2f|%5c|[\r\n]/i)
    assert.equal(headers['Cache-Control'], 'private, no-store')
    assert.equal(headers['X-Content-Type-Options'], 'nosniff')
})

test('unconfigured authentication fails closed outside test mode', async t => {
    const original = { ...process.env }
    t.after(() => {
        for (const k of ['AUTH_ADAPTER_PATH', 'NODE_ENV']) {
            if (original[k] === undefined) delete process.env[k]
            else process.env[k] = original[k]
        }
    })
    process.env.NODE_ENV = 'production'
    process.env.AUTH_ADAPTER_PATH = '../adapter.js'
    assert.throws(() => require('../../modules/auth-adapter'), /absolute/)
    delete process.env.AUTH_ADAPTER_PATH
    const auth = require('../../modules/auth-adapter')
    assert.throws(() => auth.setTestAuthenticator(() => ({ sub: 'test' })))
    const req = { user: { sub: 'forged' } }
    const res = { status(n) { this.code = n; return this }, json() {} }
    await auth.authenticate(req, res, assert.ifError)
    assert.equal(req.user, undefined)
    auth.verifyToken(req, res, assert.fail)
    assert.equal(res.code, 401)
    auth.routes()(req, res)
    assert.equal(res.code, 501)
})
