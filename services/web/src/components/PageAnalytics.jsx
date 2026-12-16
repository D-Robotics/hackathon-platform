import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'
import { useEventAvailability } from '../lib/use-event-availability'
import PageTitle from './PageTitle'
import { useSession } from '../session'
import { SITE_PATH, EVENT_SLUG } from '../lib/config'
import { TRACKED_PAGES, trackPageView } from '../lib/analytics'

export default function PageAnalytics() {
  const { pathname } = useLocation()
  const { session, loading, access, error, loggingOut } = useSession()
  const last = useRef({ path: null, counted: false })
  const { galleryOpen } = useEventAvailability(pathname === '/gallery')
  const publicPage = ['/gallery', '/results'].includes(pathname)
  const permitted = pathname === '/devices' ? ['confirmed', 'checkedIn'].includes(access?.status)
    : ['/team', '/project'].includes(pathname) ? access?.approved : true
  const roleRedirect = !publicPage && !['/me', '/account'].includes(pathname) &&
    (access?.admin || access?.staff || (pathname === '/apply' && access?.judge))
  // The site owns '/', and auth/permission redirects do not count as page views.
  const ready = (pathname !== '/gallery' || galleryOpen) && pathname !== '/' && TRACKED_PAGES.includes(pathname) && !loggingOut &&
    (publicPage || (!!session && !loading && !!access && !error && permitted && !roleRedirect))
  useEffect(() => {
    if (last.current.path !== pathname) last.current = { path: pathname, counted: false }
    const track = () => trackPageView({ publicPath: SITE_PATH, eventSlug: EVENT_SLUG, path: pathname })
    if (ready && !last.current.counted) { last.current.counted = true; track() }
    const restored = event => { if (event.persisted && ready) track() }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [pathname, ready])
  return <><PageTitle /><Outlet /></>
}
