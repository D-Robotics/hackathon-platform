import { download, get, post, write } from './api'
import { EVENT_SLUG, GALLERY_API_ORIGIN } from './config'

const base = `/api/ddc/events/${encodeURIComponent(EVENT_SLUG)}`
const galleryBase = GALLERY_API_ORIGIN || base
const galleryOpts = GALLERY_API_ORIGIN ? { auth: false, absolute: true } : { auth: false }
const query = params => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  return q.size ? '?' + q : ''
}

// Writes take the version that was read, and api.write adds a fresh Idempotency-Key.
// Callers that retry a failed operation themselves pass the same `key` back.
export const projectReadme = id => get(`${galleryBase}/gallery/${encodeURIComponent(id)}/readme`, galleryOpts)
export const ownPersonalCode = () => get(`${base}/personal-code`)
export const registrationWindow = () => get(`${base}/registration-window`, { auth: false })
export const access = () => get(`${base}/access`)
export const application = () => get(`${base}/application`)
export const confirmedGroup = () => get(`${base}/confirmed-group`)
export const referrals = () => get(`${base}/referrals`)
// Partner links: names come back with `existing` flags so a repeated name is reported, not duplicated.
export const createReferrals = (names, category = 'external_partner') => write('POST', `${base}/referrals`, { names, category })
export const setReferralStatus = (code, disabled) => write('POST', `${base}/referrals/status`, { code, disabled })
export const setReferralCategory = (code, category) => write('POST', `${base}/referrals/category`, { code, category })
// The applicant's own referral state: read the account's current claim (cross-device
// recovery) and claim a captured invitation link to this account. Invalid or disabled
// links are rejected here and simply attribute nothing.
export const referralPending = () => get(`${base}/referrals/pending`)
export const claimReferral = code => write('PUT', `${base}/referrals/claim`, { code })
// Organisers correct or clear a submitted application's partner attribution (audited).
export const correctReferral = (id, code, version) => write('POST', `${base}/applications/${encodeURIComponent(id)}/referral`, { code, version })
export const guardian = () => get(`${base}/guardian`)
export const requestGuardian = phone => write('PUT', `${base}/guardian`, {ageGroup:'未满 14 岁', phone})
export const guardians = params => get(`${base}/guardians${query(params)}`)
export const decideGuardian = (id, body) => write('POST', `${base}/guardians/${encodeURIComponent(id)}/decision`, body)
export const saveDraft = (form, version, key) => write('PUT', `${base}/draft`, { ...form, version }, { key })
export const submit = (form, version, attribution = {}) => write('POST', `${base}/submit`, { ...form, ...attribution, consent: true, version })
export const confirm = version => write('POST', `${base}/confirm`, { version })
export const withdraw = version => write('POST', `${base}/withdraw`, { version })
export const decline = version => write('POST', `${base}/decline`, { version })

export const notifications = params => get(`${base}/notifications${query(params)}`)
export const readNotification = id => write('POST', `${base}/notifications/${id}/read`, {})
export const privateMessages = (user, params) => get(`${base}/messages${query({ ...params, user })}`)
export const sendPrivateMessage = (user, body, key) => write('POST', `${base}/messages`, { user, body }, { key })

export const checkInApplications = params => get(`${base}/check-in/applications${query(params)}`)
// { total, status: { pending, … }, stage: { initial, interview, waitlist } } under the search q.
export const checkInCounts = params => get(`${base}/check-in/counts${query(params)}`)
export const staffPermissions = params => get(`${base}/staff${query(params)}`)
export const findStaffAccounts = q => get(`${base}/staff/accounts${query({ q })}`)
export const transferPreview = user => get(`${base}/members/transfer-preview${query({ user })}`)
export const saveStaffPermissions = (user, roles, version, transfer) => write('PUT', `${base}/staff`, { user, roles, version, ...(transfer ? { transfer } : {}) })
// Members page: owner, organisers and judges for reference; invitations are single-use links with a recipient label.
export const members = () => get(`${base}/members`)
export const memberStatistics = params => get(`${base}/members/statistics${query(params)}`)
export const trafficStatistics = params => get(`${base}/traffic${query(params)}`)
export const loginUsers = params => get(`${base}/members/logins${query(params)}`)
export const overview = () => get(`${base}/overview`)
export const staffInvitations = params => get(`${base}/staff/invitations${query(params)}`)
export const inviteStaff = (recipientLabel, roles) => write('POST', `${base}/staff/invitations`, { recipientLabel, roles })
export const revokeStaffInvite = id => write('POST', `${base}/staff/invitations/${id}/revoke`, {})
export const acceptStaffInvite = (token, transfer) => write('POST', `${base}/staff/invitations/accept`, { token, ...(transfer ? { transfer } : {}) })
export const previewStaffInvitation = token => post(`${base}/staff/invitations/preview`, { token })
// Event owner only: create an organiser invitation link, delete a staff grant or a player's application.
export const inviteOrganiser = recipientLabel => write('POST', `${base}/organisers/invitations`, { recipientLabel })
export const removeStaff = (user, version, details = {}) => write('POST', `${base}/staff/remove`, { user, version, ...details })
export const players = params => get(`${base}/members/players${query(params)}`)
export const deletePlayer = (id, version) => write('POST', `${base}/players/${id}/delete`, { version })

