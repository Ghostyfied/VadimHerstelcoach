# Design: foundation — phase skeleton

**Depends on:** none

How the `skeleton` phase, the feature's first, builds requirements S1 to S20 of
its `spec.md`. It builds against the feature's own contract in `cross-phase.md`
(Design): Database access, The cross-site request check, Configured public
address, Error envelope, Logging, Limits, Shared test and setup contracts, Data
model (Roles, Grants to the application role, Schema checks) and Verification
ground truth (The look). Where this file and `cross-phase.md` differ,
`cross-phase.md` governs.

## Approach options considered (M+ only)

**Checking the module directions (S11).**
*Chosen: a test that scans the text of the files under `apps/api/src` and compares what it finds with a table of allowed directions.* `.ndf/project/testing.md` names it as a required test, its failure cases can themselves be tested, and the same test carries the rules that are not about directions.
*Rejected: the linter's `noRestrictedImports` rule with an override per directory.* Research found it works, but a rule that stops matching when a directory is renamed fails silently, and nothing would prove it still bites.
*Rejected: reading the files with the TypeScript compiler.* Research found the `typescript` 7 package ships the `tsc` program and no stable programming interface. The scan is therefore of text, and the rules are shaped so text can decide them: forms it could not follow are forbidden outright.

**Test databases (S3).**
*Chosen: migrate each test database directly, at setup and again before each run* (`decisions.md`, entry [g]).
*Rejected: one migrated template that the others are copied from.* Research found a template cannot be copied while a connection to it is open, and the copies go stale with every new migration.

**Styling (S20).**
*Chosen: plain style sheets — one file of tokens as CSS custom properties, and one CSS-module file per component.* Vite handles both without a dependency, and the build writes real style-sheet files.
*Rejected: a utility-class framework.* One more dependency and build step for a dozen screens. *Rejected: styles written in JavaScript.* Such libraries add style elements to the page at run time, which the content security policy of `cross-phase.md` (Design, Deployment files) refuses.

**Choosing the language before sign-in (S19).**
*Chosen: a pure function of about ten lines.* *Rejected: `i18next-browser-languagedetector`.* A dependency for one comparison, and it reads places — the address, a cookie — this app does not use.

## Approach

One pnpm workspace with four packages, all TypeScript run as source: nothing is compiled except the web app's production build. `packages/shared` holds what both sides must agree on. `apps/api` gets its lowest layers — the database module with the isolation mechanism, and the HTTP building blocks every later route passes through — with the health check as the one route. `apps/web` gets its shell: tokens, the base components, the layout before sign-in, the language choice, the API client and one start page. `e2e` drives the built web app and the real server in Chromium. Every piece is delivered with the test that later phases extend: the schema checks, the source rules, the route registry, the key comparison of the translation files.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:** all new.
  - *Root* — `package.json` (the scripts below), `pnpm-workspace.yaml`, `.nvmrc`, `.gitignore`, `.env.example`, `tsconfig.base.json` and `tsconfig.json` (references to the four packages), `biome.json`, `vitest.config.ts`, `README.md`.
  - `packages/shared/src` — `errors.ts`, `health.ts`, `languages.ts`, `translator.ts`, `translations/nl.json`, `translations/en.json`, `index.ts`.
  - `apps/api/src` — `errors.ts`, `config.ts` and `log.ts`, which belong to no module, import none, and may be imported by all; `app.ts` (composition root) and `server.ts` (entry file); `db/` (`schema.ts`, `migrations/`, `pool.ts`, `owner-pool.ts`, `organisation-ref.ts`, `database.ts`); `http/` (`create-app.ts`, `routes.ts`, `request-id.ts`, `request-log.ts`, `cross-site-check.ts`, `health.routes.ts`); `cli/migrate.ts`. Beside them `apps/api/drizzle.config.ts`.
  - `apps/api/test-support` — `local-settings.ts`, `local-databases.ts`, `integration-setup.ts`, `integration-each.ts`, `databases.ts`, `factories.ts`, `log-capture.ts`, `test-servers.ts`, `schema-catalogue.ts`, `hono-routes.ts`, `test-server.entry.ts`, `throw-on-signal.preload.ts`, `source-rules.ts`.
  - `apps/web` — `index.html`, `vite.config.ts`, and under `src`: `main.tsx`, `router.tsx`, `language/` (`pick-language.ts`, `language-provider.tsx`, `language-switch.tsx`), `api/api-client.ts`, `ui/` (`button`, `panel`, `page-heading`, `top-bar`, `error-notice`, each a component with its CSS module), `styles/` (`tokens.css`, `fonts.css`, `base.css`), `layouts/public-layout.tsx`, `screens/start/start-page.tsx`, `screens/not-found/not-found-page.tsx`, `test-setup.ts`.
  - `e2e` — `package.json`, `playwright.config.ts`, `start-api.ts`, `fixtures.ts`, and four test files: `start-page.spec.ts`, `language.spec.ts`, `look.spec.ts`, `built-files.spec.ts`.
