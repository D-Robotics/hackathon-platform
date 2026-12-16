const { checklistItemsPhysical } = require('../registration/checklists')

// Native MongoDB writes do not apply the registration model's defaults.
module.exports = () => ({
    tags: [],
    checklist: { items: checklistItemsPhysical() },
    travelGrantStatus: 'not_submitted',
})
