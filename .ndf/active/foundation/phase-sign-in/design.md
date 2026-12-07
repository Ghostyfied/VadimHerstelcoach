# Design: foundation — phase sign-in

**Depends on:** skeleton

How the `sign-in` phase builds requirements A1 to A23 of its `spec.md`. It
consumes these contracts of the `skeleton` phase (`phase-skeleton/design.md`,
Components and interfaces): `inOrganisation` and `OrganisationRef` with the
list of files allowed to make one; the route helper `defineRoutes` and
`createApp` with its registry; `errors.ts` and `statusOf`; `config.ts`;
`log.ts`; the request id, request log, body limit and cross-site request
check; the test support (`databases.ts`, `factories.ts`, `log-capture.ts`,
`schema-catalogue.ts`, `source-rules.ts`, `local-settings.ts`); and the web
shell (tokens, `ui/` components, `LanguageProvider`, `apiRequest`,
`ErrorNotice`, `router.tsx`, `PublicLayout`, `e2e/start-api.ts` and
`fixtures.ts`). It builds against the feature's contract in `cross-phase.md`
(Design): Database access, Session resolution and the session-kind gate, The
cross-site request check, `authorise` (the owner check only), Owner actions,
Checks made on a signed-in session, Sign-in, Links, Emails, Mailer, Error
envelope, Host commands, Data model and External-system contracts. Where this
file and `cross-phase.md` differ, `cross-phase.md` governs.

## Approach options considered (M+ only)

**Telling the user that a code or the current password was wrong.**
*Chosen: three error codes of their own* — `code_not_accepted` (400) for a wrong authenticator or recovery code on the second screen and at re-confirmation, `current_password_wrong` (400) for a wrong current password, and `password_too_common` (400) for a new password on the list. The web app shows one translated text per code, and conventions let a feature add a code the user must be told apart.
*Rejected: reusing `sign_in_failed` (401).* A 401 on a signed-in screen reads as "signed out", and the screens would need text of their own outside the shared mechanism.

**Where the host commands get their database rights.**
*Chosen: a `HostContext` the `db` module opens on the owner pool, whose opener only `cli` may call.* The services the commands use take it as their first argument, so no route can reach them.
*Rejected: the commands writing SQL of their own.* The rules — one owner, an invitation that ends the earlier one, the second-step reset — would then exist twice.

**Distinguishing an authenticator code from a recovery code on the second screen.**
*Chosen: by its shape* — six digits is an authenticator code, sixteen letters and digits (spaces and hyphens ignored) a recovery code — one input for both.
*Rejected: a separate "use a recovery code" screen.* One more screen and route for no safety gain: both kinds count toward the same limit.

**The language after sign-in.** *Chosen: the account's language, applied by the language provider as soon as the signed-in person is known.* *Rejected: keeping the browser's stored choice.* Requirement 31 says it follows the account.

## Approach

