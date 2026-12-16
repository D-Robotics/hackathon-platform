const logger = require('../../misc/logger')
const { STATUS_CODES } = require('node:http')

const statuses = {
    UnauthorizedError: 401, InsufficientPrivilegesError: 401, NotFoundError: 404,
    EmailVerificationError: 403, ForbiddenError: 403, ValidationError: 400,
    AlreadyExistsError: 409,
}

module.exports = (error, request, response, next) => {
    if (response.headersSent) return next(error)
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
        ? error.status : Object.hasOwn(statuses, error.name) ? statuses[error.name] : 500
    logger.error({ status, method: request.method }, 'Request failed')
    response.status(status).json({ message: STATUS_CODES[status] || 'Request failed', status })
}
