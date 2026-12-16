import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import ApplicationText from '../src/components/ApplicationText'
it('opens URLs in new tabs while preserving prose, punctuation and line breaks', () => {
  const text = '作品：https://github.com/example/demo。\n演示 (https://example.com/demo_(v2))，以及 https://example.com/?a=1&b=2。'
  const { container } = render(<ApplicationText>{text}</ApplicationText>)
  const links = screen.getAllByRole('link')
  expect(links.map(a => a.getAttribute('href'))).toEqual(['https://github.com/example/demo', 'https://example.com/demo_(v2)', 'https://example.com/?a=1&b=2'])
  for (const a of links) { expect(a).toHaveAttribute('target', '_blank'); expect(a).toHaveAttribute('rel', 'noopener noreferrer') }
  expect(container.textContent).toBe(text)
})
it('renders unsafe protocols and HTML as plain text', () => {
  const { container } = render(<ApplicationText>{'javascript:alert(1) data:text/html,test <img src=x onerror=alert(1)> https://'}</ApplicationText>)
  expect(screen.queryByRole('link')).toBeNull()
  expect(container.querySelector('img')).toBeNull()
})
