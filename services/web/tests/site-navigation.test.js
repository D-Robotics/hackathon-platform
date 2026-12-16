import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { setSession, clearSession, getSession } from '../src/lib/token'
import { clearReferral, hasInvalidReferralFor, referralCandidatesFor } from '../src/lib/referral-entry'
import { isConferenceEntry } from '../src/lib/conference-return'
import { initPlatformNavigation } from '../src/lib/platform-nav.js'
let controller
beforeEach(() => {
  clearSession()
  document.body.innerHTML = '<nav data-platform-nav></nav><div data-platform-account></div><a data-apply href="/dev/apply"><span data-apply-label>开始报名</span></a><a data-login href="#signup">注册 / 登录</a>'
})
afterEach(() => { controller?.dispose(); controller = null; clearSession(); vi.unstubAllGlobals() })
it('links visitors to registration', () => {
  controller = initPlatformNavigation({ publicPath: '/dev' })
  const links = [...document.querySelectorAll('nav a')].map(a => [a.textContent, a.getAttribute('href')])
  expect(links).toEqual([])
  expect(controller.keepOpeningLinkWhenClosed).toBe(false)
  expect(document.body.textContent).not.toContain('未登录');expect(document.body.textContent).toContain('注册 / 登录')
  expect(controller.applyHref).toBe('/dev/apply')
  expect(document.querySelector('[data-login]').getAttribute('href')).toBe('/dev/login?mode=login&next=%2Fhome')
})
it('uses the current account and backend permissions on the homepage', async () => {
  setSession({ token: 'real-user', provider: 'community', expiresAt: new Date(Date.now() + 3600000).toISOString() })
  vi.stubGlobal('fetch', vi.fn(async path => new Response(JSON.stringify(path.endsWith('/me')
    ? { id: 'community|123', name: '社区选手' }
    : { status: 'confirmed', approved: true, admin: false, staff: false, judge: false }))))
  controller = initPlatformNavigation({ publicPath: '/dev' })
  await waitFor(() => expect(document.body.textContent).toContain('社区选手'))
  expect(document.querySelector('a[href="/dev/team"]')).not.toBeNull()
  expect(document.querySelector('a[href="/dev/devices"]')).not.toBeNull()
  expect(controller.applyHref).toBe('/dev/me')
  expect(document.querySelector('[data-apply]').getAttribute('href')).toBe('/dev/me')
  expect(document.querySelector('[data-apply-label]').textContent).toBe('进入参赛工作台')
  expect(document.querySelector('[data-login]').getAttribute('href')).toBe('/dev/login?mode=login&next=%2Fhome')
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer real-user')
})
it('clears an invalid session and hides restricted links when the API rejects it', async () => {
  setSession({ token: 'expired-on-server', provider: 'community', expiresAt: new Date(Date.now() + 3600000).toISOString() })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
  controller = initPlatformNavigation({ publicPath: '/dev' })
  await waitFor(() => expect(getSession()).toBeNull())
  expect(document.body.textContent).not.toContain('未登录');expect(document.body.textContent).toContain('注册 / 登录')
  expect(document.querySelector('a[href="/dev/devices"]')).toBeNull()
})

it('keeps homepage links in dev even if the build omitted the public prefix', () => {
  window.history.replaceState(null, '', '/dev/')
  try {
    controller = initPlatformNavigation()
    expect(controller.applyHref).toBe('/dev/apply')
    expect(document.querySelector('[data-login]').getAttribute('href')).toBe('/dev/login?mode=login&next=%2Fhome')
    expect([...document.querySelectorAll('nav a')].every(a => new URL(a.href).pathname.startsWith('/dev/'))).toBe(true)
  } finally { window.history.replaceState(null, '', '/') }
})
it('consumes a captured ref in place so going back cannot restore a removed source', () => {
  clearReferral()
  window.history.replaceState({ navState: true }, '', '/dev/?ref=ab234567&channel=h5&source=3&uid=42#agenda')
  try {
    controller = initPlatformNavigation({ publicPath: '/dev' })
    const url = new URL(window.location.href)
    expect(url.searchParams.has('ref')).toBe(false)
    expect(url.searchParams.get('channel')).toBe('h5')
    expect(url.searchParams.get('source')).toBe('3')
    expect(url.searchParams.get('uid')).toBe('42')
    expect(url.hash).toBe('#agenda')
    expect(window.history.state).toEqual({ navState: true })
    expect(referralCandidatesFor(null).links).toEqual(['AB234567'])
    expect(isConferenceEntry()).toBe(true)
    // The applicant removes the attribution on /apply, then the browser back button
    // re-runs the homepage script against the same history entry.
    clearReferral()
    controller.dispose()
    controller = initPlatformNavigation({ publicPath: '/dev' })
    expect(referralCandidatesFor(null).links).toEqual([])
    expect(new URL(window.location.href).searchParams.has('ref')).toBe(false)
    expect(isConferenceEntry()).toBe(true)
  } finally {
    clearReferral()
    sessionStorage.removeItem('ddc:conference-entry:dev')
    window.history.replaceState(null, '', '/')
  }
})

