# Tasks: foundation — phase skeleton

Seventeen tasks, in the order they are built. Requirements S1 to S20 are in
this folder's `spec.md`; contracts are in `design.md` (Components and
interfaces, Data model) and are not restated here beyond what a criterion needs.

**For every task from 5 on:** the full test run needs a local PostgreSQL 16 that
is started (in a cloud session: `pg_ctlcluster 16 main start`), a superuser
password set once by hand, `DATABASE_ADMIN_URL` exported with it — and
`LOCAL_DATABASE_PORT` on a machine where the project's PostgreSQL does not
listen on 5432 — and `pnpm db:test:setup` run once. Task 5 builds that command; Task 17 writes the
steps into the README. `pnpm e2e` exists from Task 16 on; no earlier task can
run browser tests. On a machine where another program holds port 3100, Task 16
and the phase's close also need `LOCAL_E2E_API_PORT` exported with a free port.

## Backward-traceability tables (M+ only)

**Coverage map: spec P1 requirements → tasks**

| Requirement | Task(s) |
|---|---|
| S1 workspace, pinned versions | 1 (root, `packages/shared`), 3 (`apps/api`), 13 (`apps/web`), 16 (`e2e`) |
| S2 the five commands, coverage | 1 (`test`, `test:fast`, `test:coverage`, `lint`, `typecheck`), 16 (`e2e`, and what the coverage report lists) |
| S3 test databases | 5 |
| S4 `pnpm dev` | 5 (`db:dev:setup`), 11 (server), 15 (web app, and the check of both) |
| S5 README | 17 |
| S6 records | 1 (`FAST_TESTS`), 16 (rendered-output recipe marker), 17 (`CLAUDE.project.md`, `testing.md`, the write gate) |
| S7 application role | 5 (roles created), 6 (pool, connection gate, attributes) |
| S8 `organisations`, policy helper | 4 (schema, migrations), 6 (what the role may do) |
| S9 `inOrganisation`, `OrganisationRef` | 7 |
| S10 schema checks | 8 |
| S11 migration command, source rules | 4 (command), 12 (rules) |
| S12 test support | 5 (factory, emptying, worker databases), 7 (application-role database, source helper) |
| S13 health check | 7 (`isReachable`), 11 (route) |
| S14 errors | 3 (classes, statuses), 9 (`onError`, `notFound`), 6 and 11 (connection and process errors) |
| S15 request id, log, body limit | 9 (id, log), 10 (limit) |
| S16 cross-site check, settings | 3 (settings), 10 (check) |
| S17 route helper | 9 (helper, registry), 11 (registry of the real app) |
| S18 shared contracts | 1 (error shape), 2 (translations, translator), 11 (health response) |
| S19 language | 13 (choice, provider, switch), 16 (browser tests) |
| S20 shell, start page | 13 (build settings), 14 (look, layout, not-found page), 15 (API client, error notice, start page), 16 (browser tests, rendered-output check) |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The look on the start page (rendered-output check) | 16 |
| The fresh-checkout check (the phase's close) | 17 writes the recipe; the phase's close runs it |

---

## Task 1: Workspace, tooling, the shared error shape and the fast-test gate

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.nvmrc`, `.gitignore`, `tsconfig.base.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts` (new)
- `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`, `packages/shared/src/errors.ts`, `packages/shared/src/errors.test.ts` (new)
- `.claude/hooks/pre-commit-tests.sh` (modified)

**Acceptance criteria:**
- `pnpm install --frozen-lockfile` succeeds on Node.js 24; every dependency in every `package.json` is an exact version, not a range.
- `.nvmrc` and `useNodeVersion` in `pnpm-workspace.yaml` name the same exact Node.js 24 version, and `packageManager` in the root `package.json` names one exact pnpm 10 version, so pnpm runs the project's commands on that Node.js whatever the machine's own `node` is.
  - Verification: state assertion — `pnpm exec node -v` prints the version `.nvmrc` names.
- `pnpm test`, `pnpm test:fast`, `pnpm lint` and `pnpm typecheck` exist and pass. `pnpm test:fast` runs the `unit` and `web` projects only and passes on a machine where no PostgreSQL runs. `vitest.config.ts` defines the projects `unit` and `web` and a worker limit of four at the root; `pnpm test:coverage` writes a report.
- `errorEnvelopeSchema` accepts each of the eleven codes in `errorCodes` — the ten of `cross-phase.md` (Design, Error envelope) and `unexpected` — and rejects an unknown code and a missing message.
- `FAST_TESTS` in `.claude/hooks/pre-commit-tests.sh` is `pnpm test:fast`, set in this task's commit: the script refuses any commit once `package.json` exists without it.
  - Verification: state assertion — the exit status of `.claude/hooks/pre-commit-tests.sh`, run once with a deliberately failing unit test in the working tree (failure expected) and once without (success expected); the failing test is removed again.

**Test plan:**
- Unit: `errors.test.ts` for the schema cases above. No external API is mocked.
- `VERIFY-AT-IMPLEMENT` (from the spec's Verification line; constrains the scripts in the root `package.json`): the fresh-checkout check runs at the phase's close, so every script must work from a clean clone with no step that only this session's machine has.

---

## Task 2: Translation files and the translator

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Files affected:**
- `packages/shared/src/languages.ts`, `packages/shared/src/translator.ts`, `packages/shared/src/translations/nl.json`, `packages/shared/src/translations/en.json` (new)
- `packages/shared/src/translator.test.ts`, `packages/shared/src/translations.test.ts` (new)
- `packages/shared/src/index.ts`, `packages/shared/package.json` (modified)

**Acceptance criteria:**
- `createTranslator('nl')` and `createTranslator('en')` each return a text for the same key in their own language, synchronously.
- Asking for a key that is in neither file throws.
- The two files have identical sets of keys; the test fails when a key is added to one only.
- Both files hold a key `errors.<code>` for every code in `errorCodes` and for `unreachable`.
- A value put into a text comes out unescaped (a name with `&` stays as typed).

**Test plan:**
- Unit: the five cases above. The key comparison reads the two JSON files directly.

---

## Task 3: The server's errors, settings and log

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/package.json`, `apps/api/tsconfig.json` (new); `tsconfig.json`, `pnpm-lock.yaml` (modified)
- `apps/api/src/errors.ts`, `apps/api/src/config.ts`, `apps/api/src/log.ts` (new)
- `apps/api/src/errors.test.ts`, `apps/api/src/config.test.ts`, `apps/api/src/log.test.ts` (new)

**Acceptance criteria:**
- Each of the five error classes carries its code; `statusOf` has a status for every code in `errorCodes`, matching `cross-phase.md` (Design, Error envelope), with `unexpected` as 500.
- `loadConfig` returns the parsed settings for a valid environment, with `PORT` 3000 and `HOST` `127.0.0.1` when unset, and `PUBLIC_BASE_URL` reduced to its origin.
- `loadConfig` throws, naming the variable, when `DATABASE_URL` or `PUBLIC_BASE_URL` is missing or malformed, when `PUBLIC_BASE_URL` has a path, and when `MIGRATION_DATABASE_URL` is present. A malformed `DATABASE_URL` that contains a marker password does not appear in the message.
- With `NODE_ENV=production`, `loadConfig` throws when `DATABASE_URL` carries the local development password. That password is one exported constant in `config.ts`.
- `writeLog` writes exactly one line of JSON per entry.

**Test plan:**
- Unit: one case per bullet; the marker-password case asserts on the thrown message's text.

---

## Task 4: The schema, its migrations and the migration command

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/api/drizzle.config.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/db/owner-pool.ts`, `apps/api/src/cli/migrate.ts` (new)
- `apps/api/src/db/migrations/` — the generated migration, the hand-written grants migration, and drizzle-kit's `meta` files (new)
- `apps/api/src/db/migrations.test.ts` (new)
- `apps/api/package.json`, `package.json` (`db:migrate`), `pnpm-lock.yaml` (modified)

**Acceptance criteria:**
- `schema.ts` defines the application role as existing, `isolationPolicy(name, column)`, and `organisations` with that policy on `id`; it imports nothing from the project.
- The generated migration creates `organisations`, enables row-level security and creates one policy for `herstelcoach_app` with a reading and a writing condition; the grants migration grants `SELECT` on `organisations` to `herstelcoach_app` and nothing else. Neither file contains `FORCE ROW LEVEL SECURITY`.
- The schema and the migrations agree.
  - Verification: state assertion — after `drizzle-kit generate` is run once more, `git status` shows no new or changed file under `apps/api/src/db/migrations/`.
- `applyMigrations(ownerDatabaseUrl)` and the `pnpm db:migrate` command exist; the command reads `MIGRATION_DATABASE_URL`, and on a failure prints the database's error code and exits with a failure status. Their behaviour against a database is proven in Task 5, which builds the databases.

**Test plan:**
- Unit: `migrations.test.ts` reads the migration files' text for the statements above. No database in this task.

---

## Task 5: Local databases, the integration test project and the first test support

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `apps/api/test-support/local-settings.ts`, `local-databases.ts`, `integration-setup.ts`, `integration-each.ts`, `databases.ts`, `factories.ts` (new)
- `apps/api/test-support/databases.test.ts`, `apps/api/test-support/local-databases.int.test.ts`, `apps/api/src/db/migrate.int.test.ts` (new)
- `vitest.config.ts` (the `integration` project), `package.json` (`db:test:setup`, `db:dev:setup`), `apps/api/package.json` (modified)

**Acceptance criteria:**
- After `pnpm db:test:setup` on a PostgreSQL that has none of them, the roles `herstelcoach_owner` and `herstelcoach_app` exist with the attributes of `cross-phase.md` (Design, Data model, Roles), and the databases `herstelcoach_test_1` to `_4` and `herstelcoach_e2e` exist, owned by the owner role and migrated. `pnpm db:dev:setup` does the same for `herstelcoach_dev`. A second run of either succeeds.
- The setup stops with a failure status and its own message — each naming the README step that fixes it — when `DATABASE_ADMIN_URL` is not set, when nothing listens at its address, when the login is refused, and when the login may not create roles. It refuses an address that is not this machine's without connecting, and stops when an existing role's attributes differ. It stops, naming `LOCAL_DATABASE_PORT`, when `DATABASE_ADMIN_URL` names another port than `local-settings.ts` gives; an address without a port counts as 5432.
- `local-settings.ts` is the one place the local names are written; it takes the local development password from the constant `config.ts` exports. It reaches the databases at `127.0.0.1` on the port `LOCAL_DATABASE_PORT` names, 5432 when the variable is not set. The port comes from a function that takes the environment and parses the variable with a Zod schema; it throws, naming the variable, for a value that is not a port number.
- `workerDatabaseName` returns the database for pool ids 1 to 4 and throws a message that says what to do for no id and for 5.
- Before a test run, `integration-setup.ts` applies the migrations to the four worker databases; `applyMigrations` run twice changes nothing the second time; when the databases cannot be reached the run stops with "run `pnpm db:test:setup`".
- In an integration test, `makeOrganisation()` returns the inserted row; a row one test made is gone when the next test starts, without either test asking; `emptyTables()` refuses a database whose name is not one of the local test databases or the browser-test database.
- Integration test files that run at the same time run on different databases: the test run has exactly as many workers as there are worker databases and runs files in parallel, and each of two integration test files finds itself on its own worker's database. No test file waits for another.

**Test plan:**
- Unit: `workerDatabaseName`; the non-local refusal and the unset address (no database needed); the port from `LOCAL_DATABASE_PORT`, 5432 from an environment without it, and the throw for a value that is not a port number; the stop when `DATABASE_ADMIN_URL` names another port, with an address without a port counted as 5432 (no database needed); the test run's worker limit equal to the number of worker databases, with files run in parallel.
- Integration: the setup's "nothing listens", "login refused" (a wrong password) and "may not create roles" (the application role's own login used as the admin address) cases; the migrate-twice case; the emptying between tests; two files recording their database names.
- The first acceptance criterion is exercised by running the two commands once against this session's PostgreSQL before the integration tests can pass at all; no separate check.
- Parked finding to settle when this task opens: the setup has seven ways to stop, not four (`open-questions.md`, parked list).

---

## Task 6: The application pool and the role it runs as

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/api/src/db/pool.ts`, `apps/api/src/db/pool.int.test.ts`, `apps/api/src/db/application-role.int.test.ts` (new)
- `apps/api/test-support/log-capture.ts` (new: the `Log` that keeps its entries, which this task's captured-log criterion is the first to use)
- `apps/api/test-support/databases.ts` (modified: the application pool for the worker's database)

**Acceptance criteria:**
- `createAppPool(databaseUrl, log)` has at most 10 connections, a 2-second connection timeout, a 10-second statement timeout and the same limit for an idle transaction.
- The connection gate: a pool made with the application role's address hands out connections; a pool made with the owner role's address calls the stop function at its first connection and no statement of the caller runs; a pool pointed at an address nothing listens on rejects the caller and does not call the stop function. The gate is the pool's `onConnect` option.
- The pool logs, by class name only, an error on an idle connection and an error on a connection in use: a test ends a connection's session from a second connection in the middle of a transaction, the call fails, the test process lives, and the captured log holds no statement text.
- The application role, read from the catalogue: not a superuser; cannot bypass row-level security, create roles or databases, or replicate; a member of no role; owns no table and no function. The connection the tests of server code use reports `herstelcoach_app` as its user.
- With two organisations made by the factory, the application role outside a transaction reads no row of `organisations`; its insert, update and delete are each refused.

**Test plan:**
- Integration: every bullet, against the worker's database. The stop function is passed in by the test.

---

## Task 7: `inOrganisation`, `OrganisationRef` and the reachability check

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/src/db/organisation-ref.ts`, `apps/api/src/db/database.ts` (new)
- `apps/api/src/db/organisation-ref.test.ts`, `apps/api/src/db/database.int.test.ts`, `apps/api/src/db/reachability.int.test.ts` (new)
- `apps/api/test-support/databases.ts` (modified: the application-role `Database`, `organisationSource`)

**Acceptance criteria:**
- `mintOrganisationRef` returns an `OrganisationRef` for a UUID and throws for anything else. A plain object with an `id`, a bare string, and an object made from the class's prototype are each refused by `inOrganisation` at run time; a bare string and a plain object do not type-check as its source.
- Inside `inOrganisation` for the first of two organisations, the application role reads the first organisation's row and not the second's.
- Forty interleaved calls for the two organisations on a pool of two connections each see only their own organisation; afterwards a connection taken from the pool has no organisation set.
- A function that throws leaves nothing written and its error reaches the caller; a function that resolves has its result returned.
- Reading `tx` on the context after `inOrganisation` has returned throws.
- `isReachable()` resolves `true` against the worker's database; `false` within a few milliseconds for an address nothing listens on; `false` after 2 seconds, within a margin the test states, for a listener that accepts and never answers, after which the pool holds no connection from that check; and two calls made at once open one connection.

**Test plan:**
- Unit: `mintOrganisationRef`. Integration: the rest; the never-answering listener is a local TCP server the test starts and closes. The type-check cases are `// @ts-expect-error` lines that `pnpm typecheck` verifies.

---

## Task 8: The schema checks

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=2 · waivers=0 · dispatches=11 · runtime=n/a
**Files affected:**
- `apps/api/test-support/schema-catalogue.ts` (new)
- `apps/api/src/db/schema-checks.expected.ts`, `apps/api/src/db/schema-checks.int.test.ts` (new)

**Acceptance criteria:**
- The checks pass on the migrated database with the expected description of this phase: one table, no exception, no function.
- Each rule under "What the schema checks read" in `design.md` (Data model) is shown failing, by name, on something the test makes through the owner connection inside a transaction it rolls back: a table without row-level security; a policy with only a reading condition; a policy whose condition is `true`; a policy on another column; a second policy; a policy for another role; an `organisation_id` that may be null; a foreign key without the organisation; a grant not on the list; a grant to everyone; a view; a function not on the list; a further schema.
- The expected policy expression is read back from the catalogue for a policy made with `isolationPolicy`, not written by hand, so PostgreSQL's own spelling of it cannot make the check brittle.
- The role-attribute rules are those Task 6 asserts on the real role. Here the checker is shown to report a role with one right too many — once for each right — from a description of a role that the test writes out by hand: the function that judges the role takes what was read from the catalogue as its input, so no role has to be created, which the owner role may not do.

**Test plan:**
- Integration for everything read from the database; the role-attribute failure cases are unit cases on hand-written descriptions. After the test, the catalogue is unchanged — asserted by running the passing check once more at the end.
- Parked finding to settle when this task opens: the failure cases for an extra schema and for the role attributes were missing from the spec's list (`open-questions.md`, parked list).

---

## Task 9: The HTTP app — errors, request id, request log, route helper

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/api/src/http/create-app.ts`, `routes.ts`, `request-id.ts`, `request-log.ts` (new)
- `apps/api/src/http/create-app.test.ts`, `routes.test.ts` (new)
- `apps/api/package.json`, `pnpm-lock.yaml` (modified); the tests use `apps/api/test-support/log-capture.ts`, which Task 6 creates

**Acceptance criteria:**
- For each of the five error classes, a test route that throws it is answered with that class's code, status and the shared shape. An unknown path, and a known path with another method, are answered `not_found`. A thrown error of any other class is answered `unexpected` with a fixed message.
- A thrown error that carries a marker in its message — shaped like a database error with a statement and values — leaves no trace of the marker in the captured log; the log entry holds the request id and the class name.
- Two requests get different `X-Request-Id` values; a value sent by the caller is not adopted; an error answer and a not-found answer carry the header.
- A request to a route with a parameter and a query is logged once with method, the route's pattern, status, duration and request id — not the path, the query, a header or the body. A request that matches no route is logged with `unmatched`.
- `defineRoutes().public(method, path, handler)` records the route; `createApp` returns the list of registered routes with method, full path under `/api` and kind; a route added to the Hono app in any other way makes the comparison with Hono's own list fail.

**Test plan:**
- Unit, through Hono's in-process request, with route sets the tests define and a stub in place of the database. No external API is mocked.

---

## Task 10: The body limit and the cross-site request check

**Status:** COMPLETE
**Class:** C2 +security
**Reviewers (declared):** tqg, pg, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/src/http/cross-site-check.ts`, `apps/api/src/http/cross-site-check.test.ts` (new)
- `apps/api/src/http/create-app.ts`, `apps/api/src/http/create-app.test.ts` (modified)
- `apps/api/test-support/hono-routes.ts` (modified: the number of handlers `createApp` puts on every path before any route, which this task raises)

**Acceptance criteria:**
- A body over 100 kilobytes is answered `invalid_input`, with and without a declared length; a body under it reaches the handler.
- A POST is answered `not_allowed`, and its handler does not run, when its content type is not `application/json`; when its `Origin` is another address; when its `Origin` is `null`; and when it has no `Origin` and `Sec-Fetch-Site` is absent or not `same-origin`.
- A POST reaches its handler with the JSON content type — also written with a charset and in capitals — and either the app's own `Origin` or no `Origin` and `Sec-Fetch-Site: same-origin`. PUT, PATCH and DELETE are held to the same rule; GET and HEAD to none of it.
- The comparison uses the configured `PUBLIC_BASE_URL` only: a request whose `Host` header names another address is still judged by its `Origin`.

**Test plan:**
- Unit, through Hono's in-process request with a test route set; every refusal also asserts that the handler's side effect did not happen. Contract source for the header semantics: `cross-phase.md` (Design, The cross-site request check).

---

## Task 11: The health route, the composition root and the server entry

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `packages/shared/src/health.ts`, `packages/shared/src/health.test.ts` (new); `packages/shared/src/index.ts` (modified)
- `apps/api/src/http/health.routes.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts` (new)
- `apps/api/src/app.int.test.ts`, `apps/api/src/server.int.test.ts`, `apps/api/src/env-example.test.ts` (new)
- `.env.example` (new); `apps/api/package.json` (the `dev` script) (modified)

**Acceptance criteria:**
- `GET /api/health` on the app `buildApp` returns answers 200 with `{ "database": "reachable" }` with the database running, and 503 with `{ "database": "unreachable" }` for a database nothing listens on; both bodies parse with `healthResponseSchema`, and the 503 does not pass through `onError`.
- The registered routes of the app `buildApp` returns are exactly the health check, marked public, and equal Hono's own list.
- The server process, started with `node` on `server.ts`: answers the health check; exits with a failure status and a message naming the variable when `PUBLIC_BASE_URL` is missing; and, when an error carrying a marker is thrown where nothing catches it, writes the error's class and not the marker, and exits with a failure status. On a stop signal it finishes a request in flight and exits successfully.
- `.env.example` parses with `loadConfig`, agrees with `local-settings.ts` on the database's address for an environment without `LOCAL_DATABASE_PORT` (the test passes one), has `PUBLIC_BASE_URL=http://localhost:5173` and `PORT=3000`, and does not contain `MIGRATION_DATABASE_URL`.

**Test plan:**
- Unit: the health schema; the `.env.example` cases. Integration: the health route through the in-process app; the server cases by starting the entry file as a child process on a free port (the uncaught-error case on the real entry file, started with a test-only preload from `apps/api/test-support` that throws when the test signals it). Hono's own list is read with `routesHonoReports` of `apps/api/test-support/hono-routes.ts`, as Task 9's test does.
- Integration, on a started server, over a plain socket: the body limit of Task 10 against a request whose declared length is wrong. The app the real entry file starts has no route that reads a body, so this case runs through a test-only entry file in `apps/api/test-support`: it starts the server the way `server.ts` does, over an app made with `createApp` and a route that reads its body and answers with the number of bytes it received. (The same entry file has a second route, whose error the app fails to answer; it serves the test that a started server then answers an empty 500 and logs only a class — `decisions.md`, entry [2026-12-08][i], point (6).) A body longer than its declared length, a body sent in pieces without a length that passes 100 kilobytes, and a length that is not a number are each either answered `invalid_input` or a bad request, or the connection is closed; in none of them does that route report more than 100 kilobytes. Task 10's own tests could not show this: its body limit compares a declared length without counting, and what then stops the body is the server under it, which this task adds (`decisions.md`, entries [2026-12-08][h] and [2026-12-08][g]).

---

## Task 12: The source rules

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr,pg,sc · promotions=2 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `apps/api/test-support/source-rules.ts` (new)
- `apps/api/src/source-rules.test.ts` (new)

**Acceptance criteria:**
- The check passes on every file under `apps/api/src` as built by Tasks 3 to 11.
- Given example sources, the checker reports a violation for each of the eight rules in `design.md` (Components and interfaces, Test support, `source-rules.ts`), in each form it reads: `import … from`, `import type … from`, a bare `import`, `export … from`, `export * from`, and a relative path that climbs into another module.
- It reports a directory the table does not name; a non-test file that imports `test-support`; `mintOrganisationRef`, `new OrganisationRef` and `OrganisationRef as` outside their files, also when imported under another name; `set_config` and `app.organisation_id` outside theirs; `import(` and `require(`; and `as AppPool` outside `db/pool.ts`, also with other whitespace between the two words.
- Given an `errors.ts` text among the example files, it reports, for each class that text exports, `AppError` included, a `new` of it with an argument that is a template with a placeholder, strings joined with `+`, a call or a member of an object — also when the argument stands on the line after `new …(`, and for `AppError` also when the offending argument is the second. It does not report a string literal, a template without a placeholder or a bare name in that place, a `new Error(` with a template, or a `new` of a class that text does not export.
- A test file is not reported for breaking rules 1, 4, 5, 6 or 7, and is reported for breaking rules 2, 3 and 8.

**Test plan:**
- Unit: reads the real files once; every other case is an example source given as text. If the check fails on the code as built, the code is corrected in this task and the task's files grow by the corrected file.
- The case over the real files also asserts that the list of classes read from `apps/api/src/errors.ts` is not empty, so rule 8 cannot pass by finding no class to look for.
- Rules 7 and 8 are the owner's answer to two open questions that waited for this task — "Nothing stops a cast to the application pool's type outside the tests" and "Nothing keeps a value out of an error's message, which the answer carries", both in `open-questions-resolved.md` — and to the question of how far rule 8 reaches (`decisions.md`, entry [2026-12-08][l]).

---

## Task 13: The web app's frame — build settings, language choice and provider

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/src/main.tsx`, `apps/web/src/router.tsx`, `apps/web/src/test-setup.ts` (new)
- `apps/web/src/language/pick-language.ts`, `language-provider.tsx`, `language-switch.tsx` and their tests (new)
- `apps/web/vite-config.test.ts`, `apps/web/lint-rule.test.ts` (new: the tests of the last two criteria)
- `packages/shared/src/translations/nl.json`, `en.json`, `vitest.config.ts`, `biome.json`, `tsconfig.json`, `.gitignore`, `pnpm-lock.yaml` (modified)

**Acceptance criteria:**
- `pickLanguage` returns the stored choice when it is `nl` or `en`; otherwise Dutch for `nl` and `nl-BE`, English for `en` and `en-GB`, the first of several that is either, and Dutch for `de-DE`, for an empty list and for a stored value that is neither.
- Under `LanguageProvider`, a component shows its text in the picked language; pressing `LanguageSwitch` shows it in the other, stores the choice under `herstelcoach.language`, and sets the page's `lang` attribute and its title; a provider made afterwards starts in the stored language.
- A component that asks for an unknown key fails its test.
- `pnpm lint` fails on text written between tags in a file under `apps/web`, shown by a file the test of this criterion adds and removes.
  - Verification: state assertion — `pnpm lint`'s exit status with such a file present, and without.
- `vite build` succeeds; `vite.config.ts` sets `build.assetsInlineLimit` to 0, forwards `/api` in the development and the preview server to an address taken from one environment variable with `http://127.0.0.1:3000` as default, and gives the preview server the content security policy `default-src 'self'; frame-ancestors 'none'`.

**Test plan:**
- Unit: `pickLanguage`. Component (jsdom): the provider and the switch. Each rendered component is removed after its test by `test-setup.ts`.
- The lint rule's requirement is the last sentence of S19's acceptance line in `spec.md` (`decisions.md`, entry [2026-12-10][a]).

---

## Task 14: The look — tokens, font, base components, the layout before sign-in

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/web/src/styles/tokens.css`, `fonts.css`, `base.css`, `style-sheets.test.ts` (new)
- `apps/web/src/ui/` — `button`, `panel`, `page-heading`, `top-bar`, each a `.tsx` with a `.module.css`, and their tests (new)
- `apps/web/src/layouts/public-layout.tsx` with `public-layout.module.css`, `apps/web/src/screens/not-found/not-found-page.tsx` and their tests (new)
- `apps/web/src/router.tsx`, `apps/web/src/main.tsx`, `apps/web/src/language/language-switch.tsx`, the two translation files, `apps/web/package.json`, `pnpm-lock.yaml` (modified)

**Acceptance criteria:**
- `tokens.css` holds the values of the binding elements in `cross-phase.md` (Design, Verification ground truth) as custom properties, and no component style sheet states a colour, a font size or a radius of its own — a test reads the component style sheets and finds only references to tokens for those properties.
- `fonts.css` declares the family `Figtree` from files inside `@fontsource-variable/figtree`; no style sheet or page names an address on another host.
- `Button` renders as primary or secondary; `Panel`, `PageHeading` and `TopBar` render their content; each is usable by keyboard where it acts.
- `PublicLayout` shows the top bar with the app's name and the language switch, and its page inside; the not-found page shows a heading and a link to the start address, in both languages; an unknown address under the router shows it.
- Whether the rendered values match the concept is judged in Task 16, the first task in which a browser renders the page.

**Test plan:**
- Component (jsdom): rendering and behaviour of each component, the layout and the not-found page in both languages. Unit: the token-only test over the style sheets.

---

## Task 15: The API client, the error notice and the start page

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/web/src/api/api-client.ts`, `apps/web/src/ui/error-notice.tsx` (with its style sheet), `apps/web/src/screens/start/start-page.tsx` and their tests (new)
- `apps/web/test-support/fake-api.ts`, `apps/web/src/router.test.tsx`, `apps/web/src/styles/test-support-imports.test.ts` (new); `apps/web/src/test-setup.ts`, `apps/web/tsconfig.json` (modified)
- `apps/web/src/router.tsx`, the two translation files, `apps/web/package.json` (the `dev` script), `package.json` (`dev`), `apps/web/vite.config.ts` and `apps/web/vite-config.test.ts` (the proxy follows `PORT`; `API_URL` goes) (modified)

**Acceptance criteria:**
- `apiRequest` returns the body parsed with the given schema for a success, and for a status the caller named; sends the JSON content type on a POST with and without a body, and not on a GET; throws an `ApiError` with the envelope's code for an error answer, with `unexpected` for a body that is not the shared shape or carries an unknown code or fails the schema, and with `unreachable` when the request itself fails.
- `ErrorNotice` shows the translated text for each code in `errorCodes` and for `unreachable`, in both languages, and never the envelope's message.
- The start page shows "reachable" for a 200 that says so; "not reachable" for a 503 with the health body and when the request fails; the error notice for any other code; and after "check again" the result of a new request. A failed check leaves the page in place.
- A thrown error in a route shows the error notice for `unexpected` inside the layout.
- Vite's two proxies forward `/api` to `http://127.0.0.1` on the port in `PORT`, and on port 3000 when `PORT` is unset or empty. A `PORT` that is not a whole number from 1 to 65535 — `3000@example.com` and `3000.5` among the cases — stops Vite with a message that names `PORT` and does not repeat the value. `API_URL` is no longer read. The web app's `dev` script starts Vite with the developer's `.env`, as the server's does.
- `pnpm dev` starts the server and the web app; with `herstelcoach_dev` prepared and `.env` copied from `.env.example` — with its own database port and `PORT` on a machine where the standard ones are taken — the start page reports the server as reachable.
  - Verification: real-system exercise — the recipe of that name in `.ndf/project/testing.md` (Verification recipes): start `pnpm dev` once, request `http://localhost:5173/` and `http://localhost:5173/api/health`, and read status 200 and `{ "database": "reachable" }`; then stop it.

**Test plan:**
- Component (jsdom), with the API answered by a fake at the HTTP boundary; every faked body parses with the shared health schema or the shared error shape, as `.ndf/project/testing.md` (Mocking conventions) requires. No external API is mocked.

---

## Task 16: The browser tests and the look against the concept

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,sr · promotions=1 · waivers=0 · dispatches=14 · runtime=n/a
**Files affected:**
- `e2e/package.json`, `e2e/tsconfig.json`, `e2e/playwright.config.ts`, `e2e/prepare-database.ts`, `e2e/build-markers.ts`, `e2e/fixtures.ts`, `e2e/start-page.spec.ts`, `e2e/language.spec.ts`, `e2e/look.spec.ts`, `e2e/built-files.spec.ts` (new)
- `package.json` (`e2e`), `pnpm-workspace.yaml`, `tsconfig.json`, `apps/api/package.json` (`exports` for `test-support` and for `src/cli/migrate.ts`), `packages/shared/src/zod-settings.ts` (new) and `packages/shared/src/index.ts`, `apps/api/test-support/local-settings.ts` and its test (the browser tests' port), `apps/api/test-support/browser-test-servers.test.ts` (new), `.gitignore`, `pnpm-lock.yaml` (modified)
- `.ndf/project/testing.md` (modified: the rendered-output recipe's marker)

**Acceptance criteria:**
- `pnpm e2e` passes from a state in which neither server runs: Playwright starts `prepare-database.ts` — which applies the migrations to `herstelcoach_e2e` and empties it with `emptyTables` given that database's name, in a process of its own that ends — followed by the server's own program, `apps/api/src/server.ts`, on the browser tests' port; and the web app's build followed by `vite preview` on port 4173, given the same `PORT`. The `exports` of `apps/api/package.json` list test support and `src/cli/migrate.ts`, which `prepare-database.ts` reaches by the package's name. `@playwright/test` is exactly 1.63.0. The Playwright configuration and `prepare-database.ts` take the database's name, address and port, the two roles' addresses and the server's port from `local-settings.ts`; neither writes a database port or a server port of its own. The configuration sets every setting of the two servers itself, takes none from the developer's shell, and reuses no server that is already running.
- `local-settings.ts` gives the browser tests' server port: 3100 for an environment without `LOCAL_E2E_API_PORT`, the port that variable names otherwise, and an error that names the variable for a value that is not a port number.
- At 390 and at 1280 pixels wide the start page reports the server as reachable; reports it as not reachable when the request to the server is made to fail, and recovers on "check again"; and an unknown address shows the not-found page.
- The start page is in Dutch for a browser that prefers Dutch, in English for one that prefers English, and in Dutch for one that prefers German; after the switch it is in the other language and stays so after a reload; no visible text on either page equals a translation key.
- The shared fixture fails a test in which a request goes to a host other than the app's own, the page's console reports an error, or the content security policy is violated — shown once by a test that expects that failure. A test names the console errors it expects, and the fixture lets only those pass: the "request made to fail" case names the browser's own line for the failed request.
- `pnpm test:coverage` writes a report that lists files of `apps/api`, `apps/web` and `packages/shared`.
  - Verification: state assertion — the report's file list after one run of the command.
- The built files hold no inline script, no inline style, no `data:` address and no service-worker registration — for the address: in the built page no attribute value, and in the built style sheets no `url(...)`, starts with `data:`, and no built file holds an asset written inline as `data:`, a media type and `;base64,`; the bare text `data:` occurs in library code and is not one — and none of the server's settings: built with a recognisable `DATABASE_URL` and `PUBLIC_BASE_URL` in the environment, they contain neither value.
- `look.spec.ts` asserts, at 1280 pixels wide, the properties listed under "The look on the start page" in `design.md` (Verification ground truth), comparing the two brand-coloured elements with the token's value; at 390 wide the page has no sideways scrolling.
- The start page matches the concept on those binding elements.
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md` (Verification recipes), against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 pixels wide; the binding and incidental lists are in `cross-phase.md` and `design.md` (Verification ground truth).
- When that check has run, the recipe in `.ndf/project/testing.md` is marked `proven` with the date.

**Test plan:**
- Browser: the four files. The "request made to fail" case intercepts the health request in the page; nothing else is faked.
- The Playwright pin's requirement is the last sentence of S1 in `spec.md` (`decisions.md`, entry [2026-12-10][f]).

---

## Task 17: The README and the project's records

**Status:** COMPLETE
**Class:** C1
**Reviewers (declared):** none — documents only
**Cost:** class=C1 · reviewers=tqg · promotions=1 · waivers=0 · dispatches=3 · runtime=n/a
**Files affected:**
- `README.md` (new)
- `CLAUDE.project.md`, `.ndf/project/testing.md` (modified)
- `apps/api/src/db/pool.int.test.ts` (modified: one test's clock, found by this task's run of the whole suite)

**Acceptance criteria:**
- The README gives, in order and as commands that can be copied: the tools and versions to install; `pnpm install --frozen-lockfile`; starting PostgreSQL; the hand-run step that gives the superuser a password the developer chooses, and setting `DATABASE_ADMIN_URL` with it; `pnpm db:test:setup`; the five verification commands, with `pnpm --filter @herstelcoach/e2e exec playwright install chromium` for a machine that has no browser, and what to install as root where the browser lacks its system libraries (on Ubuntu 24.04: `libnspr4`, `libnss3` and `libasound2t64`, or everything Playwright names with `pnpm --filter @herstelcoach/e2e exec playwright install-deps chromium`); `pnpm db:dev:setup`; copying `.env.example` to `.env`; `pnpm dev`. It says what to do on a machine where another PostgreSQL holds port 5432: run the project's PostgreSQL 16 on another port, set `LOCAL_DATABASE_PORT` to it, and use that port in `DATABASE_ADMIN_URL` and in `.env`. It says what to do where another program holds port 3000 or 3100: write another `PORT` in `.env`, which moves the server and the web app's proxy together, and set `LOCAL_E2E_API_PORT` for the browser tests. It says where `MIGRATION_DATABASE_URL` comes from for `pnpm db:migrate`. Every message of the database setup names a step that exists here: the README has a heading for each of the five step names in `readmeSteps` of `apps/api/test-support/local-databases.ts`, word for word — the superuser's password and `DATABASE_ADMIN_URL` are two of them, each a step of its own, and resetting the local database roles is one.
- `CLAUDE.project.md`: the opening paragraph says the versions are pinned in `package.json` and the lockfile, and the note under Verification commands says the scripts exist; neither says that no code exists. No Key rule is touched.
- `.ndf/project/testing.md`: the note on running chosen tests says that `vitest related` also runs the integration project unless projects are named; the note on Chromium says the project pins Playwright 1.63.0 to match the pre-installed build; the coverage command is named; and a recipe named "fresh-checkout check" is added under Verification recipes, marked `unproven`, with its method, reference, preconditions and cost.
- The framework's write gate refuses a write to a file under `apps/` on a branch that is not a feature branch.
  - Verification: state assertion — in a scratch clone of this repository, on a branch that is not a feature branch and is cut from this phase's branch, `.claude/hooks/plan-check.sh` run once with a write to a path under `apps/` as its input; the result is its exit status 2 and its message that such writes are permitted only on a feature branch. The branch is cut from this phase's because the gate reads which directories it guards from `.claude/hooks/hooks.config.sh`, and `main` holds this project's list only once the feature is merged. This shows the script; that it is the gate on every write is its entry in `.claude/settings.json`.
- `VERIFY-AT-IMPLEMENT` (from the spec's Verification line; constrains `README.md`): the fresh-checkout check itself runs at the phase's close, from a new clone, following this README exactly as written.

**Test plan:**
- No code. The README's commands are each run once in this session as they are written down. The planning-quality gate reads the two foundation documents.
- The README's step names and the recipe's name are settled in `decisions.md`, entry [2026-12-10][i]. The notes of the earlier reviews for the README are in entry [2026-12-07][d] (its account of the delta review): `LOCAL_DATABASE_PORT` goes in the shell's environment, the database's port is written in three places, and why `PGPORT` is not used.
