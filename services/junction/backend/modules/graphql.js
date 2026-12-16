const { createServer } = require('http')

// The DDC website and workbench use /api. The retired Junction UI was the
// only GraphQL consumer. Do not initialise Apollo, resolvers or subscriptions.
module.exports = app => {
    app.use('/graphql', (req, res) => {
        res.status(404).set('Cache-Control', 'no-store').json({ error: 'Not found' })
    })

    const server = createServer(app)
    // No WebSocket service is used by this backend. Reject upgrades explicitly
    // so the old subscription endpoint cannot remain available or hang open.
    server.on('upgrade', (req, socket) => {
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    })
    return server
}
