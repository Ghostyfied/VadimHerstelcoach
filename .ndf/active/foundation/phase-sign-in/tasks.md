# Tasks: foundation — phase sign-in

Twenty-two tasks, in the order they are built. Requirements A1 to A24 are in
this folder's `spec.md`; contracts are in `design.md` and are not restated here
beyond what a criterion needs. This phase starts when the `skeleton` phase has
shipped (`design.md`, **Depends on:**); every task assumes the skeleton's
commands, test databases and browser tests work as its plan says.

Pre-Tasks checkpoint, 2026-12-07: the skeleton's branch held only its
phase-start commit, so there was no built code to check this list against. The
first task opens with the pre-dispatch checks of `/implement`, which read the
skeleton as it shipped.

From 2026-12-12 to 2026-12-13 the database on the owner's machine was down
(Docker was not running), and by the owner's ruling the tests that need it —
the integration tests and the browser tests — waited (`decisions.md`, entry
[2026-12-12][b]). Tasks 13 to 19 were closed in that time on lint, the type
check and the tests that need no database; the whole suite ran on 2026-12-13
and passed after one fix (entry [2026-12-13][b]). A task closed after that has
run all of it.

## Backward-traceability tables (M+ only)

**Coverage map: spec P1 requirements → tasks**

| Requirement | Task(s) |
|---|---|
| A1 tables, policies, grants | 6 |
| A2 schema checks extended | 6, 7 |
| A3 identity lookups | 7 |
| A4 two-organisation tests per data module | 6, 10, 12, 13, 14, 16 |
| A5 injected clock, no `now()` | 2 |
| A6 setup command | 18 |
| A7 owner-recovery command | 18 |
| A8 one address one account | 12 |
| A9 new invitation, corrected address | 12 |
| A10 inspect and accept an invitation | 12, 15, 20 |
| A11 second-step setup | 14, 20 |
| A12 session kinds | 11, 13 |
| A13 the second screen | 14, 19 |
| A14 second-step reset service | 14 |
| A15 sign-in answers | 3, 13 |
| A16 the failed-attempt limit | 8, 13, 14 |
| A17 sessions, sign-out, deactivation service | 10, 11 |
| A18 route kinds, re-confirmation | 11, 17 |
| A19 password reset | 16, 21 |
| A20 own account: language, password | 17, 19, 21 |
| A21 password rules and storage | 3, 4 |
| A22 emails | 5, 12, 13, 16 |
| A23 screens | 19, 20, 21 |
| A24 second-step setup links | 13, 20 |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The look of the sign-in screen (rendered-output check) | 19 |

---

## Task 1: Shared contracts and the three new error codes

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=7 · runtime=11m
**Files affected:**
- `packages/shared/src/errors.ts`, `packages/shared/src/errors.test.ts`, `packages/shared/src/index.ts` (modified; the test holds its own list of the codes; the index keeps `./zod-settings.ts` as its first import)
- `packages/shared/src/auth.ts`, `packages/shared/src/account.ts`, `packages/shared/src/passwords.ts` and their tests (new)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `apps/api/src/errors.ts`, `apps/api/src/errors.test.ts` (modified)

