# Architecture

The browser loads the React application and design assets from nginx. Both the public site and the authenticated workspace call the same origin under `/api`. During development Vite proxies these calls to Express.

## Request path

1. The backend entry point configures Helmet, JSON size limits and the API error envelope. The primary process connects to MongoDB and runs ordered migrations before starting HTTP workers. Migration IDs remain stable when historical steps are retired.
2. `modules/routes.js` mounts the authentication adapter at `/api/auth`. The adapter verifies identity. Revocation checks run before the three business routers. Event permissions and participant access are enforced by the services.
3. `/api/ddc/events/:slug` handles applications, check-in, staff access and publication. `/api/ddc/me` resolves the current profile.
4. `/api/material/events/:slug` manages stock, requests, loans and returns. `/api/event-flow/events/:slug` handles teams, booths, projects and grouped judging. Public views apply publication settings before returning results.

Legacy REST prefixes and GraphQL return 404. Shared schema definitions still describe historical data. They do not expose a GraphQL server.

## Persistence

The backend installs `@hackjunction/shared` from its sibling directory using the checked-in npm configuration. Shared schemas and backend models use the same Mongoose instance. The services also use native MongoDB collections and transactions, which require a replica set.

New attachments are stored under a database-specific directory using SHA-256 keys. MongoDB stores metadata and access context. The reader also supports historical BSON bytes. Serve files through authorized API handlers. Restores must preserve the database name or relocate the corresponding file directory.
