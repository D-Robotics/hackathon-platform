const { UnauthorizedError } = require('../errors/errors')

// Retained for legacy callers that require an authenticated subject.
module.exports = {
    hasToken: (req, res, next) => {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required')
        } else {
            next()
        }
    },
}
