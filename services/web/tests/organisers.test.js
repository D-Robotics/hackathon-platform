import { describe, expect, it } from 'vitest'
import { organiserProblem } from '../src/pages/admin/memberParts'

describe('organiser list rules', () => {
  it('needs a new, short account id and at most 50 organisers', () => {
    expect(organiserProblem([], 'demo|a')).toBeNull()
    expect(organiserProblem([], '')).toMatch(/请填写/)
    expect(organiserProblem(['demo|a'], 'demo|a')).toMatch(/已在名单中/)
    expect(organiserProblem([], 'x'.repeat(201))).toMatch(/过长/)
    expect(organiserProblem(Array.from({ length: 50 }, (_, i) => 'u' + i), 'demo|b')).toMatch(/最多 50/)
  })
})
