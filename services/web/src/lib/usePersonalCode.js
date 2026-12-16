import { useEffect, useState } from 'react'
import { ownPersonalCode as loadOwnCode } from './ddc'

// Each mounted view owns its timer. The server shares one current code across views.
export function usePersonalCode(loadCode = loadOwnCode) {
  const [view, setView] = useState({ code: '', remaining: 0, error: null })
  useEffect(() => {
    let stopped = false, pending = false, current = null, retryAt = 0
    const publish = () => {
      const remaining = current ? Math.max(0, Math.ceil((current.deadline - Date.now()) / 1000)) : 0
      if (!remaining) current = null
      const code = current?.code || ''
      setView(v => v.code === code && v.remaining === remaining ? v : { ...v, code, remaining })
    }
    const refresh = async () => {
      if (stopped || pending || document.hidden) return
      pending = true
      const started = Date.now()
      try {
        const badge = await loadCode()
        if (stopped) return
        // Use the server's remaining lifetime, subtracting the whole request duration
        // conservatively. A phone with the wrong clock still hides the code on time.
        const lifetime = Date.parse(badge?.expiresAt) - Date.parse(badge?.serverTime)
        const deadline = started + Math.min(120000, lifetime)
        if (!badge?.code || !Number.isFinite(deadline)) throw Error('Invalid personal code response')
        // A response received at the expiry boundary is never shown. Wait briefly for
        // server expiry before asking again, instead of treating it as a network failure.
        if (deadline <= Date.now()) { current = null; retryAt = Date.now() + 250; return }
        current = { code: badge.code, deadline }
        retryAt = 0
        setView({ code: current.code, remaining: Math.ceil((deadline - Date.now()) / 1000), error: null })
      } catch (error) {
        if (stopped) return
        retryAt = Date.now() + 5000
        setView(v => ({ ...v, error }))
      } finally {
        pending = false
        if (!stopped) publish()
      }
    }
    const tick = () => {
      if (document.hidden) return
      publish()
      if (!current && Date.now() >= retryAt) void refresh()
    }
    const resume = () => {
      current = null
      publish()
      if (!document.hidden) { retryAt = 0; void refresh() }
    }
    setView({ code: '', remaining: 0, error: null })
    void refresh()
    const timer = setInterval(tick, 250)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [loadCode])
  return view
}
