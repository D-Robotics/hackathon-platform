const crypto = require('crypto')

// Personal codes: the QR encodes DDC:U: plus 12 characters that people can read out and type.
// The alphabet leaves out 0/O and 1/I. 32^12 is about 60 bits, ample for a code that only
// organisers can resolve and that is always checked against the holder's face.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const LENGTH = 12
const VALIDITY_MS = 120 * 1000
const windowEnd = now => new Date((Math.floor(now / VALIDITY_MS) + 1) * VALIDITY_MS)
const PATTERN = new RegExp(`^[${ALPHABET}]{${LENGTH}}$`)
const newToken = () => Array.from({ length: LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')
const newBadge = () => ({ token: newToken(), expiresAt: windowEnd(Date.now()) })

// The token in a scanned or typed personal code: DDC:U:… as encoded in the QR, or the bare
// 12 characters typed by hand (any case; spaces and dashes ignored). Anything else gives ''.
function participantToken(raw) {
    const s = String(raw || '').trim()
    if (s.startsWith('DDC:U:')) return s.slice(6)
    const bare = s.replace(/[\s-]/g, '').toUpperCase()
    return PATTERN.test(bare) ? bare : ''
}

// One code per participant/event within a two-minute server-clock window aligned to :00.
// Opening a page mid-window does not restart the clock. Static and unaligned legacy
// codes are replaced; concurrent screens share the same code until the next boundary.
async function badgeFor(badges, event, user) {
    for (let attempt = 0; attempt < 5; attempt++) {
        let badge
        try { badge = (await badges.findOneAndUpdate({ event, user }, { $setOnInsert: newBadge() }, { upsert: true, returnDocument: 'after', includeResultMetadata: true })).value }
        catch (e) {
            if (e.code !== 11000) throw e
            // Either another request created it first, or the new token collided: read or retry.
            badge = await badges.findOne({ event, user })
            if (!badge) continue
        }
        const now = new Date(Date.now())
        if (PATTERN.test(badge.token) && badge.expiresAt?.getTime() === windowEnd(now.getTime()).getTime()) return { code: 'DDC:U:' + badge.token, expiresAt: badge.expiresAt.toISOString(), serverTime: now.toISOString() }
        // Compare-and-set: only one refresh wins when several requests see an expired code.
        try { await badges.updateOne({ _id: badge._id, token: badge.token }, { $set: newBadge() }) }
        catch (e) { if (e.code !== 11000) throw e }
    }
    throw Error('Could not issue a personal code')
}

// Only the current server-clock window is accepted, including transactional entry and
// checkout. Static/unaligned legacy codes are invalid even before their next refresh.
async function badgeFromCode(badges, event, raw, options = {}) {
    const token = participantToken(raw)
    if (!token) return null
    return badges.findOne({ event, token, expiresAt: windowEnd(Date.now()) }, options)
}

module.exports = { participantToken, badgeFor, badgeFromCode, PATTERN, VALIDITY_MS }
