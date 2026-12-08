# Architecture: Herstelcoach

The shape the `foundation` feature builds. Until that feature's tasks create
them, the paths below do not exist yet.

## What it is
A coaching application for a small team of practitioners and their athlete
clients: the team plans training, the client trains and logs, and the team
follows up. One organisation at launch; the organisation is the unit of
isolation.

## Parts
- **Web app** — the screens, in Dutch and English; shows what the API returns and decides nothing. `apps/web/`
- **Server** — the HTTP API that holds every business and access rule. `apps/api/`
  - Requests enter through the middleware in `apps/api/src/http/`: cross-site request check, session and its kind, error mapping. A route handler then opens its organisation's transaction through the helper in `apps/api/src/db/`.
  - Access is decided only in `apps/api/src/access/`; data functions about a client require the scope it hands out, or a value made from one.
  - Accounts, sign-in and sessions live in `apps/api/src/accounts/`; practitioners, clients, treatment teams and the owner's team overview in `apps/api/src/people/`.
  - The audit log (the app's log) is appended to through `apps/api/src/audit/`; email goes out through `apps/api/src/mail/`.
  - The schema, migrations and database context are in `apps/api/src/db/`; the host commands in `apps/api/src/cli/`.
- **Shared contracts** — request, response and error schemas, and the translation files, used by both. `packages/shared/`
- **Browser tests** — the critical paths through the running app. `e2e/`
- **Deployment** — container definitions, Compose files, proxy configuration, backup and restore, the hosting guide. `deploy/`

## How the parts connect
- The web app calls the server over HTTP under `/api` on the same origin; every response is parsed with a schema from the shared contracts.
- A route for a signed-in user opens one database transaction bound to that user's organisation. PostgreSQL's row-level security rejects every other organisation's rows for the server's database role.
- Before an organisation is known, the server may only look up one account, session, invitation, password reset or second-step setup link by its exact key, through five database functions, and count failed sign-ins per hashed email address in a table that holds no organisation's data.
- The server sends email only after the transaction that caused it has committed.
- A session cookie from a browser is the only way to be signed in. A practitioner who has entered only a password holds a limited session that every route refuses except the second-step routes and signing out; a practitioner without a confirmed second step reaches setup only through an invitation or an emailed setup link.
- The host commands and the migration run in a short-lived container of their own on the owner database role; the running server never has that role's secret.

## Where state lives
- **PostgreSQL** — everything: organisations, accounts, sessions, invitations, treatment teams, the audit log. Owned by the server.
- **The environment file and secrets on the host** — database passwords, the key that encrypts authenticator secrets, the key for hashing sign-in addresses, the mail server's address.
- **The browser** — the session cookie. Nothing is cached for offline use.

## Deployment
Docker Compose on one machine: PostgreSQL 16 with a data volume; a one-shot
migration step; the server; a Caddy proxy that serves the web app's built files
and forwards `/api` to the server, with automatic HTTPS for a domain name.
Locally the same files run with a mail viewer added. The real host, an Ubuntu
24.04 machine inside the EU, is set up later by the owner.

## Deliberately absent
- No offline cache and no push notifications.
- No third-party sign-in library, and no third-party host contacted by the web app.
- No background jobs yet; later features add the scheduled removals.
- No screen for the audit log, and no second organisation from the interface.

## Not described
