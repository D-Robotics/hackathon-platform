const mongoose = require('mongoose')
const generateCode = () => require('node:crypto').randomBytes(9).toString('base64url')
const updateAllowedPlugin = require('../../common/plugins/updateAllowed')
const TeamRole = require('@hackjunction/shared/schemas/TeamRole')
const Candidate = require('@hackjunction/shared/schemas/Candidate')

const TeamSchema = new mongoose.Schema({
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
        required: true,
    },
    owner: {
        type: String,
        required: true,
    },
    members: {
        type: [String],
        default: [],
    },
    code: {
        type: String,
        unique: true,
    },
    complete: {
        type: Boolean,
        default: false,
    },
    // new
    teamRoles: {
        type: [TeamRole.mongoose],
        required: false,
        default: [],
    },
    candidates: {
        type: [Candidate.mongoose],
        required: false,
        default: [],
    },
    name: {
        type: String,
        required: true,
        length: 50,
        default: () => `Team ${generateCode()}`,
    },
    subtitle: {
        type: String,
        length: 50,
    },
    description: {
        type: String,
        length: 300,
    },
    challenge: {
        type: String,
    },
    ideaTitle: {
        type: String,
        length: 50,
    },
    ideaDescription: {
        type: String,
        length: 300,
    },
    email: {
        type: String,
        length: 50,
    },
    telegram: {
        type: String,
    },
    discord: {
        type: String,
    },
    slack: {
        type: String,
    },
})

TeamSchema.pre('save', async function () {
    if (this.code) return
    let code = generateCode()
    let isCodeUnique = false

    while (!isCodeUnique) {
        // Check if the generated code already exists in the database
        const existingTeam = await mongoose.model('Team').findOne({ code })

        if (!existingTeam) {
            isCodeUnique = true
        } else {
            // If code is not unique, generate a new one and repeat the process
            code = generateCode()
        }
    }

    this.code = code

})

/** Removed locked property and added complete */

TeamSchema.set('timestamps', true)
TeamSchema.index({ event: 1, owner: 1, code: 1, members: 1 })
TeamSchema.index({ event: 1, name: 1 }, { unique: true })

TeamSchema.plugin(updateAllowedPlugin, {
    blacklisted: [
        '__v',
        '_id',
        'createdAt',
        'updatedAt',
        'code',
        'event',
        'owner',
        'members',
    ],
})

TeamSchema.statics.getMembers = function (teamId) {
    return Team.findById(teamId).then(team => {
        if (!team) return []
        return [team.owner].concat(team.members)
    })
}

const Team = mongoose.model('Team', TeamSchema)

module.exports = Team
