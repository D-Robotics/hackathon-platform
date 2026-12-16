import { useCallback, useEffect, useState } from 'react'
import { registrationWindow } from './ddc'

const closed = { loading: false, galleryOpen: false, entryVisible: false, error: false }

// The server combines the event publication switch and gallery switch. Until that
// response arrives, links stay hidden; focus/settings changes also refresh open tabs.
export function useEventAvailability(enabled = true) {
  const [state, setState] = useState({ ...closed, loading: true })
  const [reloadTick, setReloadTick] = useState(0)
  const reload = useCallback(() => setReloadTick(tick => tick + 1), [])
  useEffect(() => {
    if (!enabled) { setState({ ...closed, loading: true }); return }
    let live = true, sequence = 0
    const check = () => {
      const current = ++sequence
      return Promise.resolve().then(registrationWindow).then(value => {
        if (live && current === sequence) setState({ loading: false, galleryOpen: value?.galleryOpen === true, entryVisible: value?.entryVisible === true, error: false })
      }).catch(() => { if (live && current === sequence) setState({ ...closed, error: true }) })
    }
    check()
    const timer = setInterval(check, 15000)
    const restore = event => { if (event.persisted) check() }
    window.addEventListener('focus', check)
    window.addEventListener('ddc:settings-updated', check)
    window.addEventListener('pageshow', restore)
    return () => {
      live = false; clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('ddc:settings-updated', check)
      window.removeEventListener('pageshow', restore)
    }
  }, [enabled, reloadTick])
  return { ...(enabled ? state : closed), reload }
}
