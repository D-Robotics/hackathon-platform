import { download, fetchBlob, get, upload, write } from './api'
import { EVENT_SLUG } from './config'

// Teams, projects and attachments (/api/event-flow). Every action goes through
// POST /actions/{command} with an Idempotency-Key; projects also carry `revision`.
const base = `/api/event-flow/events/${encodeURIComponent(EVENT_SLUG)}`
const query = params => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  return q.size ? '?' + q : ''
}
const act = (command, data) => write('POST', `${base}/actions/${command}`, data)

export const approveProjectGallery = (projectId, approved, revision) => act('project.approveGallery', { projectId, approved, ...(revision !== undefined ? { revision } : {}) })
export const checkGithub = source => write('POST', `${base}/github/check`, { source })
export const projectReadme = (id, round) => get(`${base}/projects/${encodeURIComponent(id)}/readme${query({ round })}`)
export const state = () => get(`${base}/state`)
export const teams = params => get(`${base}/teams${query(params)}`)
export const projects = params => get(`${base}/projects${query(params)}`)
// Confirmed participants in no team, with contact details (organisers only).
export const unteamed = params => get(`${base}/unteamed${query(params)}`)
export const projectFiles = params => get(`${base}/project-files${query(params)}`)

// recruitment (招募方向) and memberRoles [{user, role}] (分工) are optional; omitted
// fields keep their current value, so callers only send what changed.
export const createTeam = (name, description, recruitment = '') => act('team.create', { name, description, ...(recruitment.trim() ? { recruitment: recruitment.trim() } : {}) })
export const editTeam = (teamId, name, description, extra = {}) => {
  const { recruitment, memberRoles } = extra
  return act('team.edit', {
    teamId, name, description,
    ...(recruitment !== undefined ? { recruitment } : {}),
    ...(memberRoles !== undefined ? { memberRoles } : {}),
  })
}
export const lockTeam = (teamId, locked) => act('team.lock', { teamId, locked })
// Admin only, also allowed after the team is locked. An empty code clears the booth.
export const setBooth = (teamId, code, zone = '') => act('team.setBooth', { teamId, code, zone })
export const applyToTeam = (teamId, message, extra = {}) => act('team.apply', { teamId, message, ...(extra.switchFromTeamId ? { switchFromTeamId: extra.switchFromTeamId, confirmSwitch: extra.confirmSwitch === true } : {}) })
export const teamConversations = params => get(`${base}/team-conversations${query(params)}`)
export const conversationMessages = (id, params) => get(`${base}/team-conversations/${encodeURIComponent(id)}/messages${query(params)}`)
export const openTeamConversation = (teamId, applicantUser) => act('message.open', { teamId, ...(applicantUser ? { applicantUser } : {}) })
export const openTeamMemberConversation = (teamId, memberUser) => act('message.open', { teamId, memberUser })
export const sendTeamMessage = (conversationId, body, options) => write('POST', `${base}/actions/message.send`, { conversationId, body }, options)
export const readTeamConversation = (conversationId, throughSeq) => act('message.read', { conversationId, throughSeq })
export const cancelApplication = teamId => act('team.cancel', { teamId })
export const acceptMember = (teamId, user) => act('team.accept', { teamId, user })
export const rejectMember = (teamId, user) => act('team.reject', { teamId, user })
export const transferCaptain = (teamId, user) => act('team.transfer', { teamId, user })
export const leaveTeam = teamId => act('team.leave', { teamId })
// Organisers only: remove a member (not the captain) or disband the team with any draft project.
export const removeMember = (teamId, user) => act('team.removeMember', { teamId, user })
export const disbandTeam = teamId => act('team.disband', { teamId })

export const saveProject = (form, revision) => act('project.save', { ...form, revision })
export const submitProject = revision => act('project.submit', { revision })
export const removeFile = (fileId, revision) => act('project.removeFile', { fileId, revision })

export function uploadFile(projectId, revision, file) {
  const form = new FormData()
  form.append('projectId', projectId)
  form.append('revision', String(revision))
  form.append('file', file)
  return upload(`${base}/files`, form)
}
export const downloadFile = (id, name) => download(`${base}/files/${id}`, name, 'application/octet-stream')
// An attached image for an in-page preview; the server sends every file as octet-stream.
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
export const fileBlob = (id, name) => fetchBlob(`${base}/files/${id}`, IMAGE_TYPES[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream')
