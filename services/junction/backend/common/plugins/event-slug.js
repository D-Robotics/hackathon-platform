const { callbackify } = require('node:util')
const speakingurl = require('speakingurl')

// Event URLs retain the existing speakingurl rules and slug_history format.
// The former plugin used callback pre-hooks, which Mongoose 9 no longer accepts.
const slugify = value => speakingurl(value, { custom: { "'": '' } })
const nonblank = value => typeof value === 'string' && value.trim().length > 0

async function uniqueSlug(Model, id, value) {
    const base = slugify(value)
    if (!nonblank(base)) throw new Error('Slug was missing or blank')
    let candidate = base, suffix = 0
    while (await Model.countDocuments({ _id: { $ne: id }, slug: candidate })) {
        candidate = slugify(`${base}-${++suffix}`)
    }
    return candidate
}

module.exports = function eventSlug(schema) {
    schema.add({
        slug: { type: String, index: true, unique: true, required: true, trim: true, set: slugify },
        slug_history: [{ type: String, index: true }],
    })
    schema.pre('validate', async function () {
        this.slug = await uniqueSlug(this.constructor, this._id, nonblank(this.slug) ? this.slug : this.name)
        this.slug_history = [...new Set([...(this.slug_history || []), this.slug])]
    })
    schema.statics.getUniqueSlug = function (id, value) { return uniqueSlug(this, id, value) }
    schema.statics.getUniqueSlugCallback = callbackify(schema.statics.getUniqueSlug)
}
