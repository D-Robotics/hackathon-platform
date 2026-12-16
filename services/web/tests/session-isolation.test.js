import { afterEach, expect, it } from 'vitest'
import { createSessionStore } from '../src/lib/token'

afterEach(() => sessionStorage.clear())

it('scopes browser sessions to the deployment path', () => {
  const session = { token: 'fixture', expiresAt: new Date(Date.now() + 60000).toISOString() }
  createSessionStore({ publicPath: '/event' }).setSession(session)
  expect(createSessionStore({ publicPath: '' }).getSession()).toBeNull()
  expect(createSessionStore({ publicPath: '/event' }).getSession()).toEqual(session)
})
