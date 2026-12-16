const express = require('express')
const bodyParser = require('body-parser')
const helmet = require('helmet')

/** Create Express application */
const app = express()
// Enable one hop only when the sole ingress proxy overwrites forwarding headers.
app.set('trust proxy', process.env.TRUST_PROXY_HOP === '1' ? 1 : 'loopback')

/* Prepare config */
require('./misc/config')

/** Set up logging */
const logger = require('./misc/logger')

app.disable('x-powered-by')
app.use(helmet({
    strictTransportSecurity: false,
    referrerPolicy: { policy: 'no-referrer' },
    xFrameOptions: { action: 'deny' },
    xContentTypeOptions: true,
}))
const hsts = helmet.strictTransportSecurity({ maxAge: 31536000, includeSubDomains: false })
app.use((req, res, next) => req.secure ? hsts(req, res, next) : next())

/* Enable body-parser */
app.use(bodyParser.json({ limit: '100kb' }))
app.use('/api', require('./modules/ddc/http').envelope)

/* Register API routes */
require('./modules/routes')(app)

/* Create HTTP server and reject retired GraphQL traffic */
const httpServer = require('./modules/graphql')(app)

/* No frontend is served here; the site and the new web app are deployed separately */
if (process.env.NODE_ENV === 'production') {
    app.get('*', (req, res) => {
        res.status(404).json({ error: 'Page not found' })
    })
}


app.use(['/api/ddc', '/api/event-flow', '/api/material'], require('./modules/ddc/http').errors)

/* Global error handler */
app.use(require('./common/errors/errorHandler'))

/* Database connection */
const databaseReady = require('./misc/db').connect()
const migrations = require('./migrations/index')

/** A clone of the npm library throng, with a minor edit. See the file for details. */
const throng = require('./misc/throng')

const memoryUsage = () => {
    const formatMemoryUsage = data =>
        `${Math.round((data / 1024 / 1024) * 100) / 100} MB`

    const memoryData = process.memoryUsage()

    const memoryUsage = {
        rss: `${formatMemoryUsage(
            memoryData.rss,
        )} -> Resident Set Size - total memory allocated for the process execution`,
        heapTotal: `${formatMemoryUsage(
            memoryData.heapTotal,
        )} -> total size of the allocated heap`,
        heapUsed: `${formatMemoryUsage(
            memoryData.heapUsed,
        )} -> actual memory used during the execution`,
        external: `${formatMemoryUsage(
            memoryData.external,
        )} -> V8 external memory`,
    }

    console.log(memoryUsage)
}

throng({
    workers: process.env.WEB_CONCURRENCY || 1,
    grace: 1000,
    lifetime: Infinity,
    /** Start the master process. The server will start the slave processes
     *  (and thus begin accepting requests) only once this function has resolved...
     */
    master: async () => {
        logger.info(`Master ${process.pid} started`)
        // ...so this is a good place to run e.g. database migrations
        await databaseReady
        await migrations.run()
    },
    /** Start the slave processes (1-n), which listen for incoming requests */
    start: () => {
        const PORT = process.env.PORT || 2222

        httpServer.listen(PORT, process.env.BIND_HOST || '127.0.0.1', () => {
            logger.info(
                `Worker ${process.pid} started, listening on port ${
                    httpServer.address().port
                }`,
            )
        })

        memoryUsage()
    },

    /** This is run only if the master function errors out, which means the
     *  server could not start properly. Workers are automatically revived on failure, if e.g.
     *  the app crashes or runs out of memory while processing a request.
     */
    onError: err => {
        logger.error({
            message: 'Server startup failed',
            error: {
                message: err.message,
                stack: err.stack,
            },
        })
        process.exit(1)
    },
})
