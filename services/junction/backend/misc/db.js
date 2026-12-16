const mongoose = require('mongoose')
const logger = require('./logger')

// Keep historical filters containing fields outside the legacy schema intact.
mongoose.set('strictQuery', false)

const connect = async () => {
    logger.info('Establishing database connection...')
    try {
        await mongoose.connect(global.gConfig.MONGODB_URI)
        // Do not put credentials or the connection URI in application logs.
        logger.info('Mongoose database connection established')
    } catch (_) {
        logger.error('Mongoose database connection failed')
        throw new Error('Connection to database failed')
    }
}

module.exports = { connect }