- **Abstraction layers:** `db` is persistence and `http` is infrastructure, as `cross-phase.md` places them; `cli` is the host-command layer and holds only the migration command in this phase. No service or data-access file exists yet: the health check asks the database module whether it is reachable and has no rule of its own. In the web app: `ui` (components that know no screen) → `layouts` → `screens`, with `api` and `language` beside them.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - A request: request id → request log → the guard that turns a thrown value that is not an error into one → body limit → cross-site request check → the route's handler → response; a thrown error goes to the one `onError`, an unmatched path to the one `notFound`.
  - The health check: handler → `db.isReachable()` → one query that reads no table → 200 or 503.
  - A test of data access: the tables are emptied; the factory inserts through the owner connection and commits → the code under test runs in `inOrganisation` on the application pool.
  - The start page: the route's loader → API client → `GET /api/health` → parsed with the shared schema → the page shows one of two texts.

## Proportionality (every design)

- **Surface area shipped:** about 95 files: 11 root and configuration files, 8 in `packages/shared` with 3 tests, about 18 source and 9 test-support files in `apps/api` with about 14 test files, about 27 in `apps/web` with about 8 tests, 8 in `e2e`. One table, one route, two pages.
- **Failure mode prevented:** the `sign-in` phase discovering, while writing security rules, that the base under them does not hold — a pooled connection that keeps another organisation's setting, a table that slips in with no policy or with one that lets everything through, an error that reaches the log with a statement's values, a state-changing request accepted from another site, a server started with the owner role's rights. Each of these is closed here by a mechanism and a test that fails when the mechanism is removed.
- **Cost-vs-value justification:** the phase ships almost no visible function — one status page — and that is the point of it: everything here is used by every later route, table, screen and test, so it is built once, alone, where a defect is cheap to see. Three things are built slightly ahead of their first real user and kept on purpose: the route helper with a single kind (so the later "every route that is not public" test has a registry to read from the start), the policy helper that takes a column (so the second table cannot write its policy differently), and the source rules for modules that do not exist yet (the table of directions is the design's, and an empty module breaks none). The injected clock, the actor, the identity lookups and every signed-in layout are left out because nothing here would use them.

## Description (every design)

The pages are written at the feature's close, as `cross-phase.md` (Design, Description) says; these lines say what this phase contributes to them.

- `architecture.md` (the map) — "Where state lives" gains the language chosen before sign-in, kept in the browser's own storage. The Server entry names the three files that belong to no module and `apps/api/test-support/`, and its line on how requests enter gains the request id, the request log and the body limit.
- `architecture/data-isolation.md` (new) — the two roles with their full attributes, the policy helper, `inOrganisation` and `OrganisationRef`, the check the server makes on each new connection, the schema checks and their expected list, the source rules. The `sign-in` phase adds the identity lookups and the failed-attempt store to it.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Scripts (root `package.json`).**

| Command | Runs |
|---|---|
| `pnpm test` | `vitest run` — the three projects `unit`, `web` and `integration` |
| `pnpm test:fast` | `vitest run --project unit --project web` |
| `pnpm test:coverage` | `vitest run --coverage`, configured at the root for `apps/api/src`, `apps/web/src` and `packages/shared/src`; it reports and enforces no threshold |
| `pnpm lint` | `biome check .` |
| `pnpm typecheck` | `tsc -b` |
| `pnpm e2e` | Playwright with the configuration in `e2e/` |
| `pnpm dev` | the server with `node --watch` and the web app's Vite server, side by side |
| `pnpm db:migrate` | `apps/api/src/cli/migrate.ts` |
| `pnpm db:test:setup`, `pnpm db:dev:setup` | `apps/api/test-support/local-databases.ts` with `test` or `dev` |

The `unit` project runs `*.test.ts` in `apps/api` and `packages/shared` in Node.js, excluding `*.int.test.ts`; `web` runs `apps/web` tests in jsdom, with `test-setup.ts` adding the DOM assertions and removing each rendered component after its test; `integration` runs `*.int.test.ts` with `integration-setup.ts` as its global setup, and `integration-each.ts` as its per-file setup. The worker limit of four is set once, at the root, for all three projects: Research found that a limit set on one project alone is refused unless every project is also given an order of its own. The package names are `@herstelcoach/shared`, `@herstelcoach/api`, `@herstelcoach/web` and `@herstelcoach/e2e`.

**Node.js and pnpm versions (root).** The root `package.json` names one exact pnpm 10 version as `packageManager`, and `pnpm-workspace.yaml` sets `useNodeVersion` to the exact Node.js 24 version that `.nvmrc` names too. pnpm then runs every script and every `pnpm exec` on that Node.js, whichever `node` comes first on the machine's `PATH`; the pre-commit script's `pnpm test:fast` is one of them (`decisions.md`, entry [i]). Every command of this phase is a pnpm script or runs under one. Probed on 2026-12-06 in a throwaway directory, with pnpm 10.33.0 started by Corepack under Node.js 20.20.2: a script and `pnpm exec` both ran `node -v` as `v24.23.0`.

**Linter (`biome.json`).** One root configuration. For `apps/web` it turns on `style/noJsxLiterals`, so text written between tags fails `pnpm lint`; `security/noDangerouslySetInnerHtml` is on there by default.

**Shared contracts (`packages/shared`).**
- `errorCodes` — the ten codes of `cross-phase.md` (Design, Error envelope) and `unexpected`, the generic error of `.ndf/project/conventions.md` (Error handling); `ErrorCode`; `errorEnvelopeSchema` for `{ error: { code, message } }`, in which `code` must be one of `errorCodes`.
- `healthResponseSchema` — `{ database: 'reachable' | 'unreachable' }`.
- `languages` (`nl`, `en`) and `Language`.
- `createTranslator(language)` — returns an i18next instance made with `createInstance()`, initialised synchronously with both translation files, on which a missing key throws. It throws everywhere, not only in tests: one behaviour with no untested branch, and the key comparison plus the tests that render every screen in both languages are what keep a missing key from reaching a user. Values put into a text are not escaped by the translator, because React escapes what it renders and an email is plain text; a translated text is never rendered as HTML. Translation files are imported with `with { type: 'json' }`.

**Server errors (`apps/api/src/errors.ts`).** `AppError` with a `code` and a developer message that never contains a value from a request, and one subclass per kind in `.ndf/project/conventions.md`: `NotSignedInError`, `NotFoundError`, `NotAllowedError`, `InvalidInputError`, `ConflictError`. `statusOf` gives the status for every code in `errorCodes`, with `unexpected` as 500, so a later phase adds a class and no mapping.

**Log (`apps/api/src/log.ts`).** `Log` is a function that takes one entry: a request line, an error line or a pool line, each a flat record of strings and numbers. `writeLog` is the default, one JSON line to standard output. The app and the pool are each given a `Log`; nothing writes to the console directly.

**Settings (`apps/api/src/config.ts`).** `loadConfig(env)` parses, with a Zod schema, `DATABASE_URL` (the application role's), `PUBLIC_BASE_URL` (scheme, host and optional port, no path; kept as that origin), `PORT` (default 3000) and `HOST` (default `127.0.0.1`, passed to the server as its host name; a container sets `0.0.0.0`). It throws an error that names the variables and never their values — a database address holds a password — when one is missing or malformed, when `MIGRATION_DATABASE_URL` is present at all, and, with `NODE_ENV` set to `production`, when `DATABASE_URL` carries the local development password. `server.ts` prints that message and exits. The migration command reads `MIGRATION_DATABASE_URL` itself; the server's environment never holds it.

**Database (`apps/api/src/db`).**
- `schema.ts` — the application role as an existing role, the helper `isolationPolicy(name, column)` that returns the one policy shape of `cross-phase.md` (Design, Data model) for a given column, and the table `organisations`, which uses it on `id`. Later tables use it on `organisation_id`. The file imports nothing from the project, because drizzle-kit loads it with a loader of its own.
- `migrations/` — the file drizzle-kit generates from the schema, and a hand-written one after it that grants `SELECT` on `organisations` to the application role.
- `createAppPool(databaseUrl, log)` — a `pg` pool of at most 10 connections with a 2-second connection timeout, a statement timeout of 10 seconds and the same limit for a transaction left idle. It handles the pool's `error` event and, on every connection it opens, that connection's `error` event, logging the error's class and nothing else. On every new connection it also asks the database who it is, as a gate: the connection is handed to no caller before the answer is in. Unless the answer is `herstelcoach_app` with none of the rights S7 forbids and no membership of any role, the process stops — so a server given the owner's address, or a host whose application role was created with too much, runs no statement for anyone. A check that could not be made because the database did not answer fails that one connection and stops nothing. The stop is a function the pool is given, which a test replaces to see it called. The gate is the pool's `onConnect` option, which Research read in the installed version: the pool waits for it before handing the connection out, and when it fails the pool closes that connection and gives the caller the error.
- `createOwnerPool(databaseUrl)` in `owner-pool.ts` — imported only by `cli` among the files under `apps/api/src`.
- `OrganisationRef` in `organisation-ref.ts` — a class with a private constructor and a private field, so no other object can stand in for it; `inOrganisation` also checks for that private field on what it was given. The one way to make one is `mintOrganisationRef(id)` in the same file, which refuses anything that is not a UUID. A source rule allows that name only in a list of files — this file now; the `sign-in` phase adds its identity-lookup file. `apps/api/test-support` is outside `apps/api/src` and uses it for S12's helper.
- `createDatabase(pool)` → `{ inOrganisation(source, fn), isReachable() }`. `source` is `{ organisation: OrganisationRef }` — the property the actor and every identity-lookup result carry from the `sign-in` phase on (`cross-phase.md`, Design, Database access). `inOrganisation` is the function defined there; the organisation's id is passed to `set_config` as a parameter, never joined into the statement; the context it passes exposes `tx`, which throws once the transaction has ended. `isReachable()` takes one connection, runs `select 1`, and resolves `false` on any error or when 2 seconds have passed, in which case that connection is closed and not returned to the pool. Calls made while one check is under way share its answer, so the public health route cannot occupy more than one connection.

**HTTP building blocks (`apps/api/src/http`).**
- `defineRoutes()` returns a route set with one method in this phase, `public(method, path, handler)`, where `method` is one named HTTP method. A handler receives Hono's context and `{ db }`. The set records each route with what it accepts. The `sign-in` phase adds each session kind as a method of its own, never as an optional argument, so a route cannot be registered without saying who may call it. A later phase that needs a larger body than the limit below adds that as a declared option of this helper, not as middleware of its own. Tests of the building blocks pass `createApp` route sets of their own — a route that throws, a route that accepts a POST — so the real app registers nothing for tests.
- `createApp({ config, db, log, routeSets })` returns `{ app, routes }`: the Hono app with the middleware in the order of *Data flows*, every route set mounted under `/api`, `onError` and `notFound`; and the list of registered routes, each with its method, full path and accepted kind. A test compares that list with what Hono itself reports as registered — for a test app and for the app `buildApp` returns — so a route added in any other way fails it. What Hono reports is read with `routesHonoReports` of `apps/api/test-support/hono-routes.ts`, which leaves out only the handlers `createApp` itself puts on every path, by their number and their place at the start.
- Request id — a random UUID made by the server for every request and put on the answer as `X-Request-Id` once there is one, whoever made it: a handler, also when it returns a response of its own, `onError` or `notFound`; a value the caller sends is ignored.
- Request log — after the handler, one call `log({ requestId, method, route, status, durationMs })`. `route` is the pattern of the final matched route, read with `matchedRoutes(c)` from `hono/route`, when the registry holds that method and pattern, and `unmatched` otherwise. `method` is the request's method when it is one of GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS, and `other` otherwise.
- Body limit — 100 kilobytes on every route; a larger body is answered `invalid_input`.
- The cross-site request check of `cross-phase.md`: the content type is compared without its parameters and without regard to capitals; a refused request is answered `not_allowed`.
- `onError` — an `AppError` becomes its status and the shared shape; anything else is logged as `{ requestId, error: <class name> }` — with `code` beside it when the error, or the error it wraps, carries a short code such as PostgreSQL's or Node.js's own (`cross-phase.md`, Design, Logging: "by its class and code") — and answered `unexpected` with a fixed message. A thrown value that is not an error reaches `onError` as an error of a class of its own, through a guard that `createApp` puts after the request log. `notFound` answers `not_found`.
- `health.routes.ts` — `GET /api/health`, public: 200 with "reachable" or 503 with "unreachable", in the health schema. The 503 is a health response that the handler returns, not one of the error kinds: nothing is thrown and nothing passes through `onError`.

**Composition and entry.** `app.ts` exports `buildApp({ config, db, log })`, which calls `createApp` with the health routes. `server.ts` loads the settings, makes the pool and the database, serves, and on a stop signal closes the server and then the pool. It also handles an uncaught exception and an unhandled rejection: each is logged by its class only, as `{ event, error }`, and the process exits with a failure status — without this, Node.js prints the whole error, and a database error carries the statement's values. The file is a program and exports the two functions its own main code uses, so that a test-only entry file can start a server the same way: `exitOnUncaught(log)` and `startServer(app, config, log, onClosed)`; its main code runs only when the file is the one Node.js was started on. `startServer` answers what the app itself fails to answer with an empty 500 and logs its class; logs the class and code of an error of the server itself, such as a port that is taken, and exits with a failure status; and, once a stop signal has come, closes each connection as soon as its request is answered. An error's class and its short code are read with `errorClass` and `errorCode` of `log.ts`, the one place for both. The test-only files that start or disturb a server are in `apps/api/test-support`: `test-server.entry.ts` and `throw-on-signal.preload.ts`.

**Migration command (`apps/api/src/cli/migrate.ts`).** `applyMigrations(ownerDatabaseUrl)` runs drizzle's migrator on an owner connection and closes it. Run as a command it reads `MIGRATION_DATABASE_URL`, and when a migration fails it prints the database's error code and exits with a failure status.

**Test support (`apps/api/test-support`).** `@herstelcoach/api` lists these files in its package `exports`, so `e2e` imports them by package name.
- `local-settings.ts` — the fixed names of a developer's machine: the two roles with their local passwords, and the databases `herstelcoach_test_1` to `_4`, `herstelcoach_e2e` and `herstelcoach_dev`. It is the one source for these values: the Playwright configuration takes them from it, and a test asserts that `.env.example` agrees with it. These passwords guard only local test data. The superuser's address comes from `DATABASE_ADMIN_URL`, which has no default: the developer chooses the superuser's password in the README's hand-run step. The databases are reached at `127.0.0.1`, on the port `LOCAL_DATABASE_PORT` names in the environment and on 5432 when it is not set — for a machine where another PostgreSQL already holds 5432 (`decisions.md`, entry [2026-12-07][d]). The port is given by a function that takes the environment and parses the variable with a Zod schema; a value that is not a port number makes it throw, naming the variable. A test reads the default by passing an environment without the variable.
- `local-databases.ts` — refuses to run unless `DATABASE_ADMIN_URL` names this machine (`localhost`, `127.0.0.1` or `::1`). As the superuser: create each role with the attributes of `cross-phase.md` (Design, Data model, Roles) if it is absent; if it exists, set its local password and stop with a message when its attributes differ; create each database owned by the owner role if absent; then `applyMigrations` on each. It stops with a failure status and one of four messages, each naming the README step that fixes it: `DATABASE_ADMIN_URL` is not set; the database does not answer (start it); the superuser's login is refused (the password step); the login may not create roles. It also stops, naming `LOCAL_DATABASE_PORT`, when `DATABASE_ADMIN_URL` names another port than `local-settings.ts` gives — an address without a port counts as 5432: the tests would otherwise look for the databases where the setup did not make them.
- `integration-setup.ts` — before a test run, `applyMigrations` on the four worker databases; when they cannot be reached it says to run `pnpm db:test:setup`.
- `integration-each.ts` — in every integration test file: `emptyTables()` before each test, and the worker's connections closed after the last.
- `databases.ts` — `workerDatabaseName(poolId)`, which throws with a clear message for a missing id or one above four; an owner connection and an application-role `Database` for the worker's database; `emptyTables()`, which truncates every table of the `public` schema through the owner connection and refuses any database whose name is not one of the local test names; `organisationSource(organisation)`, the helper of S12, which takes what `makeOrganisation` returned and gives the `{ organisation: OrganisationRef }` that `inOrganisation` takes.
- `factories.ts` — `makeOrganisation(fields?)`, which returns the inserted row.
- `log-capture.ts` — a `Log` that keeps its entries, for the tests of S14 and S15 and the sensitive-data tests of later phases.
- `schema-catalogue.ts` — reads the catalogue with the queries Research ran and returns the violations of an expected description, which is `schema-checks.expected.ts`, beside the test in `apps/api/src/db`. What it checks is listed under *Data model*. The test shows each rule failing by making a wrong table, policy, grant, view or function through the owner connection inside a transaction that it rolls back.
- `source-rules.ts` — `findSourceViolations(files)` over path and text. It takes every file under `apps/api/src`, the migrations' files included, and throws when it is handed a path outside that directory. It reads the module a file names after `from`, in a bare `import`, and in `export … from`, whether or not the word `type` is present, and resolves a relative path, and a path that starts with the package's own name (`@herstelcoach/api/`), to the file it lands on. Its rules:
  1. *Directions.* `db` imports no other module; `access` imports `db`; `http` imports `db` and `access`; `audit` imports `db` and `access`; `mail` imports none; `accounts` imports `db`, `access`, `mail` and `http`; `people` imports `db`, `access`, `audit`, `http` and `accounts`; `cli` imports `db` and `accounts`; `errors.ts`, `config.ts` and `log.ts` import no module and not each other; `app.ts` and `server.ts` import any module but `cli`, only `server.ts` imports `app.ts`, and `app.ts` does not import `server.ts`. A directory under `apps/api/src`, or a file at its top, that the table does not name is itself a violation. Only test files may import `test-support`.
  2. Among the files under `apps/api/src`, which are the ones the scan reads, `db/owner-pool.ts` is imported only from `cli`. `apps/api/test-support` is outside the scan; it makes the owner connections the tests and the local setup use.
  3. A routes or services file — a file named `<name>.routes.ts` or `<name>.service.ts`, which is how every plan of this feature names them, and its test file — does not import `db/pool.ts`.
  4. The name `mintOrganisationRef` appears only in the files on its list; `new OrganisationRef` and `OrganisationRef as` appear only in `organisation-ref.ts`; and that file is never imported or re-exported as a whole (`* as`, `export *`).
  5. The words `set_config` and `app.organisation_id`, in capitals or not, appear only in `db/schema.ts`, `db/database.ts` and the migrations.
  6. No file outside the tests uses `import(` or `require(`, which the scan could not follow.
  7. The words `as AppPool`, with any whitespace between the two, appear only in `db/pool.ts`, where `createAppPool` makes that type: `createDatabase` takes only an `AppPool`, and a cast would let another pool, the owner role's included, stand in for it.
  8. For each class `errors.ts` exports — the checker reads the list from that file's text (`export class`), so a class a later phase adds is covered without a change here — every argument of a `new` of it is a string literal or a bare name. A template without a placeholder (`${`) counts as a string literal. Anything else in an argument is a violation: a template with a placeholder, strings joined with `+`, a call, a member of an object, and a literal that holds a backslash, to which the answer is a named constant. One name and a dot may stand before the class (`new errors.NotFoundError(`), for a class reached through `import * as`. A comma after the last argument is not an argument; each offending argument is reported on its own, and so is an argument list that does not close. For `AppError` the arguments are its code and its message; for every other class, the message. An answer carries the message, so it must not be put together from a value of a request or a record. The checker reads the form of an argument, not where a name comes from: a name passes whatever it holds, and `.ndf/project/conventions.md` (Error handling) is what forbids a message built elsewhere and passed by name.

  Test files (`*.test.ts`, `*.int.test.ts`) sit beside the source and are exempt from rules 1, 4, 5, 6 and 7: a test may import across modules, make a reference through `test-support`, read the organisation setting to prove it was cleared, and cast a pool of another size to the application pool's type. Rules 2, 3 and 8 hold for them too; for rules 2 and 3 the checker also reads, in a test file only, a module named by a string literal as the first argument of `import(` or `importActual(`.

  The test gives the checker one example for each rule and each form it reads, and expects a violation every time. On the real files it also checks that each path the rules name exists, that the files of the owner pool, the application pool and `OrganisationRef` export what their rule is about, that every class `errors.ts` declares is on the list rule 8 reads, and that the package's name is the one in `apps/api/package.json` — so a rename or a class declared in another form fails the test instead of leaving a rule with nothing to guard. It guards against a shortcut taken by mistake or in a hurry; it is not a barrier against someone set on going around it, which review is for.

**Web app (`apps/web`).**
- `pickLanguage(preferred, stored)` — the stored choice when it is `nl` or `en`; otherwise the first preferred language whose part before any hyphen, in lower case, is `nl` or `en`, so `nl-BE` is Dutch and `en-GB` English; otherwise `nl`.
- `LanguageProvider` — makes the translator once, for the picked language, and offers `setLanguage`, which changes the translator's language, stores the choice under `herstelcoach.language` in the browser's local storage, and sets the page's `lang` attribute and its title, which is a translated text like any other. `LanguageSwitch` is a secondary button that names the other language.
- `apiRequest(schema, path, options?)` — requests `/api` + `path` on the same origin, sends the JSON content type on every request that is not a GET, and parses the body with `schema` when the status is a success or one the caller named in `options` as carrying the same schema. Otherwise it throws an `ApiError` with a code: the envelope's code when the body parses as the shared error shape, `unexpected` when it does not — an unknown code included — and `unreachable`, the web app's own code, when no response came.
- `ErrorNotice` — shows the translated text for a code, under the key `errors.<code>`, and never the envelope's message. A test asserts that every code in `errorCodes`, and `unreachable`, has that key in both files.
- `router.tsx` — a browser router, given to the `RouterProvider` of `react-router/dom`, with the public layout as parent, the start page with a loader, the not-found page for every other address, and an error boundary that shows `ErrorNotice` for `unexpected`.
- Start page — its loader asks for the health check with 503 named as carrying the health schema, catches an `ApiError`, and returns one of three results, so a failed check never replaces the page with the error boundary: "reachable" for a 200 that says so; "not reachable" for a 503 and for the code `unreachable`; and any other code, which the page shows through `ErrorNotice`. "Check again" re-runs the loader.
- Styles — `tokens.css` holds the look's values as custom properties; `fonts.css` declares the family `Figtree` from the font package's own files, so the family's name matches the concept's; components read tokens and state no colour or size of their own.
- `vite.config.ts` — `build.assetsInlineLimit: 0`; the development and the preview server both forward `/api` to the server at `127.0.0.1`, leaving the request's `Origin` as the browser sent it; the preview server also sends the content security policy of `cross-phase.md` (Design, Deployment files) — `default-src 'self'` with `frame-ancestors 'none'` — so the browser tests run under it. No service worker and no manifest in this phase.

**How settings reach each process.** `.env.example` holds the server's settings for local development and nothing else: `DATABASE_URL` for the application role on `herstelcoach_dev`, `PUBLIC_BASE_URL=http://localhost:5173`, `PORT=3000`. The README has it copied to `.env`, which is not committed, and the server's `dev` script starts Node.js with that file. `.env.example` names the default port, 5432; a developer whose PostgreSQL listens elsewhere sets `LOCAL_DATABASE_PORT` and writes that port in their own `.env`. The browser tests pass their own values in the Playwright configuration: the application role on `herstelcoach_e2e`, `PORT=3100`, and `PUBLIC_BASE_URL=http://localhost:4173` — the address of the web app, not of the API. No file that a server loads holds the owner role's address.

**Browser tests (`e2e`).** Playwright starts two servers, each by one command that needs nothing from the other: `start-api.ts`, which applies the migrations to the browser-test database, empties it and then starts the server on port 3100; and the web app's build followed by `vite preview` on port 4173. `pnpm dev` uses 3000 and 5173, so the two can run at once. Two projects: a phone, 390 pixels wide, preferring Dutch, and a desktop, 1280 wide, preferring English. A shared fixture records every request's host and fails a test in which one differs from the app's own, and fails a test in which the page reports an error on its console or a violation of the content security policy. `built-files.spec.ts` reads the built files for S20's "nothing inline" criterion.

**Dependencies this phase names beyond the list in `cross-phase.md`.** `@vitest/coverage-v8` (the coverage report); `@testing-library/user-event` and `@testing-library/jest-dom` (acting on and asserting about rendered components); the type packages `@types/node` (24 line), `@types/react`, `@types/react-dom` and `@types/pg`. `@playwright/test` is pinned to 1.63.0 (`decisions.md`, entry [g]). Dependencies only later phases use — password hashing, authenticator codes, email, the QR code — are installed by the phase that first uses them. The README installs with the lockfile frozen.

## Data model

One table, as `cross-phase.md` (Design, Data model) defines it: `organisations` — `id` (random UUID), `name`, `time_zone` (default `Europe/Amsterdam`). Row-level security enabled, not forced; one policy for the application role with the reading and the writing condition on `id`. The application role is granted `SELECT` on it and nothing else.

**What the schema checks read** (S10; the rules of `cross-phase.md`, Design, Data model, Schema checks, made exact):
- *Schemas.* Besides PostgreSQL's own, the database holds the schemas `public` and `drizzle` and no other. `public` holds tables with their indexes and sequences, and no view of either kind. The application role has no privilege on `drizzle`, may not create anything in `public`, and may not create schemas in the database.
- *Every table in `public`,* bar the named exceptions, each of which must name a table that exists: row-level security enabled; exactly one policy, permissive, for every command, for the application role alone, whose reading and writing conditions both equal the one expression of the policy helper on the table's isolation column — `id` on `organisations`, `organisation_id` on every other table, where that column is a `uuid` and not null.
- *Foreign keys* between organisation tables include the organisation.
- *Grants.* The application role's privileges on tables and on single columns are exactly those on the list, and it may pass none of them on; no privilege on any table is granted to everyone.
- *Functions.* The functions in `public` are exactly those on the list, each marked as `SECURITY DEFINER` or not, with who may execute it. A `SECURITY DEFINER` function is owned by the owner role and carries the fixed `search_path` of `pg_catalog, pg_temp`; this is a rule of the checks, not something a list entry states.
- *Stored settings.* No setting is stored for the application role, or for every role in the database.
- *The application role.* Not a superuser; may not bypass row-level security, create roles or databases, or replicate; a member of no role; owns no object. The statement that reads this is the one the server's connection check uses (`roleQuery` in `apps/api/src/db/pool.ts`), and `isApplicationRole` judges the answer.

What the checks do not read is listed in `decisions.md`, entry [2026-12-08][c].

In this phase the expected description is: one table, no exception, no function.

## Failure modes

- **The database is down when the server starts, or stops while it runs.** The pool's and each connection's `error` event is handled, so the process stays up; the health check answers 503; Research saw the first query after the database returned succeed on the same pool. A test ends a connection's session from a second connection in the middle of a transaction and expects the call to fail and the process to live.
- **The database accepts connections and stops answering.** A statement is cut off after 10 seconds, and the health check gives up its connection after 2, so the pool is not used up by waiting calls.
- **A pooled connection keeps an organisation's setting.** The setting is transaction-local and written in one place; the interleaving test of S9 and source rule 5 fail if that changes.
- **A table is added without a policy, with a policy that lets every row through, or with a grant too many.** The schema checks fail and name it.
- **The server is started with the owner role's address, or the host's application role has rights it should not.** The check on each new connection stops the process.
- **A route is registered outside the helper.** The registry test fails.
- **The machine's own `node` is older than the project's.** pnpm runs the project's commands on the Node.js the workspace pins, so the tests and the pre-commit script do not depend on the machine's default.
- **A setting is wrong.** The server refuses to start and names the variable, not its value.
- **Another PostgreSQL already holds port 5432 on the developer's machine.** `LOCAL_DATABASE_PORT` names the port of the project's own; the setup stops when it and `DATABASE_ADMIN_URL` disagree.
- **The setup is pointed at a database on another machine.** It refuses before connecting.
- **The setup cannot do its work.** It stops with the message for that case and the README step that fixes it.
- **A migration is added and nobody runs the setup again.** Every test run and browser-test run applies migrations first.
- **A fifth test worker starts.** The test run is limited to four workers; a worker without a database fails with a message, not with a connection error.
- **A translation key is missing or misspelt.** The key comparison fails for a key in one file only; a key in neither throws in the test that renders the text.
- **Text is written straight into a screen.** `pnpm lint` fails for text between tags; text in an attribute is caught by the browser tests' language checks and in review.
- **An error would carry a statement's values into the log.** `onError` logs an error by its class name and a short code, the pool's handlers and the process-level handlers by class name only, and none of them its message; tests throw a database error that carries a marker value through each path and read what was logged.
- **The built app does something the content security policy refuses.** The browser tests run under that policy and fail on a violation, so it shows in this phase and not first on the host.
- **The browser tests and `pnpm dev` run at once.** They use different ports and different databases.

## Verification ground truth

**The look on the start page (S20).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width when the check runs. The binding elements are those of `cross-phase.md` (Design, Verification ground truth), which holds the readings taken from the reference; this phase states no value of its own. On the start page the check covers, at 1280 pixels wide:

- the text: family, size and line height, ink colour, white page;
- the brand colour: one token, which the top bar and the primary button both read;
- the top bar: brand colour, height;
- the primary button ("check again") and the secondary button (the language switch): background, text colour, weight, size, corner radius, border;
- the panel: corner radius, padding;
- the page heading: size, weight.

Incidental, beyond the list in `cross-phase.md`: where the heading, the panel and the buttons sit on the page — the concept has no such screen — and everything at 390 pixels wide except that the page fits without sideways scrolling. `look.spec.ts` pins the same properties as an ordinary browser test, comparing the two brand-coloured elements with the token's value and not with a number of its own, so a later change of the brand colour changes one line and a change that breaks the look fails `pnpm e2e`. The check can run at its task's position: the page, the server and the browser tests' setup exist by then, and Research ran the pre-installed Chromium with the pinned Playwright.

**The fresh-checkout check (the spec's Verification line).** Real substrate: a new clone of the phase's branch in an empty directory, on a machine with Node.js 24, pnpm 10 and a PostgreSQL 16 that has none of the project's roles or databases. Observable behaviour: each README step exits successfully, and the five verification commands pass. Preconditions: the package registry and the Node.js download reachable, and PostgreSQL startable — all three seen in cloud sessions by Research and by `cross-phase.md`'s findings. `VERIFY-AT-IMPLEMENT`: it cannot run before the code exists; the last task writes the recipe into `.ndf/project/testing.md` as `unproven`, and the phase's close runs it. Constrains: `README.md` and the scripts in the root `package.json`.

## Open questions (linked from open-questions.md)

None of this phase's own.
