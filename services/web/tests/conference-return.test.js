import { beforeEach, expect, it, vi } from 'vitest'
import { captureConferenceEntry, conferenceReturnUrl, isConferenceEntry, conferenceUidFor } from '../src/lib/conference-return'
beforeEach(() => sessionStorage.clear())
it('preserves the original source and numeric UID through login and builds the vendor return URL', () => {
  captureConferenceEntry('?channel=h5&source=2&uid=2114981882281582593')
  expect(isConferenceEntry()).toBe(true)
  expect(conferenceReturnUrl('community|2114981882281582593')).toBe('https://example.com/event?source=2&uid=2114981882281582593')
})
it('returns a different source unchanged rather than overwriting it with 4', () => {
  captureConferenceEntry('?channel=h5&source=3&uid=12345')
  expect(conferenceReturnUrl('community|12345')).toBe('https://example.com/event?source=3&uid=12345')
})
it('does not return a UID different from the current community account', () => {
  captureConferenceEntry('?channel=h5&source=1&uid=12345')
  expect(conferenceReturnUrl('community|999')).toBeNull()
  expect(conferenceReturnUrl('demo|status-new')).toBeNull()
})
it('requires valid and unambiguous vendor parameters', () => {
  for (const q of ['?channel=h5&source=7&uid=123', '?channel=h5&source=1&uid=abc', '?channel=h5&source=1&source=2&uid=123', '?channel=h5&source=1&uid=123&uid=456', '?from=conference']) {
    captureConferenceEntry(q); expect(isConferenceEntry()).toBe(false)
  }
})
it('keeps the conference journey when returning to the homepage without parameters', () => {
  captureConferenceEntry('?channel=h5&source=1&uid=12345'); captureConferenceEntry('')
  expect(conferenceReturnUrl('community|12345')).toContain('source=1')
})

it.each(['pc', 'h5', 'H5'])('offers a generic conference return for %s with literal null parameters', channel => {
  captureConferenceEntry(`?channel=${channel}&source=null&uid=null`)
  expect(isConferenceEntry()).toBe(true)
  expect(conferenceReturnUrl('community|42')).toBe('https://example.com/event/')
  expect(conferenceUidFor('community|42')).toBeUndefined()
  captureConferenceEntry('')
  expect(conferenceReturnUrl('community|42')).toBe('https://example.com/event/')
})
it('accepts an entry with no tracking parameters without inventing identity data', () => {
  captureConferenceEntry('?channel=pc')
  expect(conferenceReturnUrl('community|42')).toBe('https://example.com/event/')
  expect(conferenceUidFor('community|42')).toBeUndefined()
})
it('keeps real identity checks on a PC entry', () => {
  captureConferenceEntry('?channel=pc&source=2&uid=42')
  expect(conferenceReturnUrl('community|42')).toContain('source=2&uid=42')
  expect(conferenceReturnUrl('community|99')).toBeNull()
})
it('does not classify direct visitors as conference entrants', () => {
  captureConferenceEntry('')
  expect(isConferenceEntry()).toBe(false)
  expect(conferenceReturnUrl('community|42')).toBeNull()
})
it.each(['pc','H5'])('captures %s tracking before routing a direct registration link to login', async channel => {
  vi.resetModules()
  window.history.replaceState({ marker: true }, '', `/dev/apply?channel=${channel}&source=null&uid=null`)
  try {
    await import('../src/lib/registration-entry-capture')
    expect(window.location.pathname + window.location.search).toBe('/dev/apply')
    expect(window.history.state).toEqual({ marker: true })
    expect(isConferenceEntry()).toBe(true)
    expect(conferenceReturnUrl('community|42')).toBe('https://example.com/event/')
  } finally { window.history.replaceState(null, '', '/') }
})

it('reads a valid conference entry saved before this deployment', () => {
  sessionStorage.setItem('ddc:conference-entry:prod', JSON.stringify({source:'2',uid:'42'}))
  expect(conferenceReturnUrl('community|42')).toBe('https://example.com/event?source=2&uid=42')
})
it('rejects duplicate conference channels rather than retaining an older entry', () => {
  captureConferenceEntry('?channel=h5&source=2&uid=42')
  captureConferenceEntry('?channel=pc&channel=h5&source=null&uid=null')
  expect(isConferenceEntry()).toBe(false)
})
