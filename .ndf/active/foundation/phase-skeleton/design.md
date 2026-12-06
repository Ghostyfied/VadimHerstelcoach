# Design: foundation — phase skeleton

**Depends on:** none — this is the first phase. It builds against the feature's own contract in `cross-phase.md` (Design): Database access, The cross-site request check, Configured public address, Error envelope, Logging, Limits, Shared test and setup contracts, Data model (Roles, Grants to the application role, Schema checks) and Verification ground truth (The look).

How the `skeleton` phase builds requirements S1 to S20 of its `spec.md`. Where
this file and `cross-phase.md` differ, `cross-phase.md` governs.

## Approach options considered (M+ only)

**Checking the module directions (S11).**
*Chosen: a test that reads the import lines of the files under `apps/api/src` and compares them with a table of allowed directions.* `.ndf/project/testing.md` names it as a required test, its failure cases can themselves be tested, and the same test carries the three rules that are not about directions.
*Rejected: the linter's `noRestrictedImports` rule with an override per directory.* Research found it works, but a rule that stops matching when a directory is renamed fails silently, and nothing would prove it still bites.

**Test databases (S3).**
*Chosen: migrate each test database directly, at setup and again before each run* (`decisions.md`, entry [g]).
*Rejected: one migrated template that the others are copied from.* Research found a template cannot be copied while a connection to it is open, and the copies go stale with every new migration.

**Styling (S20).**
*Chosen: plain style sheets — one file of tokens as CSS custom properties, and one CSS-module file per component.* Vite handles both without a dependency, and the build writes real style-sheet files.
*Rejected: a utility-class framework.* One more dependency and build step for a dozen screens. *Rejected: styles written in JavaScript.* Such libraries add style elements to the page at run time, which the content security policy of `cross-phase.md` (Design, Deployment files) refuses.

**Choosing the language before sign-in (S19).**
*Chosen: a pure function of about ten lines.* *Rejected: `i18next-browser-languagedetector`.* A dependency for one comparison, and it reads places — the address, a cookie — this app does not use.

## Approach

One pnpm workspace with four packages, all TypeScript run as source: nothing is compiled except the web app's production build. `packages/shared` holds what both sides must agree on. `apps/api` gets its lowest layers — the database module with the isolation mechanism, and the HTTP building blocks every later route passes through — with the health check as the one route. `apps/web` gets its shell: tokens, the base components, the layout before sign-in, the language choice, the API client and one start page. `e2e` drives the built web app and the real server in Chromium. Every piece is delivered with the test that later phases extend: the schema checks, the import rules, the route registry, the key comparison of the translation files.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:** all new.
  - *Root* — `package.json` (the scripts below), `pnpm-workspace.yaml`, `.nvmrc`, `.gitignore`, `.env.example`, `tsconfig.base.json` and `tsconfig.json` (references to the four packages), `biome.json`, `vitest.config.ts`, `README.md`.
  - `packages/shared/src` — `errors.ts`, `health.ts`, `languages.ts`, `translator.ts`, `translations/nl.json`, `translations/en.json`, `index.ts`.
  - `apps/api/src` — `errors.ts` and `config.ts`, which belong to no module and may be imported by all; `app.ts` (composition root) and `server.ts` (entry file); `db/` (`schema.ts`, `migrations/`, `pool.ts`, `owner-pool.ts`, `organisation-ref.ts`, `database.ts`); `http/` (`create-app.ts`, `routes.ts`, `request-id.ts`, `request-log.ts`, `cross-site-check.ts`, `health.routes.ts`); `cli/migrate.ts`. Beside them `apps/api/drizzle.config.ts`.
  - `apps/api/test-support` — `local-settings.ts`, `local-databases.ts`, `integration-setup.ts`, `databases.ts`, `factories.ts`, `log-capture.ts`, `schema-catalogue.ts`, `import-rules.ts`.
  - `apps/web` — `index.html`, `vite.config.ts`, and under `src`: `main.tsx`, `router.tsx`, `language/` (`pick-language.ts`, `language-provider.tsx`, `language-switch.tsx`), `api/api-client.ts`, `ui/` (`button`, `panel`, `page-heading`, `top-bar`, `error-notice`, each a component with its CSS module), `styles/` (`tokens.css`, `fonts.css`, `base.css`), `layouts/public-layout.tsx`, `screens/start/start-page.tsx`, `screens/not-found/not-found-page.tsx`, `test-setup.ts`.
  - `e2e` — `package.json`, `playwright.config.ts`, `global-setup.ts`, `fixtures.ts`, and four test files: `start-page.spec.ts`, `language.spec.ts`, `look.spec.ts`, `built-files.spec.ts`.
