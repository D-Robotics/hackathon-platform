import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import ThemeToggle from '../src/components/ThemeToggle'

afterEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme })

it('starts light, switches to dark and back, and remembers the choice', async () => {
  render(<ThemeToggle />)
  const button = screen.getByRole('button', { name: '深色模式' })
  expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(document.documentElement.dataset.theme).toBeUndefined()
  await userEvent.click(button)
  expect(button).toHaveAttribute('aria-pressed', 'true')
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem('ddc.theme')).toBe('dark')
  await userEvent.click(button)
  expect(document.documentElement.dataset.theme).toBeUndefined()
  expect(localStorage.getItem('ddc.theme')).toBe('light')
})

it('opens in the theme stored earlier', () => {
  localStorage.setItem('ddc.theme', 'dark')
  render(<ThemeToggle />)
  expect(screen.getByRole('button', { name: '深色模式' })).toHaveAttribute('aria-pressed', 'true')
})

it('keeps desktop and mobile controls in sync when switching between them', async () => {
  render(<><ThemeToggle /><ThemeToggle /></>)
  const [desktop, mobile] = screen.getAllByRole('button', { name: '深色模式' })
  await userEvent.click(mobile)
  expect(desktop).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(desktop)
  expect(mobile).toHaveAttribute('aria-pressed', 'false')
  expect(document.documentElement.dataset.theme).toBeUndefined()
})
