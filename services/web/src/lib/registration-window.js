export function renderRegistrationWindow(root, data, prefix, href, label, keep) {
 const ended = Date.parse(data.serverTime) >= Date.parse(data.end)
 const title = data.open ? '报名进行中' : ended ? '报名已结束' : '报名尚未开放'
 const heading = root.querySelector('#signupTitle')
 if (heading) heading.textContent = title
 const start = root.querySelector('[data-registration-start]')
 if (start && data.start) start.textContent = new Date(data.start).toLocaleDateString('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
 }).replace('/', '.')
 for (const link of root.querySelectorAll('[data-opening-link]')) {
  link.hidden = ended && !keep
  link.href = keep || data.open ? href || prefix + '/apply' : '#signup'
  const text = link.querySelector('[data-opening-label]') || link
  text.textContent = keep || data.open ? label || '开始报名' : title
 }
}
export function initRegistrationWindow({ publicPath = '', eventSlug, applicationHref, applicationLabel, keepWhenClosed }) {
 let data
 const controller = new AbortController()
 const update = () => {
  if (data) renderRegistrationWindow(document, data, publicPath, applicationHref?.(), applicationLabel?.(), keepWhenClosed?.())
 }
 window.addEventListener('ddc:navigation-updated', update)
 fetch(publicPath + '/api/ddc/events/' + encodeURIComponent(eventSlug) + '/registration-window', { signal: controller.signal })
  .then(response => response.json()).then(result => { data = result; update() }).catch(() => {})
 return () => {
  controller.abort()
  window.removeEventListener('ddc:navigation-updated', update)
 }
}
