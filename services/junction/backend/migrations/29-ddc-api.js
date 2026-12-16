const mongoose = require('mongoose')
module.exports = {
    index: 29,
    name: '29-ddc-api',
    description: 'Scope team names to events and initialize DDC API indexes',
    run: async () => {
        const db = mongoose.connection.db, teams = db.collection('teams')
        // Build the replacement before removing the old constraint.
        await teams.createIndex({ event: 1, name: 1 }, { unique: true })
        for (const index of await teams.indexes()) if (index.unique && Object.keys(index.key).length === 1 && index.key.name === 1) await teams.dropIndex(index.name)
        await require('../modules/ddc/service')(db, mongoose.connection.client).init()
    },
}