export const applications = params => get(`${base}/applications${query(params)}`)
export const applicationCounts = params => get(`${base}/applications/counts${query(params)}`)
export const applicationDetail = id => get(`${base}/applications/${encodeURIComponent(id)}`)
export const applicationNeighbors = (id, params) => get(`${base}/applications/${encodeURIComponent(id)}/neighbors${query(params)}`)
export const exportApplications = params => download(`${base}/applications/export${query(params)}`, `ddc-applications-${new Date().toISOString().slice(0, 10)}.csv`)
export const review = (id, decision, version, details = {}) => write('POST', `${base}/review/${id}`, { decision, version, ...details })
export const setRecommendation = (id, recommended, reason, decision = 'accepted') => write('PUT', `${base}/review/${id}/recommendation`, { recommended, ...(recommended ? { decision } : {}), ...(reason === undefined ? {} : { reason }) })
export const reopenReview = (id, version, details) => write('POST', `${base}/review/${id}/reopen`, { version, ...details })
// One decision for many pending applications: items [{ id, version }]; all or none.
export const reviewBatch = (items, decision, details = {}) => write('POST', `${base}/review-batch`, { items, decision, ...details })
// Organisers withdraw an accepted or confirmed applicant who did not come (reason required).
export const cancelParticipation = (id, version, details) => write('POST', `${base}/review/${id}/cancel`, { version, ...details })
export const restoreParticipation = (id, version, details) => write('POST', `${base}/review/${id}/restore`, { version, ...details })
// Notes are appended atomically; the API ignores version for them.
export const addNote = (id, text) => write('POST', `${base}/review/${id}/notes`, { text })
// Only the note's author may edit or delete it.
export const editNote = (id, noteId, text) => write('PUT', `${base}/review/${id}/notes/${encodeURIComponent(noteId)}`, { text })
export const deleteNote = (id, noteId) => write('DELETE', `${base}/review/${id}/notes/${encodeURIComponent(noteId)}`, {})
export const checkIn = (id, version) => write('POST', `${base}/applications/${id}/check-in`, { version, identityChecked: true })
export const undoCheckIn = (id, version, reason) => write('POST', `${base}/applications/${id}/check-in/undo`, { version, reason })
// Read-only: resolves a scanned personal code to the application (POST keeps the code out of URLs).
// A live personal code checks a confirmed participant in at once; anyone already checked in comes back with ok: false.
export const scanCheckIn = code => write('POST', `${base}/check-in/scan`, { code })
export const personalCode = id => get(`${base}/applications/${id}/personal-code`)

export const settings = () => get(`${base}/settings`)
export const saveSettings = (changes, version) => write('PUT', `${base}/settings`, { ...changes, version })
// Only the event owner may change the organiser list; it shares the settings version.
export const organisers = () => get(`${base}/organisers`)
export const saveOrganisers = (list, version) => write('PUT', `${base}/organisers`, { organisers: list, version })

// Public, no login: published projects while the gallery is open, and published results.
export const gallery = params => get(`${galleryBase}/gallery${query(params)}`, galleryOpts)
export const results = params => get(`${base}/results${query(params)}`, { auth: false })


export const galleryProject = id => get(`${galleryBase}/gallery/${encodeURIComponent(id)}`, galleryOpts)
