import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { publicGuidesEnabled } from '../src/lib/guides.js'
const state = vi.hoisted(() => ({ enabled: false }))
vi.mock('../src/lib/config', () => ({ SITE_HOME:'/dev/', PUBLIC_GUIDES_ENABLED:false, get HANDBOOK_ENABLED() { return state.enabled } }))
import ResourceFooter from '../src/components/ResourceFooter'
afterEach(() => { state.enabled = false })
it('opens guides for formal and dev builds, with explicit overrides', () => {
  expect(publicGuidesEnabled()).toBe(true)
  expect(publicGuidesEnabled({ publicPath: '' })).toBe(true)
  expect(publicGuidesEnabled({ publicPath: '/dev' })).toBe(true)
  expect(publicGuidesEnabled({ publicPath: '/dev/' })).toBe(true)
  expect(publicGuidesEnabled({ testMode: true })).toBe(true)
  expect(publicGuidesEnabled({ publicPath: '/dev', enabled: 'false' })).toBe(false)
  expect(publicGuidesEnabled({ publicPath: '', enabled: 'true' })).toBe(true)
})
it('renders no resource footer or links when closed', () => {
  const { container } = render(<MemoryRouter><ResourceFooter /></MemoryRouter>)
  expect(container).toBeEmptyDOMElement()
})
it('keeps the handbook and contact channels available independently of submission guides', () => {
  state.enabled = true
  render(<MemoryRouter><ResourceFooter /></MemoryRouter>)
  expect(screen.getByRole('link', { name: /选手手册/ })).toHaveAttribute('href', 'https://example.com/handbook')
  expect(screen.queryByRole('link', { name: /作品提交指南/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '活动话题群' }))
  expect(screen.getByAltText('活动黑客松话题群二维码')).toBeVisible()
})
