import { useEffect, useState } from 'react'

const editable = el => el?.matches?.('textarea:not([readonly]):not([disabled]), input:not([readonly]):not([disabled]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]):not([type=submit]):not([type=hidden]), select:not([disabled])')

// The visual viewport shrinks/pans when a mobile keyboard covers the layout viewport.
export function MobileViewport() {
  useEffect(() => {
    const viewport = window.visualViewport, root = document.documentElement
    let frame
    const update = () => {
      const height = viewport?.height ?? window.innerHeight
      const top = viewport?.offsetTop ?? 0
      root.style.setProperty('--visible-height', `${height}px`)
      root.style.setProperty('--visible-top', `${top}px`)
      root.style.setProperty('--keyboard-inset', `${Math.max(0, window.innerHeight - height - top)}px`)
    }
    const reveal = () => {
      update()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = document.activeElement
        if (!editable(el)) return
        const body = el.closest('.dialog__body'), rect = el.getBoundingClientRect()
        if (body) {
          const box = body.getBoundingClientRect()
          if (rect.bottom > box.bottom) body.scrollTop += rect.bottom - box.bottom + 12
          else if (rect.top < box.top) body.scrollTop += rect.top - box.top - 12
        } else if (window.matchMedia?.('(max-width: 760px)').matches) {
          const top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? window.innerHeight) - 64
          if (rect.bottom > bottom || rect.top < top) el.scrollIntoView({ block: 'center', behavior: 'auto' })
        }
      })
    }
    update()
    viewport?.addEventListener('resize', reveal)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', reveal)
    document.addEventListener('focusin', reveal)
    return () => {
      cancelAnimationFrame(frame)
      viewport?.removeEventListener('resize', reveal)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', reveal)
      document.removeEventListener('focusin', reveal)
      for (const key of ['--visible-height', '--visible-top', '--keyboard-inset']) root.style.removeProperty(key)
    }
  }, [])
  return null
}

export function KeyboardDismiss({ floating = false }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let frame
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = document.activeElement
        setVisible(!!(window.matchMedia?.('(max-width: 760px)').matches && editable(el) && (!floating || !el.closest('dialog'))))
      })
    }
    update()
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    window.addEventListener('resize', update)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('focusin', update); document.removeEventListener('focusout', update); window.removeEventListener('resize', update) }
  }, [floating])
  if (!visible) return null
  const dismiss = e => { document.activeElement?.blur(); e.currentTarget.closest('dialog, main')?.focus({ preventScroll: true }) }
  return <button type="button" className={`keyboard-dismiss${floating ? ' keyboard-dismiss--floating' : ''}`} onPointerDown={e => { e.preventDefault(); dismiss(e) }} onClick={dismiss}>收起键盘</button>
}

// Narrow screens use the existing modal rather than a preview below a long list.
export function useCompactViewport() {
  const [compact, setCompact] = useState(() => window.innerWidth <= 950)
  useEffect(() => {
    const update = () => setCompact(window.innerWidth <= 950)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return compact
}
