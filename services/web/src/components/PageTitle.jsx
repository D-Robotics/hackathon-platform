import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { pageTitle } from '../lib/page-title'

// Keeps document.title in step with the route: Hackathon Platform · 我的报名.
export default function PageTitle() {
  const { pathname } = useLocation()
  useEffect(() => { document.title = pageTitle(pathname) }, [pathname])
  return null
}
