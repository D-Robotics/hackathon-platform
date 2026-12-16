# Authentication integration

The default server allows anonymous browsing, rejects protected requests with 401 and returns 501 under `/api/auth`.

Set `AUTH_ADAPTER_PATH` to the absolute path of a trusted CommonJS file (.js or .cjs) and restart the server. The file runs with server privileges. Keep it outside any user-writable upload directory. Alternatively edit `services/junction/backend/modules/auth-adapter/index.js`.

Export two functions from the provider module.

- `routes()` returns an Express router for your provider endpoints under `/api/auth`. Implement sign-in, callback validation and sign-out there.
- `authenticate(req, res, next)` verifies the bearer token, sets `req.user` to `{ sub: string, name?: string, email?: string }` and calls `next()`. Use a stable, unique subject. Leave anonymous requests without a user. Reject invalid credentials with 401. The platform checks account status and event permissions separately. Its `verifyToken` middleware requires an authenticated subject.

For platform-wide session revocation, include the user profile's current `ddcSessionVersion` (initially zero) as a signed `sv` claim at issuance and return it on the verified user. Existing tokens must retain their original version. For the built-in bearer logout endpoint at `/api/ddc/logout`, also return `exp` in Unix seconds.

Replace the placeholder in `services/web/src/pages/Login.jsx`. After successful sign-in call `completeLogin({ token, expiresAt })` from `src/lib/auth-adapter.js` with an ISO expiry. The API client sends the bearer token. Implement provider revocation in `logout()` and always clear local state.

In isolated tests only, set `NODE_ENV=test` and call `setTestAuthenticator(() => ({ sub: 'fixture' }))` in the server process. Reset with `setTestAuthenticator(null)` in teardown. No request can enable this hook.

Browser tests that exercise authenticated workflows read `E2E_SESSIONS` from the test runner. Supply a JSON object keyed by fixture account name, each value containing a provider-issued `token` and `expiresAt`. Use an isolated test deployment and keep these credentials out of source control.
