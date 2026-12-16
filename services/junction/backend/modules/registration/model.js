const mongoose = require('mongoose')
const _ = require('lodash')
const {
    RegistrationStatuses,
    RegistrationTravelGrantStatuses,
} = require('@hackjunction/shared')
const AnswersSchema = require('@hackjunction/shared/schemas/Answers')
const TravelGrantDetailsSchema = require('@hackjunction/shared/schemas/TravelGrantDetails')
const ChecklistSchema = require('@hackjunction/shared/schemas/Checklist')
const updateAllowedPlugin = require('../../common/plugins/updateAllowed')
const WebhookService = require('../../common/services/webhook')
const { checklistItemsPhysical } = require('./checklists')

const RegistrationSchema = new mongoose.Schema({
    event: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
        required: true,
    },
    user: {
        type: String,
        required: true,
    },
    status: {
        type: String,
        default: RegistrationStatuses.asObject.pending.id,
        set(status) {
            this._previousStatus = this.status
            return status
        },
        enum: RegistrationStatuses.ids,
    },
    assignedTo: {
        type: String,
    },
    rating: {
        type: Number,
    },
    ratedBy: {
        type: String,
        required() {
            return !_.isEmpty(this.rating)
        },
    },
    tags: {
        type: [String],
        default: [],
    },
    checklist: {
        type: ChecklistSchema.mongoose,
        default: {
            items: checklistItemsPhysical(),
        },
    },
    answers: {
        type: AnswersSchema.mongoose,
        default: {},
    },
    travelGrant: {
        type: Number,
        set(amount) {
            this._previousGrant = this.travelGrant
            return amount
        },
    },
    travelGrantStatus: {
        type: String,
        default: RegistrationTravelGrantStatuses.asObject.not_submitted.id,
        enum: RegistrationTravelGrantStatuses.ids,
    },
    travelGrantDetails: {
        type: TravelGrantDetailsSchema.mongoose,
    },
    travelGrantComment: {
        type: String,
    },
    travelGrantAmount: {
        type: Number,
    },
    gavelLogin: {
        type: String,
    },
})

/* Only allow a single registration per event per user */
RegistrationSchema.index(
    {
        event: 1,
        user: 1,
    },
    {
        unique: true,
    },
)

RegistrationSchema.index({
    rating: 1,
    status: 1,
})

RegistrationSchema.index({
    assignedTo: 1,
})

RegistrationSchema.set('timestamps', true)
RegistrationSchema.plugin(updateAllowedPlugin, {
    blacklisted: ['__v', '_id', 'event', 'user', 'createdAt', 'updatedAt'],
})

RegistrationSchema.pre('save', function () {
    this._wasNew = this.isNew
})

RegistrationSchema.post('save', async function (doc) {
    if (this._previousStatus !== this.status) {
        const { UserProfile } = require('../user-profile/model')
        const profile = await UserProfile.findOne({ userId: doc.user })
        if (profile) {
            const entry = { registration: doc._id, event: doc.event, status: doc.status }
            const i = profile.registrations.findIndex(r => String(r.event) === String(doc.event))
            if (i < 0) profile.registrations.push(entry)
            else profile.registrations.set(i, entry)
            await profile.save()
        }
    }
    WebhookService.triggerWebhooks('Registration', 'save', doc, doc.event)

})

RegistrationSchema.index({ event: 1, user: 1 }, { unique: true })

RegistrationSchema.add({
    ddcApplication: { type: mongoose.Schema.Types.Mixed },
    ddcHistory: [{ action: String, actor: String, at: Date, reason: String, publicMessage: String, fromStatus: String, fromStage: String, toStatus: String, toStage: String }],
    // 筛选阶段（interview / waitlist）与面谈记录；status 仍为 pending
    ddcReview: { type: mongoose.Schema.Types.Mixed },
})

const Registration = mongoose.model('Registration', RegistrationSchema)
module.exports = Registration
