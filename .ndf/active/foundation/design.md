# Design: foundation

This design holds what the whole feature shares: the architecture, the module
map, the data model, the contracts between modules, and every decision that
bears on security. It is written on the expectation that the feature is built
in phases (decided at the task stage); screen-by-screen and endpoint-by-endpoint
detail belongs to each phase's own design.

## Approach options considered (M+ only)

**Sign-in.**
*Chosen: our own code on small, focused libraries.* The spec's rules are unusual enough (invitation-only accounts, a second step for one role only, hashed session tokens and recovery codes, a limit that treats unknown addresses like known ones) that they would be our code in any case; writing them directly keeps each rule in one tested place.
*Rejected: the `better-auth` library.* Research found it stores session tokens in plain text and cannot hash recovery codes (requirement 17), cannot apply the limit of requirement 13, and needs its tables outside the per-organisation database context. Meeting the spec would mean forking it or wrapping most of it.

**Isolation.**
*Chosen: row-level security in PostgreSQL plus a restricted application role, with identity lookups as narrow database functions.* Key rule 1 requires it, and the research probe showed it holds under shared connections.
*Rejected: filtering by organisation in application code only.* One forgotten filter would leak across organisations, and nothing below the code would stop it.
*Rejected: `FORCE ROW LEVEL SECURITY` on every table.* It also binds the owner role; research showed the identity functions then return nothing, and the test factories and the backup rely on the owner role seeing all rows.

**Sessions.**
*Chosen: an opaque random token, stored only as a hash, carried in a cookie.* The server can end it at any time, which requirement 14 needs.
*Rejected: a signed token the server does not store (a JWT).* It cannot be ended at sign-out or at deactivation without a server-side list.
*Rejected for now: also accepting the token from a request header, for the later app-store app.* Two design reviews called it unused and half specified, one argued for keeping it, and the owner ruled that it waits for the app-store feature (`decisions.md`, entry [e]). The stored, endable session is what keeps that feature an addition and not a rewrite.

**Transactions.**
*Chosen: each route handler opens the organisation's transaction itself, through one helper, and sends email after the helper has returned.* A thrown error rolls back by ordinary means, and "after the commit" is simply the next line.
*Rejected: a middleware that wraps every request in a transaction.* Research showed that in Hono a failing handler's writes are then committed unless the middleware inspects `c.error`; it also leaves a route no point after the commit at which to send an email.

**Serving.**
*Chosen: one reverse proxy (Caddy) that serves the built web files and forwards `/api` to the server*, so web app and API share one origin and the cookie needs no cross-site handling.
*Rejected: the server also serving the web files.* It ties static file serving and HTTPS to the application process for no gain.

## Approach

