// Staff roles an organiser can grant. 'material' is the role from before the hardware split;
// the API reads it as 硬件管理 until the migration has rewritten it.
export const STAFF_ROLES = { applicationReviewer: '报名审核', checkin: '签到', hardwareOperator: '硬件借还', hardwareManager: '硬件管理' }
const LEGACY = { material: 'hardwareManager' }
export const normalRoles = roles => {
  const list = roles.map(r => LEGACY[r] || r)
  return Object.keys(STAFF_ROLES).filter(r => list.includes(r) && !(r === 'hardwareOperator' && list.includes('hardwareManager')))
}
export const staffHome = access => access?.admin ? '/admin/overview' : access?.permissions?.review ? '/admin/applications' : access?.permissions?.checkin ? '/admin/check-in' : access?.permissions?.material ? '/admin/materials' : '/me'
export const can = (access, permission) => !!access?.admin || (permission !== 'admin' && !!access?.staff && !!access?.permissions?.[permission])

// The personal code exists only for ordinary participants who confirmed attendance (or already
// checked in); accepted-but-unconfirmed, unregistered and any admin/staff/judge have none.
export const canUsePersonalCode = access => access?.approved === true && ['confirmed', 'checkedIn'].includes(access.status) && !access?.admin && !access?.staff && !access?.judge

// Shared by the activity homepage and the participant workspace. Grants always come from /access.
export function navigationLinks(access, signedIn) {
  const gallery = ['/gallery', '项目展示']
  if (!signedIn) return [gallery]
  if (access?.admin || access?.staff) return [[staffHome(access), '管理工作台'], ...(access?.judge ? [['/judging', '评审任务']] : []), gallery]
  if (access?.judge) return [['/judging', '评审任务'], gallery]
  if (access?.approved) return [['/me', '我的报名'], ['/team', '团队管理'], ...(['confirmed', 'checkedIn'].includes(access.status) ? [['/devices', '硬件实验室'], ['/resources', '参赛资源']] : []), ['/project', '我的作品'], gallery]
  const draft = !access?.status || ['unregistered', 'incomplete', 'draft'].includes(access.status)
  return [...(draft ? [] : [['/me', '我的报名']]), gallery]
}

export const needsApplication = access => !access?.admin && !access?.staff && !access?.judge && (!access?.status || ['unregistered', 'incomplete', 'draft'].includes(access.status))

// Shared homepage/workbench destinations.
export function platformLinks(access) {
 const links = navigationLinks(access, true).map(([path, label]) => [path, path === '/team' ? '我的团队' : label])
 if (!access?.admin && !access?.staff && !access?.judge && !links.some(([path]) => path === '/me')) links.unshift([needsApplication(access) ? '/apply' : '/me', '我的报名'])
 return links
}
