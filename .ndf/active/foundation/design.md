# Design: foundation

This design holds what the whole feature shares: the architecture, the module
map, the data model, the contracts between modules, and every decision that
bears on security. It is written on the expectation that the feature is built
in phases (decided at the task stage); screen-by-screen and endpoint-by-endpoint
detail belongs to each phase's own design.

## Approach options considered (M+ only)

**Sign-in.**
*Chosen: our own code on small, focused libraries* — `@node-rs/argon2` for password hashing, `otplib` for the authenticator codes, Node.js `crypto` for tokens. The spec's rules are unusual enough (invitation-only accounts, a second step for one role only, hashed session tokens and recovery codes, a limit that treats unknown addresses like known ones) that they would be our code in any case; writing them directly keeps each rule in one tested place.
*Rejected: the `better-auth` library.* Research found it stores session tokens in plain text and cannot hash recovery codes (requirement 17), answers a correct password differently before the second step, cannot apply the limit of requirement 13, and needs its tables outside the per-organisation database context. Meeting the spec would mean forking it or wrapping most of it.

**Isolation.**
*Chosen: row-level security in PostgreSQL plus a restricted application role, with identity lookups as narrow database functions.* Key rule 1 requires it, and the research probe showed it holds under shared connections.
*Rejected: filtering by organisation in application code only.* One forgotten filter would leak across organisations, and nothing below the code would stop it.
*Rejected: `FORCE ROW LEVEL SECURITY` on every table.* It also binds the owner role; research showed the identity-lookup functions then return nothing, and the test factories and the backup both rely on the owner role seeing all rows. The owner role's credentials are used only by migrations, the two host commands, the backup script and test factories — never by the running server.

**Sessions.**
*Chosen: an opaque random token, stored only as a hash, that the server accepts from a cookie or from an `Authorization: Bearer` header.* The web app uses the cookie. Accepting the header costs a few lines now and keeps the later app-store app possible, since research found a cookie alone will not carry a session from a packaged app.
*Rejected: a signed token that the server does not store (a JWT).* It cannot be ended at sign-out or at deactivation without a server-side list, which requirement 14 needs anyway.

**Serving.**
*Chosen: one reverse proxy (Caddy) that serves the built web files and forwards `/api` to the server*, so web app and API share one origin and the cookie needs no cross-site handling.
*Rejected: the server also serving the web files.* It ties static file serving and HTTPS to the application process for no gain.

## Approach