The `accounts` module holds every rule of this phase as services over small data-access files, in the server layers `.ndf/project/conventions.md` sets. The `db` module gains the six tables, the four identity functions as hand-written migrations, the identity lookups and the failed-attempt store. The `http` module gains session resolution and the session-kind gate, so every later route says which kind of session it accepts. The `access` module starts with the signed-in person and the owner check. `mail` sends the two emails, built from the shared translation files. `cli` gains the two host commands. The web app gains the sign-in, invitation, setup, reset and settings screens and a session provider, and the sign-in screen takes the start page's place.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `apps/api/src/clock.ts` (new) — `Clock` (`now(): Date`) and `systemClock`. It belongs to no module, imports none, and any module may import it, like `errors.ts`, `config.ts` and `log.ts`.
  - `apps/api/src/errors.ts` (modified) — classes for the eight codes this feature adds: the five of `cross-phase.md` and the three above.
  - `apps/api/src/config.ts` (modified) — the server's new settings (below), and `loadHostConfig` for the commands.
  - `apps/api/src/db/` (modified) — `schema.ts` (six tables), `migrations/` (generated tables and policies; hand-written grants and identity functions), `identity.ts` (new: the four lookups; on the list of files that may make an `OrganisationRef`), `attempts.ts` (new: the failed-attempt store), `host-context.ts` (new: `openHostContext`, called only from `cli`).
  - `apps/api/src/access/` (new) — `actor.ts` (`Actor`, made only by `http/session.ts` through `actorFromSession`), `authorise.ts` (`authorise.owner` → `OwnerScope`).
  - `apps/api/src/http/` (modified) — `session.ts` (new: cookie, resolution, the gate), `routes.ts` (the kind methods), `create-app.ts` (the session middleware; dependencies passed to handlers).
  - `apps/api/src/accounts/` (new) — data access: `accounts.data.ts`, `invitations.data.ts`, `password-resets.data.ts`, `sessions.data.ts`, `recovery-codes.data.ts`; pure rules: `passwords.rules.ts`, `codes.rules.ts`; helpers: `passwords.ts` (hashing, the cap, the dummy hash), `tokens.ts`, `second-step-secret.ts` (encryption), `authenticator.ts` (otplib), `address-hash.ts`; services: `invitations.service.ts`, `sign-in.service.ts`, `second-step.service.ts`, `sessions.service.ts`, `password-reset.service.ts`, `account.service.ts`, `host.service.ts`; routes: `auth.routes.ts`, `invitation.routes.ts`, `password-reset.routes.ts`, `account.routes.ts`; data: `common-passwords.txt`.
  - `apps/api/src/mail/` (new) — `mailer.ts` (`Mailer`, the SMTP and file implementations), `templates.ts` (the two emails from the shared translations).
  - `apps/api/src/cli/` (modified) — `setup.ts`, `owner-recovery.ts` (new).
  - `apps/api/src/app.ts`, `server.ts` (modified) — the account routes mounted; the clock, mailer and attempt store made and passed.
  - `apps/api/test-support/` (modified) — factories for the new tables, sign-in helpers, the test clock, the email fake reader, the extended schema-check list and source rules.
  - `packages/shared/src/` (modified) — `errors.ts` (three codes), `auth.ts` and `account.ts` (new: request and response schemas), `passwords.ts` (new: the length rule shared by both sides), the two translation files.
  - `apps/web/src/` (modified) — `session/session-provider.tsx` and `session/guards.tsx` (new); `screens/sign-in/`, `screens/second-step/`, `screens/setup/`, `screens/invitation/`, `screens/password-reset/`, `screens/settings/`, `screens/home/` (new); `screens/start/` (deleted); `router.tsx`, `language/language-provider.tsx` (modified).
  - `e2e/` (modified) — `start-api.ts` (new settings), `fixtures.ts` (outbox reader), `sign-in.spec.ts`, `invitation.spec.ts`, `password-reset.spec.ts`, `settings.spec.ts` (new); `start-page.spec.ts` (deleted); `look.spec.ts`, `language.spec.ts` (modified to the sign-in screen).
  - Root: `.env.example`, `README.md`, `THIRD-PARTY-NOTICES.md` (new: the SecLists MIT notice).
- **Abstraction layers:** in `accounts`, routes → services (rules in `*.rules.ts`) → data access, as conventions require. `db/identity.ts` and `db/attempts.ts` are the two exceptions Key rule 1 names. `http/session.ts` is infrastructure that calls the identity lookup and builds the `Actor`.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - Sign-in: body → `sign-in.service` → a password-check slot → `attempts.recordFirst` → `identity.accountByEmail` → `passwords.verify` (real or dummy hash) → `inOrganisation(lookup)` creates the session → the route sets the cookie.
  - A signed-in request: cookie → `session.ts` → `identity.sessionByTokenHash` → rules on expiry and state → `Actor` or pending session → the gate → handler.
  - Accepting an invitation: token → `identity.invitationByTokenHash` → `inOrganisation(lookup)`: consume link, set password, activate, create session → cookie.
  - Reset request: answered 202 at once; then in the background `identity.accountByEmail` → `inOrganisation` creates the link → commit → `mailer.send`.
  - Setup command: `openHostContext` → `host.service.createOrganisationWithOwner` → commit → `mailer.send` → printed result.

## Proportionality (every design)

