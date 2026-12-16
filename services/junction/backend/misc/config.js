require('dotenv').config()
// Support existing deployments while accepting the public configuration names.
if (process.env.FILE_ROOT) process.env.DDC_FILE_ROOT = process.env.FILE_ROOT
if (process.env.EVENT_SLUG) process.env.DDC_EVENT_SLUG = process.env.EVENT_SLUG
const { MONGODB_URI } = process.env
if (!MONGODB_URI) throw new Error('MONGODB_URI is required')
global.gConfig = { MONGODB_URI }
module.exports = global.gConfig