A pnpm workspace with three packages. `apps/api` is a Hono server that owns every rule: each request for a signed-in user runs inside one database transaction bound to that user's organisation, and reaches client data only through an authorisation step that hands out a typed scope the data-access functions require. `apps/web` is a React single-page app that renders what the API returns and decides nothing. `packages/shared` holds the request and response schemas and the translation files both sides use. PostgreSQL enforces organisation isolation itself; the server connects with a role those rules bind. Docker Compose packages the three plus a proxy; the same files run locally and on the host.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:** all new.
  - `packages/shared` — Zod schemas for every request, response and the error envelope; the Dutch and English translation files; the translation setup both sides use.
  - `apps/api/src/db` — the Drizzle schema, migrations (including policies, grants and the identity functions), the connection pools, and `DbContext`.
  - `apps/api/src/http` — the Hono app, the middleware chain (request id and logging, session resolution, the organisation transaction, the cross-site request check, error mapping) and the health route.
  - `apps/api/src/access` — the authorisation module: `authorise` and the scope types.
  - `apps/api/src/accounts` — accounts, invitations, sign-in, the second step, sessions, password reset, the failed-attempt limit.
  - `apps/api/src/people` — practitioners, clients, treatment teams, the owner's team overview.
  - `apps/api/src/audit` — the audit log (the app's log): one function that appends an entry.
  - `apps/api/src/mail` — the mailer interface, its three implementations, and the two email templates.
  - `apps/api/src/cli` — the setup and owner-recovery commands, and the migration runner.
  - `apps/web/src` — the app shell (layout, navigation, language, session state), one folder per screen group (sign-in, people, client home, settings), the API client, and the style tokens.
  - `e2e` — the Playwright tests for the critical paths.
  - `deploy` — container definitions, Compose files, proxy configuration, environment example, backup and restore scripts, the hosting guide.
- **Abstraction layers:** in `apps/api`: routes (`*.routes.ts`, in `accounts` and `people`) → services (`*.service.ts`) with pure rules in `*.rules.ts` → data access (`*.data.ts`). `http`, `access`, `audit`, `mail` and `db` are infrastructure the three layers use. `cli` calls services. Calls go downwards only, as `.ndf/project/conventions.md` (Server structure) requires.
- **Module contracts:** given under *Components and interfaces*.
- **Data flows:**
  - A signed-in request: session token → identity function → actor → organisation transaction → route validates input → `authorise` → service → data access → response built from a shared schema.
  - A public request (sign-in, accepting an invitation, password reset): input → identity function by exact key → organisation transaction for the organisation that lookup returned → service.
  - An email: a service returns the message to send; the route sends it through the mailer after the transaction has committed.
  - A host command: connects as the owner role, calls the same services.

## Proportionality (every design)

- **Surface area shipped:** about 90 to 120 files: roughly 45 in `apps/api` (10 tables, about 30 routes), 35 in `apps/web` (12 screens), 5 in `packages/shared`, 8 browser tests, 10 deployment files, and the root configuration.
- **Failure mode prevented:** a person reading or changing data that is not theirs to reach — another organisation's, another team's client's, or a record nobody may alter. Concretely: a later feature's route that forgets a check must still be unable to return another organisation's rows (the database refuses) and must fail to compile if it skips the access step (the data function needs a scope it cannot construct).
- **Cost-vs-value justification:** the feature is large because it carries the cost of every later feature's safety once. The alternative — a thin sign-in now and access rules added per feature — spends less here and puts the highest-consequence code into ten places written at ten different times. Three parts of the surface are larger than a minimal sign-in would need and are kept on purpose: the two-role database setup with identity functions (it is what makes Key rule 1 true rather than conventional), the typed scopes (they turn "remember to check" into a compile error), and the hosting files (the owner asked for everything needed to host, and a backup that has never been restored is not a backup).

## Description (every design)

The project holds no code yet, so this stage writes the system map itself.

- `architecture.md` (new) — the map: one part per module below, how they connect, where state lives, deployment, what is deliberately absent.
- `architecture/data-isolation.md` (new) — the cross-cutting isolation contract: the two roles, the policy shape, the organisation transaction, the identity functions, what may run before an organisation is known.
- `architecture/access.md` (new) — the authorisation module: the scopes, the three owner-only paths, the "not found" rule.
- `architecture/accounts.md` (new) — account states, the session model, the second step, the token rules.

The close writes the three pages from the shipped code; a part with less to say stays in its map entry.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**`DbContext` (`apps/api/src/db`).** The only way to reach an organisation's tables.
- `withOrganisation(organisationId, fn)` opens a transaction on the application pool, runs `select set_config('app.organisation_id', <id>, true)` as its first statement, and calls `fn(ctx)`. It rolls back if `fn` throws.
- `ctx.tx` is the Drizzle transaction handle. Reading it after the transaction has ended throws; research showed a kept handle can otherwise read another organisation's rows.
- The identity functions are called on the pool directly, outside any organisation: `identity.accountByEmail`, `identity.sessionByTokenHash`, `identity.invitationByTokenHash`, `identity.passwordResetByTokenHash`. Each wraps one database function that returns at most one row for the exact key.
- `ownerDb` is a separate pool on the owner role. Only `cli` and the migration runner import it; a test fails the build if any other module does.

**The organisation transaction (`apps/api/src/http`).** A middleware for every route that needs a signed-in user: it calls `withOrganisation` for the actor's organisation, puts `ctx` on the request, and after the handler returns it checks Hono's `c.error`; if set, it throws so the transaction rolls back. Research showed that without this a failing handler's writes are committed. No route streams its response.

**Session resolution (`apps/api/src/http`).** Reads the token from the `__Host-hc_session` cookie or the `Authorization: Bearer` header, hashes it, and calls `identity.sessionByTokenHash`. It yields an `Actor` — `{ accountId, organisationId, role, isOwner, sessionKind }` — or nothing. A session that is ended, expired, or belongs to an account that is not active yields nothing.

**The cross-site request check (`apps/api/src/http`).** For a request that carries the cookie and is not a GET or HEAD: refused unless its content type is `application/json` and its `Origin` (or `Sec-Fetch-Site: same-origin`) matches the app's own address. A request authenticated by the header skips the check, because a browser never attaches that header by itself.

**`authorise` (`apps/api/src/access`).** The one place access is decided. Each function returns a scope object or throws a typed error; the scope types cannot be constructed anywhere else.
- `authorise.client(ctx, actor, clientId)` → `ClientScope`. Succeeds for an active team member and for the client themself. Anything else throws "not found".
- `authorise.clientAsPractitioner(ctx, actor, clientId)` → `ClientTeamScope`. Succeeds for an active team member. For the client themself it throws "not allowed"; anything else "not found".
- `authorise.practitioner(actor)` → `PractitionerScope`. Any active practitioner; a client gets "not allowed".
- `authorise.owner(actor)` → `OwnerScope`. The owner; any other signed-in user gets "not allowed".
- Every data-access function about one client takes a `ClientScope` or `ClientTeamScope`; every owner-only one takes an `OwnerScope`; list functions for practitioners take a `PractitionerScope`. Being the owner does not satisfy `authorise.client`.

**Error envelope (`packages/shared`).** `{ error: { code, message } }` as a Zod schema. Codes used here: `not_signed_in` (401), `not_found` (404), `not_allowed` (403), `invalid_input` (400), `conflict` (409), `sign_in_failed` (401), `too_many_attempts` (429), `email_unavailable` (409), `link_invalid` (400).

**Mailer (`apps/api/src/mail`).** `send({ to, toName, template, language, link })`. Three implementations chosen by configuration: SMTP (the mail viewer locally, a real service on the host), a file writer used by the browser tests to read links, and an in-memory fake for integration tests. The two templates take a name and a link and nothing else.

**Audit log (`apps/api/src/audit`).** `appendAuditEntry(ownerScope, ctx, entry)` inserts one row. It is called only from the owner's team-change data function, inside the same transaction as the change.

**Routes and their access-matrix kind** (kinds as in `.ndf/project/testing.md`, Access matrix):

| Routes | Kind |
|---|---|
| sign in; second step; inspect and accept an invitation; request and complete a password reset; health | public |
| current user; sign out; change language; change password | any signed-in user: allowed for every signed-in caller, "not signed in" otherwise |
| start and confirm second-step setup | a setup session only |
| read a client's summary | A |
| add or remove a team member as a member; resend a client's invitation; correct its address | B |
| list my clients; create a client; list active practitioners (to pick a colleague) | C |
| list, invite, resend, correct address, withdraw, deactivate, reactivate a practitioner; reset a practitioner's second step; team overview; add or remove a team member as owner | D |

The owner's team-change routes are separate routes from the team member's: the first take an `OwnerScope` and write the audit entry; the second take a `ClientTeamScope`, so an owner who is not on the team is answered "not found" there.

**Web app.** An API client that parses every response with the shared schema and maps an error code to a translated message; a session provider that loads the current user once; route guards that only choose what to show (the server refuses regardless). Screens: sign-in, second step, accept invitation, second-step setup with recovery codes, forgot and reset password, client list, client summary with team, practitioners (owner), team overview (owner), client home, settings.

**Deployment files (`deploy`).** A production Compose file (database with a data volume and an init script that creates the two roles from secrets files, a one-shot migration service on the owner role, the server, the proxy) and a local override that adds the mail viewer and serves on a local address. The backup and restore scripts read only the standard PostgreSQL connection variables and a backup directory, so the same scripts run inside the Compose stack and against any PostgreSQL in a test; they connect as the owner role, and restore creates the two roles before loading.

**Host commands (`apps/api/src/cli`).** `setup` (organisation name; owner name, email address, role label, language) and `owner-recovery` (optionally a corrected email address). Both connect as the owner role and run on the host with `docker compose exec`. `owner-recovery` sends a new invitation when the owner has not set a password yet — to the corrected address if one is given — and otherwise clears the owner's second step and ends their sessions.

## Data model

Every table except `sign_in_attempts` has `organisation_id uuid not null` and the isolation policy from the research probe (`USING` and `WITH CHECK` on `organisation_id = nullif(current_setting('app.organisation_id', true), '')::uuid`), row-level security enabled and not forced. Ids are random UUIDs. Times are `timestamptz`.

- `organisations` — `id`, `name`, `time_zone` (default `Europe/Amsterdam`). Its policy compares `id` to the setting.
- `accounts` — `email` (stored trimmed and lower-cased; one unique index across all organisations), `name`, `role` (`practitioner` | `client`), `is_owner`, `role_label` (`physio` | `strength_trainer` | `technique_analyst`, practitioners only), `language` (`nl` | `en`), `state` (`invited` | `active` | `withdrawn` | `deactivated`), `password_hash`, `second_step_secret` (encrypted), `second_step_confirmed_at`, `second_step_last_counter`. One owner per organisation by a partial unique index; `is_owner` only on practitioners by a check.
- `invitations` — `account_id`, `token_hash` (unique), `expires_at`, `used_at`, `ended_at`.
- `password_resets` — `account_id`, `token_hash` (unique), `expires_at`, `used_at`.
- `sessions` — `account_id`, `token_hash` (unique), `kind` (`full` | `second_step` | `setup`), `expires_at`, `ended_at`.
- `recovery_codes` — `account_id`, `code_hash`, `used_at`.
- `team_memberships` — `client_account_id`, `practitioner_account_id`, `started_at`, `ended_at`, `added_by`, `ended_by`. One open membership per pair by a partial unique index. Rows are never deleted.
- `audit_log` — `actor_account_id`, `action` (`team_member_added` | `team_member_removed`), `client_account_id`, `subject_account_id`, `created_at`.
- `sign_in_attempts` — `address_hash`, `failed_at`. No organisation: it holds a keyed hash of an email address and a time, for known and unknown addresses alike.

**Grants to the application role.** `SELECT, INSERT, UPDATE` on the tables above, with these exceptions: `audit_log` gets `SELECT, INSERT` only; `DELETE` is granted only on `recovery_codes` and `sign_in_attempts`, neither of which is part of a client's record; `TRUNCATE` on nothing. `EXECUTE` on the four identity functions, revoked from `PUBLIC`.

**Account states.** `invited` → `active` when the password is set through the invitation; `invited` → `withdrawn` by the owner (practitioners only) and back to `invited` by a new invitation to the same address in the same organisation, keeping its role; `active` ↔ `deactivated` by the owner. A practitioner who is `active` without a confirmed second step can obtain only a `setup` session.

## External-system contracts (only when integrating new external systems)

- **Authenticator apps (RFC 6238).** 6 digits, 30-second steps, SHA-1, as authenticator apps expect; a code is accepted for the current step and one either side, and refused if its step is not later than the last accepted one. Contract source: RFC 6238 sections 5 and 6, as read by the pitfalls research. The test vectors in the RFC's appendix are the tests' ground truth.
- **SMTP.** The mailer speaks SMTP to whatever the environment names. Contract checked against the mail viewer in the container check; no provider-specific API is used.
- **Password hashing parameters.** Argon2id with the parameters OWASP's Password Storage cheat sheet currently gives as its minimum. `VERIFY-AT-IMPLEMENT`: the cheat sheet was not read this session; the task that writes the hasher reads it and records the values. Constrains: `apps/api/src/accounts` (the password hashing rule file).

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

The concept has no sign-in screen and no client home screen as this feature defines it. Those follow the binding tokens above; their layout is this feature's own and is judged by the browser tests, not against the concept.

**The extended container check (the spec's Verification line).** Real substrate: the Compose stack on a machine with a Docker daemon. Observable behaviour: every container healthy; the health route reports the database reachable; after `setup`, one email to the owner's address is in the mail viewer; its link opens the invitation screen; after setting a password and confirming a code the owner lands on the client list. Precondition that cannot be met in a cloud session: a Docker daemon (`VERIFY-AT-IMPLEMENT`; see the open question on who runs the check). Constrains: `deploy/` and the task that runs the check.

**Cookie on a local address.** Probe, 2026-12-06: Chromium kept and returned a `__Host-` prefixed `Secure` cookie set over `http://localhost` and `http://127.0.0.1`. The local stack and the browser tests therefore use the same cookie as production. Other browsers on a local address are not verified; the hosting guide says to use a Chromium-based browser for a local run.

## Failure modes

- **A route forgets the access step.** It cannot call a client-scoped data function without a scope, so it does not compile; and the database returns only its own organisation's rows regardless.
- **A handler fails after writing.** The organisation transaction rolls back on `c.error`; an integration test writes and then throws.
- **A database handle outlives its request.** Reading `ctx.tx` after the transaction ended throws.
- **Email cannot be sent.** The account and invitation are already committed; the route answers with an error that says the invitation was created and can be resent. Nothing is half-written.
- **Two requests use the same link at once.** The link is consumed by one conditional update (`… where used_at is null and ended_at is null returning`) in the same transaction as the password change; the second request finds no row.
- **Someone guesses codes or passwords.** The limit of requirement 13 counts every kind of failure per address hash. It also lets anyone block a known address for 15 minutes at a time. The block applies to sign-in only: a password reset still works, and completing one clears the count.
- **A practitioner leaves setup half-way.** Their account is active with a password and no confirmed second step; signing in gives a setup session that reaches only the two setup routes.
- **The key that encrypts authenticator secrets is lost.** No data is lost; every practitioner's second step must be reset (by the owner, and the owner's by `owner-recovery`). The hosting guide says to keep the key with the backups' password, not on the host alone.
- **The owner role's credentials leak.** They bypass isolation. They exist only in the host's secrets files and are used only by migrations, the two commands and the backup; the server process never has them.
- **A backup is restored into a database without the two roles.** The restore script creates the roles first and stops with a clear message if it cannot.
- **The app's log entry cannot be written.** It is in the same transaction as the team change, so the change does not happen either.
- **The identity functions multiply.** Each is a deliberate hole in isolation. A test lists the database's `SECURITY DEFINER` functions and fails if there is one beyond the four named here, so adding a fifth means changing Key rule 1 first.
- **Password hashing holds a database connection.** Hashing takes tens of milliseconds of processor time. Sign-in verifies the password before it opens the organisation transaction, so no connection waits on it.
- **A module other than the commands uses the owner role.** A test over the server's imports fails if anything outside `cli` and the migration runner imports the owner pool.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: who runs the container check; which email service the real host uses.
