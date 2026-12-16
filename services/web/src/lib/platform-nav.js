import { EVENT_SLUG, SITE_PATH } from './config'
import { captureConferenceEntry } from './conference-return'
import { captureReferral } from './referral-entry'
import { canUsePersonalCode, navigationLinks, staffHome } from './permissions'
import { getToken, clearSession } from './token'
import { openHomePersonalCode } from './home-personal-code'

function destination(access) {
 if (access.admin || access.staff) return [staffHome(access), '进入工作台', true]
 if (access.judge) return ['/judging', '进入评审', true]
 const routes = {
  draft: ['/apply', '继续报名', false], pending: ['/me', '查看报名进度', false],
  rejected: ['/me', '查看报名结果', false], accepted: ['/me', '确认参赛', true],
  confirmed: ['/me', '进入参赛工作台', true], checkedIn: ['/me', '进入参赛工作台', true],
 }
 return routes[access.status] || ['/apply', '开始报名', false]
}

export function initPlatformNavigation({ publicPath = SITE_PATH || (location.pathname.startsWith('/dev/') ? '/dev' : '') } = {}) {
 const url = new URL(location.href)
 captureConferenceEntry(url.search)
 if (url.searchParams.has('ref')) {
  captureReferral(url.search)
  url.searchParams.delete('ref')
  history.replaceState(history.state, '', url)
 }
 const nav = document.querySelector('[data-platform-nav]')
 const account = document.querySelector('[data-platform-account]')
 const base = publicPath + '/api/ddc/events/' + encodeURIComponent(EVENT_SLUG)
 const token = getToken()
 const controller = new AbortController()
 let gallery = false
 let access
 function link(path, label) {
  const anchor = document.createElement('a')
  anchor.href = publicPath + path
  anchor.textContent = label
  return anchor
 }
 function render() {
  nav?.replaceChildren(...navigationLinks(access, !!access)
   .filter(([path]) => gallery || path !== '/gallery')
   .map(([path, label]) => link(path, label)))
  const [path, label, keep] = destination(access || {})
  Object.assign(state, { applyHref: publicPath + path, applyLabel: label, keepOpeningLinkWhenClosed: keep })
  for (const el of document.querySelectorAll('[data-apply]')) el.href = state.applyHref
  for (const el of document.querySelectorAll('[data-apply-label]')) el.textContent = label
  window.dispatchEvent(new Event('ddc:navigation-updated'))
 }
 const state = {
  setGalleryOpen(open) { gallery = open; render() },
  dispose() { controller.abort() },
 }
 for (const el of document.querySelectorAll('[data-login]')) el.href = publicPath + '/login?mode=login&next=%2Fhome'
 render()
 async function read(path) {
  const response = await fetch(path, { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal })
  if (!response.ok) {
   if (response.status === 401 && token === getToken()) clearSession()
   throw new Error('Account unavailable')
  }
  return response.json()
 }
 if (token) Promise.all([read(publicPath + '/api/ddc/me'), read(base + '/access')]).then(([me, grants]) => {
  if (controller.signal.aborted || getToken() !== token) return
  access = grants
  render()
  const inbox = link('/me', '通知')
  inbox.className = 'header-inbox'
  account?.replaceChildren(link('/account', me.name), inbox)
  if (canUsePersonalCode(access)) {
   const button = document.createElement('button')
   button.className = 'header-code'
   button.textContent = '个人码'
   button.onclick = () => openHomePersonalCode({ endpoint: base + '/personal-code', token, name: me.name })
   account?.append(button)
  }
 }).catch(() => { /* Keep guest navigation if the session cannot be loaded. */ })
 return state
}
