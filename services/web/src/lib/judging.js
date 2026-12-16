import { get, write } from './api'
import { EVENT_SLUG } from './config'

// Judging (/api/event-flow judge.* commands) plus invitations and results publication (/api/ddc).
// Scores carry the version that was read; every write has an Idempotency-Key.
const slug = encodeURIComponent(EVENT_SLUG)
const flow = `/api/event-flow/events/${slug}`
const ddc = `/api/ddc/events/${slug}`
const query = params => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  return q.size ? '?' + q : ''
}
const act = (command, data) => write('POST', `${flow}/actions/judge.${command}`, data)

export const CRITERIA_MAX = [30, 25, 20, 15, 10]
export const GROUPS = ['A', 'B', 'C', 'D', 'E', 'F']
export const SCORE_STATUS = { missing: '未评', draft: '已暂存', submitted: '已提交', recused: '未评' }
export const SCORE_TONE = { missing: 'draft', draft: 'pending', submitted: 'confirmed', recused: 'draft' }

const paths = { prelimResults: 'results/prelim' }
export const list = (name, params) => get(`${flow}/${paths[name] || name}${query(params)}`)
// Organiser progress view: one row per judge per project (page/size, filters round/status/group/q/project/judge).
export const tasks = params => get(`${flow}/judging/tasks${query(params)}`)

// Judges
export const score = (projectId, version, scores, comment, submit) => act('score', { projectId, round: 'prelim', version, scores, comment, submit })
export const acceptInvitation = (token, transfer) => write('POST', `${ddc}/judges/invitations/accept`, { token, ...(transfer ? { transfer } : {}) })
// What a live invitation offers ({ group, recipientLabel, expiresAt }); INVITATION_INVALID otherwise.
export const previewInvitation = token => write('POST', `${ddc}/judges/invitations/preview`, { token })

// Organisers: judges and preliminary assignments
export const assignRole = (user, group, transfer) => act('assignRole', { user, group, ...(transfer ? { transfer } : {}) })
// Only before the judge has any task or score, like changing group.
export const removeRole = user => act('removeRole', { user })
export const assignProject = (projectId, groups) => act('assignProject', { projectId, round: 'prelim', groups })
// items: [{ projectId, groups }], all assigned in one transaction (or none).
export const assignProjects = items => act('assignProjects', { round: 'prelim', items })
// Two groups per project, spreading projects evenly: each takes the two ready groups with the
// fewest projects so far (`counts`: projects per group already assigned), letter order on ties.
export function rotateGroups(ready, counts, n) {
  const load = Object.fromEntries(ready.map(g => [g, counts[g] || 0]))
  return Array.from({ length: n }, () => {
    const pair = [...ready].sort((a, b) => load[a] - load[b] || a.localeCompare(b)).slice(0, 2).sort()
    for (const g of pair) load[g]++
    return pair
  })
}
export const excludeProject = (projectId, excluded, reason) => act('excludeProject', { projectId, excluded, reason })
export const replaceJudge = (projectId, user, replacement, reason) => act('replace', { projectId, round: 'prelim', user, replacement, reason })
export const reopenScore = (projectId, user, reason) => act('reopen', { projectId, round: 'prelim', user, reason })
export const closeRound = round => act('close', { round })
export const openRound = (round, reason) => act('openRound', { round, reason })

export function trimmedMean(totals) {
  if (!totals.length) return null
  const kept = totals.length >= 3 ? [...totals].sort((a, b) => a - b).slice(1, -1) : totals
  return Math.round(total(kept) / kept.length * 100) / 100
}

// Organisers: invitations and publication
export const invitations = params => get(`${ddc}/judges/invitations${query(params)}`)
export const invite = (recipientLabel, group) => write('POST', `${ddc}/judges/invitations`, { recipientLabel, group })
export const revokeInvitation = id => write('POST', `${ddc}/judges/invitations/${id}/revoke`, {})
export const publication = () => get(`${ddc}/results/settings`)
export const publish = (round, published, version, publicFields) => write('PUT', `${ddc}/results/publication`, { round, published, version, publicFields })

export const total = scores => (scores || []).reduce((a, b) => a + b, 0)
export const validScores = scores => scores.length === 5 && scores.every((v, i) => Number.isInteger(v) && v >= 0 && v <= CRITERIA_MAX[i])

// ---- 展位 (V13) ----
// The assignment's own `booth` is the CURRENT booth (an object, or null once the
// organiser clears it) and always wins; only legacy assignments without the field
// fall back to the frozen snapshot. `a.booth || a.snapshot.booth` would wrongly
// resurrect a cleared booth, so the own-property check is explicit.
const currentBooth = task => (task && Object.prototype.hasOwnProperty.call(task, 'booth') ? task.booth : task?.snapshot?.booth) || null
export const boothOf = task => (currentBooth(task)?.code || '').trim()
export const boothZoneOf = task => (currentBooth(task)?.zone || '').trim()
// What the page renders: null when there is no current booth — never a stale snapshot.
export const boothView = task => {
  const b = currentBooth(task)
  const code = (b?.code || '').trim()
  return code ? { code, zone: (b?.zone || '').trim() } : null
}

// Natural order for booth codes: A2 before A10. Tasks without a booth sort last,
// by project name; no route optimisation beyond this fixed ordering.
export function compareBooth(a, b) {
  const x = boothOf(a), y = boothOf(b)
  if (x && y && x !== y) return naturalCode(x, y)
  if (x !== y) return x ? -1 : 1
  return (a.snapshot.name || '').localeCompare(b.snapshot.name || '', 'zh-CN')
}
function naturalCode(x, y) {
  const xa = x.match(/\d+|[^\d]+/g) || [], ya = y.match(/\d+|[^\d]+/g) || []
  for (let i = 0; i < Math.max(xa.length, ya.length); i++) {
    if (xa[i] === undefined) return -1
    if (ya[i] === undefined) return 1
    const xn = Number(xa[i]), yn = Number(ya[i])
    if (Number.isInteger(xn) && Number.isInteger(yn) && xn !== yn) return xn - yn
    if (xa[i] !== ya[i]) return xa[i] < ya[i] ? -1 : 1
  }
  return 0
}

export function halfForJudge(task, judgeGroup) {
  if (task?.half === 1 || task?.half === 2) return task.half
  if (judgeGroup && Array.isArray(task?.groups)) {
    const idx = task.groups.indexOf(judgeGroup)
    if (idx === 0) return 1
    if (idx === 1) return 2
  }
  return null
}

// Zone filter options, derived from the actual assigned booths only.
export const boothZones = tasks => [...new Set(tasks.map(boothZoneOf).filter(Boolean))]
export const sortBooth = (tasks, judgeGroup) => [...tasks].sort((a, b) => {
  if (judgeGroup) {
    const ha = halfForJudge(a, judgeGroup), hb = halfForJudge(b, judgeGroup)
    if (ha && hb && ha !== hb) return ha - hb
  }
  return compareBooth(a, b)
})
