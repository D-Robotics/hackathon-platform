import { beforeEach, expect, it } from 'vitest'
import { acknowledgeReferral, captureReferral, clearReferral, hasInvalidReferralFor, normalizeReferral, referralCandidates, referralCandidatesFor, scopeReferral } from '../src/lib/referral-entry'
import { captureConferenceEntry, conferenceUidFor, conferenceReturnUrl } from '../src/lib/conference-return'
beforeEach(() => sessionStorage.clear())
it('normalizes legacy hex and short codes case-insensitively while rejecting confusing input', () => {
  expect(normalizeReferral(' abcdef0123456789 ')).toBe('abcdef0123456789')
  expect(normalizeReferral('ABCDEF0123456789')).toBe('abcdef0123456789')
  expect(normalizeReferral('7kq2m9rt')).toBe('7KQ2M9RT')
  expect(normalizeReferral(' 7KQ2M9RT ')).toBe('7KQ2M9RT')
  // The short alphabet drops 0/1/I/L/O so codes stay easy to type; anything else is invalid.
  for (const bad of ['7OQ2M9RT', '7LQ2M9RT', '7IQ2M9RT', '70Q2M9RT', '71Q2M9RT', '7KQ2M9R', '7KQ2M9RTX', 'bad', '']) expect(normalizeReferral(bad)).toBeNull()
  expect(normalizeReferral(null)).toBeNull()
})
it('keeps the latest link through navigation; new links take precedence and clearing stays cleared', () => {
  captureReferral('?ref=aaaaaaaaaaaaaaaa'); captureReferral(''); captureReferral('?ref=bad'); captureReferral('?ref=7kq2m9rt')
  expect(referralCandidatesFor(null).links).toEqual(['7KQ2M9RT', 'aaaaaaaaaaaaaaaa'])
  captureReferral('?ref=bbbbbbbbbbbbbbbb')
  expect(referralCandidates('demo|one')).toEqual(['bbbbbbbbbbbbbbbb', '7KQ2M9RT', 'aaaaaaaaaaaaaaaa'])
  captureReferral('?ref=aaaaaaaaaaaaaaaa')
  expect(referralCandidates('demo|one')).toEqual(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', '7KQ2M9RT'])
  // A claim the server confirmed consumes the tab's candidates: the code lives on the
  // server now, and neither a retry nor a submit may replay it from this cache.
  scopeReferral('demo|one'); acknowledgeReferral('demo|one')
  expect(referralCandidates('demo|one')).toEqual([])
  clearReferral(); expect(referralCandidates('demo|one')).toEqual([])
})
it('never hands one account’s claimed candidates to another account in the same tab', () => {
  captureReferral('?ref=aaaaaaaaaaaaaaaa')
  scopeReferral('demo|one'); acknowledgeReferral('demo|one')
  expect(referralCandidates('demo|one')).toEqual([])
  expect(referralCandidates('community|2')).toEqual([])
  expect(referralCandidates(undefined)).toEqual([])
  // A fresh anonymous capture rebinds to whichever account opens the form next.
  captureReferral('?ref=bbbbbbbbbbbbbbbb')
  scopeReferral('community|2')
  expect(referralCandidates('community|2')).toEqual(['bbbbbbbbbbbbbbbb'])
  expect(referralCandidates('demo|one')).toEqual([])
})
it('keeps H5 return separately from the partner link and binds it to the logged-in account', () => {
  captureConferenceEntry('?channel=h5&source=2&uid=123&ref=aaaaaaaaaaaaaaaa')
  captureReferral('?channel=h5&source=2&uid=123&ref=aaaaaaaaaaaaaaaa')
  captureConferenceEntry(''); captureReferral('')
  expect(referralCandidates('community|123')).toEqual(['aaaaaaaaaaaaaaaa'])
  expect(conferenceUidFor('community|123')).toBe('123')
  expect(conferenceUidFor('community|456')).toBeUndefined()
  expect(conferenceReturnUrl('community|123')).toBe('https://example.com/event?source=2&uid=123')
})
it('reads the legacy array storage as anonymous and scopes it to the logged-in account only', () => {
  // What the previous release stored: a plain array of captured hex codes.
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify(['abcdef0123456789', 'not-a-code']))
  expect(referralCandidatesFor(null)).toEqual({ manual: null, links: ['abcdef0123456789'] })
  scopeReferral('community|1')
  expect(referralCandidates('community|1')).toEqual(['abcdef0123456789'])
  // The next account in the same tab never inherits the first account's claimed code.
  expect(referralCandidates('community|2')).toEqual([])
  expect(referralCandidates(undefined)).toEqual([])
})
it('captures a legacy hex link in any case and stores it lowercase', () => {
  captureReferral('?ref=ABCDEF0123456789')
  expect(referralCandidatesFor(null).links).toEqual(['abcdef0123456789'])
  captureReferral('?ref=abcdef0123456789')
  expect(referralCandidatesFor(null).links).toEqual(['abcdef0123456789'])
})
it('marks malformed or ambiguous ref entries invalid without storing a candidate', () => {
  // No ref argument at all changes nothing; only a present-but-unusable ref marks.
  captureReferral('')
  expect(hasInvalidReferralFor(null)).toBe(false)
  expect(referralCandidatesFor(null)).toEqual({ manual: null, links: [] })
  captureReferral('?ref=bad')
  expect(hasInvalidReferralFor(null)).toBe(true)
  expect(referralCandidatesFor(null)).toEqual({ manual: null, links: [] })
  // Several ref values are ambiguous even when one of them parses; none is stored.
  captureReferral('?ref=7kq2m9rt&ref=zzzzzzzz')
  expect(hasInvalidReferralFor(null)).toBe(true)
  expect(referralCandidatesFor(null).links).toEqual([])
  // The anonymous marker binds to whichever account opens the form next, then stays theirs.
  scopeReferral('demo|one')
  expect(hasInvalidReferralFor('demo|one')).toBe(true)
  expect(hasInvalidReferralFor('community|2')).toBe(false)
  expect(hasInvalidReferralFor(undefined)).toBe(false)
})
it('a fresh valid link clears the invalid marker and clearReferral removes it', () => {
  captureReferral('?ref=bad')
  expect(hasInvalidReferralFor(null)).toBe(true)
  captureReferral('?ref=7kq2m9rt')
  expect(hasInvalidReferralFor(null)).toBe(false)
  expect(referralCandidatesFor(null).links).toEqual(['7KQ2M9RT'])
  captureReferral('?ref=bad')
  clearReferral()
  expect(hasInvalidReferralFor(null)).toBe(false)
  expect(referralCandidatesFor(null)).toEqual({ manual: null, links: [] })
})
it('a bound account’s invalid marker never reaches the next account in the same tab', () => {
  captureReferral('?ref=bad')
  scopeReferral('demo|one')
  expect(hasInvalidReferralFor('demo|one')).toBe(true)
  // A later broken visit stays on the claiming account's entry instead of leaking.
  captureReferral('?ref=also-bad')
  expect(hasInvalidReferralFor('demo|one')).toBe(true)
  expect(hasInvalidReferralFor('community|2')).toBe(false)
  // A valid link starts a fresh anonymous attribution without the old marker.
  captureReferral('?ref=aaaaaaaaaaaaaaaa')
  expect(hasInvalidReferralFor('demo|one')).toBe(false)
  expect(hasInvalidReferralFor(null)).toBe(false)
  expect(referralCandidatesFor(null).links).toEqual(['aaaaaaaaaaaaaaaa'])
})
it('migrates the legacy array storage without an invalid marker and keeps its links', () => {
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify(['abcdef0123456789', 'not-a-code']))
  expect(hasInvalidReferralFor(null)).toBe(false)
  captureReferral('?ref=bad')
  expect(hasInvalidReferralFor(null)).toBe(true)
  expect(referralCandidatesFor(null)).toEqual({ manual: null, links: ['abcdef0123456789'] })
})
it('treats a bound cache without the pending flag as already claimed and never replays it', () => {
  // What the previous release wrote once a claim succeeded: a bound entry, no flag.
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify({ user: 'community|1', manual: null, links: ['abcdef0123456789'] }))
  expect(referralCandidates('community|1')).toEqual([])
  expect(referralCandidatesFor(null).links).toEqual([])
  expect(hasInvalidReferralFor('community|1')).toBe(false)
  // A stale invalid marker from the old release is equally consumed.
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify({ user: 'community|1', manual: null, links: [], invalid: true }))
  expect(hasInvalidReferralFor('community|1')).toBe(false)
  // Actively opening a new invitation link on that old device starts a fresh capture.
  captureReferral('?ref=7kq2m9rt')
  expect(referralCandidates('community|1')).toEqual(['7KQ2M9RT'])
  scopeReferral('community|1') // the binding keeps the entry pending
  expect(referralCandidates('community|1')).toEqual(['7KQ2M9RT'])
  expect(referralCandidates('community|2')).toEqual([])
})
it('acknowledgeReferral consumes only its own or anonymous entries and keeps others’', () => {
  captureReferral('?ref=7kq2m9rt')
  scopeReferral('demo|one')
  acknowledgeReferral('community|2') // another account's pending entry is left untouched
  expect(referralCandidates('demo|one')).toEqual(['7KQ2M9RT'])
  acknowledgeReferral('demo|one')
  expect(referralCandidates('demo|one')).toEqual([])
  // An anonymous capture is consumed by whichever account claims it next.
  captureReferral('?ref=aaaaaaaaaaaaaaaa')
  acknowledgeReferral('community|2')
  expect(referralCandidates('community|2')).toEqual([])
  expect(referralCandidates('demo|one')).toEqual([])
})

it('ignores a legacy manually typed code and uses only captured invitation links', () => {
  sessionStorage.setItem('ddc:partner-referral:prod', JSON.stringify({ user: 'community|1', manual: 'bbbbbbbbbbbbbbbb', links: ['7KQ2M9RT'], pending: true }))
  expect(referralCandidates('community|1')).toEqual(['7KQ2M9RT'])
})
