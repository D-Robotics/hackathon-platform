import ResourceFooter from './ResourceFooter'
import { KeyboardDismiss } from './MobileViewport'
import ThemeToggle from './ThemeToggle'
import { Icon } from './ReferenceVisuals'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router'
import logo from '../assets/mark.svg'
import { errorMessage } from '../lib/api'
import { can, canUsePersonalCode, staffHome, platformLinks } from '../lib/permissions'
import { SITE_PATH, SITE_HOME } from '../lib/config'
import { useSession } from '../session'
import { useEventAvailability } from '../lib/use-event-availability'
import { Alert, Loading } from './ui'
import AccountMenu from './AccountMenu'
import { PersonalCodeButton } from './codes'

// Ordered as the event runs. 报名审核 also stays highlighted on an application's detail page.
const adminGroups = [['活动', ['/admin/overview', '/admin/traffic', '/admin/applications', '/admin/referrals', '/admin/check-in', '/admin/teams', '/admin/resources']], ['硬件实验室', ['/admin/materials']], ['评审', ['/admin/judging']], ['配置', ['/admin/members', '/admin/settings']]]
const navIcons = { overview: 'grid', traffic: 'chart', applications: 'file', referrals: 'team', guardians: 'user', 'check-in': 'scan', teams: 'team', materials: 'chip', resources: 'chip', judging: 'trophy', members: 'user', settings: 'settings' }
const adminNav = [['/admin/overview', '总览'], ['/admin/traffic', '访问统计'], ['/admin/applications', '报名审核', false, '/admin/applications/'], ['/admin/referrals', '合作伙伴链接'], ['/admin/check-in', '现场签到'], ['/admin/teams', '团队与作品'], ['/admin/resources', '参赛资源'], ['/admin/materials', '硬件实验室'], ['/admin/judging', '评审'], ['/admin/members', '成员与权限'], ['/admin/settings', '活动设置']]

export function Topbar({ minimal = false, onAuthIntent, hideApply = false }) {
  const startAuth = () => { onAuthIntent?.() }
  const { session, me, access, logout, unread } = useSession()
  const location = useLocation()
  const { galleryOpen, entryVisible: registrationOpen } = useEventAvailability()
  const [scrolled, setScrolled] = useState(window.scrollY > 24)
  const menu = useRef(null)
  const admin = !!access?.admin, staff = !!access?.staff
  const sections = admin ? adminNav : staff ? adminNav.filter(([to]) => (['/admin/applications', '/admin/traffic'].includes(to) && can(access, 'review')) || (to === '/admin/check-in' && can(access, 'checkin')) || (to === '/admin/materials' && can(access, 'material'))) : []
  // The sidebar turns the page into a full-width console; the bar follows that geometry instead of
  // the participant column, so the wordmark and the account name stay on the page's own edges.
  const management = !!sections.length && location.pathname.startsWith('/admin/')
  const links = me ? platformLinks(access).filter(([path]) => (path !== '/apply' || registrationOpen) && (path !== '/gallery' || galleryOpen)) : []
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => { menu.current?.close?.(); document.body.style.overflow = '' }, [location.pathname, location.search, location.hash])
  useEffect(() => () => { document.body.style.overflow = '' }, [])
  const navLink = ([to, label, end, also]) => <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive || (to === '/admin/overview' && location.pathname.startsWith('/admin/')) || (also && location.pathname.startsWith(also)) ? 'active' : undefined)}>{label}</NavLink>
  return <>
    <header className={`topbar brand-header${scrolled ? ' is-solid' : ''}`} data-auth-state={me ? 'member' : 'guest'} data-layout={management ? 'management' : 'page'}>
      <div className="head-inner">
        <a className="brand topbar__brand" href={SITE_HOME} aria-label="Hackathon Platform首页"><img className="platform-mark" src={logo} alt="Hackathon Platform" /></a>
        <nav className="platform-nav" aria-label="黑客松系统">{!minimal && links.map(navLink)}</nav>
        <div className="head-actions topbar__user">
          <ThemeToggle />
          {me && <><PersonalCodeButton className="header-code"><Icon name="scan" /><span>个人码</span></PersonalCodeButton><NavLink className="header-inbox" to="/account#messages" aria-label={unread ? `消息，${unread} 条未读` : "消息"}><Icon name="bell" />{unread > 0 && <em>{unread}</em>}</NavLink></>}
          {me && <AccountMenu me={me} access={access} accountHref={import.meta.env.BASE_URL + 'account'} homeHref={SITE_HOME} onLogout={async () => { const revoked = await logout(); window.location.assign(revoked === false ? import.meta.env.BASE_URL + 'login' : SITE_PATH + '/') }} />}
          {!me && !session && <><NavLink className="head-login" to="/login?mode=login&next=%2Faccount" onClick={e => { if (onAuthIntent) e.preventDefault(); startAuth() }}>注册 / 登录</NavLink>{!hideApply && registrationOpen && <NavLink className="header-apply" to="/apply" onClick={startAuth}>立即报名</NavLink>}</>}
          {me && <button type="button" className="menu-btn" aria-label="打开菜单" onClick={() => { menu.current.showModal(); document.body.style.overflow = 'hidden' }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>}
        </div>
      </div>
    </header>
    <dialog className="brand-mobile-menu" ref={menu} onCancel={() => { document.body.style.overflow = '' }} onClose={() => { document.body.style.overflow = '' }}>
      <div className="brand-mobile-menu__top"><b>我的黑客松</b><div className="brand-mobile-menu__tools"><ThemeToggle /><button className="btn btn--ghost" onClick={() => menu.current.close()}>关闭菜单</button></div></div>
      <nav aria-label="移动端导航">{links.map(navLink)}</nav>
      {!!sections.length && <nav aria-label="后台模块">{sections.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}</nav>}
    </dialog>
    {!!sections.length && location.pathname.startsWith('/admin/') && <aside className="workspace-sidebar" aria-label="后台导航">{adminGroups.map(([title, paths]) => { const items = sections.filter(([to]) => paths.includes(to)); return items.length > 0 && <section className="workspace-sidebar__group" key={title}><h2>{title}</h2>{items.map(([to, label, end, also]) => <NavLink key={to} to={to} end={end} className={({isActive}) => isActive || (also && location.pathname.startsWith(also)) ? 'active' : undefined}><Icon name={navIcons[to.split('/').pop()]} /><span>{label}</span></NavLink>)}</section> })}</aside>}
  </>
}

