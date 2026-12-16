const fs = require('node:fs')
const path = require('node:path')

/** @typedef {{ sub: string, name?: string, email?: string }} User */

function loadAdapter(file) {
    if (!file) return null
    // Accept a trusted deployment file only, never a package or a request value.
    if (!path.isAbsolute(file) || path.resolve(file) !== file) throw new Error('AUTH_ADAPTER_PATH must be absolute')
    const target = fs.realpathSync(file)
    if (!/\.c?js$/.test(target) || target === __filename || !fs.statSync(target).isFile()) {
        throw new Error('Invalid AUTH_ADAPTER_PATH')
    }
    const adapter = require(target)
    if (typeof adapter?.authenticate !== 'function' || typeof adapter.routes !== 'function') {
        throw new Error('Expected adapter.authenticate and adapter.routes')
    }
    return adapter
}

const adapter = loadAdapter(process.env.AUTH_ADAPTER_PATH)
let testAuthenticator

/** Register a request-to-User function in a test process. Pass null to reset. */
function setTestAuthenticator(fn) {
    if (process.env.NODE_ENV !== 'test') throw new Error('Test process required')
    if (fn !== null && typeof fn !== 'function') throw new TypeError('Expected a function or null')
    testAuthenticator = fn
}

/** Populate req.user with a verified User, or leave it undefined for anonymous access. */
async function authenticate(req, res, next) {
    req.user = undefined
    try {
        if (process.env.NODE_ENV === 'test' && testAuthenticator) {
            req.user = (await testAuthenticator(req)) || undefined
        } else if (adapter) {
            return await adapter.authenticate(req, res, error => {
                if (error || typeof req.user?.sub !== 'string' || !req.user.sub.trim()) req.user = undefined
                next(error)
            })
        }
    } catch (error) { req.user = undefined; return next(error) }
    next()
}

/** Require a User after authenticate has run. */
function verifyToken(req, res, next) {
    if (typeof req.user?.sub === 'string' && req.user.sub.trim()) return next()
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' })
}

function routes() {
    if (adapter) return adapter.routes()
    return (req, res) => res.status(501).json({
        error: 'Authentication adapter is not configured. See docs/AUTH_INTEGRATION.md.',
        code: 'AUTH_ADAPTER_NOT_CONFIGURED',
    })
}

module.exports = { authenticate, verifyToken, routes, setTestAuthenticator }
