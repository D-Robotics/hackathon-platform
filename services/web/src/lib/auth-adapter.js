import { setSession, clearSession } from './token'

// Call after the provider has verified the login. expiresAt is an ISO timestamp.
export function completeLogin({ token, expiresAt }) {
  setSession({ token, expiresAt })
}

export async function logout() {
  // Add provider-side revocation here. Keep clearSession in a finally block
  // if revocation can fail. See docs/AUTH_INTEGRATION.md.
  clearSession('LOGGED_OUT')
  return true
}