A pnpm workspace with three packages. `apps/api` is a Hono server that owns every rule: a route for a signed-in user opens one database transaction bound to that user's organisation, and reaches client data only through an authorisation step that hands out a scope the data-access functions require. `apps/web` is a React single-page app that renders what the API returns and decides nothing. `packages/shared` holds the request and response schemas and the translation files both sides use. PostgreSQL enforces organisation isolation itself; the server connects with a role those rules bind. Docker Compose packages the three plus a proxy; the same files run locally and on the host.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:** all new.
  - `packages/shared` — Zod schemas for every request, response and the error envelope; the Dutch and English translation files; the translation setup both sides use. Exports schemas, inferred types, the two language resources and `createTranslator(language)`. Depends on Zod and i18next only.
  - `apps/api/src/db` — the Drizzle schema, migrations (including policies, grants and the identity functions), the application pool, `inOrganisation`, the identity lookups, and the failed-attempt store. Depends on nothing else in the server.
  - `apps/api/src/http` — the building blocks of the Hono app: the middleware chain (request id and logging, body limit, the cross-site request check, session resolution with its session-kind gate), the single `onError`, the helper with which a routes file declares its routes and the session kind each accepts, and the health route. Depends on `db` and `access`; it imports neither `accounts` nor `people`.
  - `apps/api/src/app.ts` — the composition root: it builds the app from `http` and mounts the routes that `accounts` and `people` export. Nothing imports it except the server's entry file and the tests.
  - `apps/api/src/access` — the authorisation module: `Actor`, `authorise` and the scope classes, and the one query that says who is an active member of whose team. Depends on `db`.
  - `apps/api/src/accounts` — accounts and their states, invitations, sign-in, the second step, sessions, password reset. Owns the tables `accounts`, `invitations`, `password_resets`, `sessions`, `recovery_codes`. Depends on `db`, `access`, `mail`, and on `http` for the route helper.
  - `apps/api/src/people` — practitioners, clients, treatment teams, the owner's team overview. Owns the table `team_memberships` for writing. Depends on `db`, `access`, `audit`, on `http` for the route helper, and on `accounts` (to create an invited account and its invitation); `accounts` never depends on `people`.
  - `apps/api/src/audit` — the audit log (the app's log): one function that appends an entry. Depends on `db` and `access`.
  - `apps/api/src/mail` — the mailer interface and its implementations. The wording of both emails comes from the shared translation files (Key rule 6). Depends on `packages/shared`.
  - `apps/api/src/cli` — the setup and owner-recovery commands and the migration runner. The only module that may use the owner database role.
  - `apps/api/test-support` — factories and database helpers for tests; uses the owner role to insert, and is not part of the server.
  - `apps/web/src` — the app shell (layout, navigation, language, session state), one folder per screen group (sign-in, people, client home, settings), the API client, the style tokens, and the web manifest with its icons (requirement 34: a name, 192 and 512 pixel icons, a start address and a display mode; no service worker).
  - `e2e` — the Playwright tests for the critical paths.
  - `deploy` — container definitions, Compose files, proxy configuration, environment example, backup and restore scripts, the hosting guide.
- **Abstraction layers:** in `accounts` and `people`: routes (`*.routes.ts`) → services (`*.service.ts`) with pure rules in `*.rules.ts` → data access (`*.data.ts`), called downwards only, as `.ndf/project/conventions.md` (Server structure) requires. `access` has the same shape: `access.rules.ts` and `membership.data.ts`. `http`, `audit`, `mail` and `db` are infrastructure. A test over the server's imports enforces the module directions listed above, that only `cli` imports the owner pool, and that no routes or services file imports the application pool directly.
- **Module contracts:** given under *Components and interfaces*.
- **Data flows:**
  - A signed-in request: cookie → session resolution (identity function) → `Actor` → route validates input → `inOrganisation` opens the transaction → `authorise` → service → data access → the transaction commits → the route sends any email → response built from a shared schema.
  - A public request (sign-in, accepting an invitation, password reset): input → identity function by exact key → `inOrganisation` for the organisation that lookup returned → service.
  - A host command: runs in its own short-lived container as the owner role and calls two service functions that only `cli` can call.

## Proportionality (every design)

- **Surface area shipped:** about 100 to 130 files: roughly 50 in `apps/api` (9 tables, about 30 routes), 35 in `apps/web` (12 screens), 6 in `packages/shared`, 8 browser tests, 12 deployment files, and the root configuration.
- **Failure mode prevented:** a person reading or changing data that is not theirs to reach — another organisation's, another team's client's, or a record nobody may alter. Concretely: a later feature's route that forgets a check must still be unable to return another organisation's rows (the database refuses), and cannot call a data function about a client without a scope that only the access step hands out.
- **Cost-vs-value justification:** the feature is large because it carries the cost of every later feature's safety once. The alternative — a thin sign-in now and access rules added per feature — spends less here and puts the highest-consequence code into ten places written at ten different times. Three parts are larger than a minimal sign-in would need and are kept on purpose: the two-role database setup with identity functions (it is what makes Key rule 1 true rather than conventional), the scopes and the schema checks (they turn "remember to check" into a failing test or a type error), and the hosting files (the owner asked for everything needed to host, and a backup that has never been restored is not a backup). Three safeguards were added after review and are small for what they prevent: a fresh code for owner changes (one column and one check, against a stolen owner session adding itself to every team), the common-password list (one file and one comparison, for clients who have no second step), and a cap on simultaneous password checks (one counter, against the server being kept busy hashing). Accepting sessions from a request header was left out as not yet earning its place.

## Description (every design)

The project holds no code yet, so this stage writes the system map itself.

- `architecture.md` (new, written with this design) — the map: one part per module, how they connect, where state lives, deployment, what is deliberately absent. The close brings it in line with the shipped code.
- `architecture/data-isolation.md` (new) — the cross-cutting isolation contract: the roles, the policy shape, `inOrganisation`, the identity functions, the failed-attempt store, the schema checks.
- `architecture/access.md` (new) — the authorisation module: the actor, the scopes, session kinds, the owner-only paths, the "not found" rule.
- `architecture/accounts.md` (new) — account states, the session model, the second step, the token rules.

The close writes the three pages from the shipped code; a part with less to say stays in its map entry.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Database access (`apps/api/src/db`).**
- `inOrganisation(source, fn)` opens a transaction on the application pool, runs `select set_config('app.organisation_id', <id>, true)` as its first statement, and calls `fn(ctx)`. It commits when `fn` resolves and rolls back when it throws. `source` is an `Actor` or the result of an identity lookup — never a bare id — so a signed-in route cannot name an organisation other than its caller's. A route calls it once; nothing else opens a transaction on organisation data. A handler that never calls it has no `ctx` and can reach no data function.
- `ctx.tx` is the Drizzle transaction handle. Reading it after the transaction has ended throws; research showed a kept handle can otherwise read another organisation's rows.
- Identity lookups run on the pool, outside any organisation: `identity.accountByEmail`, `identity.sessionByTokenHash`, `identity.invitationByTokenHash`, `identity.passwordResetByTokenHash`. Each wraps one database function that returns at most one row for the exact key, and only the columns its caller needs: the session lookup returns the actor's fields and the session's kind, expiry and the time a second-step code was last accepted on it; only the account lookup returns the password hash and the encrypted second-step secret.
- `attempts` — the failed-attempt store (see *Sign-in*). It runs on the pool in its own short transactions, never inside an organisation's, so a failed request cannot roll its record back.
- Every rule about time takes the current time from an injected clock, including the time step of an authenticator code and the time recorded for a failed attempt. No SQL calls `now()` to decide a rule; expiry is compared in code or with a time passed as a parameter. Tests move the clock.

**Session resolution and the session-kind gate (`apps/api/src/http`).** The middleware reads the token from the cookie, hashes it and calls `identity.sessionByTokenHash`. A session that is ended, expired, or belongs to an account that is not active yields nothing. It then applies one default-deny rule: a route receives an `Actor` only for a `full` session, unless the route is registered as accepting another kind.
- `full` — lasts 30 or 90 days from sign-in (requirement 14).
- `second_step` — created after a correct password for a practitioner with a confirmed second step; lasts 10 minutes; accepted only by the second-step route and sign-out.
- `setup` — created for a practitioner who has no confirmed second step; lasts 30 minutes; accepted only by the two setup routes and sign-out.
- Moving from `second_step` or `setup` to `full` ends the old session and issues a new token. When that happened by an authenticator code, the new session records the time; when it happened by a recovery code, it does not.
- `Actor` is a class whose instances only this middleware creates. `authorise` accepts only an actor from a `full` session.
- The cookie: named with Hono's `host` prefix option, `Secure`, `HttpOnly`, `SameSite=Lax`, path `/`, with a lifetime matching the session.
- Public routes take no notice of a session cookie, so someone holding a `second_step` session can still start sign-in again.
- A test calls every registered route that is not public with a `second_step` and with a `setup` session and expects a refusal everywhere except the routes listed above.

**The cross-site request check (`apps/api/src/http`).** Every request that is not a GET or HEAD — public routes included — is refused unless its content type is `application/json` and its `Origin` equals the configured public address, or, when `Origin` is absent, `Sec-Fetch-Site` is `same-origin`. `Origin: null` never matches. Hono's own CSRF middleware is not used because it does not check JSON requests. The server sends no cross-origin headers.

**Configured public address.** One setting, `PUBLIC_BASE_URL`, is the only source for the links in emails and for the origin comparison above. Nothing is derived from the request's `Host` or forwarded headers.

**`authorise` (`apps/api/src/access`).** The one place access is decided. Each function returns a scope or throws a typed error.
- `authorise.client(ctx, actor, clientId)` → `ClientScope` carrying `clientId` and `viewer` (`team` or `self`). Succeeds for an active team member and for the client themself; anything else throws "not found".
- `authorise.clientAsPractitioner(ctx, actor, clientId)` → `ClientTeamScope`. It calls the same membership check and adds one rule: the client themself gets "not allowed".
- `authorise.practitioner(actor)` → `PractitionerScope`; a client gets "not allowed".
- `authorise.owner(actor)` → `OwnerScope`, for reading; any other signed-in user gets "not allowed".
- `authorise.ownerChange(actor, clock)` → `OwnerChangeScope`, for changing: the same check, plus a fresh second step (see *Owner actions*). Every owner-only data function that writes, and `appendAuditEntry`, takes an `OwnerChangeScope`, so a route cannot change something on a scope meant for reading.
- The membership rule lives once, in `membership.data.ts`: "is this practitioner an active member of this client's team", and "the clients of this practitioner". The client list uses the second; no other module writes a team condition.
- A scope is a class with a private constructor that only `access` can call. A data function about one client takes the scope and reads the client id from it — never from a separate argument — so a route cannot authorise one client and act on another. A test over the source fails on a type cast to a scope class and on a scope constructed outside `access`. Being the owner does not satisfy `authorise.client`.

**Owner actions (requirement 36).** A `full` session stores when an authenticator code was last accepted on it. An owner-only route that changes something is refused with `second_step_required` when that was more than 15 minutes ago, or never; the web app then asks for a code, posts it to the re-confirmation route, and repeats the request. Only an authenticator code counts, not a recovery code: an owner who signed in with a recovery code must have their second step reset by `owner-recovery` before changing anything. Reading the practitioners page and the team overview does not require a fresh code. The re-confirmation route is the one owner-only route that is not a GET and still uses `authorise.owner`: it is how a fresh code is given, so it cannot require one, and it writes only to the owner's own session. A test calls every other owner-only route that is not a GET with a stale session and expects `second_step_required`; the re-confirmation route has tests of its own — a correct code makes the session fresh, a wrong code counts toward the fifth, a recovery code is refused, and a caller who is not the owner is "not allowed".

**Checks made on a signed-in session.** The re-confirmation route checks an authenticator code, and the change-password route checks the current password. Neither uses the per-address limit, because anyone can fill that from the public sign-in screen and would then block the owner. Each wrong answer is counted on the session itself — one count for both checks — and the fifth ends the session; a correct answer sets the count back to zero. A wrong answer is not an error inside the transaction: the service records it — and ends the session at the fifth — and returns the outcome; `inOrganisation` commits; the route then throws the error. The route still opens one transaction, and nothing is rolled back that should stay. An authenticator code is consumed by the same conditional update as at sign-in.

**Sign-in (`apps/api/src/accounts`).**
- The address is trimmed and lower-cased. `address_hash` is an HMAC of it under a key of its own.
- Before verifying anything, one short transaction on the pool — at the default isolation level, in a single round trip — takes a transaction-scoped advisory lock for the address hash, removes every attempt in the table older than 15 minutes, counts the remaining ones for this address, and — if there are fewer than 5 — records this attempt. With 5 or more the request is refused as `too_many_attempts` and nothing is recorded, so a block cannot be extended by hammering.
- The password is then verified, outside any transaction. An unknown address, and an account that is not active, are verified against a fixed dummy hash with the same parameters and answered exactly as a wrong password.
- When the password turns out correct, the row this request recorded is removed, so only failures stay counted. A client then gets a `full` session, and the address's remaining attempts are removed. A practitioner gets a `second_step` or `setup` session and the address's earlier failures stay.
- At most 4 password verifications run at a time; a request that would be the fifth waits briefly and is then refused. This bounds how busy anyone can keep the server hashing, without trusting any address a request claims to come from.
- The second-step route runs the same record-first step for the account's address before checking the code, and removes its own row when the code is correct, so wrong codes count toward the same limit and the block applies to it too. An address's attempts are removed only when a `full` session is created, when a password reset completes, and by the owner-recovery command for the owner's address.
- An authenticator code is accepted through one conditional update (`… where second_step_last_counter < <step> returning`), and a recovery code through one (`… where used_at is null returning`), so the same code cannot be accepted twice by two requests at once.
- Second-step setup is refused when the account already has a confirmed second step.

**Links (`apps/api/src/accounts`).** Invitation and reset tokens are 32 random bytes, stored as SHA-256 hashes. The link is `PUBLIC_BASE_URL` plus a page path with the token in the URL fragment; the page posts the token to the API, so it reaches no proxy log and no referrer. Looking at an invitation never uses it up. Using a link is one conditional update in the same transaction as the password change, and for an invitation also requires the account to be `invited`. Resending and correcting an address require the same. A reset link works only for an `active` account. Using one, or changing the password, ends the account's other reset links and its other sessions; a new request does not end earlier links, so nobody can cancel the link a user is holding by asking for another. A request for an address that was sent a reset link in the last 5 minutes sends nothing and changes nothing.

**Emails.** A service returns the message to send; the route sends it after `inOrganisation` has returned. For an invitation the route awaits the send and reports `emailSent: true` or `false` in an otherwise successful response; the web app then offers "resend". For a password-reset request the route answers first and does everything else afterwards in the background — the lookup, the 5-minute check, the new link and the send — and a failure is only logged, so the response's content and timing do not depend on whether the address is known. Emails are plain text.

**Mailer (`apps/api/src/mail`).** `send({ to, toName, template, language, link })`. Implementations chosen by configuration: SMTP (the mail viewer locally, a real service on the host); a file-backed fake for tests, which the browser tests read links from. The server refuses to start with the fake when it runs in production mode.

**Audit log (`apps/api/src/audit`).** `appendAuditEntry(ownerScope, ctx, entry)` inserts one row, taking the actor from the scope. `entry` is a union keyed by `action`; this feature defines `team_member_added` and `team_member_removed`. It is called only from the owner's team-change data function, inside the same transaction as the change.

**Team changes (`apps/api/src/people`).** Both the member's and the owner's team-change data functions first lock the client's account row (`select … for update`), then check and write, so two requests cannot each remove the other's last colleague.

**Error envelope (`packages/shared`).** `{ error: { code, message } }` as a Zod schema. Codes: the five in `.ndf/project/conventions.md` (`not_signed_in` 401, `not_found` 404, `not_allowed` 403, `invalid_input` 400, `conflict` 409) and five this feature adds because the user must be told them apart: `sign_in_failed` (401), `too_many_attempts` (429), `link_invalid` (400), `email_unavailable` (409), `second_step_required` (403). Errors are thrown, never returned as a response by a handler, and mapped in one `app.onError`, which re-applies the request id header.

**Logging (`apps/api/src/http`).** One line per request: method, route pattern, status, duration, and a request id the server generates itself. Never a path with its query, a header or a body. An error is logged by its class and code; a database error's message is never logged, because the research probe showed Drizzle's error message carries the statement and its parameter values.

**Limits (`apps/api/src/http`).** A body limit on every route; a password longer than 128 characters is refused as invalid input. There is no limit per client address: behind some container networks every client appears under one address, and a limit keyed on it would then block everyone. The cap on simultaneous password verifications above is the protection instead.

**Routes and their access-matrix kind** (kinds as in `.ndf/project/testing.md`, Access matrix):

| Routes | Kind |
|---|---|
| sign in; inspect and accept an invitation; request and complete a password reset; health | public |
| second step | a `second_step` session only |
| start and confirm second-step setup | a `setup` session only |
| sign out | any session, of any kind |
| current user; change language; change password | account route: any `full` session |
| read a client's summary | A |
| add or remove a team member as a member; resend a client's invitation; correct its address | B |
| list my clients; create a client; list active practitioners (id, name and role label only) | C |
| list, invite, resend, correct address, withdraw, deactivate, reactivate a practitioner; reset a practitioner's second step; team overview; add or remove a team member as owner; re-confirm the second step | D |

The owner's team-change routes are separate from the team member's: the first take an `OwnerScope` and write the audit entry; the second take a `ClientTeamScope`, so an owner who is not on the team is answered "not found" there. The health route answers only whether the server and its database are up.

**Web app.** An API client that parses every response with the shared schema and maps an error code to a translated message; a session provider that loads the current user once; route guards that only choose what to show (the server refuses regardless). No screen sets HTML from a string. The API client sends the JSON content type on every request that is not a GET, also when it has no body, so the cross-site check accepts it. The authenticator setup code is drawn onto a canvas, and the build inlines no assets, because the content security policy allows no `data:` addresses and is not to be loosened for it. Screens: sign-in, second step, accept invitation, second-step setup with recovery codes, forgot and reset password, client list, client summary with team, practitioners (owner), team overview (owner), client home, settings.

**Host commands (`apps/api/src/cli`).** `setup` (organisation name; owner name, email address, role label, language) and `owner-recovery` (optionally a corrected email address). They call `createOrganisationWithOwner` and `recoverOwner` in `accounts`, which take a `HostContext` that only `cli` can create around the owner pool. They run with `docker compose run --rm cli …`, a service that exists only for them and the migration; it alone is given the owner role's secret. `owner-recovery` sends a new invitation when the owner has not set a password yet — to the corrected address if one is given — and otherwise clears the owner's second step, ends their sessions and removes the failed attempts for their address. The command prints what it did; it writes nothing to the app's log, because whoever can run it already controls the database.

**Deployment files (`deploy`).**
- A production Compose file: the database (`postgres:16`, a data volume, no published port); an init script that creates the two roles from secrets files; the one-shot `cli` service on the owner role, used for migration and the two commands; the server (no published port, no owner secret); the proxy (`caddy:2`, ports 80 and 443, a volume for its certificates). The `cli` service has no profile, so the server can wait for its migration run; the hosting guide gives the two commands with the option that runs them without a terminal. The server starts after the migration has completed, and the migration after the database answers on its network address — the image's first-start phase answers only on a local socket.
- The proxy configuration uses separate `handle` blocks: `/api/*` is forwarded to the server with the path unchanged, and everything else is served from the built files with a fallback to the app's entry page. It sets the response headers: a content security policy of `default-src 'self'` with `frame-ancestors 'none'`, strict transport security, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api`. The headers on `/api` are set in the deferred form so the proxy's value wins over anything the server sends. No trusted proxies are configured.
- A local override: the site address is written with `http://`, because Caddy otherwise serves a local address over HTTPS with a certificate browsers do not trust; the mail viewer (`axllent/mailpit`) is added, reachable from the machine itself only.
- Secrets are files outside the repository, listed in `.gitignore`, never build arguments.
- The backup and restore scripts read only the standard PostgreSQL connection variables and a backup directory, so the same scripts run inside the Compose stack and against any PostgreSQL in a test. On the host each runs in a short-lived container started with `docker compose run`: the backup in the `cli` service, as the owner role, writing a file readable by its owner only; the restore in a service of its own that is given the database superuser's secret, because it creates the two roles before loading; afterwards it ends all sessions and open links, since a restored database would otherwise bring old ones back to life. The hosting guide tells how to encrypt a backup before it is copied off the host, and that it may be copied only to storage inside the EU.

**Shared test and setup contracts.** Used by every later feature:
- `pnpm db:test:setup` creates the two roles, a migrated template database, one database per test worker and one for the browser tests (`.ndf/project/testing.md`, Test infrastructure setup). Worker databases are named from Vitest's pool id, which research found reliable in the installed version but undocumented; the setup fails with a clear message if it is absent.
- `apps/api/test-support` provides the factories (inserting through the owner role), a helper that returns an application-role context for an organisation, and helpers that sign in as each kind of caller in the access matrix, including an owner whose last code is fresh and one whose last code is stale.
- `pnpm test:coverage` produces the coverage report testing.md asks for.
- `NDF_SOURCE_ROOTS` is `apps|packages|e2e|deploy`, recorded in `.claude/hooks/hooks.config.sh` with this design.
- The README carries the fresh-checkout steps.

**Dependencies, each with its reason.**
- Server: `hono` and `@hono/node-server` (the HTTP framework and its Node.js adapter); `drizzle-orm`, `drizzle-kit`, `pg` (the stack's data access and its driver); `zod`; `@node-rs/argon2` (password hashing — chosen over Node.js's built-in Argon2 because it produces and verifies the standard self-describing hash string, which the built-in leaves us to encode); `otplib` (authenticator codes, with the replay and drift options the design needs); `nodemailer` (SMTP); `i18next`.
- Web: `react`, `react-dom`, `react-router` (screens and their data loading, so no separate data-fetching library), `react-i18next`, `qrcode` (drawing the authenticator setup code in the browser), `@fontsource-variable/figtree` (the concept's font, served by the app itself).
- Tooling: `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `@testing-library/react`, `jsdom`, `@playwright/test`, `@biomejs/biome`.
- Container images: `node:24-slim`, `postgres:16`, `caddy:2`, `axllent/mailpit`.
- One data file: the common-password list, kept in `apps/api/src/accounts` — the entries of 12 or more characters from one public list, compared without regard to capitals. `VERIFY-AT-IMPLEMENT`: which list, and its licence, were not settled at planning; the task that adds it names both here. Constrains: the password rules in `apps/api/src/accounts`.

## Data model

Every table except `sign_in_attempts` belongs to one organisation: `organisations` by its own `id`, every other by `organisation_id uuid not null`. Each has row-level security enabled, not forced, with the isolation policy from the research probe (`USING` and `WITH CHECK` on the organisation column equalling `nullif(current_setting('app.organisation_id', true), '')::uuid`). Ids are random UUIDs. Times are `timestamptz`.

- `organisations` — `id`, `name`, `time_zone` (default `Europe/Amsterdam`).
- `accounts` — `email` (stored trimmed and lower-cased, with a check that it equals its lower-cased form; one unique index across all organisations), `name` (length-limited, no control characters), `role` (`practitioner` | `client`), `is_owner`, `role_label` (`physio` | `strength_trainer` | `technique_analyst`, practitioners only), `language` (`nl` | `en`), `state` (`invited` | `active` | `withdrawn` | `deactivated`), `password_hash`, `second_step_secret` (encrypted), `second_step_key_id`, `second_step_confirmed_at`, `second_step_last_counter`. One owner per organisation by a partial unique index; `is_owner` only on practitioners by a check. Unique on (`organisation_id`, `id`) and on (`organisation_id`, `id`, `role`), so other tables can reference an account together with its organisation, and where needed its role.
- `invitations` — `account_id`, `token_hash` (unique), `expires_at`, `used_at`, `ended_at`.
- `password_resets` — `account_id`, `token_hash` (unique), `created_at`, `expires_at`, `used_at`, `ended_at`.
- `sessions` — `account_id`, `token_hash` (unique), `kind` (`full` | `second_step` | `setup`), `expires_at`, `ended_at`, `second_step_at`, `failed_checks`.
- `recovery_codes` — `account_id`, `code_hash`, `used_at`. A code is 16 random characters (80 bits), stored as a SHA-256 hash.
- `team_memberships` — `client_account_id`, `practitioner_account_id`, `started_at`, `ended_at`, `added_by`, `ended_by`. One open membership per pair by a partial unique index. Rows are never deleted.
- `audit_log` — `action`, `actor_account_id`, `client_account_id` (nullable), `subject_account_id` (nullable), `created_at` (set by the database). The two nullable columns and the open `action` leave room for the export and deletion entries `reports-and-record` adds.
- `sign_in_attempts` — `address_hash`, `failed_at`. No organisation: it holds a keyed hash of an email address and a time, for known and unknown addresses alike.

**References.** Every reference to an account is a composite foreign key that includes `organisation_id`, so a row cannot point into another organisation — foreign-key checks are not subject to the policies. A membership's client reference also includes the role `client` and its practitioner reference the role `practitioner`.

**Roles.** Three database roles. The image's superuser is used only by the init script, when a database is first created, and by the restore script, which must create the two roles. The owner role (`NOSUPERUSER`, `NOBYPASSRLS`) owns the tables and the identity functions. The application role (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`) owns nothing and is not a member of the owner role.

**Grants to the application role.** `SELECT` on every table. `INSERT` on every table except `organisations`. `UPDATE` per column: on `team_memberships` only `ended_at` and `ended_by`; on `accounts` every column except `organisation_id`, `role` and `is_owner`; on `invitations`, `password_resets`, `sessions` and `recovery_codes` only their `used_at`, `ended_at`, `second_step_at` and `failed_checks` columns; none on `audit_log` or `organisations`. `DELETE` only on `recovery_codes` and `sign_in_attempts`, neither of which is part of a client's record. `TRUNCATE` on nothing. `EXECUTE` on the four identity functions, revoked from `PUBLIC`. The identity functions have a fixed `search_path` of `pg_catalog, pg_temp` and name their tables with the schema. Tables, keys, checks and policies are defined in the Drizzle schema, which is the one source for them; grants, revokes, the identity functions, and any index the schema cannot express are hand-written migrations.

**Schema checks.** One test reads the database's catalogue and fails unless: every table has row-level security enabled and a policy with both `USING` and `WITH CHECK`, except the one named exception `sign_in_attempts`; every foreign key between organisation tables includes `organisation_id`; the application role's grants — `SELECT`, `INSERT`, `UPDATE` per column, `DELETE`, `TRUNCATE` — are exactly those listed here; the `SECURITY DEFINER` functions are exactly the ones on a list kept beside the test. A later feature that adds a table, a grant or an identity lookup that Key rule 1 names extends that list in the same change.

**Account states.** `invited` → `active` when the password is set through the invitation; `invited` → `withdrawn` by the owner (practitioners only) and back to `invited` by a new invitation to the same address in the same organisation, keeping its role; `active` ↔ `deactivated` by the owner. A practitioner who is `active` without a confirmed second step can obtain only a `setup` session.

**Second-step secrets.** Encrypted with AES-256-GCM under a key from a secrets file, with a random nonce and the account id as associated data, so a secret cannot be copied to another account; the nonce is 12 bytes and the tag 16, stated explicitly when decrypting; `second_step_key_id` names the key so it can be replaced later. The key for `address_hash` is a separate secret.

## External-system contracts (only when integrating new external systems)

- **Authenticator apps (RFC 6238).** 6 digits, 30-second steps, SHA-1; a code is accepted for the current step and one either side, and refused if its step is not later than the last accepted one. Contract source: RFC 6238 sections 5 and 6, as read by the pitfalls research. `otplib` 13.6 exposes these as `epochTolerance` (in seconds) and `afterTimeStep`, and returns the accepted `timeStep` (its "Getting started" and "Advanced usage" guides, read by the library review). The RFC's appendix test vectors are the tests' ground truth.
- **Password hashing.** Argon2id with 19456 KiB of memory, 2 passes and 1 degree of parallelism — the first configuration in OWASP's Password Storage cheat sheet ("minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism"), read on 2026-12-06. These are also `@node-rs/argon2` 2.2.2's defaults (its type declarations, read by the library review).
- **Common passwords.** OWASP's Authentication cheat sheet says to block common passwords and to allow at least 64 characters, read on 2026-12-06. The list ships inside the app; no password is sent anywhere.
- **SMTP.** The mailer speaks SMTP to whatever the environment names. Checked against the mail viewer in the container check; no provider-specific API is used.

## Verification ground truth

**The look (requirement 33).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width at verify time. Readings taken on 2026-12-06 by opening the file in Chromium through Playwright and reading computed styles, at 1280 and 390 pixels wide; they are evidence of what the reference shows, and the reference stays the ground truth.

Binding — reproduce:
- Text: the Figtree family, 15px on a 22.5px line; ink colour `rgb(28, 33, 38)` on a white page.
- The brand colour as a token, `rgb(15, 95, 102)` in the reference, used for the top bar and the primary button; the value is a placeholder, the token is binding.
- A top bar in the brand colour, 60px tall at 1280 wide.
- Practitioner navigation: a white rail 84px wide down the left side at 1280 wide; at 390 wide it becomes a horizontal bar across the top of the content.
- A primary button: brand background, white text, weight 600, 13px, corner radius 9px. A secondary button: white with a 1px `rgb(231, 233, 236)` border, same radius.
- A panel: corner radius 16px, padding 18px by 20px.
- A page heading: 22px, weight 600.

Incidental — ignore:
- The concept's switch between "Fysio" and "Cliënt", its guide banner, its version label and its example names and numbers.
- Every screen the concept shows that this feature does not build, and the phone frame drawn around the client view.
- The concept loads its font from a third party; the app serves the same family itself (requirement 33).

The concept has no sign-in screen and no client home screen as this feature defines it. The rendered-output check therefore compares the tokens above on those screens — font, colours, button, panel, heading — and on the practitioner screens also the top bar and the rail. Their layout is this feature's own and is judged by the browser tests.

**The extended container check (the spec's Verification line).** Real substrate: the Compose stack on a machine with a Docker daemon, on a local address. Observable behaviour: every container healthy; the health route reports the database reachable; after `setup`, one email to the owner's address is in the mail viewer; its link opens the invitation screen; the second-step setup screen shows its code — the one place the content security policy could hide something the browser tests, which run without the proxy, would not notice; after setting a password and confirming a code the owner lands on the client list. Precondition that cannot be met in a cloud session: a Docker daemon (`VERIFY-AT-IMPLEMENT`; see the open question on who runs the check). Constrains: `deploy/` and the task that runs the check. Not covered by it: HTTPS on a real domain name, which can only be seen when the owner sets up the host; the hosting guide carries that step and `.ndf/project/testing.md` lists the gap.

**Cookie on a local address.** Probe, 2026-12-06: Chromium kept and returned a `__Host-` prefixed `Secure` cookie set over `http://localhost` and `http://127.0.0.1`. The local stack and the browser tests therefore use the same cookie as production. Other browsers on a local address are not verified; the hosting guide says to use a Chromium-based browser for a local run.

## Failure modes

- **A route forgets the access step.** It has no scope, so it cannot call a data function about a client; and the database returns only its own organisation's rows regardless.
- **A later table is added without isolation.** The schema checks fail.
- **Someone builds SQL from input.** Row-level security guards against a forgotten filter, not against arbitrary SQL: the application role can set the organisation setting itself. No query is built by joining strings; every value is a parameter. This is stated here because the rest of the design may read as if the database alone were enough.
- **A handler fails after writing.** It throws inside `inOrganisation`, which rolls back.
- **A database handle outlives its request.** Reading `ctx.tx` after the transaction ended throws.
- **A practitioner holds only a password-level session.** The session-kind gate refuses it on every route but the second-step or setup routes.
- **Email cannot be sent.** The account and invitation are committed; the response says `emailSent: false` and the screen offers "resend".
- **Two requests use the same link, code or recovery code at once.** Each is consumed by one conditional update; the second request finds no row.
- **Someone guesses codes or passwords.** The record-first limit counts every kind of failure per address, serialised by a lock, and a correct password does not clear it. It lets anyone block a known address for 15 minutes at a time; a password reset still works during a block and clears it. Guessing one password across many addresses is not limited per address; the common-password list and the cap on simultaneous verifications are what stand against it, which is accepted at this scale and noted for when the host is set up.
- **Two team members remove each other at once.** The team change locks the client's row first.
- **A stolen owner session.** It can read what the owner can read, but an owner-only change needs a code from the authenticator, and five wrong codes end the session.
- **The key that encrypts authenticator secrets is lost.** No data is lost; every practitioner's second step must be reset (by the owner, and the owner's by `owner-recovery`). The hosting guide says to keep a copy of the key off the host.
- **The owner role's credentials leak.** They bypass isolation. They exist only in a secrets file on the host and are given only to the short-lived `cli` container, in which the commands, the migration and the backup run; the superuser's secret is kept the same way and given only to the short-lived restore container. A test over the Compose configuration fails if the server's service is given either secret.
- **An address that exists elsewhere.** Because an email address is unique across organisations, a practitioner inviting it learns that it has an account somewhere. With one organisation this reveals nothing; it is an accepted cost of that choice, to be revisited before a second organisation exists (`decisions.md`, entry [f]).
- **A scheduled job needs to visit every organisation.** No job exists in this feature. The first feature that adds one needs a way to list organisations before any is known; that is a new entry in Key rule 1 and on the schema checks' list, decided by that feature.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: who runs the container check; which email service the real host uses.
