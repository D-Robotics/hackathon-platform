// Organiser data exports, all offered from 活动设置. Each export fetches the whole event on its
// own, so it does not depend on the filters of any list page.
import { PUBLIC_PATH } from './config'
import { allPages, downloadCsv, listOf } from './csv'
import * as ddc from './ddc'
import * as flow from './flow'
import { formatDateTime, formatFull, personName } from './format'
import * as judging from './judging'
import * as material from './material'
import { listResourceClaims } from './resources'
import { STAFF_ROLES, normalRoles } from './permissions'
import { COMMANDS, summary } from './operations'

export const checkedInAt = a => [...(a.history || [])].reverse().find(h => h.action === 'checkedIn')?.at

// Every application with its answers; the server builds this CSV.
export const applications = () => ddc.exportApplications({})

// Confirmed and checked-in participants. Carries full phone numbers, hence organisers only.
export async function checkIn() {
  const rows = (await Promise.all(['confirmed', 'checkedIn'].map(status => allPages((page, limit) => ddc.checkInApplications({ status, page, limit }), 'applications')))).flat()
  downloadCsv('ddc-check-in', [['姓名', a => a.details?.name], ['学校 / 单位', a => a.details?.org], ['手机号', a => a.details?.phone], ['状态', a => (a.status === 'checkedIn' ? '已签到' : '待签到')], ['签到时间', a => formatFull(checkedInAt(a))]], rows)
}

// One row per team with its project (each team row carries it).
export async function teams() {
  const list = await allPages((page, limit) => flow.teams({ page, limit, withProject: 'true' }))
  const byTeam = Object.fromEntries(list.map(t => [t._id, t.project]))
  const projectState = p => (!p ? '未创建' : p.ddcPublicationStatus === 'published' ? '已提交' : '草稿')
  downloadCsv('ddc-teams', [['团队', t => t.name], ['队长', t => personName(t.ownerName)], ['成员', t => (t.members || []).map(m => personName(m.name)).join('、')], ['人数', t => t.count],
    ['团队状态', t => (t.complete || t.permanentLocked ? '已锁定' : '招募中')], ['作品', t => byTeam[t._id]?.name || ''], ['作品状态', t => projectState(byTeam[t._id])], ['作品更新时间', t => formatDateTime(byTeam[t._id]?.updatedAt)],
    ['作品编号', t => byTeam[t._id]?._id || t.projectId || ''],
    ['展厅链接', t => {
      const pid = byTeam[t._id]?._id || t.projectId
      return pid ? `${window.location.origin}${PUBLIC_PATH}/gallery/${pid}` : ''
    }]], list)
}

export async function results() {
  const rows = await listOf(judging.list, 'results/prelim')
  if (!rows.length) return 0
  const mean = g => `${g.group}：${g.mean == null ? '—' : Math.round(g.mean * 100) / 100}（${g.count}/${g.required}）`
  downloadCsv('ddc-prelim-results', [['名次', r => r.rank ?? ''], ['作品', r => r.name], ['各组均分', r => r.groups.map(mean).join('；')], ['总分', r => r.total ?? ''], ['完整', r => (r.complete ? '完整' : '未完成')]], rows)
  return rows.length
}

// Confirmed participants still without a team, to follow up before the deadline.
export async function unteamed() {
  const rows = await allPages((page, limit) => flow.unteamed({ page, limit }))
  downloadCsv('ddc-unteamed', [['姓名', r => r.name || r.user], ['学校 / 单位', r => r.org], ['手机号', r => r.phone], ['状态', r => (r.status === 'checkedIn' ? '已签到' : '已确认参赛')], ['已申请的团队', r => (r.appliedTo || []).join('、')]], rows)
  return rows.length
}

export async function members() {
  const [m, staff] = await Promise.all([ddc.members(), allPages((page, limit) => ddc.staffPermissions({ page, limit }))])
  const rows = [
    { role: '活动所有者', ...m.owner }, ...m.organisers.map(o => ({ role: '组织者', ...o })),
    ...staff.map(s => ({ role: '工作人员', ...s, detail: normalRoles(s.roles).map(r => STAFF_ROLES[r]).join('、') || '未授权' })),
    ...m.judges.map(j => ({ role: '初赛评委', ...j, detail: `${j.group} 组` })),
  ]
  downloadCsv('ddc-members', [['身份', r => r.role], ['姓名', r => personName(r.name) || r.user], ['账号', r => r.user || ''], ['邮箱', r => r.email || ''], ['权限或组别', r => r.detail || '']], rows)
  return rows.length
}

// The hardware operations log, newest first, as the 记录 tab reads it.
export async function operations() {
  const [people, models, list] = await Promise.all(['people', 'models', 'operations'].map(name => allPages((page, limit) => material.list(name, { page, limit }))))
  const dir = { person: id => personName(people.find(p => p.id === id)?.name) || id, model: id => models.find(m => m.id === id)?.name || '—' }
  downloadCsv('ddc-hardware-log', [['时间', o => formatFull(o.createdAt)], ['操作人', o => personName(o.actorName) || dir.person(o.actor)], ['操作', o => COMMANDS[o.command] || o.command], ['内容', o => summary(o, dir)]], list)
  return list.length
}

// Every hardware loan, open and closed, for reconciliation after the event.
export async function loans() {
  const [people, models, list] = await Promise.all(['people', 'models', 'loans'].map(name => allPages((page, limit) => material.list(name, { page, limit }))))
  const person = id => personName(people.find(p => p.id === id)?.name) || id
  const model = id => models.find(m => m.id === id)?.name || '—'
  const CONDITION = { normal: '完好归还', damaged: '损坏', lost: '丢失' }
  downloadCsv('ddc-loans', [['设备编号', l => l.assetCode], ['型号', l => model(l.modelId)], ['借用人', l => person(l.user)], ['团队', l => l.teamName], ['状态', l => (l.active ? '在借' : CONDITION[l.condition] || l.condition)], ['借出时间', l => formatFull(l.createdAt)], ['归还时间', l => formatFull(l.returnedAt)]], list)
}

export async function resources(resourceId) {
  const rows = []
  for (let page = 1; ; page++) {
    const result = await listResourceClaims({ resourceId, page, limit: 100 })
    rows.push(...result.claims)
    if (!result.claims.length || rows.length >= result.total) break
  }
  if (!rows.length) return 0
  downloadCsv('ddc-resources-claims', [
    ['资源名称', r => r.resourceTitle], ['合作方', r => r.provider], ['姓名', r => r.name],
    ['手机号', r => r.phone], ['邮箱', r => r.email], ['团队', r => r.teamName],
    ['首次领取时间', r => formatFull(r.firstOpenedAt)], ['最近访问时间', r => formatFull(r.lastOpenedAt)],
    ['访问次数', r => r.openCount],
  ], rows)
  return rows.length
}
