import { get, post, write } from './api'
import { EVENT_SLUG } from './config'

const event = `/api/ddc/events/${encodeURIComponent(EVENT_SLUG)}`
const participant = `${event}/resources`
const admin = `${event}/admin/resources`

export const listResources = () => get(participant)
export const openResource = id => post(`${participant}/${encodeURIComponent(id)}/open`)
export const listAdminResources = () => get(admin)
export const createResource = data => post(admin, data)
export const updateResource = (id, data) => write('PATCH', `${admin}/${encodeURIComponent(id)}`, data)
export const deleteResource = id => write('DELETE', `${admin}/${encodeURIComponent(id)}`)
export const listResourceClaims = ({ resourceId, page = 1, limit = 20 } = {}) => {
  const query = new URLSearchParams({ page, limit })
  if (resourceId) query.set('resourceId', resourceId)
  return get(`${admin}/claims?${query}`)
}
