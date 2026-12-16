const mongoose = require('mongoose')
const _ = require('lodash')
const CloudinaryImageSchema = require('@hackjunction/shared/schemas/CloudinaryImage')
const AchievementSchema = require('../../common/schemas/Achievement')
const WebhookService = require('../../common/services/webhook')
const CustomAnswer = require('@hackjunction/shared/schemas/CustomAnswer')
// const ProjectDefaultFields = require('@hackjunction/shared/constants/project-default-fields')
// const AnswersSchema = require('@hackjunction/shared/schemas/Answers')

const ProjectSchema = new mongoose.Schema({
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
        required: true,
    },
    team: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Team',
        required: true,
    },
    name: {
        type: String,
        required: true,
    },
    punchline: {
        type: String,
        // required: true,
    },
    description: {
        type: String,
        // required: true,
    },
    technologies: [String],
    source: {
        type: String,
    },
    sourcePublic: {
        type: Boolean,
        // required: true,
        default: true,
    },
    demo: {
        type: String,
    },
    images: {
        type: [CloudinaryImageSchema.mongoose],
    },
    //TODO modify challenges to only allow one challenge
    challenges: {
        type: [String],
    },
    track: {
        type: String,
    },
    location: {
        type: String,
    },
    hiddenMembers: {
        type: [String],
        default: [],
    },
    video: {
        type: String,
    },
    status: {
        type: String,
    },
    achievements: [AchievementSchema],
    submissionFormAnswers: {
        type: [CustomAnswer.mongoose],
    },
})

ProjectSchema.set('timestamps', true)

/* Only allow a single project per team per event */
/* ProjectSchema.index(
    {
        event: 1,
        team: 1,
    },
    {
        unique: true,
    }
) */

/* We'll commonly query projects by track and event, so create a compound index for that */
ProjectSchema.index({
    track: 1,
    event: 1,
})

ProjectSchema.methods.getPreview = function () {
    return _.omit(this, ['description'])
}

ProjectSchema.methods.getExportData = function () {
    return {
        name: this.name || '',
        punchline: this.punchline || '',
        description: this.description || '',
        technologies: this.technologies.join(', ') || '',
        source: this.source || '',
        demo: this.demo || '',
        images: this.images.map(image => image.url).join(', ') || '',
        challenges: this.challenges.join(', ') || '',
        track: this.track || '',
        location: this.location || '',
        status: this.status || '',
        video: this.video || '',
    }
}

ProjectSchema.post('save', function (doc, next) {
    WebhookService.triggerWebhooks('Project', 'save', doc, this.event)
    next()
})

// DDC draft/publication state and optimistic edit version.
ProjectSchema.add({
    ddcSlot: {type: String},
    ddcEvidence: {type: mongoose.Schema.Types.Mixed},
    ddcJudgingLocked: {type: Boolean, default: false},
    ddcExcluded: {type: Boolean, default: false},
    ddcExclusionReason: {type: String},
    ddcPublicationStatus: {type: String, enum: ['draft','published']},
    ddcRevision: {type: Number, default: 0},
    ddcHistory: [{action: String, actor: String, revision: Number, note: String, at: Date}],
})
ProjectSchema.index({ddcSlot: 1}, {unique: true, sparse: true})
const Project = mongoose.model('Project', ProjectSchema)

module.exports = Project