export function Page({ children, wide, className = '' }) {
  const access = useSession()?.access
  const location = useLocation()
  const management = (access?.admin || access?.staff) && location.pathname.startsWith('/admin/')
  return <main tabIndex={-1} className={`page ${wide ? 'page--wide' : ''} ${management ? 'page--management' : ''} ${className}`}>{children}<ResourceFooter /><KeyboardDismiss floating /></main>
}

// Requires a login; `admin` restricts to event organisers, otherwise to applicants.
export function RequireAuth({ admin = false, workspace = false, account = false, judging = false }) {
  const { session, loading, me, access, error, logout, loggingOut } = useSession()
  const location = useLocation()
  if (loggingOut) return <Page><Loading>正在退出…</Loading></Page>
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  if (loading || (!me && !error)) return <><Topbar /><Page><Loading /></Page></>
  if (error) {
    return (
      <Page>
        <Alert tone="danger" title="无法加载账号信息" action={<button className="btn btn--ghost btn--sm" onClick={async () => { await logout(); window.location.assign(SITE_PATH + '/') }}>返回首页</button>}>{errorMessage(error)}</Alert>
      </Page>
    )
  }
  if (workspace && !access.admin && !access.staff) return <Navigate to="/me" replace />
  if (judging) return <><Topbar /><Outlet /></>
  const personal = ['/me', '/staff-invite', '/judge-invite'].includes(location.pathname)
  if (!account && !workspace && !admin && !personal && access.staff && !(access.judge && location.pathname.startsWith('/judging'))) return <Navigate to={staffHome(access)} replace />
  if (admin && !access.admin) return <Navigate to="/me" replace />
  if (!account && !workspace && !admin && !personal && access.admin) return <Navigate to={staffHome(access)} replace />
  if (location.pathname === '/apply' && (access.admin || access.staff || access.judge)) return <Navigate to="/me" replace />
  return <><Topbar /><Outlet /></>
}

export function RequirePermission({ permission, children }) {
  const { access } = useSession()
  if (!can(access, permission)) return <Page><Alert tone="danger" title="无权访问此模块">当前账号没有此模块的权限。<NavLink to={staffHome(access)}>返回工作台</NavLink></Alert></Page>
  return children || <Outlet />
}

export function AdminHome({ children }) {
  const { access } = useSession()
  const location = useLocation()
  return access?.admin ? <Navigate to={`/admin/applications${location.search}${location.hash}`} replace /> : <Navigate to={staffHome(access)} replace />
}

// Team and project pages need an accepted application (the API answers 403 otherwise).
export function RequireApproved() {
  const { access } = useSession()
  if (!access?.approved) return <Navigate to="/me" replace />
  return <Outlet />
}

// These modules require a confirmed ordinary participant.
export function RequireConfirmed() {
  const { access } = useSession()
  if (!canUsePersonalCode(access)) return <Navigate to="/me" replace />
  return <Outlet />
}

// Public pages (gallery, results): no login needed; logged-in users keep their usual navigation.
export function PublicLayout() {
  return <><Topbar /><Outlet /></>
}

export function Home() {
  const { session, loading, access, loggingOut } = useSession()
  if (loggingOut) return <Page><Loading>正在退出…</Loading></Page>
  if (!session) return <Navigate to="/login" replace />
  if (loading || !access) return <Page><Loading /></Page>
  return <Navigate to="/account" replace />
}