**Acceptance criteria:**
- `errorCodes` holds the skeleton's ten codes, `code_not_accepted`, `current_password_wrong` and `password_too_common`, besides `unexpected`; `statusOf` gives 400 for each of the three; the eight classes of `design.md` (Errors) exist and carry their codes.
- Every code has an `errors.<code>` text in both translation files (the skeleton's test of that passes with the new codes).
- `auth.ts` and `account.ts` hold the request and response schemas of the routes table in `design.md`; a schema rejects a body with an extra field or a wrong type. `passwords.ts` holds the length rule (12 to 128 characters) used by both sides.

**Test plan:**
- Unit: each schema accepts its documented shape and rejects the cases above; the length rule at 11, 12, 128 and 129 characters.

---

## Task 2: The clock and the settings

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Files affected:**
- `apps/api/src/clock.ts`, `apps/api/src/clock.test.ts` (new)
- `apps/api/src/config.ts`, `apps/api/src/config.test.ts` (modified)
- `apps/api/test-support/local-settings.ts`, `apps/api/test-support/local-settings.test.ts`, `apps/api/test-support/browser-test-servers.test.ts`, `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts`, `apps/api/src/env-example.test.ts`, `apps/api/src/server.int.test.ts` (modified); `apps/api/src/app.int.test.ts`, `apps/api/src/http/create-app.test.ts`, `apps/api/src/http/cross-site-check.test.ts` (modified: their `Config` values); `apps/api/test-support/clock.ts` (new: the test clock)
- `.env.example` (modified — written by the owner, not by the implementer, who names the lines it must hold; `decisions.md`, entry [2026-12-11][a]), `e2e/playwright.config.ts` (modified: the step that starts `apps/api/src/server.ts` names the new settings)

**Acceptance criteria:**
- `Clock` and `systemClock` exist; `testClock(start)` with `advance(ms)` exists for tests.
- `loadConfig` requires `APP_ENV` (`development`, `test` or `production`) in place of `NODE_ENV`, and reads the keys and mail settings of `design.md` (Settings), each key from a value or a `_FILE` path; it refuses a key that is not 32 bytes, that is all zeros, or two equal keys, naming the setting and never its value.
- With `APP_ENV=production` it refuses the database password and keys of `.env.example`, the file mail transport, and a `PUBLIC_BASE_URL` without `https`; an SMTP connection is never left without TLS there — `SMTP_SECURE` is required for SMTP in every mode, and where it is `false` the production settings carry `requireTls` (`decisions.md`, entry [2026-12-11][b]). `loadHostConfig` reads the commands' settings (no `SECOND_STEP_KEY`) with the same refusals, through one shared helper.
- `.env.example` and the server's step in `e2e/playwright.config.ts` carry the new local settings, each taken from `local-settings.ts`; the development keys are constants exported from `config.ts`, as the local password is, and `local-settings.ts` imports them; `env-example.test.ts`, `local-settings.test.ts` and `browser-test-servers.test.ts` hold the agreement.
- The source rules name `clock.ts` and `background.ts` in `directions` and in `freeFiles`, in `source-rules.ts` and in the copy of both in `apps/api/src/source-rules.test.ts`; `background.ts`'s line names `log.ts`, the one file under `apps/api/src` it may import. A new rule, rule 9, fails a file under `apps/api/src/db` or `apps/api/src/accounts` whose text reads the database's clock: `now()` and PostgreSQL's other ways of asking the time, in a migration and its snapshot as in any other file there, a column default included (`decisions.md`, entries [2026-12-11][b] and [2026-12-11][c]).

**Test plan:**
- Unit: one case per bullet; a malformed key holding a marker value does not appear in the error message; the skeleton's `NODE_ENV` cases rewritten for `APP_ENV`.

---

## Task 3: Passwords — rules, list, hashing

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=18m
**Files affected:**
- `apps/api/src/accounts/passwords.rules.ts`, `passwords.ts`, `common-passwords.txt` and the tests of the first two (new)
- `THIRD-PARTY-NOTICES.md` (new); `apps/api/package.json`, `pnpm-lock.yaml` (modified: `@node-rs/argon2`)
- `packages/shared/src/zod-settings.ts` (modified: its comment says the setting also holds in the server)

**Acceptance criteria:**
- `passwords.rules.ts` takes the length rule from `packages/shared`. This is the server's first value import from that package, so the setting of `zod-settings.ts` holds in the server from here on, and the comment in that file says so.
- `checkNewPassword(text, commonSet)` gives `too_short` at 11 characters, `too_long` at 129, `too_common` for a listed password in any capitals, and `ok` for a 12-character uncommon one.
- `common-passwords.txt` holds the 46,146 lower-cased entries of `design.md` (The common-password list), one per line; `THIRD-PARTY-NOTICES.md` carries SecLists' MIT notice, the file's origin and commit.
- `hash` produces `$argon2id$v=19$m=19456,t=2,p=1$…`; `verify` returns `true`, `false`, and `false` for a malformed stored string without throwing; the dummy-hash path and a real wrong-password path take times within a margin the test states.
- No more than four checks run at once; a fifth waits, and is refused after 2 seconds when no slot frees.

**Test plan:**
- Unit: the rule cases; hashing and the slots (the wait shortened through an option in the test).

---

## Task 4: Tokens, codes, the address hash and the second-step secret

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=19m
**Files affected:**
- `apps/api/src/accounts/hashing.ts`, `second-step-secret.ts`, `authenticator.ts`, `codes.rules.ts` and their tests (new)
- `apps/api/test-support/codes.ts` (new: `codeFor(secret, time)`); `apps/api/package.json` (modified: `otplib`), `pnpm-lock.yaml` (modified)

**Acceptance criteria:**
- Tokens are 32 random bytes in base64url and hash to 32 bytes; recovery codes are 16 base32 characters, compared without spaces, hyphens or case; `addressHash` gives the same hash for an address in any capitals or with surrounding spaces.
- The second-step secret's base32 text round-trips through encryption with the account id; decrypting under another account id or a changed ciphertext throws.
- `authenticator.ts` reproduces the RFC 6238 Appendix B values (6-digit truncation), accepts a code one step either side and refuses two steps away, refuses a code whose step is not after the last accepted one, returns the accepted step, and turns otplib's rejections into a refusal.
  - Verification: golden-output diff — RFC 6238, Appendix B, the SHA-1 rows (times 59, 1111111109, 1111111111, 1234567890, 2000000000).
- `codes.rules.kindOf` tells a 6-digit code from a 16-character recovery code and anything else as malformed, leaving out the whitespace and hyphens typed in either (`decisions.md`, entry [2026-12-11][e]); `endsSession(5)` is true and `endsSession(4)` false.

**Test plan:**
- Unit: every case above; the test clock drives the code times.

---

## Task 5: The mailer and the three emails

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=21m
**Files affected:**
- `apps/api/src/mail/mailer.ts`, `templates.ts` and their tests (new)
- `apps/api/src/config.ts` (modified: the check on a bare address is exported, for the mailer's check on a recipient)
- `packages/shared/src/translations/nl.json`, `en.json` (modified: email texts)
- `apps/api/test-support/outbox.ts` (new: `readOutbox`); `apps/api/package.json`, `pnpm-lock.yaml` (modified: `nodemailer`, `smtp-server` as a development dependency)

**Acceptance criteria:**
- Each of the three templates is produced in Dutch and English and contains only its fixed text, the recipient's name and the link, as plain text; the name is put in on one line, and the recipient's address stands in for a name that shows nothing (`decisions.md`, entry [2026-12-11][f]).
- `fileMailer` appends one JSON object per email to `outbox.jsonl`; `readOutbox` reads them back.
- `smtpMailer` sends a single-part plain-text message to an in-process SMTP server; with nothing listening it returns `false` and logs the error's class and nodemailer's short code only; its timeouts are 10 seconds, a whole send has a deadline of 30 seconds and, in production settings, it requires TLS unless `SMTP_SECURE` is set. Neither mailer throws, and neither sends to a `to` that is not one bare address.
  - Verification: none — the contract source is nodemailer's SMTP documentation and the observed values in `spec.md` (Research findings, Email); the in-process server stands in for a real one.

**Test plan:**
- Unit: templates and the file mailer; the SMTP cases against `smtp-server` started in the test.

---

## Task 6: The sign-in tables, their policies and grants

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=25m
**Files affected:**
- `apps/api/src/db/schema.ts` (modified)
- `apps/api/src/db/migrations/` — one generated migration and one hand-written grants migration, with drizzle-kit's `meta` files (new)
- `apps/api/src/db/schema-checks.expected.ts`, `apps/api/src/db/migrations.test.ts` (modified)
- `apps/api/src/db/schema-checks.int.test.ts` (modified: its cases add to the lists of `expectedSchema` instead of replacing them)
- `apps/api/test-support/factories.ts` (modified: `makeAccount`, `makeInvitation`, `makePasswordReset`, `makeSecondStepLink`, `makeSession`, `makeRecoveryCode`; every factory takes its owner pool from one function in that file, the worker's pool by default, so that a later task can point them at another database in one place)
- `apps/api/src/db/sign-in-tables.int.test.ts` (new)

**Acceptance criteria:**
- The seven tables of `cross-phase.md` (Design, Data model), `second_step_links` included, exist with their columns, checks, unique indexes and composite foreign keys including `organisation_id`; each but `sign_in_attempts` carries the isolation policy written with the skeleton's helper on `organisation_id`.
- The application role's grants on them are exactly those of `cross-phase.md` (Grants to the application role) — on `accounts` no `UPDATE` of `id`, `organisation_id`, `role` or `is_owner` (`decisions.md`, entry [2026-12-11][g]); the schema checks pass with the extended description, `sign_in_attempts` as the one exception.
- With two organisations made by the factories, the application role outside `inOrganisation` reads no row of the six organisation tables, and inside it for one organisation neither reads nor changes the other's rows; an account cannot reference another organisation's row.
- Running `drizzle-kit generate` after the migrations leaves the migrations folder unchanged.
  - Verification: state assertion — `git status --porcelain apps/api/src/db/migrations/` prints nothing after the command.

**Test plan:**
- Integration: the isolation cases per table; the schema checks; the factories make each row kind for a given organisation.

---

## Task 7: The identity lookups

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=19m
**Files affected:**
- `apps/api/src/db/migrations/` — a hand-written migration for the five functions, with drizzle-kit's `meta` files (new)
- `apps/api/src/db/identity.ts`, `apps/api/src/db/identity.int.test.ts` (new)
- `apps/api/src/db/schema-checks.expected.ts`, `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `identity.ts` allowed to make an `OrganisationRef`, and shown to make one only from a row's own organisation)
- `apps/api/test-support/schema-catalogue.ts`, `apps/api/test-support/schema-catalogue.test.ts`, `apps/api/src/db/schema-checks.int.test.ts` (modified: the schema checks also report a `SECURITY DEFINER` function with a setting beyond its search path, and a right to execute that a role may pass on)

**Acceptance criteria:**
- The five `SECURITY DEFINER` functions of `design.md` (Data model) exist, owned by the owner role, with the fixed search path, executable only by the application role; the schema checks list exactly these five.
- `createIdentity(pool)` returns the five lookups; each returns, for its exact key, one object with an `organisation` holding an `OrganisationRef` and only the columns `design.md` (Database) names; for another key, `%`, an empty value, a text with a NUL character or null it returns `null` — tested as the application role with no organisation set, from either of two organisations. A row is returned whatever its state — expired, ended or used — and a failure of the database is passed on, never answered `null` (`decisions.md`, entry [2026-12-11][h]).
- No lookup returns the second-step secret.

**Test plan:**
- Integration: the cases above for each function, called as the application role. For each function a query of its privileges shows that the application role may execute it and that it is not granted to everyone (`has_function_privilege` for the application role is true and for `public` false), and the schema checks' list names the application role alone; the local databases have no third role to call as (`decisions.md`, entry [2026-12-11]).

---

## Task 8: The failed-attempt store

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Files affected:**
- `apps/api/src/db/attempts.ts`, `apps/api/src/db/attempts.int.test.ts` (new)
- `apps/api/src/db/schema.ts` (modified: two indexes on `sign_in_attempts`), `apps/api/src/db/migrations/` — one generated migration with drizzle-kit's `meta` files (new), `apps/api/src/db/migrations.test.ts` (modified)
- `apps/api/src/db/pool.ts`, `apps/api/src/db/pool.int.test.ts` (modified: the application pool gives up on a query the database has not answered after 12 seconds)

**Acceptance criteria:**
- `createAttemptStore(pool)` gives `recordFirst`, `forget` and `clear` as `design.md` (Database) sets: the lock as a statement of its own, on one client in one transaction, with the key passed as a decimal string.
- `sign_in_attempts` has an index on (`address_hash`, `failed_at`) for the count and one on (`failed_at`) for the removal, made in the schema with a generated migration; every `recordFirst` removes every address's rows that are 15 minutes old or older, so the table does not grow without bound (`decisions.md`, entries [2026-12-11][g] and [2026-12-11][i]). Running `drizzle-kit generate` after the migration leaves the migrations folder unchanged.
  - Verification: state assertion — `git status --porcelain apps/api/src/db/migrations/` prints nothing after the command.
- Five attempts within 15 minutes are allowed and the sixth refused without being recorded; attempts made while refused do not lengthen the block; at 15 minutes after the oldest, an attempt is allowed again — all with the clock moved, no sleeping.
- Twenty calls for one address at the same moment, run five times, record exactly five each time; the count is read only once the address's lock is granted.
- The table holds only an id, the address hash and a time, and nothing that names a person or an organisation.

**Test plan:**
- Integration: the cases above.

---

## Task 9: Handler dependencies, the background queue and `no-store`

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=13 · runtime=n/a
**Files affected:**
- `apps/api/src/background.ts`, `apps/api/src/background.test.ts` (new)
- `apps/api/src/http/routes.ts`, `create-app.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts` and their tests (modified)
- `apps/api/test-support/dependencies.ts` (new: `testDependencies`, the dependencies object for a test, whose parts a test does not name fail when called)
- `apps/api/src/http/cross-site-check.test.ts`, `apps/api/test-support/test-server.entry.ts` (modified: the dependencies object; in the entry file a route that queues work, for the shutdown case); `apps/api/test-support/hono-routes.ts` (modified: the header is set by a handler of its own on every path, so the number it counts is six)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `http` may import `mail`; an example that breaks it)

**Acceptance criteria:**
- Handlers receive `deps` — `{ db, identity, attempts, clock, mailer, background, config, log }`. `server.ts` makes it, in `createDependencies(config, log)`: the pool with `createAppPool`, from it `createDatabase`, `createIdentity` and `createAttemptStore`, then the clock, the mailer and the queue. Its `config` holds only the environment's name, the public base address and the two keys — not the database's address or the mail server's password (`decisions.md`, entry [2026-12-11][k]). `buildApp(deps)` adds the route sets and `createApp` takes the whole. `RouteDependencies` in `http/routes.ts` becomes that object; the health route already receives its dependencies as an object and is unchanged; the skeleton's tests pass with it.
- `createBackground` runs at most two jobs at once, holds at most fifty more, drops and logs beyond that, and `drain()` waits for queued and running work. A job is queued with `run(kind, job)`, its kind one of a closed list; the queue as `server.ts` makes it has those two sizes.
- `server.ts` on a stop signal stops accepting, waits for the server to close, drains the queue, then closes the pool: it hands `startServer` an `onClosed` that does the last two in that order — in `serveApp`, through which `main` and the test server both start. The other stop signal, arriving while a stop is under way, changes nothing; the same signal sent again ends the server at once, its queued work unfinished (the owner's ruling, `decisions.md`, entry [2026-12-11][l]). A job that fails is caught inside the queue and logged by its class; nothing it throws reaches the process as an unhandled rejection.
- Every response the app makes — a 200, a 204, an error answer and a not-found answer, under `/api` or not — carries `Cache-Control: no-store`, and so does the bare 500 that `startServer` gives when the app itself fails.

**Test plan:**
- Unit: the queue's limits and drain, and a job that throws. Integration: the header on each kind of answer; the shutdown order through a child process — `main` and `test-server.entry.ts` both start the server with `serveApp`, which gives `startServer` the step that drains the queue and then closes the pool; the entry file's app has a route that queues work, so the test sees the queued job finish before the pool closes.

---

## Task 10: Sessions — data and services

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/sessions.data.ts`, `accounts.data.ts`, `sessions.service.ts` and their integration tests (new); `endAllSessions` takes the organisation context here, and Task 12 widens it to the host context
- `apps/api/src/access/session.rules.ts` and its test (new)
- `apps/api/test-support/databases.ts`, `factories.ts` (modified: `inOrganisation`, `ownerRows` and `twoOrganisations`, shared by the tests with two organisations), `apps/api/src/db/sign-in-tables.int.test.ts` (modified: uses the shared `twoOrganisations`)

**Acceptance criteria:**
- `createSession` stores only the token's hash and sets the expiry from `lifetimeOf(kind, role)`: 90 days for a client, 30 days for a practitioner, 10 minutes for a second-step session, 30 minutes for a setup session; `second_step_at` only when given, and then only on a practitioner's full session and never later than the clock's time. It locks the account's row, reads the role from it, and refuses an account that is not active as a failed sign-in — also one that a deactivation under way elsewhere is about to commit.
- `isUsable` is false for an ended session, one at or past its expiry, and one whose account is not active — tested on both sides of each boundary with the clock.
- `endSession`, `endAllSessions` (with and without `except`) and `deactivateAccount` (state and sessions in one transaction) work; a second organisation's sessions and accounts are neither read nor changed.

**Test plan:**
- Unit: `session.rules`. Integration: the services, with two organisations.

---

## Task 11: Session resolution, the gate and the signed-in person

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/http/session.ts`, `apps/api/src/access/actor.ts`, `apps/api/src/access/authorise.ts` and their tests (new)
- `apps/api/src/http/routes.ts`, `create-app.ts` (modified: the kind methods; session resolution as one more handler on every path, after the cross-site check; the gate inside each route's own handler)
- `apps/api/test-support/hono-routes.ts` (modified: the number of handlers on every path)
- `apps/api/src/accounts/auth.routes.ts` (new: `GET /auth/session`, `POST /auth/sign-out`)
- `apps/api/test-support/sign-in.ts` (new: `signInAs`), `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: `makeActor` named only in `access/actor.ts`, `http/session.ts` and test files, and no cast to `Actor`, with examples)
- `apps/api/src/app.ts`, `apps/api/src/app.int.test.ts` (modified: the account routes mounted, and `appRouteSets` exported for the test over every route's kind; the registry test lists them)
- `apps/api/src/http/session-kinds.int.test.ts` (new)
- `apps/api/src/access/tokens.ts` and its test (new: `newToken` and `tokenHash`, moved from `accounts/hashing.ts`, and `isTokenText`); `apps/api/src/accounts/hashing.ts` and its test, `sessions.service.ts`, `apps/api/test-support/factories.ts` and four test files (modified: the import of the moved functions)
- `apps/api/src/http/session.int.test.ts`, `apps/api/src/accounts/auth.routes.int.test.ts` (new), `apps/api/src/http/create-app.test.ts`, `routes.test.ts` (modified)

**Acceptance criteria:**
- The cookie is written as `__Host-session` with `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` and a `Max-Age` equal to the session's remaining life in whole seconds, rounded down, and 0 when nothing is left; sign-out ends the session and sends the cleared cookie under the same name.
- A route registered with `full`, `secondStep`, `setup` or `anySession` receives what `design.md` (Session resolution and the gate) says — the session of its kind, and the dependencies of its kind, frozen: none but a public route is handed `identity`, and a `full` or `anySession` route is not handed `attempts` — and is answered `not_signed_in` before its handler runs for any other session or none.
- A test lists every registered route that is not public, calls each with a second-step and a setup session, and expects a refusal except for the routes registered for that kind.
- `GET /auth/session` gives the kind for each session; `authorise.owner` gives an `OwnerScope` for the owner and `not_allowed` for anyone else, and `isOwnerScope` tells the scope it gave from a copy or an object written out with its fields, which the compiler refuses as well; an `Actor` is made only by `makeActor` of `access/actor.ts` — its constructor refuses every other caller at run time — and `isActor`, which tests for the class's `#` private field with `in`, refuses an object cast to the type where `authorise` and the gate use it; outside test files, the source rules let only `access/actor.ts` and `http/session.ts` name `makeActor`, and fail a cast to `Actor`.

**Test plan:**
- Integration: sessions made by the factory, through the in-process app.

---

## Task 12: The host context and invitations

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=16 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/host-context.ts` and its test (new)
- `apps/api/src/accounts/invitations.data.ts`, `invitations.service.ts` and their integration tests (new)
- `apps/api/src/accounts/accounts.data.ts`, `sessions.service.ts` (modified: account insert and activation; `endAllSessions` under a host context)
- `apps/api/src/accounts/links.ts` and its test (new: `linkTo(publicBaseUrl, page, token)`); `links.rules.ts` and its test (new: `isUsableLink`)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `openHostContext` only in `db/host-context.ts`, `cli` and test files, no cast to `HostContext`, with examples)
- `apps/api/src/db/database.ts` (modified: `inTransaction`, shared with the host context; the organisation context's mark), `apps/api/test-support/databases.ts` (modified: `inHostContext`, `untilALockIsAwaited`, `ownerRows` for invitations), `sessions.data.ts` and the session tests (modified: the context type; a host context refused by the compiler), `apps/api/src/db/database.int.test.ts` (modified: five cases showing that a connection goes back to the pool only after a transaction that ended as it should — `decisions.md`, entry [2026-12-11][q])

**Acceptance criteria:**
- `createInvitedAccount` makes an `invited` account and a 7-day link, returning the token; an address that already has an account, in this organisation or another, is refused `email_unavailable` with the same response; neither the thrown error nor the captured log holds the address or any value from the failed statement. An address that is not one bare ASCII address on a host's name, at most 254 characters, and a name the table would refuse or without a letter or digit, are `invalid_input`. It never makes an owner: `createInvitedOwner` does, and takes a host context alone (`decisions.md`, entry [2026-12-11][p]).
- `issueNewInvitation` ends the account's open links — also an expired one — and makes a new one; with a corrected address it changes the address; both are refused unless the account is `invited`.
- `acceptInvitation` checks the token, then the new password's rules, before hashing the password; in one transaction a conditional update consumes the link, another sets the password and activates the account, and the session is made — a test makes the last step fail and finds all of it undone; a used, expired, ended or unknown link, or an account no longer `invited`, gives `link_invalid`; two accepts at once succeed once. `inspectInvitation` returns name and language without using the link.
- A practitioner's accept gives a setup session; a client's gives a full session; the address's failed attempts are cleared by the accept route of Task 15, after the transaction, not by the service (`decisions.md`, entry [2026-12-11][i], point (5)).
- `linkTo` builds `PUBLIC_BASE_URL` + `/` + the page + `#` + the token, and the token appears nowhere before the `#`.
- The database holds the invitation token and the password only as hashes, and the captured log holds no address, password or token.
- The services work under `inOrganisation` and under a host context; a second organisation's rows are neither read nor changed through the organisation context. Under a host context, with two organisations present, a row a service inserts lands in the organisation the caller named, and a new invitation in its account's own. A function that takes the organisation context alone is refused a host context by the compiler.
- A `HostContext` cannot be constructed outside `db/host-context.ts`: the constructor refuses it at run time, and `openHostContext` is the only way to get one.

**Test plan:**
- Integration: every case, with two organisations and the test clock.

---

## Task 13: Sign-in and second-step setup links

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/sign-in.service.ts`, `second-step-links.data.ts` and their tests (new)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: the stored password hash read with the account's row locked)
- `apps/api/src/accounts/auth.routes.ts` (modified: `POST /auth/sign-in`), `links.routes.ts` (new: `POST /links/setup/open`)
- `apps/api/src/accounts/second-step.service.ts` (new: `sendSetupLink`, `queueSetupLinkEmail`, `openSetupLink`)
- `apps/api/src/accounts/passwords.ts` (modified: `withSlot(fn)`, the slot `signIn` holds for record-first, lookup and check; inside it `signIn` calls `checkWithinSlot` — planned as `check`, which Task 3 built as `verify` without a slot of its own —, and a test runs four sign-ins at once and sees all four answered)
- `apps/api/src/app.ts`, `apps/api/src/app.int.test.ts` (modified: `links.routes.ts` mounted)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: rule 12 — `checkWithinSlot` of `accounts/passwords.ts` named only there and in `accounts/sign-in.service.ts`, the hashing library and `passwordSlots` only in `accounts/passwords.ts`, with examples)
- `apps/api/src/http/request-body.ts` (new: the body parser the routes of Tasks 13 to 17 share), `apps/api/src/accounts/second-step.service.int.test.ts`, `links.routes.int.test.ts` (new), `apps/api/test-support/databases.ts` (modified: `impatientDatabase`, `failingLastDatabase`, `ownerRows` for setup links), `apps/api/src/accounts/invitations.service.int.test.ts` (modified: uses the shared `impatientDatabase`)

**Acceptance criteria:**
- A wrong address, a wrong password, and an account that is invited, withdrawn or deactivated all get `sign_in_failed`, and the dummy hash is checked for them.
- A correct password: removes its own attempt row; ends the session the request's cookie names, in a transaction of its own in that session's organisation with that session's account's row locked first; for a client makes a full session and clears the address; for a practitioner with a confirmed second step makes a second-step session; for one without, makes no session, queues a setup link email and answers `setup-link-sent`.
- A password changed after it was checked and before the session is made gives `sign_in_failed` and no session — the attempt's row is by then forgotten and the cookie's session ended, and neither is undone —: with the account's row locked, the stored hash is read again and must be the one that was checked (`decisions.md`, entry [2026-12-11][m]).
- One password slot is taken once per sign-in, before the attempt is recorded; when none frees within 2 seconds the request is `too_many_attempts` and nothing is recorded. Four sign-ins sent at once are all answered: inside its slot `signIn` checks the password with `checkWithinSlot` (planned as `check`), which takes no slot of its own and refuses to run outside one, and the source rules let only `accounts/passwords.ts` and `accounts/sign-in.service.ts` name it outside test files, and only `accounts/passwords.ts` the hashing library and the slots (`decisions.md`, entry [2026-12-11][d]).
- The sixth attempt within 15 minutes is `too_many_attempts` for a known and an unknown address; a correct password alone does not clear a practitioner's earlier failures.
- A setup link lasts one hour; a second sign-in within 5 minutes sends none, and a later one makes a new link that ends the earlier ones (`decisions.md`, entry [2026-12-12][a]); opening it consumes it once, gives a setup session, ends the account's other setup links, and gives `link_invalid` for a confirmed second step or an inactive account. The sign-in that sent it leaves earlier failures unchanged. The setup link is stored only as a hash, its email holds it after `#` in a `linkTo` address, and a failed send leaves the link stored and is logged by class.
- The routes take tokens and addresses only in the body; the captured log holds no address, password or token.

**Test plan:**
- Integration through the in-process app; the queue drained in the test; emails read from the file mailer; a second organisation's setup links neither read nor changed.

---

## Task 14: The second step — setup, codes, recovery codes and reset

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/second-step.service.ts`, `sign-in.service.ts` (modified: `completeSecondStep`), `accounts.data.ts`, `sessions.data.ts` (modified: the secret, its confirmation and step; ending the account's other setup sessions; whether a session is still open), `recovery-codes.data.ts` (new), `second-step.rules.ts` (new: `needsSetup`, `givesCodes`), and their tests
- `apps/api/src/accounts/second-step-links.data.ts` (modified: `endOpenSecondStepLinks` also takes a host context), `authenticator.ts` (modified: `newAuthenticatorSecret`, `authenticatorAddress`), and their tests
- `apps/api/src/accounts/auth.routes.ts` (modified: `POST /auth/second-step`, `POST /auth/setup/start`, `POST /auth/setup/confirm`)
- `apps/api/src/app.int.test.ts` (modified: the registry test lists the new routes)
- `apps/api/test-support/` (modified: `databases.ts`, `sign-in.ts`; new: `attempts.ts`, `responses.ts` — helpers the tests of several files share), and the tests of `links.routes`, `auth.routes` that now use them

**Acceptance criteria:**
- `startSetup` is refused for a confirmed second step, and for a setup session that has ended; it stores the secret encrypted, replacing an unconfirmed one, and returns the `otpauth://` address and the key text.
- `confirmSetup` with a correct code locks the account's row before any session row is touched — reading under that lock the secret the code is checked against —, confirms by one conditional update of that row, stores ten new recovery codes as hashes (the earlier ones stop working), ends the account's other setup sessions and this one, and its open setup links, and makes a full session that records the code's time; the ten codes are in the answer once and never again. A wrong code there is `code_not_accepted` and counts toward nothing.
- On the second screen: an authenticator code within one step is accepted once — also when two requests send it at once — and gives a full session with the code's time; a recovery code works once and gives a full session with no time; a wrong code is `code_not_accepted` and counts toward the address's five; the pending session is ended by a conditional update, after the account's row is locked and before the full one is made; success clears the address.
- `resetSecondStep` leaves no secret, no working recovery code, no session and no open setup link; the next correct password sends a setup link (a link of the account made in the 5 minutes before keeps that sign-in from sending one).
- The captured log holds no code, recovery code, secret or address.

**Test plan:**
- Integration, with `codeFor(secret, time)` and the test clock; two organisations for the data files.

---

## Task 15: The invitation routes

**Status:** COMPLETE
**Cost:** class=C2+security · reviewers=tqg,pg,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C2 +security
**Reviewers (declared):** tqg, pg, sr
**Files affected:**
- `apps/api/src/accounts/links.routes.ts` (modified: `POST /links/invitation/inspect`, `POST /links/invitation/accept`) and its integration test; the route clears the address's attempts after a client's accept
- `apps/api/src/app.int.test.ts` (modified: the registry test lists the new routes)

**Acceptance criteria:**
- Inspect answers name and language for a valid token and `link_invalid` otherwise, using nothing up.
- Accept answers what `acceptInvitation` decides on the new password's rules (`invalid_input` — also for a text that is not well-formed Unicode, such as a lone surrogate — and `password_too_common`; the service checks them, the route relays; a length outside 12 to 128 is refused by the route's schema first), sets the cookie of the session the service made, and answers `next: home` for a client and `next: setup` for a practitioner.
- Both are public, pass the cross-site check, and take the token only in the body; the captured log holds no token or password.

**Test plan:**
- Integration through the in-process app.

---

## Task 16: Password reset

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/password-resets.data.ts`, `password-reset.service.ts` and their tests (new)
- `apps/api/src/accounts/links.routes.ts` (modified: `POST /password-resets` and `POST /links/password-reset/complete`) and `links.routes.test.ts` (new: what the two routes refuse and answer before anything is looked up, without a database); `accounts.data.ts` (modified: setting the password) and its test
- `apps/api/src/accounts/passwords.ts` (modified: `hashNewPassword`) and its test; `invitations.service.ts` (modified: calls it); `packages/shared/src/auth.ts` (modified: the address in a reset request is at most 254 characters) and its test
- `apps/api/src/app.int.test.ts` (modified: the registry test lists the new routes); `apps/api/src/server.int.test.ts` (modified: a started server sends a real reset email that fails); `apps/api/test-support/databases.ts`

**Acceptance criteria:**
- The request answers 202 with no body for a known and an unknown address, at the same speed; its work runs on the queue: for an active account with no link in the last 5 minutes it makes a 1-hour link and sends the email; two requests at once send one.
- Completing checks the token before hashing; refuses a new password that is too short, too long, not well-formed Unicode (all three `invalid_input`) or common; consumes the link once; sets the password; ends the account's other reset links, its open second-step setup links and all its sessions; clears the address's failed attempts — also while the address is blocked; does nothing for an invited, withdrawn or deactivated account. A new request leaves an earlier link working. A request whose address is longer than 254 characters is refused as `invalid_input`, whatever the address.
- A second organisation's links are neither read nor changed; the reset token is stored only as a hash and its email holds it after `#`; a failed send leaves the link stored and is logged by class; the captured log holds no address, password or token.

**Test plan:**
- Integration through the in-process app, with the queue drained and the test clock.

---

## Task 17: The account routes and re-confirmation

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/account.service.ts`, `account.routes.ts` and their tests (new)
- `apps/api/src/accounts/second-step.service.ts` (modified: `reconfirm`; `startSetup` reads its session with `lockSession`), `second-step.rules.ts` (modified: whether an account may still reconfirm) and its test, `sessions.data.ts` (modified: the session-row lock, taken after the account's row is locked — by `lockAccountWithSecondStep` in `reconfirm`, which reads the stored second step under that lock, by `lockAccount` elsewhere — and the atomic count), `accounts.data.ts` (modified: language; the password is set with `setActiveAccountPassword`, the reset links ended with `endOpenPasswordResets` and the new password judged and hashed with `hashNewPassword`, all built by Task 16)
- `apps/api/src/accounts/sessions.service.ts` (modified: `SessionCheck`, `lockSessionForAnswers`, `countWrongAnswer` — what the two services share) and the tests of `sessions.data` and `accounts.data`; `account.routes.test.ts` and `account.service.test.ts` (new: what needs no database)
- `apps/api/src/app.ts`, `apps/api/src/app.int.test.ts` (modified: `account.routes.ts` mounted); `apps/api/src/http/session-kinds.int.test.ts` (modified: its made-up route is no longer `GET /me`)

**Acceptance criteria:**
- `GET /me` gives name, role, owner mark and language for a full session and `not_signed_in` without one; `PUT /me/language` changes the language of the next answer and the next email.
- `POST /me/password` refuses a new password that is too short, too long, not well-formed Unicode (all three `invalid_input`) or common; with the right current password it sets a valid new one, ends the other sessions, the open reset links and the open second-step setup links, and leaves the wrong-answer count as it is; a wrong current password is `current_password_wrong`.
- `POST /me/reconfirm` for the owner: a correct code sets `second_step_at`, is refused when sent again, and sets the count to zero; a recovery code or a wrong code counts, and the recovery code is not used up; a caller who is not the owner is `not_allowed`.
- Wrong answers from both routes share one count on the session; the fifth ends the session and is answered `not_signed_in`; ten wrong answers sent at once check at most five before the session ends — ten wrong codes are checked one after the other, five of them; of ten wrong passwords one is checked and the other nine are `too_many_attempts`, since one change of an account runs at a time. The captured log holds no password or code.

**Test plan:**
- Integration through the in-process app, with `signInAs` for each kind of caller.

---

## Task 18: The two host commands

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/host.service.ts`, `apps/api/src/cli/setup.ts`, `apps/api/src/cli/owner-recovery.ts` and their tests (new); `apps/api/src/cli/host-commands.ts` (new: the one entry file) and `cli/command-io.ts` (new: what both commands share), with their tests; `apps/api/test-support/host-commands.ts`, `command-output.ts` (new)
- `apps/api/src/mail/mailer.ts` (modified: `mailerFor`, the one choice of mailer) and `server.ts` (modified: uses it); `apps/api/src/accounts/invitations.service.ts` (modified: its two refusal texts and the name rule are exported) and its test (new)
- `apps/api/src/accounts/organisations.data.ts` (new: counting organisations and inserting one, under the host context), `accounts.data.ts` (modified: finding the owner)
- `apps/api/src/db/host-context.ts` and its test (modified: how the host service gets a source for the organisation it inserts; `createInvitedOwner` and `createInvitedAccount` of Task 12 take one)
- `package.json` (modified: the `cli` script), `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `cli`→`mail`, with an example; `db/host-context.ts` joins the files that may name `mintOrganisationRef`, and the new function's name is allowed only in that file, in `accounts/host.service.ts` — which the design has get the source from it for the organisation it inserted — and in test files, each with an example — the test asserts the list of files exactly; a host command imports of `accounts` the host service alone and of `db` the host context and the owner pool, and an account is inserted through the invitation service alone, each by a source rule with its examples)

**Acceptance criteria:**
- `pnpm cli setup …` creates the organisation and its owner (practitioner, owner mark, role label from the three, language) and sends the owner an invitation; run again, it changes nothing and exits with a failure status and a message; two runs at once create one organisation. The owner is made through `createInvitedOwner` and no other way. An address or a name the service refuses — an address with a letter outside ASCII or not on a host's name, a name without a letter or digit — makes the command exit with a failure status and a message that says in plain words which of the two was refused, without repeating what was typed.
- The function that gives a source for an organisation's id takes a host context and nothing else — an organisation context is refused by the compiler, and a cast or a copy when it runs — reads the organisation's row inside that host transaction and gives a source only for an id that row has, with an error of fixed text otherwise; it is the file's only use of the mint. The host service finds the account it acts on itself, inside the command's host transaction, and a command takes no account id from an argument, a setting or a prompt: with two organisations in the database, an owner recovery changes no row of the organisation it does not mean.
- `pnpm cli owner-recovery`: an invited owner gets a new invitation — to a corrected address when given — and the earlier link ends; an active owner's second step is reset, their sessions end and their address is cleared; a corrected address for an active owner is refused; it refuses unless exactly one organisation exists and its owner is invited or active — so with two organisations it changes no row of either.
- A failed send leaves the invitation stored, prints "email not sent" and exits with a failure status; the invitation email holds its token after `#`; no command prints a link or token, and the commands reach the database only through `host.service` and the data files it calls; outside `db/host-context.ts`, only `cli` and test files can name `openHostContext`. The attempt store the owner-recovery command clears is made on the owner pool.

**Test plan:**
- Integration: the commands run as child processes against the worker database with the file mailer.

---

## Task 19: Session, guards, the signed-in page, and the sign-in screens

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=14 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/session/session-provider.tsx`, `session/guards.tsx`, `layouts/signed-in-layout.tsx`, `screens/home/home-page.tsx`, `screens/sign-in/`, `screens/second-step/` and their tests (new); `screens/start/` (deleted)
- `apps/web/src/api/api-client.ts`, `language/language-provider.tsx`, `language/language-switch.tsx`, `router.tsx` and their tests (modified)
- `apps/web/src/ui/text-field.tsx` with its style sheet and test (new: the labelled input of the two screens); `apps/web/test-support/render-app.tsx` (new: renders the app as `main.tsx` puts it together, for the component tests); style sheets of the signed-in layout and the two screens (new)
- `apps/web/src/ui/button.tsx`, `ui/button.test.tsx` (modified: a `type`; `onClick` optional for a submit button); `apps/web/test-support/fake-api.ts` (modified: answers for the session, the signed-in person and the sign-in routes, each parsed with its shared schema); `apps/web/src/main.tsx` (modified: the session provider); `apps/web/src/screens/not-found/not-found-page.test.tsx` (modified: the start address sends a signed-out person to `/sign-in`)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `apps/api/test-support/databases.ts` and its test (modified: `useBrowserTestDatabase()`, by which a Playwright process — and no Vitest worker — points the factories' owner pool at the browser-test database); `apps/api/test-support/outbox.ts` (modified: `emptyOutbox`, which `e2e/prepare-database.ts` calls) and `outbox.test.ts` (new)
- `e2e/prepare-database.ts` (modified: removes the emails earlier runs left in the browser tests' outbox, when it empties the database), `e2e/fixtures.ts` (modified: the outbox reader, which takes the newest email for a recipient; the factories' database, named before any factory is called, and their connections ended with the Playwright worker; the one expected `401` console line of `GET /api/auth/session` ignored), `e2e/sign-in.spec.ts` (new), `e2e/start-page.spec.ts` (deleted; its block "the shared fixture fails a test" moves to `e2e/fixtures.spec.ts` (new), run on the sign-in screen, and its test of the not-found page for an unknown address moves to `e2e/sign-in.spec.ts`), `e2e/look.spec.ts`, `e2e/language.spec.ts`, `e2e/built-files.spec.ts` (modified: the sign-in screen and its texts)

**Acceptance criteria:**
- `apiRequest` accepts `null` as the schema for a 202 or 204.
- The session provider asks for the session's kind on load and after each sign-in step and sign-out, and for `/me` when the kind is full.
- Guards send a signed-out person to `/sign-in`, a full session away from `/sign-in` to `/`, a setup session to `/setup` and a second-step session to `/sign-in/code`.
- While signed in, every text follows the account's language whatever the browser prefers, and the browser's stored choice is left as it was; the language switch shows only on public screens.
- The signed-in page greets the person by name and offers settings and sign-out, in `SignedInLayout`.
- The sign-in screen replaces the start page: email and password, the language switch, a link to "forgot password", and the message for `setup-link-sent`; each error code shows its text; a failed submit keeps what was typed. The second screen takes one code field for both kinds of code.
- Browser tests at phone and desktop width: a practitioner with a confirmed second step signs in, gives a code generated from their known secret, reaches the signed-in page and signs out; a client signs in; a wrong password shows the shared text; after sign-in a browser that prefers English shows a Dutch account's screens in Dutch; each screen in both languages with no text equal to a key.
- The sign-in screen matches the concept on the binding elements listed in `design.md` (Verification ground truth).
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 pixels wide.

**Test plan:**
- Component tests with the API answered by schema-checked fakes; browser tests with accounts made by the test-support factories: each test makes an organisation and accounts of its own, counts and empties nothing of the whole database, and runs in parallel with the others (`design.md`, Browser tests' accounts and state). The start page, its browser test and the guards change together, because the guards take the start address over. After the rendered-output check, /implement records the run in `.ndf/project/testing.md` (Verification recipes); the implementer does not write that file.

---

## Task 20: Invitation, setup and setup-link screens

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=11 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/invitation/`, `screens/setup/`, `screens/setup-link/` and their tests (new)
- `apps/web/src/links/link-token.ts` (new: the hook by which a token page reads and removes its token); `apps/web/src/session/use-submit.ts` and its test (new: what a form's button sends, one request at a time), with `session/session-provider.tsx`, `screens/sign-in/sign-in-page.tsx` and `screens/second-step/second-step-page.tsx` (modified: they use it)
- `apps/web/test-support/fake-api.ts`, `render-app.tsx` (modified: the new routes' answers; rendering under `StrictMode`); `apps/web/test-support/kept-in-browser.ts` and its test (new)
- `apps/api/test-support/local-settings.ts` (modified: `E2E_WEB_ORIGIN`), `local-settings.test.ts`, `browser-test-servers.test.ts` (modified: the address, the three projects and the command's settings pinned); `e2e/fixtures.ts`, `e2e/language.spec.ts` (modified: helpers the new specs share)
- `apps/web/src/router.tsx`, the two translation files (modified); `apps/web/package.json`, `pnpm-lock.yaml` (modified: `qrcode`, `@types/qrcode`)
- `e2e/first-run.spec.ts` (new: the owner made by the setup command, from the invitation email to the signed-in page — the one test that needs a database with no organisation), `e2e/playwright.config.ts` (modified: a project `first-run` that matches that file alone (`testMatch`), with the `desktop` project's settings, and on which the `phone` and `desktop` projects depend; those two leave the file out (`testIgnore`)), `e2e/invitation.spec.ts`, `e2e/setup-link.spec.ts` (new: every other case, with invited accounts and links made by the factories), `e2e/run-cli.ts` (new: runs the setup command — `node` on the entry file `apps/api/src/cli/host-commands.ts`, with every setting passed by the runner itself, as the note from Task 18 in `open-questions.md` has it — with settings of its own, not the `commandSettings` of `apps/api/test-support/host-commands.ts`: the browser-test database with the owner role's local address from `local-settings.ts`, `APP_ENV=test`, the server's outbox, and as `PUBLIC_BASE_URL` the address at which the browser tests open the web app)

**Acceptance criteria:**
- A token page copies the fragment into memory first, removes it from the address bar, and never stores it; the invitation page shows the name and sets the password. A page uses its link up only when the person presses a button, never when it loads, so that software which opens the links in an email cannot spend one (`open-questions.md`, the bullet from task-13).
- The setup screen draws the code with `qrcode`'s `toCanvas`, shows the key in groups of four, confirms a code, then shows the ten recovery codes with a "saved them" button; component tests replace `qrcode` with a stub.
- Browser tests: the owner made by the setup service follows the invitation link from the outbox, sets a password, sets up the second step with a code from the shown key, sees ten recovery codes once and lands on the signed-in page; a practitioner without a second step signs in, opens the setup link from the outbox and sets up the second step; a used link shows the `link_invalid` text; each of these screens in both languages with no text equal to a key.

**Test plan:**
- Component and browser tests. The first-run test runs once, in its own project, at one width and in one language, before every other browser test; when it fails, Playwright runs none of the others. An invited practitioner made by the factories goes the same way — invitation, password, second step, recovery codes — in `invitation.spec.ts`, at both widths and in both languages; the other tests make their accounts with the factories too. The practitioner's setup link is not made by a factory: that test signs in and opens the link of the newest email to the practitioner in the outbox, as the criterion has it. A factory makes a link only for a case that needs one in a given state, a used one for instance, and for these tests' invitations (`design.md`, Browser tests' accounts and state).

---

## Task 21: Forgotten password and settings screens

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/password-reset/`, `screens/settings/` and their tests (new)
- `apps/web/src/ui/new-password-field.tsx` with its style sheet and test (new: the field for a new password, its rule and the rule's refusal), `ui/error-notice.tsx` (modified: `Notice`), and `screens/invitation/invitation-page.tsx` (modified: it uses the shared field)
- `apps/web/src/screens/sign-in/sign-in-page.tsx` and its test (modified: the message after a reset); `apps/web/src/router.test.tsx` (modified: the pages under a guard for a session, against the one list)
- `e2e/protected-addresses.json` (new: the addresses that need a session); `e2e/fixtures.ts`, `e2e/invitation.spec.ts`, `e2e/sign-in.spec.ts`, `e2e/setup-link.spec.ts` (modified: a shared constant; a code that is not accepted keeps what was typed)
- `apps/web/src/router.tsx`, the two translation files (modified)
- `e2e/password-reset.spec.ts`, `e2e/settings.spec.ts` (new)

**Acceptance criteria:**
- The forgot-password screen sends the request and shows the same message whatever the address; the reset page takes the token from the fragment as in Task 20 and sets a new password.
- Settings change the language — the next page follows it — and the password, showing `current_password_wrong` and `password_too_common` texts, a text for `too_many_attempts` (nothing was judged; try again) and for `invalid_input`, and sending the person to sign in after `not_signed_in`.
- Browser tests: a forgotten password reset from the outbox, then sign-in with the new one; settings changing language and password; a signed-out person sent to sign-in from every protected address; every form keeping what was typed when saving fails; each of these screens in both languages with no text equal to a key.

**Test plan:**
- Component and browser tests, the browser tests with accounts of their own made by the factories (`design.md`, Browser tests' accounts and state).

---

## Task 22: The README and the project's records

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=none · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Class:** C1
**Reviewers (declared):** none — documents only
**Files affected:**
- `README.md` (modified)

**Acceptance criteria:**
- The README says where development emails land (`MAIL_OUTBOX`), how to run `pnpm cli setup` and `pnpm cli owner-recovery` with their options, and what the new settings and `APP_ENV` are for; every command in it is run once as written, in a fresh clone of the branch with a database container made for the trial and removed after it, as the owner ruled (`decisions.md`, entry [2026-12-13][g]) — but for the commands that need `sudo` and those that install what the machine already has, which that entry names as not proven or not run.
- The README settles the four places where it left its reader guessing (`decisions.md`, entry [2026-12-13][f]): where it says that `pnpm e2e` fails when another program holds the port of the browser tests' server or of the web app's preview, it points to the remedy; where it starts the app, it names `PORT` in `.env` as what moves the server's port; at the install step it says that the warning about build scripts that were not run can be left; and it says that stopping `pnpm dev` with Ctrl+C prints two lines that look like errors, `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` and `ELIFECYCLE Command failed`, and are how it stops.

**Test plan:**
- No code. The planning-quality gate reads the README's pointers.
