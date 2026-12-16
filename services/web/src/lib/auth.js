import { get, post } from './api'

export const updateDisplayName = name => post('/api/ddc/me/display-name', { name })

export const me = () => get('/api/ddc/me')
