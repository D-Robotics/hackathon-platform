const dns = require('node:dns').promises
const https = require('node:https')
const { BlockList, isIP } = require('node:net')
const { once } = require('node:events')
const github = ['github.com', 'raw.githubusercontent.com', 'api.github.com']
const blocked = new BlockList()
for (const cidr of [
    '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
    '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
    '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24',
    '203.0.113.0/24', '224.0.0.0/3', '2001::/23', '2001:db8::/32', '2002::/16',
]) {
    const [ip, bits] = cidr.split('/')
    blocked.addSubnet(ip, Number(bits), 'ipv' + isIP(ip))
}
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

async function resolvePublic(url, lookup = dns.lookup) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !url.hostname)
        throw new Error('Unsafe destination')
    const addresses = await lookup(url.hostname, { all: true })
    if (!addresses.length || addresses.some(({ address, family }) =>
        !isIP(address) || family !== isIP(address) || address.includes('%') ||
        (family === 6 && !globalV6.check(address, 'ipv6')) ||
        blocked.check(address, 'ipv' + family))) throw new Error('Unsafe address')
    return addresses[0]
}

async function validateGithubUrl(source, lookup) {
    const url = new URL(source)
    if (!github.includes(url.hostname)) throw new Error('Unexpected GitHub host')
    return resolvePublic(url, lookup)
}

// Pin the checked IP while keeping the original hostname for Host, SNI and TLS.
// Native https never follows redirects automatically.
async function send(url, address, options, body) {
    const req = https.request(url, {
        ...options, agent: false, family: address.family,
        lookup: (_, opts, done) => done(null, address.address, address.family),
    })
    // Abort can also emit a request error after response headers arrived.
    req.on('error', () => {})
    const response = once(req, 'response')
    req.end(body)
    return (await response)[0]
}

async function outbound(source, { headers = {}, body, githubOnly = false, lookup } = {}) {
    const signal = AbortSignal.timeout(5000)
    const timeout = new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    let url = new URL(source)
    for (let hops = 0; ; hops++) {
        const address = await Promise.race([
            githubOnly ? validateGithubUrl(url, lookup) : resolvePublic(url, lookup), timeout,
        ])
        if (url.hostname !== 'api.github.com' && githubOnly) delete headers.Authorization
        const res = await send(url, address, { signal, headers, method: body ? 'POST' : 'GET' }, body)
        const status = res.statusCode
        if (status >= 300 && status < 400) {
            res.destroy()
            if (!githubOnly || hops >= 3 || !res.headers.location) throw new Error('Redirect denied')
            url = new URL(res.headers.location, url)
            continue
        }
        const chunks = []
        let size = 0
        for await (const chunk of res) {
            size += chunk.length
            if (size > 512 * 1024) throw new Error('Response too large')
            chunks.push(chunk)
        }
        return { status, ok: status >= 200 && status < 300, json: async () => JSON.parse(Buffer.concat(chunks)) }
    }
}

const githubRequest = (url, { headers }) => outbound(url, { githubOnly: true, headers: { ...headers } })
async function postWebhook(url, data) {
    const response = await outbound(url, { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } })
    if (!response.ok) throw new Error('Webhook failed')
}
module.exports = { validateGithubUrl, githubRequest, postWebhook }
