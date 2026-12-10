# Architecture: Herstelcoach

The shape the `foundation` feature builds. Its `skeleton` phase is built. A
statement marked *Planned:* describes what a later phase of that feature builds:
no code for it exists yet. The one path such a statement names, `deploy/`, does
not exist yet either.

## What it is
A coaching application for a small team of practitioners and their athlete
clients: the team plans training, the client trains and logs, and the team
follows up. One organisation at launch; the organisation is the unit of
isolation.

## Parts
- **Web app** — the screens, in Dutch and English; shows what the API returns and decides nothing. `apps/web/`
  - Two screens so far, the start page and the not-found page, in `apps/web/src/screens/`, inside the one layout in `apps/web/src/layouts/`; `apps/web/src/router.tsx` holds the routes, and an error in a page is shown inside the layout.
  - Every request to the server goes through `apps/web/src/api/api-client.ts#apiRequest`, which parses the answer with a schema from the shared contracts and throws an `ApiError` that carries the answer's error code, or `unreachable` when no answer came.
  - `apps/web/src/language/` picks the language — the stored choice, else the first of the browser's languages the app has, else Dutch — and switches it; every text comes from the shared translation files.
  - The look is in `apps/web/src/styles/` (the colour, size and spacing tokens, the font, the base rules) and in the components of `apps/web/src/ui/`, which know no screen.
  - `apps/web/vite.config.ts` forwards `/api` to the server, in development and in the preview the browser tests use, and serves the preview under the content security policy `default-src 'self'; frame-ancestors 'none'`.
- **Server** — the HTTP API that holds every business and access rule. `apps/api/`
  - `apps/api/src/server.ts` is the entry file and `apps/api/src/app.ts` puts the app together from its route sets. Three files belong to no module, import none and may be imported by all: `apps/api/src/errors.ts` (the error classes and the status of each error code), `apps/api/src/config.ts` (the settings, read and checked once at the start) and `apps/api/src/log.ts` (one JSON line per entry, with an error's class and never its message).
  - Requests enter through the middleware in `apps/api/src/http/`, in this order: a request id made by the server, the request log, a body limit of 100 kilobytes, the cross-site request check; then the route's handler. One error handler turns a thrown error into the shared error shape. A route is registered only through the helper there, which records what each route accepts. *Planned:* the session and its kind join the middleware.
    Decided: feature-foundation [2026-12-08][g] Task 10: what the cross-site request check and the body limit hold a request to
  - A route handler is given the database and opens its organisation's transaction through the helper of the database module (Data isolation, below). The one route so far, `GET /api/health`, asks only whether the database answers.
  - The migration command, the first host command, is in `apps/api/src/cli/`.
  - `apps/api/test-support/` holds what the server's tests share: the local database setup, each test worker's database, the factories, the schema checks, the source rules, and the servers a test starts. Only test files and the test setup — the Vitest configuration and the browser tests' configuration and database step — import it.
  - *Planned:* access is decided only in the server's `access` module; data functions about a client require the scope it hands out, or a value made from one.
  - *Planned:* accounts, sign-in and sessions live in the server's `accounts` module; practitioners, clients, treatment teams and the owner's team overview in its `people` module.
  - *Planned:* the audit log (the app's log) is appended to through the server's `audit` module; email goes out through its `mail` module.
- **Data isolation** — how one organisation's rows are kept from every other organisation's: the two database roles, the row-level security policy, the transaction bound to one organisation, and the checks that keep them in place; with it the server's schema, migrations and database context. `apps/api/src/db/` → architecture/data-isolation.md
- **Shared contracts** — the error codes and the error shape, the health answer, the two languages, the translation files and the translator, used by both. `packages/shared/` *Planned:* the request and response schemas of the later routes.
  - The package's index first loads the setting that makes Zod parse without compiling code, which the web app's content security policy needs; the web app reaches Zod only through this package.
- **Browser tests** — the critical paths through the running app, in Chromium at a phone's and a desktop's width. `e2e/`
  - A run builds the web app, prepares its own database, and starts the server's own program and the web app's preview, each given only the settings it names; it never uses a server that is already running. Every test fails on a request to another host, on a console error it did not name, and on a violation of the content security policy.
- **Deployment** — *Planned:* container definitions, Compose files, proxy configuration, backup and restore, the hosting guide, in `deploy/`.

## How the parts connect
- The web app calls the server over HTTP under `/api` on the same origin; every response is parsed with a schema from the shared contracts.
- The database context gives a caller one database transaction bound to one organisation, in which PostgreSQL's row-level security rejects every other organisation's rows for the server's database role (Data isolation, architecture/data-isolation.md). No route uses it yet: the one route asks only whether the database answers. *Planned:* a route for a signed-in user opens one such transaction, bound to that user's organisation.
- *Planned:* before an organisation is known, the server may only look up one account, session, invitation, password reset or second-step setup link by its exact key, through five database functions, and count failed sign-ins per hashed email address in a table that holds no organisation's data.
- *Planned:* the server sends email only after the transaction that caused it has committed.
- *Planned:* a session cookie from a browser is the only way to be signed in. A practitioner who has entered only a password holds a limited session that every route refuses except the second-step routes and signing out; a practitioner without a confirmed second step reaches setup only through an invitation or an emailed setup link.
- The migration command runs on the owner database role; the running server never has that role's secret (Data isolation, architecture/data-isolation.md). *Planned:* the host commands and the migration run in a short-lived container of their own.

## Where state lives
- **PostgreSQL** — everything the server stores: today the organisations. *Planned:* accounts, sessions, invitations, treatment teams, the audit log. Owned by the server.
- **The environment file** — the server's settings: the database address of the role it runs as, the web app's address, the server's port. *Planned:* secrets on the host — database passwords, the key that encrypts authenticator secrets, the key for hashing sign-in addresses, the mail server's address.
- **The browser** — the language chosen before sign-in, in the browser's own storage. *Planned:* the session cookie. Nothing is cached for offline use.

## Deployment
Today the app runs from a checkout on a developer's machine: `pnpm dev` starts
the server and the web app's development server against a local PostgreSQL 16,
as `./README.md` describes.

*Planned:* Docker Compose on one machine: PostgreSQL 16 with a data volume; a
one-shot migration step; the server; a Caddy proxy that serves the web app's
built files and forwards `/api` to the server, with automatic HTTPS for a domain
name. Locally the same files run with a mail viewer added. The real host, an
Ubuntu 24.04 machine inside the EU, is set up later by the owner.

## Deliberately absent
- No offline cache and no push notifications.
- No third-party sign-in library, and no third-party host contacted by the web app.
- No background jobs yet; later features add the scheduled removals.
- No screen for the audit log, and no second organisation from the interface.

## Not described
