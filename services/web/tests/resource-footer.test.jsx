import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import ResourceFooter, { HANDBOOK_URL } from '../src/components/ResourceFooter'
it('opens the handbook in a new tab and links to the submission guide', () => {
  render(<MemoryRouter basename="/dev" initialEntries={['/dev/admin/overview']}><ResourceFooter /></MemoryRouter>)
  const handbook = screen.getByRole('link', { name: '选手手册' })
  expect(handbook).toHaveAttribute('href', HANDBOOK_URL)
  expect(handbook).toHaveAttribute('target', '_blank')
  expect(handbook).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByRole('link', { name: '作品提交指南' })).toHaveAttribute('href', '/dev/project/guide')
})
