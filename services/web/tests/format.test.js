import { describe, expect, it } from 'vitest'
import { formatFull, fromLocalInput, toLocalInput } from '../src/lib/format'

describe('Beijing time everywhere', () => {
  it('shows and enters times in Beijing time whatever the viewer time zone', () => {
    expect(toLocalInput('2030-10-20T04:00:00.000Z')).toBe('2030-10-20T12:00')
    expect(fromLocalInput('2030-10-20T12:00')).toBe('2030-10-20T04:00:00.000Z')
    expect(fromLocalInput('2030-12-31T23:59')).toBe('2030-12-31T15:59:00.000Z')
    expect(fromLocalInput(toLocalInput('2030-03-01T16:30:00.000Z'))).toBe('2030-03-01T16:30:00.000Z')
    expect(formatFull('2030-10-20T16:30:00.000Z')).toBe('2030/10/21 00:30')
    expect(fromLocalInput('')).toBeNull(); expect(fromLocalInput('tomorrow')).toBeNull(); expect(toLocalInput(null)).toBe('')
  })
})
