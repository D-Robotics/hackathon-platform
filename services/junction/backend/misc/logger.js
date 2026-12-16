const pino = require('pino')

const prod = process.env.NODE_ENV === 'production'

const opts = {
    prettyPrint: prod ? undefined : { colorize: true },
    redact: ['res.headers', 'req.headers', 'request.headers', 'headers'],
}

const stream = pino.destination(1)
const logger = pino(opts, stream)

module.exports = logger
