# Design: foundation — phase sign-in

**Depends on:** phase-skeleton

How the `sign-in` phase builds requirements A1 to A24 of its `spec.md`. It
builds against the feature's contract in `cross-phase.md` (Design): Database
access, Session resolution and the session-kind gate, The cross-site request
check, `authorise` (the owner check only), Owner actions, Checks made on a
signed-in session, Sign-in, Links, Emails, Mailer, Error envelope, Host
commands, Data model and External-system contracts. Where this file and
`cross-phase.md` differ, `cross-phase.md` governs.

It consumes these contracts of the `skeleton` phase (`phase-skeleton/design.md`,
Components and interfaces) and changes the ones marked *changed*; the task that
makes each change says so:
- `inOrganisation`, `createDatabase`, `OrganisationRef` and its list of files allowed to make one — the list gains `apps/api/src/db/identity.ts`.
- `defineRoutes` and `createApp` — *changed*: four more route kinds; handlers receive a dependencies object instead of `{ db }`; `createApp` and `buildApp` take it; session resolution runs after the cross-site request check, as one more handler on every path, and the route helper applies the session-kind rule where it wraps a route's handler. The skeleton's own tests pass a dependencies object with the fields they use.
- `errors.ts`, `statusOf`, the shared `errorCodes` — *changed*: thirteen codes besides `unexpected` instead of ten.
- `config.ts` — *changed*: `APP_ENV` replaces `NODE_ENV` as the production signal, and the settings below join.
- `source-rules.ts` — *changed*: `clock.ts` and `background.ts` join the files that belong to no module, and `background.ts` alone among them may import one of the others, `log.ts`; `http` may import `mail` and `access`; `cli` may import `mail`; `openHostContext` and `makeActor` join the names allowed only in listed files, and a cast to `HostContext` or to `Actor` fails; neither the rules on these names nor the rules on these casts apply to test files. The table of directions and the list of those files are kept twice, in `apps/api/test-support/source-rules.ts` and in `apps/api/src/source-rules.test.ts`, and change together.
- `local-settings.ts` and `.env.example` — *changed*: the new local settings, still one source with the agreement test.
- `log.ts`, `log-capture.ts`, `databases.ts`, `factories.ts`, `schema-catalogue.ts`.
- Web: tokens, `ui/` components, `PublicLayout`, `LanguageProvider`, `ErrorNotice`, `router.tsx` — and `apiRequest`, *changed*: a call may name no schema for a success without a body.
- Browser tests: `playwright.config.ts` (*changed*: the step that starts the server's own program names the new settings), `fixtures.ts` (*changed*: reads the email outbox, and ignores the browser's console line for the one expected `401` of `GET /api/auth/session`); `start-page.spec.ts` is removed, the tests of the fixture itself that it holds move to `fixtures.spec.ts`, and `look.spec.ts`, `language.spec.ts` and `built-files.spec.ts` move to the sign-in screen.

## Approach options considered (M+ only)

**Telling the user that a code or the current password was wrong.**
*Chosen: three error codes of their own* — `code_not_accepted` (400), `current_password_wrong` (400), `password_too_common` (400) (`decisions.md`, entry [2026-12-07][a]).
*Rejected: reusing `sign_in_failed` (401).* A 401 on a signed-in screen reads as "signed out".

**Where the host commands get their database rights.**
*Chosen: a `HostContext` that `db` opens on the owner pool and only `cli` may open*, taken by the account services the commands use.
*Rejected: the commands writing SQL of their own.* The invitation and second-step rules would exist twice.

**Distinguishing an authenticator code from a recovery code.**
*Chosen: by its shape, in one field.* *Rejected: a separate recovery-code screen* — one more route for no safety gain.

**Reaching setup without a confirmed second step** (`decisions.md`, entry [2026-12-07][b]).
*Chosen: a separate table of setup links* with the reset link's shape and rules, found by a fifth identity function.
*Rejected: a `purpose` column on `password_resets`.* A setup link and a reset link do different things and end on different events; sharing a table would make every rule about one carry a condition about the other.

## Approach

