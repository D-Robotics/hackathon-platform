# Security

Report suspected vulnerabilities privately through the repository's Security tab using **Report a vulnerability**. If unavailable, contact the maintainers privately through their published profile and request a secure channel. Include the affected revision, prerequisites, a minimal reproduction using synthetic data, expected behavior and impact. Omit live tokens and participant records. Coordinate disclosure after a fix is available.

## Controls to review

- The outbound request guard restricts GitHub hosts, checks DNS answers, pins the selected address and checks redirects. Keep webhooks disabled unless reviewed.
- Missing authentication adapters leave protected operations closed. Test identity injection requires a test process. Check event roles separately from identity.
- Helmet v8 sets API response headers. File handlers enforce size and type rules, sanitize download names and use attachment and content-type protections. Uploaded bytes belong outside the web root.
- Request validation rejects unsafe database keys. Escaped searches limit regex injection and ReDoS risk. CSV export protects spreadsheet cells against formula interpretation.
- Regression tests live in `services/junction/backend/tests/security`. These checks cover specific cases and do not certify a deployment.

## Mandatory before every production event

- [ ] Use a private deployment overlay for authentication, infrastructure settings and secrets. Rotate database credentials, signing keys and service tokens. Revoke old credentials.
- [ ] Require TLS, configure HSTS at the trusted edge and deploy a WAF with per-client rate limits and upload limits. Restrict outbound access.
- [ ] Restrict administrative routes and privileged operations to approved IP ranges or a VPN. Verify server-side roles with a non-admin account.
- [ ] Isolate the database, require authentication and encrypted connections, and test restoring both the database and attachments.
- [ ] Review the production dependency audit and secret scan. Verify anonymous, participant, judge and organizer access, including hidden result fields and private downloads.
- [ ] Confirm redacted logging, monitoring, incident contacts, retention rules and rollback procedures.