- **Abstraction layers:** `db` is persistence and `http` is infrastructure, as `cross-phase.md` places them; `cli` is the host-command layer and holds only the migration command in this phase. No service or data-access file exists yet: the health check asks the database module whether it is reachable and has no rule of its own. In the web app: `ui` (components that know no screen) → `layouts` → `screens`, with `api` and `language` beside them.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - A request: request id → request log → body limit → cross-site request check → the route's handler → response; a thrown error goes to the one `onError`, an unmatched path to the one `notFound`.
  - The health check: handler → `db.isReachable()` → one query that reads no table → 200 or 503.
  - A test of data access: the factory inserts through the owner connection and commits → the code under test runs in `inOrganisation` on the application pool.
  - The start page: the route's loader → API client → `GET /api/health` → parsed with the shared schema → the page shows one of two texts.

## Proportionality (every design)

- **Surface area shipped:** about 75 files: 12 root and configuration files, 8 in `packages/shared`, 15 source and 8 test-support files in `apps/api` with about 14 test files, 22 in `apps/web` with their tests, 8 in `e2e`. One table, one route, two pages.
- **Failure mode prevented:** the `sign-in` phase discovering, while writing security rules, that the base under them does not hold — a pooled connection that keeps another organisation's setting, a table that slips in without a policy, an error that reaches the log with a statement's values, a state-changing request accepted from another site. Each of these is closed here by a mechanism and a test that fails when the mechanism is removed.
- **Cost-vs-value justification:** the phase ships almost no visible function — one status page — and that is the point of it: everything here is used by every later route, table, screen and test, so it is built once, alone, where a defect is cheap to see. Three things are built slightly ahead of their first real user and kept on purpose: the route helper with a single kind (so the later "every route that is not public" test has a registry to read from the start), the policy helper that takes a column (so the second table cannot write its policy differently), and the import rules for modules that do not exist yet (the table of directions is the design's, and an empty module breaks none). The injected clock, the actor, the identity lookups and every signed-in layout are left out because nothing here would use them.

## Description (every design)

- `architecture.md` (the map) — "Where state lives" gains the language chosen before sign-in, kept in the browser's own storage; the Server entry names the two files that belong to no module and `apps/api/test-support/`.
- `architecture/data-isolation.md` (new) — as far as this phase builds it: the two role names, the policy helper, `inOrganisation` and `OrganisationRef`, the schema checks and their expected list. The `sign-in` phase adds the identity lookups and the failed-attempt store to it.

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

The `unit` project runs `*.test.ts` in `apps/api` and `packages/shared` in Node.js, excluding `*.int.test.ts`; `web` runs `apps/web` tests in jsdom; `integration` runs `*.int.test.ts` with `integration-setup.ts` as its global setup and at most four workers. The package names are `@herstelcoach/shared`, `@herstelcoach/api`, `@herstelcoach/web` and `@herstelcoach/e2e`.

**Linter (`biome.json`).** One root configuration. For `apps/web` it turns on `style/noJsxLiterals`, so text written between tags fails `pnpm lint`; `security/noDangerouslySetInnerHtml` is on there by default.

**Shared contracts (`packages/shared`).**
- `errorCodes` — the ten codes of `cross-phase.md` (Design, Error envelope) and `unexpected`, the generic error of `.ndf/project/conventions.md` (Error handling); `ErrorCode`; `errorEnvelopeSchema` for `{ error: { code, message } }`.
- `healthResponseSchema` — `{ database: 'reachable' | 'unreachable' }`.
- `languages` (`nl`, `en`) and `Language`.
- `createTranslator(language)` — returns an i18next instance made with `createInstance()`, initialised synchronously with both translation files, on which a missing key throws. It throws everywhere, not only in tests: one behaviour with no untested branch, and the key comparison plus the tests that render every screen in both languages are what keep a missing key from reaching a user. Translation files are imported with `with { type: 'json' }`.

**Server errors (`apps/api/src/errors.ts`).** `AppError` with a `code` and a developer message that never contains a value from a request, and one subclass per kind in `.ndf/project/conventions.md`: `NotSignedInError`, `NotFoundError`, `NotAllowedError`, `InvalidInputError`, `ConflictError`. `statusOf` gives the status for every code in `errorCodes`, with `unexpected` as 500, so a later phase adds a class and no mapping.

**Settings (`apps/api/src/config.ts`).** `loadConfig(env)` parses, with a Zod schema, `DATABASE_URL` (the application role's), `PUBLIC_BASE_URL` (scheme, host and optional port, no path; kept as that origin), `PORT` (default 3000) and `HOST` (default `127.0.0.1`). When one is missing or malformed it throws an error that names the variables and never their values — a database address holds a password. `server.ts` prints that message and exits. The migration command reads its own variable, `MIGRATION_DATABASE_URL`, which the server never receives.

**Database (`apps/api/src/db`).**
- `schema.ts` — the application role as an existing role, the helper `isolationPolicy(name, column)` that returns the one policy shape of `cross-phase.md` (Design, Data model) for a given column, and the table `organisations`, which uses it on `id`. Later tables use it on `organisation_id`.
- `migrations/` — the file drizzle-kit generates from the schema, and a hand-written one after it that grants `SELECT` on `organisations` to the application role.
- `createAppPool(databaseUrl)` — a `pg` pool with a 2-second connection timeout and a handler for the pool's `error` event that logs the error's class and nothing else.
- `createOwnerPool(databaseUrl)` in `owner-pool.ts` — imported only by `cli` among the files under `apps/api/src`.
- `OrganisationRef` — a class with a private constructor and one factory, `OrganisationRef.of(id)`. The import test allows that call only in files under `apps/api/src/db`; `apps/api/test-support` is outside `apps/api/src` and uses it for S12's helper.
- `createDatabase(pool)` → `{ inOrganisation(source, fn), isReachable() }`. `source` is `{ organisation: OrganisationRef }`, the shape the identity-lookup results and the actor take in the `sign-in` phase. `inOrganisation` is the function of `cross-phase.md` (Design, Database access); the context it passes exposes `tx`, which throws once the transaction has ended. `isReachable()` runs `select 1` and resolves `false` on any error or after 2 seconds.

**HTTP building blocks (`apps/api/src/http`).**
- `defineRoutes()` returns a route set with one method in this phase, `public(method, path, handler)`. A handler receives Hono's context and `{ db }`. The set records each route with what it accepts. Tests of the building blocks pass `createApp` route sets of their own — a route that throws, a route that accepts a POST — so the real app registers nothing for tests.
- `createApp({ config, db, log, routeSets })` returns `{ app, routes }`: the Hono app with the middleware in the order of *Data flows*, every route set mounted under `/api`, `onError` and `notFound`; and the list of registered routes, each with its method, full path and accepted kind. A test compares that list with what Hono itself reports as registered, so a route added in any other way fails it.
- Request id — a random UUID made by the server for every request, sent as `X-Request-Id`; a value the caller sends is ignored.
- Request log — after the handler, one call `log({ requestId, method, route, status, durationMs })`, where `route` is the matched pattern, or `unmatched` when no route matched. `log` is a function the app is given; the default writes one JSON line to standard output, and tests pass a capture.
- Body limit — 100 kilobytes on every route; a larger body is answered `invalid_input`.
- The cross-site request check of `cross-phase.md`: the content type is compared without its parameters and without regard to capitals; a refused request is answered `not_allowed`.
- `onError` — an `AppError` becomes its status and the shared shape; anything else is logged as `{ requestId, error: <class name> }` and answered `unexpected` with a fixed message. `notFound` answers `not_found`.
- `health.routes.ts` — `GET /api/health`, public: 200 with "reachable" or 503 with "unreachable", in the health schema. The 503 is a health response that the handler returns, not one of the error kinds: nothing is thrown and nothing passes through `onError`.

**Composition and entry.** `app.ts` exports `buildApp({ config, db, log })`, which calls `createApp` with the health routes. `server.ts` loads the settings, makes the pool and the database, serves, and on a stop signal closes the server and then the pool.

**Migration command (`apps/api/src/cli/migrate.ts`).** `applyMigrations(ownerDatabaseUrl)` runs drizzle's migrator on an owner connection and closes it. Run as a command it reads `MIGRATION_DATABASE_URL` and exits with a failure status when the migration fails.

**Test support (`apps/api/test-support`).**
- `local-settings.ts` — the fixed names and passwords of a developer's machine: the two roles, the databases `herstelcoach_test_1` to `_4`, `herstelcoach_e2e` and `herstelcoach_dev`, and the superuser's address from `DATABASE_ADMIN_URL` with the default the README's step sets up. These passwords guard only local test data; `.env.example` carries the same local values for `pnpm dev`.
- `local-databases.ts` — as the superuser: create each role if absent, create each database owned by the owner role if absent, then `applyMigrations` on each. When it cannot connect or lacks the right, it prints which step failed and the README step that fixes it, and exits with a failure status.
- `integration-setup.ts` — before a test run, `applyMigrations` on the four worker databases; when they cannot be reached it says to run `pnpm db:test:setup`.
- `databases.ts` — `workerDatabaseName(poolId)`, which throws with a clear message for a missing id or one above four; an owner connection and an application-role `Database` for the worker's database; `emptyTables()`, which truncates every table of the `public` schema through the owner connection; `organisationSource(organisation)`, the helper of S12, which returns the `{ organisation: OrganisationRef }` that `inOrganisation` takes.
- `factories.ts` — `makeOrganisation(fields?)`.
- `log-capture.ts` — a `log` function that keeps its entries, for the tests of S14 and S15 and the sensitive-data tests of later phases.
- `schema-catalogue.ts` — reads the catalogue with the queries Research ran and returns the violations of an expected description; the expected description — tables, exceptions, grants, `SECURITY DEFINER` functions — is `schema-checks.expected.ts`, beside the test in `apps/api/src/db`. It reads the `public` schema only; the migrator's own record lives in the schema `drizzle`. It also reports any privilege on a table granted to everyone, and the application role's attributes. The test shows each rule failing by making a wrong table, grant or function through the owner connection inside a transaction that it rolls back.
- `import-rules.ts` — `findImportViolations(files)` over path and source text, with the table of directions from `cross-phase.md` (Design, Module decomposition): `db` imports no other module; `access` imports `db`; `http` imports `db` and `access`; `audit` imports `db` and `access`; `mail` imports none; `accounts` imports `db`, `access`, `mail` and `http`; `people` imports `db`, `access`, `audit`, `http` and `accounts`; `cli` imports `db` and `accounts`; `app.ts` and `server.ts` import any module but `cli`; nothing under `apps/api/src` imports `test-support`. Its three other rules are those of S11.

**Web app (`apps/web`).**
- `pickLanguage(preferred, stored)` — the stored choice when it is `nl` or `en`; otherwise the first preferred language whose part before any hyphen, in lower case, is `nl` or `en`, so `nl-BE` is Dutch and `en-GB` English; otherwise `nl`.
- `LanguageProvider` — makes the translator for the picked language and offers `setLanguage`, which changes the translator's language, stores the choice under `herstelcoach.language` in the browser's local storage and sets the page's `lang` attribute. `LanguageSwitch` is a secondary button that names the other language.
- `apiRequest(schema, path, options?)` — requests `/api` + `path` on the same origin, sends the JSON content type on every request that is not a GET, parses a successful body with `schema`, and otherwise throws an `ApiError` with a code: the envelope's code when the body parses as the shared error shape, `unexpected` when it does not, and `unreachable` — the web app's own code — when no response came.
- `ErrorNotice` — shows the translated text for a code, under the key `errors.<code>`. A test asserts that every code in `errorCodes`, and `unreachable`, has that key in both files.
- `router.tsx` — a browser router with the public layout as parent, the start page with a loader, the not-found page for every other address, and an error boundary that shows `ErrorNotice` for `unexpected`.
- Start page — its loader calls the health check through `apiRequest`; the page reports "reachable" only for a 200 answer that says so, and "not reachable" for a 503 or a thrown `ApiError`. "Check again" re-runs the loader.
- Styles — `tokens.css` holds the look's values as custom properties; `fonts.css` declares the family `Figtree` from the font package's own files, so the family's name matches the concept's; components read tokens and state no colour or size of their own.
- `vite.config.ts` — `build.assetsInlineLimit: 0`; the development and the preview server both forward `/api` to the server. No service worker and no manifest in this phase.

**Browser tests (`e2e`).** Playwright starts two servers itself: the API on the browser-test database on port 3100, and the built web app through `vite preview` on port 4173 with `/api` forwarded to it; `pnpm dev` uses 3000 and 5173, so the two can run at once. Its global setup migrates and empties the browser-test database. Two projects: a phone, 390 pixels wide, preferring Dutch, and a desktop, 1280 wide, preferring English. A shared fixture records every request's host and fails a test in which one differs from the app's own. `built-files.spec.ts` reads the built files for S20's "nothing inline" criterion.

**Dependencies this phase names beyond the list in `cross-phase.md`.** `@vitest/coverage-v8` (the coverage report); `@testing-library/user-event` and `@testing-library/jest-dom` (acting on and asserting about rendered components); the type packages `@types/node` (24 line), `@types/react`, `@types/react-dom` and `@types/pg`. `@playwright/test` is pinned to 1.63.0 (`decisions.md`, entry [g]). Dependencies only later phases use — password hashing, authenticator codes, email, the QR code — are installed by the phase that first uses them.

## Data model

One table, as `cross-phase.md` (Design, Data model) defines it: `organisations` — `id` (random UUID), `name`, `time_zone` (default `Europe/Amsterdam`). Row-level security enabled, not forced; one policy for the application role with the reading and the writing condition on `id`. The application role is granted `SELECT` on it and nothing else. Expected description for the schema checks in this phase: one table, no exception, no `SECURITY DEFINER` function, no privilege granted to everyone. The migrator keeps its record in the schema `drizzle`, which the checks do not read and the application role cannot.

## Failure modes

- **The database is down when the server starts, or stops while it runs.** The pool's `error` event is handled, so the process stays up; the health check answers 503; Research saw the first query after the database returned succeed on the same pool.
- **A pooled connection keeps an organisation's setting.** The setting is transaction-local; the interleaving test of S9 fails if that changes.
- **A table is added without a policy, or with a grant too many.** The schema checks fail and name it.
- **A route is registered outside the helper.** The registry test fails.
- **A setting is wrong.** The server refuses to start and names the variable, not its value.
- **The setup is run before the superuser has a password, or by someone without rights.** It stops, saying which step failed and which README step fixes it.
- **A migration is added and nobody runs the setup again.** Every test run and browser-test run applies migrations first.
- **A fifth test worker starts.** The integration project is limited to four; a worker without a database fails with a message, not with a connection error.
- **A translation key is missing or misspelt.** The key comparison fails for a key in one file only; a key in neither throws in the test that renders the text.
- **Text is written straight into a screen.** `pnpm lint` fails for text between tags; text in an attribute is caught by the browser tests' language checks and in review.
- **An error's message would carry a statement's values into the log.** `onError` logs an unexpected error by class name only; the test of S14 throws a real database error and reads the captured log.
- **The browser tests and `pnpm dev` run at once.** They use different ports and different databases.

## Verification ground truth

**The look on the start page (S20).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width when the check runs. The binding elements are those of `cross-phase.md` (Design, Verification ground truth), which holds the readings taken from the reference; this phase states no value of its own. On the start page the check covers, at 1280 pixels wide:

- the text: family, size and line height, ink colour, white page;
- the top bar: brand colour, height;
- the primary button ("check again") and the secondary button (the language switch): background, text colour, weight, size, corner radius, border;
- the panel: corner radius, padding;
- the page heading: size, weight.

Incidental, beyond the list in `cross-phase.md`: where the heading, the panel and the buttons sit on the page — the concept has no such screen — and everything at 390 pixels wide except that the page fits without sideways scrolling. `look.spec.ts` pins the same properties as an ordinary browser test, so a later change that moves one fails `pnpm e2e`. The check can run at its task's position: the page, the server and the browser tests' setup exist by then, and Research ran the pre-installed Chromium with the pinned Playwright.

**The fresh-checkout check (the spec's Verification line).** Real substrate: a new clone of the phase's branch in an empty directory, on a machine with Node.js 24, pnpm 10 and a PostgreSQL 16 that has none of the project's roles or databases. Observable behaviour: each README step exits successfully, and the five verification commands pass. Preconditions: the package registry and the Node.js download reachable, and PostgreSQL startable — all three seen in cloud sessions by Research and by `cross-phase.md`'s findings. `VERIFY-AT-IMPLEMENT`: it cannot run before the code exists; the last task writes the recipe into `.ndf/project/testing.md` as `unproven`, and the phase's close runs it. Constrains: `README.md` and the scripts in the root `package.json`.

## Open questions (linked from open-questions.md)

None of this phase's own.
