import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Results from '../src/pages/public/Results'
import { results } from '../src/lib/ddc'

vi.mock('../src/components/Shell', () => ({ Page: ({ children }) => children }))
vi.mock('../src/lib/ddc', () => ({ results: vi.fn() }))

it.each([[true, true], [true, false], [false, true], [false, false]])(
  'public table shows rank %s and score %s', async (showRank, showScore) => {
    results.mockResolvedValue({ publicFields: { showRank, showScore }, pagination: { total: 1 },
      results: [{ project: 'one', name: 'Alpha', rank: 1, total: 90 }] })
    render(<Results />)
    const row = (await screen.findByText('Alpha')).closest('tr')
    expect(row.classList.contains('results__top')).toBe(showRank)
    expect(!!screen.queryByText('名次')).toBe(showRank)
    expect(!!screen.queryByText('总分')).toBe(showScore)
    expect(!!screen.queryByText('1')).toBe(showRank)
    expect(!!screen.queryByText('90')).toBe(showScore)
  })