it('consumes a malformed ref in place and leaves the invalid marker behind', () => {
  window.history.replaceState({ navState: true }, '', '/dev/?ref=not-a-code&keep=1#top')
  try {
    controller = initPlatformNavigation({ publicPath: '/dev' })
    const url = new URL(window.location.href)
    expect(url.searchParams.has('ref')).toBe(false)
    expect(url.searchParams.get('keep')).toBe('1')
    expect(url.hash).toBe('#top')
    expect(window.history.state).toEqual({ navState: true })
    expect(hasInvalidReferralFor(null)).toBe(true)
    expect(referralCandidatesFor(null)).toEqual({ manual: null, links: [] })
  } finally {
    clearReferral()
    window.history.replaceState(null, '', '/')
  }
})

it('consumes every ref value when a link carries several, without sending a candidate', () => {
  window.history.replaceState({ navState: true }, '', '/dev/?ref=ab234567&ref=zzzzzzzz&source=3')
  try {
    controller = initPlatformNavigation({ publicPath: '/dev' })
    const url = new URL(window.location.href)
    expect(url.searchParams.has('ref')).toBe(false)
    expect(url.searchParams.get('source')).toBe('3')
    expect(window.history.state).toEqual({ navState: true })
    expect(hasInvalidReferralFor(null)).toBe(true)
    expect(referralCandidatesFor(null)).toEqual({ manual: null, links: [] })
  } finally {
    clearReferral()
    window.history.replaceState(null, '', '/')
  }
})

it('keeps the conference logo destination while restoring the homepage account navigation', () => {
  document.body.insertAdjacentHTML('afterbegin', '<header id="siteHead"><a class="brand" data-conference-brand href="https://example.com" target="_blank" rel="noopener noreferrer"></a></header>')
  controller = initPlatformNavigation({ publicPath: '/dev' })
  const brand = document.querySelector('.brand')
  expect(brand.getAttribute('href')).toBe('https://example.com')
  expect(brand.getAttribute('target')).toBe('_blank')
})

it.each([
  ['pending', false, {}], ['accepted', false, {}], ['unregistered', false, {}],
  ['rejected', false, {}], ['confirmed', true, {}], ['checkedIn', true, {}],
  ['confirmed', false, { admin: true }], ['confirmed', false, { staff: true }], ['confirmed', false, { judge: true }],
])('shows the homepage personal code only for a confirmed participant: %s %j', async (status, visible, roles) => {
  setSession({ token: 'personal-code-test', provider: 'community', expiresAt: new Date(Date.now()+3600000).toISOString() })
  vi.stubGlobal('fetch', vi.fn(async path => new Response(JSON.stringify(path.endsWith('/me')
    ? { id: 'community|123', name: '资格验收用户' }
    : { approved: ['accepted','confirmed','checkedIn'].includes(status), status, ...roles }))))
  controller = initPlatformNavigation({ publicPath: '/dev' })
  await waitFor(() => expect(document.body.textContent).toContain('资格验收用户'))
  expect(!!document.querySelector('button.header-code')).toBe(visible)
  expect(!!document.querySelector('nav a[href="/dev/resources"]')).toBe(visible)
  expect(document.querySelector('a.header-inbox')).not.toBeNull()
})

it('waits for the public gallery flag and hides the gallery again when it closes', async () => {
  setSession({token:'gallery-user',provider:'community',expiresAt:new Date(Date.now()+3600000).toISOString()})
  vi.stubGlobal('fetch',vi.fn(async path=>new Response(JSON.stringify(path.endsWith('/me')?{id:'community|1',name:'展厅验收选手'}:{status:'pending',approved:false}))))
  controller=initPlatformNavigation({publicPath:'/dev'})
  await waitFor(()=>expect(document.body.textContent).toContain('展厅验收选手'))
  expect(document.querySelector('nav a[href="/dev/gallery"]')).toBeNull()
  controller.setGalleryOpen(true)
  expect(document.querySelector('nav a[href="/dev/gallery"]')).not.toBeNull()
  controller.setGalleryOpen(false)
  expect(document.querySelector('nav a[href="/dev/gallery"]')).toBeNull()
})

it.each([
  [{ admin: true }, '进入工作台', '/dev/admin/overview', true],
  [{ staff: true, permissions: { review: true } }, '进入工作台', '/dev/admin/applications', true],
  [{ judge: true }, '进入评审', '/dev/judging', true],
  [{ status: 'accepted' }, '确认参赛', '/dev/me', true],
  [{ status: 'confirmed' }, '进入参赛工作台', '/dev/me', true],
  [{ status: 'checkedIn' }, '进入参赛工作台', '/dev/me', true],
  [{ status: 'unregistered' }, '开始报名', '/dev/apply', false],
  [{ status: 'draft' }, '继续报名', '/dev/apply', false],
  [{ status: 'pending' }, '查看报名进度', '/dev/me', false],
  [{ status: 'rejected' }, '查看报名结果', '/dev/me', false],
])('resolves the homepage CTA for access %j', async (access, label, href, keepWhenClosed) => {
  setSession({ token: 'role-test', provider: 'community', expiresAt: new Date(Date.now() + 3600000).toISOString() })
  vi.stubGlobal('fetch', vi.fn(async path => new Response(JSON.stringify(
    path.endsWith('/me') ? { id: 'community|123', name: '角色测试用户' } : access
  ))))
  controller = initPlatformNavigation({ publicPath: '/dev' })
  await waitFor(() => expect(document.body.textContent).toContain('角色测试用户'))
  expect(controller.applyLabel).toBe(label)
  expect(controller.applyHref).toBe(href)
  expect(controller.keepOpeningLinkWhenClosed).toBe(keepWhenClosed)
})
