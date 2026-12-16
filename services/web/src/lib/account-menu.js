// Shared account disclosure for the static homepage and React workspace.
export function createAccountMenu({ me, access, accountHref, homeHref, onLogout }) {
  const root = document.createElement('details'); root.className = 'account-menu'
  const summary = document.createElement('summary'); summary.className = 'account-menu__trigger'; summary.textContent = (me.name || '我的账号') + ' ▾'; summary.setAttribute('aria-label', '账号菜单：' + (me.name || '我的账号'))
  const panel = document.createElement('div'); panel.className = 'account-menu__panel'
  const name = document.createElement('strong'); name.textContent = me.name || '社区用户'
  const id = document.createElement('span'); id.className = 'account-menu__id'; id.textContent = '平台 User ID：' + (me.id || '')
  const identity = document.createElement('span'); identity.className = 'account-menu__id'
  const roles = [(access?.owner ? '活动所有者' : access?.admin ? '组织方' : ''), access?.staff && '工作人员', access?.judge && '评委', access?.approved && '参赛者'].filter(Boolean)
  identity.textContent = '身份：' + (roles.length ? roles.join(' · ') : '普通用户')
  const idRow = document.createElement('div'); idRow.className = 'account-menu__identity'
  const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'account-menu__copy'; copy.textContent = '复制'; copy.setAttribute('aria-label', '复制 User ID'); copy.disabled = !me.id
  const feedback = document.createElement('span'); feedback.className = 'account-menu__id'; feedback.setAttribute('role', 'status')
  copy.onclick = async () => { try { await navigator.clipboard.writeText(me.id); feedback.textContent = '已复制' } catch { feedback.textContent = '复制失败，请选中 User ID 手动复制' } }
  idRow.append(id, copy); panel.append(name, identity, idRow, feedback)
  if (me.email) { const email = document.createElement('span'); email.className = 'account-menu__id'; email.textContent = me.email; panel.append(email) }
  for (const [label, href] of [['进入个人中心', accountHref]]) { const a = document.createElement('a'); a.textContent = label; a.href = href; panel.append(a) }
  const out = document.createElement('button'); out.type = 'button'; out.textContent = '退出登录'; out.dataset.logout = '';  out.onclick = async () => { out.disabled = true; await onLogout() }; panel.append(out)
  root.append(summary, panel)
  let hoverOpened = false
  const close = () => { hoverOpened = false; root.open = false }
  const outside = e => { if (!root.contains(e.target)) close() }
  const escape = e => { if (e.key === 'Escape' && root.open) { close(); summary.focus() } }
  root.onmouseenter = () => { if (window.matchMedia?.('(hover: hover)').matches && !root.open) { hoverOpened = true; root.open = true } }
  root.onmouseleave = () => { if (window.matchMedia?.('(hover: hover)').matches) close() }
  summary.onclick = e => { if (hoverOpened && root.open) { hoverOpened = false; e.preventDefault() } }
  const focusout = e => { if (e.relatedTarget && !root.contains(e.relatedTarget)) close() }
  root.addEventListener('focusout', focusout)
  document.addEventListener('pointerdown', outside); root.addEventListener('keydown', escape)
  return { element: root, dispose() { root.removeEventListener('focusout', focusout); document.removeEventListener('pointerdown', outside); root.removeEventListener('keydown', escape) } }
}