- **Surface area shipped:** about 110 files: some 45 in `apps/api` (6 tables, 4 identity functions, 12 routes, 2 commands) with about 25 test files, 25 in `apps/web` (8 screens) with their tests, 5 in `packages/shared`, 6 browser-test files, plus the password list and its notice.
- **Failure mode prevented:** someone getting into an account that is not theirs — by guessing a password or a code, replaying a code or link, using a link after it should have stopped working, keeping a session the account's owner thinks is gone, or learning which addresses have an account — or a later route answering a person who only typed a password.
- **Cost-vs-value justification:** the phase is large because each rule of requirements 5 to 18 is a separate attack it must close, and each comes with the test that shows it closed. It is kept as small as the rules allow: one input for both kinds of code, no screen or route for actions on someone else's account (`decisions.md`, entry [2026-12-07]), no owner-change check until a route needs one, no per-address limit beyond the one the spec sets. The three new error codes cost three translated texts and spare the screens text of their own.

## Description (every design)

- `architecture/accounts.md` (new, as `cross-phase.md` declares) — account states, the session kinds and their lifetimes, the second step, the token and link rules, the host commands' services.
- `architecture/data-isolation.md` (new, declared by the skeleton) — the identity lookups and the failed-attempt store join it.
- `architecture/access.md` (new, as `cross-phase.md` declares) — as far as this phase builds it: the `Actor`, the session-kind gate, `authorise.owner`. `people-and-teams` adds the scopes.
- `architecture.md` (the map) — `apps/api/src/clock.ts` joins the files that belong to no module; "How the parts connect" already states the session rules.

The close writes them from the shipped code.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Settings.** `loadConfig` gains: `SECOND_STEP_KEY` (32 bytes, base64) and `SECOND_STEP_KEY_ID`; `ADDRESS_HASH_KEY` (32 bytes, base64); `MAIL_TRANSPORT` (`smtp` or `file`), with `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` for SMTP and `MAIL_OUTBOX` (a directory) for the file. `.env.example` carries local values for all of them, `MAIL_TRANSPORT=file`; in production mode the server refuses the local keys from `.env.example` and the file transport, as it refuses the local database password. `loadHostConfig` reads the same settings plus `MIGRATION_DATABASE_URL` and `PUBLIC_BASE_URL`, with the same refusals; the commands use it.

