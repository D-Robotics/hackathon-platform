const mongoose = require('mongoose')
const Promise = require('bluebird')
const logger = require('../misc/logger')

module.exports = {
    index: 1,
    name: '01-remove-project-unique-index',
    description: 'Remove unique team and event index from Project schema',
    run: async () => {
        let indexes
        try {
            indexes = await mongoose.model('Project').listIndexes()
        } catch (error) {
            // A fresh database has no projects collection yet. Do not hide other errors.
            if (error.code !== 26) throw error
            indexes = []
        }
        const indexToDelete = indexes.find(
            index => index.name === 'event_1_team_1',
        )
        if (indexToDelete) {
            await mongoose
                .model('Project')
                .collection.dropIndex(indexToDelete.name)
            logger.info(`Unique index dropped`)
        } else {
            logger.info(`-> No indexes to delete`)
        }
        return Promise.resolve()
    },
}
