import { useEffect, useState } from 'react'
import { saveTheme, storedTheme } from '../lib/theme'

// Switches the platform between the site's light look and the dark one; pressed means dark.
export default function ThemeToggle() {
  const [theme, setTheme] = useState(storedTheme)
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  const dark = theme === 'dark'
  const toggle = () => { const next = dark ? 'light' : 'dark'; saveTheme(next); setTheme(next) }
  return (
    <button type="button" className="theme-toggle" aria-label="深色模式" aria-pressed={dark} title={dark ? '切换到浅色' : '切换到深色'} onClick={toggle}>
      {dark
        ? <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="3.6" /><path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" /></svg>
        : <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M16.5 12.2A6.8 6.8 0 0 1 7.8 3.5a6.8 6.8 0 1 0 8.7 8.7Z" /></svg>}
    </button>
  )
}