The `accounts` module holds every rule of this phase as services over small data-access files, in the layers `.ndf/project/conventions.md` sets. The `db` module gains seven tables, five identity functions written as migrations by hand, the identity lookups, the failed-attempt store and the host context. The `http` module gains session resolution and the gate, so every later route says which session it accepts. `access` starts with the signed-in person and the owner check. `mail` sends three emails from the shared translations. `cli` gains the two commands. The web app gains the screens of A23 and a session provider; the sign-in screen takes the start page's place.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `apps/api/src/clock.ts` (new) — `Clock` (`now(): Date`) and `systemClock`; belongs to no module, like `errors.ts`, `config.ts`, `log.ts`.
  - `apps/api/src/errors.ts`, `config.ts` (modified) — the eight error classes; the settings below; `loadHostConfig`; one helper for the production refusals both use.
  - `apps/api/src/db/` — `schema.ts`, `migrations/` (modified); `identity.ts`, `attempts.ts`, `host-context.ts` (new).
  - `apps/api/src/access/` (new) — `actor.ts`, `session.rules.ts`, `authorise.ts`.
  - `apps/api/src/http/` — `session.ts` (new); `routes.ts`, `create-app.ts` (modified).
  - `apps/api/src/accounts/` (new) — data access: `accounts.data.ts`, `organisations.data.ts` (the host commands' reads and the insert of the organisation), `invitations.data.ts`, `password-resets.data.ts`, `second-step-links.data.ts`, `sessions.data.ts`, `recovery-codes.data.ts`; rules: `passwords.rules.ts`, `codes.rules.ts`; helpers: `passwords.ts`, `hashing.ts`, `links.ts`, `second-step-secret.ts`, `authenticator.ts`; services: `invitations.service.ts`, `sign-in.service.ts`, `second-step.service.ts`, `sessions.service.ts`, `password-reset.service.ts`, `account.service.ts`, `host.service.ts`; routes: `auth.routes.ts`, `links.routes.ts`, `account.routes.ts`; data: `common-passwords.txt`.
  - `apps/api/src/mail/` (new) — `mailer.ts`, `templates.ts`.
  - `apps/api/src/background.ts` (new) — a small queue for work after a response; belongs to no module.
  - `apps/api/src/cli/` — `setup.ts`, `owner-recovery.ts` (new).
  - `apps/api/src/app.ts`, `server.ts` (modified) — the dependencies object made in `server.ts` and passed through `buildApp`; the account routes mounted in `app.ts`; the queue drained on stop.
  - `apps/api/test-support/` (modified) — factories, sign-in helpers, the test clock, the outbox reader, `dependencies.ts` (new), `local-settings.ts`, the source rules, `hono-routes.ts`, `test-server.entry.ts`. The schema checks' list is `apps/api/src/db/schema-checks.expected.ts`.
  - `packages/shared/src/` (modified) — `errors.ts` (three codes), `auth.ts` and `account.ts` (new), `passwords.ts` (new: the length rule), the translation files.
  - `apps/web/src/` — `session/session-provider.tsx`, `session/guards.tsx`, `layouts/signed-in-layout.tsx` (new); `screens/sign-in/`, `screens/second-step/`, `screens/setup/`, `screens/invitation/`, `screens/password-reset/`, `screens/setup-link/`, `screens/settings/`, `screens/home/` (new); `screens/start/` (deleted); `router.tsx`, `language/language-provider.tsx`, `api/api-client.ts` (modified).
  - `e2e/` — `sign-in.spec.ts`, `invitation.spec.ts`, `password-reset.spec.ts`, `setup-link.spec.ts`, `settings.spec.ts`, `fixtures.spec.ts` (new); `start-page.spec.ts` (deleted); `look.spec.ts`, `language.spec.ts`, `built-files.spec.ts`, `fixtures.ts`, `playwright.config.ts` (modified).
  - Root: `package.json` (`cli` script, dependencies), `pnpm-lock.yaml`, `.env.example`, `README.md` (modified); `THIRD-PARTY-NOTICES.md` (new).
- **Abstraction layers:** routes → services (rules in `*.rules.ts`) → data access, as conventions require. `db/identity.ts`, `db/attempts.ts` and the host context are the three exceptions `conventions.md` (Server structure) names. `http/session.ts` is infrastructure that calls the identity lookup and the rules in `access/session.rules.ts`, and builds the `Actor`.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - Sign-in: body → `signIn` → a password slot → `attempts.recordFirst` → `identity.accountByEmail` → verify (real or dummy hash) → by role and second step: a full or second-step session in `inOrganisation(lookup)`, or a setup link → the route sets the cookie or the queue sends the link.
  - A request with a cookie: `session.ts` → `identity.sessionByTokenHash` → `session.rules` on expiry, end and state → `Actor` or `PendingSession` → the gate → handler.
  - A link: token → its identity lookup → `inOrganisation(lookup)`: consume, change, make a session → cookie.
  - Reset request: answered 202; the queue runs lookup → `inOrganisation` (link) → commit → send.
  - Setup command: `openHostContext` → `host.service` → commit → send → printed result.

## Proportionality (every design)

- **Surface area shipped:** about 120 files: some 50 in `apps/api` (7 tables, 5 identity functions, 15 routes, 2 commands) with about 28 test files, 30 in `apps/web` (9 screens) with their tests, 5 in `packages/shared`, 11 browser-test files (six new, five changed), the password list and its notice.
- **Failure mode prevented:** someone getting into an account that is not theirs — by guessing a password or a code, replaying a code or link, using a link or session after it should have stopped, connecting their own phone with a stolen password, or learning which addresses have an account — or a later route answering a person who only typed a password.
- **Cost-vs-value justification:** each rule of requirements 5 to 18 closes a separate attack and comes with the test that shows it closed. The phase stays as small as the rules allow: one field for both kinds of code, no route or screen for actions on someone else's account (entry [2026-12-07]), no owner-change check until a route needs one. The setup links are the one addition beyond the approved plan, chosen by the owner (entry [2026-12-07][b]); they reuse the reset link's shape and rules.

## Description (every design)

- `architecture/accounts.md` (new, declared in `cross-phase.md`) — account states, session kinds and lifetimes, the second step, the four kinds of link and token, the host commands' services.
- `architecture/data-isolation.md` (written at the skeleton's close) — the five identity lookups, the failed-attempt store and the host context join it, and its sentences on the expected list and on the files that may name `mintOrganisationRef` change with them; so does what it says of the application pool, which gained a third limit: a query the database has not answered after 12 seconds is given up on (`decisions.md`, entry [2026-12-11][i]).
- `architecture/access.md` (new, declared in `cross-phase.md`) — the `Actor`, the session-kind gate, `authorise.owner`; `people-and-teams` adds the scopes.
- `architecture.md` (the map) — `clock.ts` and `background.ts` join the files that belong to no module; `background.ts` imports `log.ts`, the one exception to "import none". Its sentence on the order in which requests enter gains `no-store` and, with Task 11, session resolution; its sentence on what a route handler is given gains the dependencies object, and its description of the server gains the drain of the queue before the pool closes; and "Deliberately absent" no longer says there is no work after a response.

The close writes them from the shipped code.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Settings (`config.ts`).**
- `APP_ENV` — `development`, `test` or `production`, required, no default.
- `SECOND_STEP_KEY` or `SECOND_STEP_KEY_FILE`, with `SECOND_STEP_KEY_ID`; `ADDRESS_HASH_KEY` or `ADDRESS_HASH_KEY_FILE` — each 32 bytes in base64; the two must differ and neither may be all zeros.
- `MAIL_TRANSPORT` — `smtp` or `file`; for SMTP `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `MAIL_FROM` and, optionally, `SMTP_USER` and `SMTP_PASSWORD`; for the file `MAIL_OUTBOX` (a directory).
- In production the server refuses: the keys and database password of `.env.example`, the file transport, an SMTP connection that is neither `secure` nor required to upgrade, and a `PUBLIC_BASE_URL` without `https`. The message names the setting, never its value.
- `loadHostConfig` — for the commands: `APP_ENV`, `MIGRATION_DATABASE_URL`, `PUBLIC_BASE_URL`, `ADDRESS_HASH_KEY` and the mail settings, with the same refusals; not `SECOND_STEP_KEY`, which no command uses.

**Errors.** `errors.ts` gains `SignInFailedError`, `TooManyAttemptsError`, `LinkInvalidError`, `EmailUnavailableError`, `SecondStepRequiredError`, `CodeNotAcceptedError`, `CurrentPasswordWrongError`, `PasswordTooCommonError`; the shared set gains the last three codes and both translation files a text for each. A new password that is too short or too long is `invalid_input`; the web app checks the length first with the shared rule.

**Clock and queue.** `Clock.now()`; tests use `testClock(start)` with `advance(ms)`. `createBackground({ concurrency: 2, maxQueued: 50, log })` → `{ run(kind, job), drain() }`, where `kind` is one of the kinds of work this feature queues — `password-reset` and `second-step-setup-link`, a closed list in `background.ts`, so that no text a person typed can stand where a kind does — and `job` a function that returns a promise. `run` returns nothing and never throws. Work past the queue's size is dropped and logged as `background job dropped` with its kind; a job that fails is caught inside the queue and logged as `background job failed` with its kind and the class of what it threw, never its message, because an unhandled rejection ends the server's process; `drain()` waits for queued and running work, work queued while it waits included, has no time limit of its own, and is called before the pool closes — by `serveApp` in `server.ts`, through which the server and the tests' server both start and stop — and by tests (`decisions.md`, entry [2026-12-11][k]). `background.ts` imports `log.ts` for the log's type and for the function that reads an error's class, and nothing else under `apps/api/src`.

**Database.**
- `createIdentity(pool)` → `{ accountByEmail, sessionByTokenHash, invitationByTokenHash, passwordResetByTokenHash, secondStepLinkByTokenHash }`. Each calls one SQL function and returns `null` or one object: an `organisation` property with an `OrganisationRef` made by `mintOrganisationRef`, and its caller's columns in parts beside it — `{ organisation, account }` from the account lookup (`AccountLookup`), `{ organisation, session, account }` from the session lookup (`SessionLookup`), `{ organisation, link, account }` from the link lookups (`InvitationLookup`; `TimedLinkLookup` for a reset or setup link) — so the `organisation` is on the result, not on its `account`, and a service that is handed "the account" of a lookup is handed the result, or the account with the result's organisation (`decisions.md`, entry [2026-12-11][h]). A key the database cannot be asked for — not a text or not bytes, or a text with a NUL character — is answered `null` without a query; a database failure is passed on. The columns: the account lookup returns id, role, state, password hash, whether the second step is confirmed, name, language and email address; the session lookup returns the session's id, kind, expiry, end, `second_step_at`, and the account's id, role, owner mark, state, name, language and email address; each link lookup returns the link's id, expiry, use and end, and the account's id, state, role, whether its second step is confirmed, name, language and email address, and the reset and setup lookups also the link's `created_at`.
- `createAttemptStore(pool)` → `{ recordFirst(addressHash, now), forget(attemptId), clear(addressHash) }`. `recordFirst` runs on one client taken from the pool, in one transaction at read committed: `select pg_advisory_xact_lock($1::bigint)` as a statement of its own, with the key as the decimal string of the hash's first 8 bytes read as a signed 64-bit number; then removal of every address's rows that are 15 minutes old or older, the count of this address's younger ones, and the insert when the count is below 5; it returns `{ allowed: false }` or `{ allowed: true, attemptId }`. Each call is its own short transaction, never inside an organisation's. `forget` and `clear` are one statement each, on the pool; a service calls them after its organisation transaction has returned, never inside it. The pool is a plain `Pool`: the server gives the application pool, whose timeouts bound every wait, and the owner-recovery command the owner pool. An argument of the wrong shape is refused before a connection is taken; a database failure is passed on, and a caller treats a `recordFirst` that throws as an attempt refused (`decisions.md`, entry [2026-12-11][i]).
- `openHostContext(ownerPool, fn)` runs `fn` in one transaction on the owner pool and passes a `HostContext` — a class in `db/host-context.ts`, exposing `tx`, made the way `OrganisationRef` is: its constructor takes a key only that file holds and refuses every other caller at run time, since a private constructor alone was found forgeable in the `skeleton` phase; the first statement takes an advisory lock for host commands, so two commands cannot run at once. Source rules allow `openHostContext` only in that file, in `cli` and in test files, and fail on a cast to `HostContext`.
- Every time column that a rule reads — `expires_at`, `created_at` of links, `failed_at`, `second_step_at`, `ended_at` — is written from the injected clock, never from a database default.

**Session resolution and the gate.**
- The cookie: `setCookie(c, 'session', token, { prefix: 'host', httpOnly: true, sameSite: 'Lax', maxAge })`, read and removed with the same prefix.
- Middleware order: request id → `no-store` → request log → the guard that turns a thrown value that is not an error into one → body limit → cross-site check → session resolution → route. `no-store` sets its header once the rest has answered, so it is on an error answer and on the not-found answer too, and replaces any `Cache-Control` a handler set; with it there are six handlers on every path, and session resolution is one more, each counted in `apps/api/test-support/hono-routes.ts`; the gate runs inside the route's own handler, so Hono reports one entry per route.
- `session.rules.ts`: `isUsable(session, account, now)` — not ended, not expired, account active; `lifetimeOf(kind, role)` — 90 days (client), 30 days (practitioner), 10 minutes (second step), 30 minutes (setup).
- A usable full session becomes an `Actor` — account id, organisation, role, owner mark, name, language, session id, `secondStepAt` — a class in `access/actor.ts` with a `#` private field and a constructor that refuses, at run time, every caller but `makeActor`, which that file exports. The file also exports `isActor(value)`, which tests for that field with `in`; `authorise` and the route helper's gate call it before they trust an `Actor`, so an object cast to the type is refused where it is used — the check `organisationIdOf` makes for an `OrganisationRef`. `actorFromSession` in `http/session.ts` is the only caller of `makeActor` outside tests: a source rule allows that name only in `access/actor.ts`, `http/session.ts` and test files, and fails on a cast to `Actor`. A usable pending session becomes a `PendingSession` — session id, kind, account id, organisation, email address, expiry.
- `defineRoutes()` methods: `public(method, path, handler)` with `handler(c, deps)`; `full(…)` with `handler(c, deps, actor)`; `secondStep(…)` and `setup(…)` with `handler(c, deps, pending)`; `anySession(…)` with `handler(c, deps, actorOrPending)`. A route whose kind does not match the request's session is answered `not_signed_in` before its handler runs.
- `deps` is `{ db, identity, attempts, clock, mailer, background, config, log }`, made in `server.ts` by `createDependencies(config, log)`, where the pool is made, and passed through `buildApp` to `createApp`. Its `config` is not the whole settings: a handler is given the environment's name, the public base address and the two keys, and neither the database's address nor the mail server's password, which only `server.ts` uses (`decisions.md`, entry [2026-12-11][k]).

**Access.** `authorise.owner(actor)` returns an `OwnerScope` holding the actor's account and organisation, or throws `NotAllowedError`.

**Routes** (under `/api`; every POST passes the cross-site check; the server sends `Cache-Control: no-store` on every response the app makes, the not-found answer outside `/api` included, and on `startServer`'s bare 500):

| Route | Kind | Answer |
|---|---|---|
| `POST /auth/sign-in` `{ email, password }` | public | `{ next: 'home' \| 'second-step' \| 'setup-link-sent' }` |
| `POST /auth/second-step` `{ code }` | second step | `{ next: 'home' }` |
| `POST /auth/setup/start` | setup | `{ uri, key }` |
| `POST /auth/setup/confirm` `{ code }` | setup | `{ recoveryCodes }` |
| `GET /auth/session` | any session | `{ kind: 'full' \| 'second-step' \| 'setup' }` |
| `POST /auth/sign-out` | any session | 204 |
| `POST /links/invitation/inspect` `{ token }` | public | `{ name, language }` |
| `POST /links/invitation/accept` `{ token, password }` | public | `{ next: 'home' \| 'setup' }` |
| `POST /links/setup/open` `{ token }` | public | `{ next: 'setup' }` |
| `POST /password-resets` `{ email }` | public | 202 |
| `POST /links/password-reset/complete` `{ token, password }` | public | 204 |
| `GET /me` | full (account route) | `{ name, role, isOwner, language }` |
| `PUT /me/language` `{ language }` | full (account route) | 204 |
| `POST /me/password` `{ current, next }` | full (account route) | 204 |
| `POST /me/reconfirm` `{ code }` | full, `authorise.owner` (kind D) | 204 |

Tokens travel only in request bodies. Every body is a shared schema; a 202 or 204 has none.

**Services (`accounts`).** Each takes the organisation context — or, where named, the host context — first, then its input and the clock. The organisation context holds `tx` and nothing else. A data function that inserts a row takes the organisation's id as an argument and writes `organisation_id` with it; it never handles an `OrganisationRef`. The service gives it that id: under the organisation context it reads it with `organisationIdOf` from the `organisation` of the lookup result or actor it was given — the one the transaction was opened with, so a mismatch is refused by the table's policy; under a host context, where no policy binds the owner role, `host.service` passes the id of the organisation row it inserted or read. A route opens one `inOrganisation` and hands an email to the mailer after it returns.
- `invitations.service`: `createInvitedAccount(ctx | hostCtx, input)` — inserts the account and its first link and returns the link's token; a unique violation on the address becomes `EmailUnavailableError`. `issueNewInvitation(ctx | hostCtx, accountId, { correctedEmail? })` — only for an `invited` account; ends its open links, optionally changes the address, makes a new link; reopening a withdrawn account is added by `people-and-teams`. `inspectInvitation`, `acceptInvitation` — the token is checked before the password is hashed; the link is consumed by one conditional update (`used_at is null and ended_at is null and expires_at > $now`, account `invited`) in the same transaction as the password, the state and the session.
- `sign-in.service`: `signIn` — takes a password slot (waiting at most 2 seconds; otherwise `too_many_attempts`, nothing recorded); `recordFirst`; the lookup; the password check, real or dummy; a wrong one keeps the row and throws `sign_in_failed`; a correct one forgets the row, ends the session the request's cookie names, and then: a client gets a full session and the address is cleared; a practitioner with a confirmed second step gets a second-step session; one without gets a setup link (A24). `completeSecondStep` — records first for the account's address; `codes.rules.kindOf` decides the kind; an authenticator code is checked with `authenticator.checkAuthenticatorCode({ secret, code, at, lastStep })` — `at` from the injected clock, `lastStep` the stored last step or `null` — and never with otplib's `verify` directly; it answers `{ accepted: true, step }` or `{ accepted: false, clockBehind }`, and an accepted code counts only when `update … set second_step_last_counter = $step where … (second_step_last_counter is null or second_step_last_counter < $step) returning` gives a row; a recovery code by `used_at is null returning`; a refusal counts as a wrong code, and one with `clockBehind` — the stored step is ahead of the clock — is also logged as a fixed line without values; on success the pending session is ended by `ended_at is null returning` before the full session is made (`second_step_at` only for an authenticator code), the row is forgotten and the address cleared.
- `second-step.service`: `startSetup` — refuses a confirmed second step; `generateSecret({ length: 20 })`, its base32 text stored encrypted (AES-256-GCM, 12-byte nonce, 16-byte tag, the account id as associated data, the key id beside it), replacing any unconfirmed one; returns `generateURI`'s address and the key text. `confirmSetup` — checks a code against that secret with `checkAuthenticatorCode` and confirms by one conditional update (`second_step_confirmed_at is null` and the secret unchanged), records the step, replaces the recovery codes with ten new ones, ends the account's other setup sessions and this one, makes a full session with `second_step_at`, clears the address. `resetSecondStep(ctx | hostCtx, accountId)` — clears secret, key id, confirmation and step in one statement (the table's checks refuse any of them left behind), removes the recovery codes, ends all sessions. `reconfirm(ctx, ownerScope, session, code)` — locks the session row (`for update`) and re-reads it: an ended session or a count of five or more is answered `not_signed_in` without checking anything; otherwise it checks the code, an authenticator code with `checkAuthenticatorCode`; correct: consumed as at sign-in, `second_step_at` set, `failed_checks` to zero; wrong, a recovery code included: `failed_checks = failed_checks + 1 returning`, the session ended at five; returns the outcome, and the route throws `code_not_accepted` or, at the fifth, `not_signed_in`.
- `second-step-links` within `second-step.service`: `sendSetupLink(ctx, account)` — under a lock on the account row, unless a link was made in the last 5 minutes, makes a 1-hour link and returns its token; `openSetupLink` — consumes it (as above, plus account `active`, practitioner, second step not confirmed), ends the account's other setup links, makes a setup session.
- `sessions.service`: `createSession(ctx, account, kind, { secondStepAt? }, clock)`; `endSession`; `endAllSessions(ctx | hostCtx, accountId, { except? })`; `deactivateAccount(ctx, accountId)` — sets `deactivated` and ends all sessions in the same transaction; its route comes with `people-and-teams`.
- `password-reset.service`: `requestReset` — run by the queue: under a lock on the account row, when the account is active and no link was made in the last 5 minutes, makes a 1-hour link; `completeReset` — checks the token before hashing, consumes the link (and account `active`), sets the password, ends the account's other links and all sessions; the route clears the address after the transaction.
- `account.service`: `currentAccount`, `changeLanguage`, `changePassword` — locks the session row and re-reads it as `reconfirm` does, then checks the current password under a slot; wrong: the atomic `failed_checks` update as above, the route throws `current_password_wrong` or `not_signed_in`; right: checks the new password, sets it, ends the other sessions and the open reset links, and leaves `failed_checks` as it is.
- `host.service`: `createOrganisationWithOwner(hostCtx, input)` — refuses when any organisation exists; `recoverOwner(hostCtx, { correctedEmail? })` — refuses unless exactly one organisation exists and its owner is `invited` or `active`; invited: `issueNewInvitation`; active: refuses a corrected address, otherwise `resetSecondStep`; the command clears the owner's address after the transaction.
- Rules: `passwords.rules.checkNewPassword(text, commonSet)` → `ok | too_short | too_long | too_common | not_well_formed` — the last for a text that is not well-formed Unicode, judged before its length; a route answers it, like a length it refuses, with `invalid_input` (`decisions.md`, entry [2026-12-11][d]). `passwords.rules.passwordForm(text)` gives the one Unicode form (NFKC) that is hashed, verified and compared with the list; `codes.rules.kindOf(input)` → `authenticator | recovery | malformed`, judged on the input without its whitespace and hyphens — six digits, or 16 characters of the base32 alphabet in either case — and `malformed` for anything else and for an input of more than 64 characters; `codes.rules.authenticatorCodeForm(input)` and `codes.rules.recoveryCodeForm(input)` give the form that is checked or hashed (`decisions.md`, entry [2026-12-11][e]); `codes.rules.endsSession(failedChecks)`.

**Passwords (`passwords.ts`).** `hash` and `verify` with @node-rs/argon2's defaults (Argon2id, 19456 KiB, 2 passes, parallelism 1), passing no algorithm. `verify` never throws to its caller, except when no slot frees in time or the library itself fails with an error that is not a malformed stored string: a malformed stored string is a wrong password, and so is a stored string that does not carry exactly these settings, which is not checked at all — the library would run it at whatever cost it names. A password is brought to one Unicode form (NFKC) before it is hashed or verified, and a text that is not well-formed Unicode is refused: `hash` throws `InvalidInputError`, `verify` answers false. A dummy hash made once at start with the same settings is verified for an unknown or inactive account (`verify(null, password)`); a test compares the two paths' time. A semaphore of four slots (`passwordSlots`) guards every check: `withSlot(fn)` holds one slot for the length of `fn`; `signIn` takes its slot once, before recording the attempt, and runs the lookup and the check inside it, calling `check(stored, password)` — `verify` without a slot of its own — since a second slot taken inside the first would leave four sign-ins waiting on each other; every other check runs inside a slot of its own, through `hash` and `verify`; libuv's default thread pool also has four threads, which other asynchronous work then waits behind — accepted at about 9 ms per check.

**Links (`links.ts`).** `linkTo(publicBaseUrl, page, token)` → `<PUBLIC_BASE_URL>/<page>#<token>`; every service that makes a link returns the token and the route or command builds the address with it.

**Tokens and codes (`hashing.ts`).** Link and session tokens: 32 random bytes, base64url, stored as the SHA-256 of that text. Recovery codes: 16 characters of the base32 alphabet, which the setup screen shows in groups of four, compared after removing whitespace and hyphens and upper-casing the letters a to z, stored as SHA-256. `addressForm(email)`: the address trimmed and lower-cased, the one form in which an address is stored, looked up and hashed. `addressHash(email, key)`: HMAC-SHA256 of that form. Each hash is 32 bytes, given as a `Buffer`.

**Mail.** `Mailer.send({ to, toName, template: 'invitation' | 'password-reset' | 'second-step-setup', language, link })` → `true` or `false`. `send` never throws: whatever keeps an email from being handed on answers `false` and is logged. `templates.ts` builds subject and body from `emails.<template>.subject` and `.body`, plain text; the name is put in on one line (`oneLine`: each run of whitespace, control and direction characters becomes one space), and where that leaves nothing the address stands in its place. An email goes only to one bare address — the check `config.ts` makes on `MAIL_FROM` — and any other `to` is refused before anything is sent or written. `smtpMailer(config, log)` uses nodemailer with `connectionTimeout`, `greetingTimeout` and `socketTimeout` of 10 seconds and a deadline of 30 seconds on the whole send, `secure` when `SMTP_SECURE` is set and `requireTLS` otherwise in production; the recipient is handed over as name and address apart. `fileMailer(dir, log)` appends one JSON object per email to `<dir>/outbox.jsonl`, in a folder and a file made for the server's user alone. A failed send is logged by its class and nodemailer's short code, never by its message (`decisions.md`, entry [2026-12-11][f]); the commands print "email not sent" and exit with a failure status.

**Host commands.** `pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>` and `pnpm cli owner-recovery [--email <address>]`, with `loadHostConfig`; each prints one or two lines, never a link or token, and writes nothing to the app's audit log.

**The common-password list.** `apps/api/src/accounts/common-passwords.txt`: the 46,146 distinct lower-cased entries of 12 or more characters from SecLists' `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` at commit `ceb2223e60b15733ce9c91f05338f934cc73ded2`, loaded once into a set at start. `THIRD-PARTY-NOTICES.md` carries SecLists' MIT notice and the file's origin. Whether that licence covers this data file, and the original publisher's public-domain statement, were not verified (spec, Research findings); the owner was told and chose to go ahead (`decisions.md`, entry [2026-12-07][c]).

**Web app.**
- `SessionProvider` asks `GET /api/auth/session` on load and after every sign-in step and sign-out, and `GET /api/me` when the kind is `full`; `not_signed_in` means signed out.
- `LanguageProvider` re-renders from React state; while a person is signed in it follows `me.language` and leaves the browser's stored choice alone, which still applies on public screens.
- `apiRequest(schema, path, options?)` takes `null` as the schema for a 202 or 204.
- Addresses: `/sign-in`, `/sign-in/code`, `/setup`, `/invitation`, `/setup-link`, `/forgot-password`, `/reset-password`, `/settings`, `/`. A token page copies the fragment into a ref before anything else, then removes it with `navigate(…, { replace: true })`, and keeps the token in memory only; this survives React's double effects in development.
- `SignedInLayout`: the top bar with the person's name, settings and sign-out; the language switch shows on public screens only.
- Guards are layout routes: a signed-out person on a protected address goes to `/sign-in`; a full session on `/sign-in` goes to `/`; a setup session goes to `/setup`; a second-step session to `/sign-in/code`. The server refuses regardless.
- Setup draws `generateURI`'s address with `qrcode`'s `toCanvas`, shows the key in groups of four, then the recovery codes with a "saved them" button. Component tests replace `qrcode` with a stub, since jsdom has no canvas; the browser tests draw the real one.

**Test support.** `makeAccount` (role, state, password, optionally a confirmed second step with a known secret), `makeInvitation`, `makePasswordReset`, `makeSecondStepLink`, `makeSession`, `makeRecoveryCode`; `signInAs(app, kind)` for a client, a practitioner, the owner with a fresh or a stale code, a second-step and a setup session; `testClock`; `codeFor(secret, time)`; `readOutbox(dir)`; `testDependencies(given)` — the handlers' dependencies for a test, whose identity lookups, attempt store and mailer fail when called unless the test names its own; an in-process SMTP server (`smtp-server`, a development dependency) for the SMTP mailer's tests.

**Dependencies beyond `cross-phase.md`'s list.** `@types/qrcode` and `smtp-server` (development only).

## Data model

The tables, columns, checks, references, grants and roles of `cross-phase.md` (Design, Data model), with `second_step_links` as the owner's ruling added (entry [2026-12-07][b]). The identity functions are `public.account_by_email(text)`, `public.session_by_token_hash(bytea)`, `public.invitation_by_token_hash(bytea)`, `public.password_reset_by_token_hash(bytea)` and `public.second_step_link_by_token_hash(bytea)` — `SECURITY DEFINER`, owned by the owner role, `SET search_path = pg_catalog, pg_temp`, tables named with their schema, `LIMIT 1`, execute revoked from everyone and granted to the application role. The schema checks' expected description gains the seven tables, `sign_in_attempts` as the one exception, the grants and the five functions. A test runs `drizzle-kit generate` after the hand-written migrations and expects no new migration.

## External-system contracts (only when integrating new external systems)

- **Authenticator apps (RFC 6238)** — as `cross-phase.md` states; the otplib call shapes are in the spec's Research findings; Appendix B of the RFC is the tests' ground truth. `generateURI` writes no algorithm, digits or period, which leaves the defaults the app uses.
- **SMTP** — nodemailer, plain text; tested against an in-process SMTP server; the failure codes in the spec's Research findings.

## Failure modes

- **Two requests send the same code, link or recovery code at once.** One conditional update each; the second finds no row.
- **Two requests make a full session from one step.** The pending session is ended by a conditional update first; setup is confirmed by one.
- **Parallel wrong answers on a signed-in session.** The row lock, the re-read under it, and the atomic count; a test sends them at once and asserts that no more than five answers were checked.
- **Someone guesses passwords or codes for one address.** The record-first limit with its lock as a separate statement.
- **Someone keeps the server busy hashing, or floods reset requests.** Four slots and a 2-second wait; a queue of two workers and fifty places.
- **A stolen password for a practitioner without a confirmed second step.** It gets only an emailed setup link (entry [2026-12-07][b]).
- **The stored step is ahead of the clock, or the code is malformed.** otplib rejects; `checkAuthenticatorCode` answers with a refusal, counted as a wrong code, and marks the first with `clockBehind` so that the service can log it. Any other failure of the library is thrown with a fixed message that names only the error's class.
- **The second-step key is lost.** Decryption throws; counted as a wrong code and logged by class; the owner resets that practitioner's second step.
- **An email cannot be sent.** The invitation or link stays; the command says so; every failed send, a reset's and a setup link's included, is logged by the mailer by class and short code (Mail).
- **The server stops with reset work queued.** `drain()` before the pool closes. A stop signal sent a second time ends the server at once and the queued emails are not sent — the way out of a stop that hangs, by the owner's ruling (`decisions.md`, entry [2026-12-11][l]); the other stop signal, arriving meanwhile, changes nothing.
- **A production server starts with development settings.** `APP_ENV` is required; the production refusals.
- **A token reaches a log or a cache.** Tokens only in bodies; route patterns in the log; `no-store`; a log-capture test fails on a token, an address or a code.

## Verification ground truth

**The look of the sign-in screen (requirement 33).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width when the check runs. The binding elements are those of `cross-phase.md` (Design, Verification ground truth), whose readings this phase does not restate: the text, the brand token on the top bar and the primary button ("sign in"), the secondary button (the language switch), the panel, the page heading and the top bar. Incidental: where the form sits, and everything at 390 pixels wide except that the screen fits without sideways scrolling. The check is a per-task one, on the task that moves `look.spec.ts` to this screen; the spec's close-level line stays `none`.

## Open questions (linked from open-questions.md)

None of this phase's own.