**Errors.** `apps/api/src/errors.ts` gains `SignInFailedError`, `TooManyAttemptsError`, `LinkInvalidError`, `EmailUnavailableError`, `SecondStepRequiredError`, `CodeNotAcceptedError`, `CurrentPasswordWrongError`, `PasswordTooCommonError`; `packages/shared` gains the last three codes, and both translation files a text for each (the skeleton's test that every code has a text checks it).

**Database.**
- `identity.ts`: `accountByEmail(pool, email)`, `sessionByTokenHash(pool, hash)`, `invitationByTokenHash(pool, hash)`, `passwordResetByTokenHash(pool, hash)`. Each calls one SQL function, returns `null` or one object with an `organisation` property holding an `OrganisationRef` (made with `mintOrganisationRef`), and nothing else beyond its caller's columns: the account lookup returns id, role, state, password hash, whether the second step is confirmed, name and language; the session lookup returns the session's id, kind, expiry, end, `second_step_at`, `failed_checks`, and the account's id, role, owner mark, state, name, language and email address; the link lookups return the link's id, expiry, use, end and creation time, and the account's id, state, role, name, language and email address.
- `attempts.ts`: `recordFirst(pool, addressHash, now)` → `{ allowed: false }` or `{ allowed: true, attemptId }` — one transaction at the default isolation level (read committed): `select pg_advisory_xact_lock($key)` as a statement of its own, before the others (key: the first 8 bytes of the hash as a signed 64-bit number), then removal of rows older than 15 minutes, the count for the hash, and the insert when the count is below 5; `forget(pool, attemptId)` removes one row; `clear(pool, addressHash)` removes the hash's rows. Each runs in its own short transaction on the pool, never inside an organisation's.
- `host-context.ts`: `openHostContext(ownerPool, fn)` runs `fn` in a transaction on the owner pool and passes a `HostContext`; a source rule allows the name `openHostContext` only in `apps/api/src/cli/`.

**Session resolution and the gate (`http/session.ts`).** The cookie is set with `setCookie(c, 'session', token, { prefix: 'host', httpOnly: true, sameSite: 'Lax', maxAge })` and read and removed with the same prefix. The middleware hashes the token, calls `sessionByTokenHash`, and treats as no session one that is ended, expired by the clock, or of an account that is not active. A full session becomes an `Actor`; a second-step or setup session becomes a `PendingSession`. `defineRoutes()` gains `full(method, path, handler)`, `secondStep(…)`, `setup(…)` and `anySession(…)` beside `public(…)`: a `full` handler receives the `Actor`, the others the pending session or either; a route with the wrong kind, or none, is answered `not_signed_in` before its handler runs. Handlers receive `{ db, clock, mailer, attempts, config }`, which `createApp` is given.

**Access.** `Actor` holds the account's id, organisation, role, owner mark, name, language, and the session's id and `secondStepAt`; its private constructor is reached only through `actorFromSession`, which a source rule allows only in `http/session.ts`. `authorise.owner(actor)` returns an `OwnerScope` for the owner and throws `NotAllowedError` for anyone else.

**Routes** (all paths under `/api`; every POST passes the cross-site check):

| Route | Kind | Service |
|---|---|---|
| `POST /auth/sign-in` `{ email, password }` → `{ next: 'home' \| 'second-step' \| 'setup' }` | public | `signIn` |
| `POST /auth/second-step` `{ code }` → `{ next: 'home' }` | second-step | `completeSecondStep` |
| `POST /auth/setup/start` → `{ uri, key }` | setup | `startSetup` |
| `POST /auth/setup/confirm` `{ code }` → `{ recoveryCodes }` | setup | `confirmSetup` |
| `POST /auth/sign-out` | any session | `signOut` |
| `POST /invitations/inspect` `{ token }` → `{ name, language }` | public | `inspectInvitation` |
| `POST /invitations/accept` `{ token, password }` → `{ next: 'home' \| 'setup' }` | public | `acceptInvitation` |
| `POST /password-resets` `{ email }` → 202, empty | public | `requestReset` (in the background) |
| `POST /password-resets/complete` `{ token, password }` → 204 | public | `completeReset` |
| `GET /me` → `{ name, role, isOwner, language }` | full (account route) | `currentAccount` |
| `PUT /me/language` `{ language }` → 204 | full (account route) | `changeLanguage` |
| `POST /me/password` `{ current, next }` → 204 | full (account route) | `changePassword` |
| `POST /me/reconfirm` `{ code }` → 204 | full, `authorise.owner` (kind D) | `reconfirm` |

Tokens travel in request bodies, never in a path or query, so no log line can hold one. Every response body is a shared schema.

**Services (`accounts`).** Each takes the context or the host context first, then its input, the clock where time decides, and returns data or an outcome; a route opens one `inOrganisation` and sends any email after it returns.
- `invitations.service`: `createInvitedAccount(hostCtx | ctx, …)` — inserts the account and its first link; a unique-violation on the address becomes `EmailUnavailableError`. `issueNewInvitation(…, { correctedEmail? })` — ends the account's open links, optionally changes the address (only while `invited`), makes a new one. `inspectInvitation`, `acceptInvitation` — the link is consumed by one conditional update (`used_at is null and ended_at is null and expires_at > $now`, account `invited`), in the same transaction as the password, the state change and the session.
- `sign-in.service`: `signIn` — as `cross-phase.md` (Design, Sign-in) sets, with two exact points: the password-check slot is taken first, waiting at most 2 seconds and refusing `too_many_attempts` without recording when none frees up; and a correct password removes the request's own attempt row before the session is made. `completeSecondStep` — records first for the account's address, decides the kind of code by its shape (`codes.rules`), and accepts an authenticator code with `afterTimeStep` set to the last accepted step and a conditional update `second_step_last_counter is null or < $step`, or a recovery code by `used_at is null`; on success it ends the pending session, creates the full session (with `second_step_at` only for an authenticator code), forgets its own row and clears the address. otplib's throws on a malformed code or a step beyond the window are caught as a wrong code.
- `second-step.service`: `startSetup` — refuses a confirmed second step, makes a secret with `generateSecret({ length: 20 })`, stores its base32 text encrypted (AES-256-GCM, 12-byte nonce, 16-byte tag, the account id as associated data, the key id beside it), and returns the `otpauth://` address from `generateURI` and the key text; a new start replaces a secret not yet confirmed. `confirmSetup` — checks a code against that secret, records the step, removes the account's recovery codes and stores ten new ones as hashes, ends the setup session, creates a full session with `second_step_at`. `resetSecondStep` — clears the secret, the confirmation and the step, removes the recovery codes, ends all sessions. `reconfirm` — for the owner; the same code check; a correct code sets the session's `second_step_at` and `failed_checks` to zero; a wrong one, a recovery code included, adds one to `failed_checks` and ends the session at five; it returns the outcome and the route throws `code_not_accepted` or, at the fifth, `not_signed_in`.
- `sessions.service`: `createSession(ctx, account, kind, { secondStepAt? }, clock)` with the lifetimes of `cross-phase.md`; `endSession`; `endAllSessions(ctx, accountId, { except? })` — used by deactivation, reset, password change and the commands.
- `password-reset.service`: `requestReset` — the route answers 202 first and starts this as a promise nothing awaits, whose failure is caught and logged by its class; when the account is active and no link was made for it in the last 5 minutes, makes a 1-hour link; `completeReset` — consumes the link (`used_at`, `ended_at`, expiry, account `active`), sets the password, ends the account's other links and all sessions; the route clears the address's attempts after the transaction.
- `account.service`: `currentAccount`, `changeLanguage`, `changePassword` — checks the current password under a slot; wrong adds to `failed_checks` as above and the route throws `current_password_wrong`; right checks the new one, sets it, ends the other sessions and the open reset links, and sets `failed_checks` to zero.
- `host.service`: `createOrganisationWithOwner(hostCtx, …)` — refuses when any organisation exists; `recoverOwner(hostCtx, { correctedEmail? })` — refuses unless exactly one organisation exists; invited owner → `issueNewInvitation`; active owner → refuses a corrected address, otherwise `resetSecondStep`, and the command clears the owner's address after the transaction.
- Rules: `passwords.rules.checkNewPassword(text)` → `ok | too_short | too_long | too_common` against the list, lower-cased; `codes.rules.kindOf(input)` → `authenticator | recovery | malformed`.

**Passwords (`passwords.ts`).** `hash` and `verify` with @node-rs/argon2's defaults — Argon2id, 19456 KiB, 2 passes, parallelism 1 — passing no algorithm, since the library's `Algorithm` enum does not compile under the project's settings. `verify` never throws to its caller: a malformed stored string is a wrong password. A fixed dummy hash, made once at start with the same settings, is verified for an unknown or inactive account; a test compares the time of the two paths. A counting semaphore of four slots guards every check.

**Tokens and codes (`tokens.ts`).** Link and session tokens: 32 random bytes, base64url; stored as SHA-256. Recovery codes: 16 characters from the base32 alphabet, shown in groups of four, compared after removing spaces and hyphens and upper-casing; stored as SHA-256.

**Mail.** `Mailer.send({ to, toName, template: 'invitation' | 'password-reset', language, link })`. `templates.ts` builds subject and body from the keys `emails.<template>.subject` and `.body` with the name and link put in, as plain text. `smtpMailer(config)` uses nodemailer with `connectionTimeout` 5000, and with `secure` when `SMTP_SECURE` is set (port 465) — otherwise nodemailer upgrades the connection when the server offers it; the real service and its settings are chosen with the host (`open-questions.md`, the email service); `fileMailer(dir)` appends one JSON object per email to `<dir>/outbox.jsonl`, which the tests and the README's development steps read. A failed send is logged by its class and returned as `false`; the commands print "invitation not sent" and exit with a failure status, leaving the invitation stored.

**Host commands.** `pnpm cli setup --org <name> --name <name> --email <address> --role <label> --language <nl|en>` and `pnpm cli owner-recovery [--email <corrected address>]` run `apps/api/src/cli/setup.ts` and `owner-recovery.ts` with `loadHostConfig`; each prints what it did in one or two lines and never prints a token or link.

**The common-password list.** `apps/api/src/accounts/common-passwords.txt`: the 46,146 distinct lower-cased entries of 12 or more characters from SecLists' `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` at commit `ceb2223e60b15733ce9c91f05338f934cc73ded2`, one per line, loaded once into a set at start. `THIRD-PARTY-NOTICES.md` carries SecLists' MIT notice and the file's origin.

**Web app.**
- `SessionProvider` asks `GET /api/me` once and after each sign-in, accept, second step, setup or sign-out; `not_signed_in` means signed out. While a person is signed in, `LanguageProvider` follows `me.language`; the switch shows on public screens only.
- Screens and addresses: `/sign-in`, `/sign-in/code`, `/setup`, `/invitation` (token in the fragment), `/forgot-password`, `/reset-password` (token in the fragment), `/settings`, `/` (the signed-in page). A token page reads the fragment, removes it from the address bar, and posts the token. Guards choose what to show: a signed-out person on a protected address goes to `/sign-in`, a signed-in one on `/sign-in` goes to `/`; the server refuses regardless.
- Setup draws the `otpauth://` address with `qrcode`'s `toCanvas`, shows the key in groups of four, then the ten recovery codes with a "saved them" button that leads on.
- Forms use the skeleton's components and keep their values when saving fails; length rules come from `packages/shared/src/passwords.ts`.

**Test support.** Factories `makeAccount` (practitioner or client, any state, a password, optionally a confirmed second step with a known secret), `makeInvitation`, `makePasswordReset`, `makeSession`; `signInAs(app, kind)` returning a cookie for a client, a practitioner, the owner with a fresh or a stale code, a second-step session and a setup session; `testClock(start)` with `advance`; `codeFor(secret, time)`; `readOutbox(dir)`.

## Data model

The six tables, columns, checks, references, grants and the three roles are those of `cross-phase.md` (Design, Data model); this phase adds `created_at` to `sessions` and `recovery_codes`, and nothing else. The identity functions are `public.account_by_email(text)`, `public.session_by_token_hash(bytea)`, `public.invitation_by_token_hash(bytea)` and `public.password_reset_by_token_hash(bytea)` — `SECURITY DEFINER`, owned by the owner role, `SET search_path = pg_catalog, pg_temp`, tables named with their schema, `LIMIT 1`, execute revoked from everyone and granted to the application role. The schema checks' expected description gains the six tables, `sign_in_attempts` as the one exception, the grants, and the four functions.

## External-system contracts (only when integrating new external systems)

- **Authenticator apps (RFC 6238)** — as `cross-phase.md` states; the otplib 13.6.0 call shapes are in the spec's Research findings, and the RFC's Appendix B values are the tests' ground truth.
- **SMTP** — nodemailer 10.6.4, plain text only; the failure codes in the spec's Research findings are the tests' contract for the SMTP path, tested against an in-process SMTP server.

## Failure modes

- **Two requests send the same code, link or recovery code at once.** One conditional update each; the second finds no row.
- **Someone guesses passwords or codes for one address.** The record-first limit, with its lock as a separate statement; measured at 5 of 20 in Research.
- **Someone keeps the server busy hashing.** Four slots, a 2-second wait, then `too_many_attempts` with nothing recorded.
- **A code's step is ahead of the server's clock, or the code is malformed.** otplib throws; the service treats it as a wrong code.
- **The second-step key changes or is lost.** Decryption throws; the service answers as a wrong code and logs the class; the owner resets that practitioner's second step (or `owner-recovery` the owner's).
- **An email cannot be sent.** The invitation or link stays; the command says so; a reset request's failure is only logged.
- **A session outlives its account's activity.** Resolution refuses a session of an account that is not active, whatever its expiry.
- **A promotion is half done.** Ending the old session and creating the new one share one transaction.
- **A token reaches a log.** Tokens travel in bodies; the request log holds route patterns; a log-capture test fails on a token, an address or a code.
- **A production server runs with development keys or the file mailer.** Settings refuse them at start, in the server and in the commands.

## Verification ground truth

**The look of the sign-in screen (requirement 33).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width when the check runs. The binding elements are those of `cross-phase.md` (Design, Verification ground truth), whose readings this phase does not restate: the text, the brand token on the top bar and the primary button ("sign in"), the secondary button (the language switch), the panel, the page heading and the top bar. Incidental: where the form sits, and everything at 390 pixels wide except that the screen fits without sideways scrolling. The check runs on the task that builds the sign-in screen and the browser tests; the skeleton's `look.spec.ts` moves to this screen.

## Open questions (linked from open-questions.md)

None of this phase's own.
