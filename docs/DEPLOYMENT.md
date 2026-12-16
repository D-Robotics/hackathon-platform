# Deployment

Start with the [local Compose stack](../README.md). It binds the web port to loopback and keeps MongoDB and Express on the Compose network. MongoDB initializes a single-member replica set on first start. The backend waits for a writable primary. The web service waits for the API. This example lacks database authentication and redundancy. Keep it isolated.

## Configure an event

Use lowercase letters, digits and hyphens for `EVENT_SLUG`. The backend reads it at startup and Vite embeds it during the build. Changing it requires rebuilding the web image. Leave `PUBLIC_PATH` empty for the sample nginx configuration. For a subpath build, use a leading slash without a trailing slash and configure an outer proxy to strip that prefix before forwarding to nginx.

Set up the [authentication adapter](AUTH_INTEGRATION.md), including the login UI. Mount its code read-only in the backend through a private Compose override and set `AUTH_ADAPTER_PATH` to the absolute container path. Confirm the organizer's verified subject before granting ownership.

For a new local database, replace the placeholder below with that subject. Run from the repository root after startup. This creates a draft once and leaves existing ownership intact.

```sh
docker compose --env-file .env -f deploy/docker-compose.yml exec -T backend node <<'JS'
const mongoose = require('mongoose')
const Event = require('./modules/event/model')
async function createDraft() {
  const owner = 'CHANGE_ME'
  const slug = process.env.EVENT_SLUG
  if (owner === 'CHANGE_ME' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw Error('Check owner and slug')
  await mongoose.connect(process.env.MONGODB_URI)
  if (await Event.exists({ slug })) throw Error('Event already exists')
  const event = await Event.create({ name: 'Hackathon', owner, slug })
  console.log(event.slug)
}
createDraft().catch(err => { console.error(err.message); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
JS
```

Review dates, staff roles, application fields, submission limits and result visibility before publishing. Check the site with a signed-out browser.

## Production operations

- Complete the [security checklist](../SECURITY.md). Use a private override to supply a managed replica set URI, least-privilege credentials, TLS, trusted ingress and monitoring. Remove the sample database dependency when switching to an external database.
- Compose fixes the backend port and attachment path. For a standalone process configure `PORT`, `MONGODB_URI`, `NODE_ENV=production` and a persistent writable `FILE_ROOT`. Only change the loopback bind address on an isolated network. Compose sets `TRUST_PROXY_HOP=1` for the single nginx hop. Restrict backend access to that proxy and have it overwrite forwarding headers. Revisit the trust boundary before adding another proxy. Keep the proxy upload limit above the 50 MiB archive limit to allow multipart overhead.
- Keep the deployed revision, dependency locks and image digests. Offer users the corresponding source for the running revision. Test migrations against a restored copy before upgrading. Run one backend instance during migration.
- Quiesce writes and snapshot the database and attachment volume together. Encrypt backups and rehearse a restore on an isolated network. For rollback, stop writes and restore the matching data, configuration and image versions.
- Check Compose health and logs, request `GET /api`, test a deep SPA link and confirm retired routes return 404. Exercise a protected action and an attachment round trip with test accounts before admitting participants.
