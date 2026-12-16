// Self-service routes must not serialize the full registration model. New
// internal fields stay private unless explicitly added to this public view.
const fields = [
    '_id', 'event', 'user', 'status', 'answers', 'checklist',
    'travelGrant', 'travelGrantStatus', 'travelGrantDetails',
    'travelGrantComment', 'travelGrantAmount', 'gavelLogin',
    'createdAt', 'updatedAt',
]

module.exports = registration => {
    if (!registration) return registration
    const row = typeof registration.toObject === 'function'
        ? registration.toObject({ getters: false, virtuals: false, transform: false })
        : registration
    return Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]))
}
