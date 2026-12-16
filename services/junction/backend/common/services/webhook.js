const { postWebhook } = require('../../modules/event-flow/ssrf-guard')
const mongoose = require('mongoose')
const logger = require('../../misc/logger')

const WebhookService = {
    triggerWebhooks: async (
        triggerResource,
        triggerAction,
        triggerData,
        eventId,
    ) => {
        if (process.env.DDC_WEBHOOKS_ENABLED !== 'true') return
        try {
            const webhooks = await WebhookService._loadEventWebhooks(eventId)
                .then(hooks => hooks.filter(hook =>
                    hook.enabled &&
                    hook.action === triggerAction &&
                    hook.resource === triggerResource,
            ))

            if (!webhooks || !webhooks.length) {
                return
            }

            webhooks.forEach(async webhook => {
                try {
                    await postWebhook(webhook.url, triggerData)
                    logger.info(`Triggered webhook: ${webhook.name}: ${triggerResource}-${triggerAction}-${eventId}`)
                } catch (e) {
                    logger.error(
                        `Error triggering webhook: ${webhook.name}: ${triggerResource}-${triggerAction}-${eventId}: `,
                        e.message,
                    )
                }
            })
        } catch (e) {
            logger.error(
                `Error triggering webhooks for ${triggerResource}-${triggerAction}-${eventId}: `,
                e.message,
            )
        }
    },

    _loadEventWebhooks: async eventId => {
        const event = await mongoose.model('Event').findById(eventId)
        return event.webhooks
    },
}
module.exports = WebhookService
