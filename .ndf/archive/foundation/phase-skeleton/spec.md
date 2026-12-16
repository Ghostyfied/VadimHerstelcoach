# Spec: foundation — phase skeleton

The first of the feature's four phases. The whole feature's requirements,
numbered 1 to 36, are in `cross-phase.md` (Spec); this phase's own requirements
are numbered S1 to S20 and each says which of those it serves. Where the two
differ, `cross-phase.md` governs.

## Problem

The repository holds documents and nothing that runs. The next phase builds
sign-in, where every rule is a security rule. If it also had to choose the
tooling, create the database roles, invent how a request is bound to one
organisation and decide how an error reaches the screen, those choices would be
made inside the change that can least afford a mistake, and none of them could
be tested before accounts exist. This phase builds that base on its own, with
no account anywhere in it, so each piece is proven as far as it can be without
an account before anything depends on it.

## Requirements (P1)

**Workspace and commands** — serves requirements 1 and 4.

- **S1.** The repository is one pnpm workspace with the packages `apps/api`, `apps/web`, `packages/shared` and `e2e`. The versions of every dependency are pinned by `package.json` and the committed lockfile, and `.nvmrc` names the Node.js version. The workspace also pins the pnpm version and the Node.js version that pnpm runs the project's commands on, so they do not depend on the machine's own `node` (`decisions.md`, entry [2026-12-06][i]). `@playwright/test` is pinned to exactly 1.63.0, the version whose Chromium build the cloud sessions have installed (`decisions.md`, entry [2026-12-06][g]).
- **S2.** The five verification commands of `CLAUDE.project.md` exist and pass: `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`. `pnpm test:fast` needs no database and no browser. `pnpm test:coverage` produces the coverage report that `.ndf/project/testing.md` asks for.
- **S3.** `pnpm db:test:setup` prepares everything the tests need in a local PostgreSQL 16: the owner role and the application role, four databases for the test workers and one for the browser tests, each migrated. Running it again leaves a working setup. Every test run and every browser-test run first brings its databases up to the latest migration, so the command is needed once per machine and not after each new migration. It reads the superuser's address from `DATABASE_ADMIN_URL`, which has no default, and refuses any address that is not this machine's. The databases are looked for on this machine at the port `LOCAL_DATABASE_PORT` names, and at 5432 when it is not set (`decisions.md`, entry [2026-12-07][d]). When it cannot do its work — the address is not set, the database does not answer, the superuser's login is refused, or the login may not create roles — it stops with a message that says which of the four it was and names the README step that fixes it; a test worker that has no database — no worker number from the test runner, or a number above four — fails at its start with a message that says so.
- **S4.** `pnpm dev` starts the server and the web app on the developer's machine against a development database that `pnpm db:dev:setup` prepares. This is how the app is run until the `hosting` phase adds the containers.
- **S5.** The README gives the fresh-checkout steps in order: the tools to install, installing the project with the lockfile frozen, starting the database, the one hand-run step in which the developer gives the database's superuser a password of their own choosing, preparing the databases, running the five commands, copying `.env.example` to `.env`, starting the app.
- **S6.** The project's own records describe the real project: `FAST_TESTS` in `.claude/hooks/pre-commit-tests.sh` runs `pnpm test:fast`; the opening paragraph and the note under Verification commands in `CLAUDE.project.md` no longer say that no code exists; `.ndf/project/testing.md` states as confirmed, or corrects, the three things it left to the first feature — the two ways to run chosen tests, that the pre-installed Chromium works with the pinned Playwright, and the coverage command.

**Database and isolation** — serves requirement 28.

- **S7.** The server, and every test of server code, connects to the database as the application role, `herstelcoach_app`, which is not a superuser, cannot bypass row-level security, cannot create roles or databases, is not a member of the owner role and owns nothing. The owner role, `herstelcoach_owner`, runs the migrations and the test factories and nothing else. The two names are fixed, because the policies name the application role. On every new database connection the server asks the database who it is, and stops unless it is the application role with none of those rights.
- **S8.** The first table, `organisations`, is created by a migration, and it is the only table of this phase (`decisions.md`, entry [2026-12-06][g]). Row-level security is enabled on it, not forced, with one policy that has both a reading and a writing condition on the organisation's own id. The application role may read it and may not insert, change or delete a row. The policy is written by one helper that takes the column to compare, which the tables of later phases use with their `organisation_id` column.
- **S9.** `inOrganisation(source, fn)` behaves as `cross-phase.md` (Design, Database access) defines it: one transaction on the application pool, the organisation set as its first statement, committed when `fn` resolves and rolled back when it throws; the database handle it passes throws when read after the transaction has ended. What it is given carries an `OrganisationRef` — a value only the `db` module can make, never a bare id. In this phase the only producer outside `db` is the test-support helper of S12; the `sign-in` phase adds the identity lookups and the actor. Outside `inOrganisation` the application role reads no organisation's rows.
- **S10.** The schema checks of `cross-phase.md` (Design, Data model) exist as one test that reads the database's catalogue for the `public` schema, where every table of the application lives: on every table bar a named list of exceptions, row-level security and exactly one policy, for the application role alone, whose reading and writing conditions are both the one isolation expression on the table's organisation column; the organisation in every foreign key between organisation tables; the application role's grants exactly as listed and nothing granted to everyone; the functions exactly as listed; no view and no schema beyond the expected; and the application role's own attributes. The design lists the rules in full (Data model). In this phase the lists hold one table, no exception and no function.
- **S11.** Migrations are applied by one command that runs as the owner role. A test over the source files under `apps/api/src` fails when a module imports against the directions `cross-phase.md` (Design, Module decomposition) lists, when anything outside `cli` imports the owner pool, when a routes or services file imports the application pool directly, when an `OrganisationRef` is made outside the files allowed to, when the organisation setting is written anywhere but in `db`, when a pool is cast to the application pool's type outside the file that makes that pool, and when an error of a class `errors.ts` exports is made with an argument that is neither a fixed text nor a name, which is how a message gets put together from a value where the error is thrown (`decisions.md`, entry [2026-12-08][l]). Test files beside the source are exempt from the directions and from the rules on `OrganisationRef`, on the organisation setting and on the cast — a test may make a reference through `apps/api/test-support`, read the setting to prove it was cleared, and cast a pool of another size — and they are the only files that may import `apps/api/test-support`. The rule on an error's arguments holds for test files too. `apps/api/test-support` is outside `apps/api/src` and is not part of the server.
- **S12.** `apps/api/test-support` provides what later phases' tests build on: a factory per table that inserts through the owner role (in this phase `makeOrganisation`), the tables emptied before each integration test without the test asking for it, and helpers that return an application-role database and, for one organisation, the source that `inOrganisation` takes.

**Server** — serves the health check of requirement 2 and the error, logging and request rules of `.ndf/project/conventions.md`.

- **S13.** `GET /api/health` is public and answers whether the server can reach its database, by a query that reads no table: status 200 with `{ "database": "reachable" }` when it can, and status 503 with `{ "database": "unreachable" }` when it cannot or has no answer within 2 seconds. The response says nothing else. A database connection that fails while idle does not stop the server.
- **S14.** A thrown error of the five kinds in `.ndf/project/conventions.md` is turned, in one place, into the shared error shape and its status code. A path that matches no route is answered "not found" in the same shape. Any other error is logged by its class, with a short code where it carries one (`cross-phase.md`, Design, Logging), and answered with one generic error; an error's message is never logged, a database error's least of all.
- **S15.** Every request gets a request id that the server generates itself and returns in a response header, and one log line holding method, route pattern, status, duration and that id — never a path with its query, a header or a body. Every route has a limit on the size of the request body.
- **S16.** Every request that is not a GET or HEAD is refused unless its content type is `application/json` and it comes from the app's own address, as `cross-phase.md` (Design, The cross-site request check) defines. The server reads its settings — the database address and `PUBLIC_BASE_URL` among them — once at start, and refuses to start when one is missing or malformed, when it is given the migration command's database address as well, and, in production mode, when its database address carries the local development password.
- **S17.** Routes are declared through one helper that records every route with the kind of caller it accepts. In this phase the only kind is "public" and the only route is the health check; the `sign-in` phase adds the session kinds to the same helper.

**Shared contracts and the web shell** — serves requirement 31 and the parts of requirement 33 that need no account.

- **S18.** `packages/shared` holds the error shape and its codes, the health response, the Dutch and English translation files, and `createTranslator(language)`. The two translation files have identical keys. A text asked for under a key that does not exist fails a test instead of showing the key.
- **S19.** The web app shows no text that does not come from the translation files. Before sign-in the language is the first of the browser's preferred languages that is Dutch or English, and Dutch when neither is among them; a switch on the page changes it, and the choice is kept for that browser.
- **S20.** The web app's shell carries the look of `Herstelcoach-concept-v0.2.html` as far as it applies without an account: the Figtree font served by the app itself, the text size and colours, the brand colour as a token, the primary and secondary button, the panel, the page heading and the top bar. One layout for the screens before sign-in has the top bar — the same component the practitioner's pages use later — with the app's name and the language switch, which is a secondary button; its content fits a phone and is centred on a PC. It has one start page: a page heading, and a panel that says whether the server can be reached and holds a primary button to check again. It has one page for an address that does not exist, with a heading and a link to the start page. Every response from the server is parsed with its shared schema — the health check's 503 answer with the health schema — and an error is shown through one shared mechanism as a translated text chosen by its code. The page's title is a translated text. The web app contacts no third-party host, and its build puts no asset inline.

## Requirements (P2 — nice-to-have)

None.

## Out of scope

Built by a later phase of this feature, and deliberately absent here:

- Accounts, invitations, sessions and the session gate; the identity lookups and the table of failed sign-in attempts; the injected clock; email. (`sign-in`)
- The actor, `authorise` and the scopes; the audit log; the layouts a signed-in practitioner or client sees, including the navigation rail. (`sign-in` and `people-and-teams`)
- Containers, the Compose files, the proxy, backup and restore, the hosting guide, and the web manifest that makes the app installable. Nothing is written under `deploy/` in this phase. (`hosting`)
- The start page of S20 is a stand-in: the `sign-in` phase replaces it with the sign-in screen.

## Success criteria

- **S1, S2, S5.** In a fresh clone, the README's steps, run as written, end with `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` all passing. With the database server stopped, `pnpm test:fast` still passes. `pnpm test:coverage` writes a report that lists `apps/api`, `apps/web` and `packages/shared` files.
- **S3.** After `pnpm db:test:setup` on a PostgreSQL that has none of the roles or databases, `pnpm test` and `pnpm e2e` pass; running the setup a second time succeeds and they still pass. Given no address, an address nothing listens on, a wrong superuser password, and a login without the right to create roles, it exits each time with a failure status and the message for that case; given an address on another machine, it refuses without connecting. A test asks the worker-database helper for worker number 5, and for none, and gets the message each time. A migration added after the setup is present in the worker databases at the next test run.
- **S4.** After `pnpm db:dev:setup`, `pnpm dev` serves the start page, and the page reports the server as reachable.
- **S6.** A commit made with a failing unit test is refused by the pre-commit script. `CLAUDE.project.md` does not contain "No code exists". The three notes in `.ndf/project/testing.md` are stated as confirmed or corrected. A write to a file under `apps/` on a branch that is not a feature branch is refused by the framework's write gate.
- **S7, S8, S9.** A test reads the role's attributes from the database and finds the application role not a superuser, unable to bypass row-level security, unable to create roles or databases, not a member of the owner role and owning no table or function; the connection the tests of server code use reports that role as its user. A pool made with the owner role's address calls for the process to stop at its first connection, before any statement of a caller has run; a connection that fails because the database does not answer does not. Tests with two organisations show: inside `inOrganisation` for the first, the application role reads the first organisation's row and not the second's; outside it, none; its insert, update and delete on `organisations` are each refused. Forty interleaved calls for the two organisations on a pool of two connections each see only their own organisation, and afterwards a connection taken from the pool has no organisation set. A function that throws leaves nothing written. Reading the database handle after the call has returned throws. Passing a bare id does not type-check.
- **S10.** The schema test passes on the migrated database. For each rule it also shows the failure: a table without row-level security, a policy with only a reading condition, a policy whose condition lets every row through, a policy on another column, a second policy, a policy for another role, a foreign key without the organisation, a grant that is not on the list, a grant to everyone, a view, and a function that is not on the list are each reported by name.
- **S11.** The source test passes on the code as built, and its checker reports each rule as broken when given an example source that breaks it, in each form of import the checker reads.
- **S12.** Test files that run at the same time run in different workers, each on its own database: the test run has exactly as many workers as there are worker databases and runs files in parallel, and a test file finds itself on its own worker's database (`decisions.md`, entry [2026-12-07][f]). A row one test created is gone before the next test starts.
- **S13.** The health route answers 200 and "reachable" with the database running. Given a database address nothing listens on, and given one that accepts the connection and never answers, it answers 503 and "unreachable", the second within 2 seconds plus a margin the test states. Both bodies parse with the shared health schema. An error raised on an idle connection of the pool is handled and the process keeps running.
- **S14.** For each of the five kinds a test route that throws it is answered with that kind's code and status. An unknown path is answered "not found" in the shared shape. A thrown database error is answered with the generic error, and the captured log holds neither its message nor any value from the statement; the same holds for what the process logs when such an error is caught nowhere, and for an error on a database connection.
- **S15.** Two requests get different ids; an id sent by the caller is not adopted; an error answer and a not-found answer carry the id too. The captured log line for a request to a path with a query holds the route pattern and not the query. A body over the limit is refused.
- **S16.** A POST is refused when its content type is not JSON, when its `Origin` is another address or `null`, and when it has no `Origin` and `Sec-Fetch-Site` is not `same-origin`; it is accepted with the app's own `Origin`, and without `Origin` when `Sec-Fetch-Site` is `same-origin`. A GET needs none of this. Starting the server without `PUBLIC_BASE_URL` fails with a message that names it; with the migration command's address present it fails too; and a malformed database address is never repeated in the message.
- **S17.** The list of registered routes holds the health check, marked public, and a route registered in any other way fails a test.
- **S18.** A test compares the key sets of the two translation files. Asking the translator for an unknown key throws in a unit test and in a component test.
- **S19.** Browser tests show the start page in Dutch for a browser that prefers Dutch, in English for one that prefers English, and in Dutch for one that prefers German; after the switch the page is in the other language and stays so after a reload. No text on either page equals a translation key. `pnpm lint` fails on text written between tags in a file under `apps/web`.
- **S20.** Browser tests at 390 and 1280 pixels wide show the start page reporting the server as reachable, reporting it as not reachable when the request to the server fails and recovering on "check again", and the not-found page for an unknown address. A component test shows the translated text for each error code, and "not reachable" for a 503 answer. During the browser tests no request goes to a host other than the app's own, the web app is served under the content security policy of `cross-phase.md` (Design, Deployment files), and a violation of it, or an error on the page's console that the test did not name as expected, fails the test. The built files contain no inline script, no inline style and no `data:` address.
  - The rendered-output check — the recipe of that name in `.ndf/project/testing.md` (Verification recipes), against `Herstelcoach-concept-v0.2.html` — compares the start page with the concept on the binding elements listed in `cross-phase.md` (Design, Verification ground truth) that this phase builds: font, text size and colours, the brand token, the two buttons, the panel, the page heading and the top bar. The top bar is compared here, although the feature's criterion compares it on the practitioner's pages, because this phase builds the component those pages reuse.

**Verification:** real-system exercise — by the recipe named "fresh-checkout check", which this phase adds to `.ndf/project/testing.md` (Verification recipes) beside the recipe that is itself called "real-system exercise": a fresh clone of the phase's branch into an empty directory, the README's steps run exactly as written, ending with the five verification commands passing. `VERIFY-AT-IMPLEMENT`: the recipe cannot be run at planning, because nothing exists to install; it stays `unproven` until the phase's close runs it. Constrains: the README and the root `package.json` scripts.

## Open questions (linked from open-questions.md)

None of this phase's own. The feature's two open questions in `.ndf/active/foundation/open-questions.md` — who runs the container check, and which email service the real host uses — bear on `hosting` and `sign-in`, not on this phase.

## Assumptions (M+ only)

Load-bearing for this phase. Research checked the first three; see Research findings.

- **The pre-installed Chromium can be used by the Playwright version the project pins.** If not, `pnpm e2e` cannot pass in a cloud session without a browser download. Research: it can, when the project pins Playwright 1.63.0.
- **A script can obtain the rights to create roles and databases after one documented step.** If not, S3 needs a different shape — a hand-run SQL file, for example. Research: it can, once the superuser has a password.
- **The linter can flag text written directly into a screen.** If not, hard-coded text is caught by the browser tests' language checks and in review only (`.ndf/project/testing.md`, Other required tests, Two languages). Research: it flags text between tags; text in an attribute is still caught only by those checks and in review.
- **A start page that is replaced one phase later is worth building.** It is the only screen that can exist without an account, and the shell, the API client and the browser tests need one screen to be proven on.

Decisions from Clarify, all discretionary (the planner's):

- Dutch is the language when the browser prefers neither Dutch nor English: the practice and its clients are Dutch.
- The language chosen with the switch is kept in the browser's own storage. It is a language code and nothing about a person.
- The first table is `organisations` alone (`decisions.md`, entry [2026-12-06][g]). The first table with an `organisation_id` column arrives with `sign-in`, whose data-access modules carry their own two-organisation tests as Key rule 1 requires; here the pattern is proven on `organisations`, and each rule of the schema test — the organisation in a foreign key among them — is proven on a deliberately wrong table that the test makes and discards.
- The test databases are migrated directly; there is no template database to copy from (`decisions.md`, entry [2026-12-06][g]).
- The injected clock is left to `sign-in`, the first phase with a rule about time.

## Research findings (when Research ran)

Taken on 2026-12-06 with Node.js 24.23.0, pnpm 10.28.0 and PostgreSQL 16.15, in
throwaway directories and databases outside the repository, by two research
runs; the databases and roles were dropped afterwards. The feature's own
findings in `cross-phase.md` (Spec, Research findings) were taken the same day
against the same versions and are relied on unchanged; one is corrected below.

**Versions installed together without a peer warning.** typescript 7.0.2, react and react-dom 19.3.1, vite 8.4.1, @vitejs/plugin-react 6.3.1, vitest and @vitest/coverage-v8 5.1.2, @biomejs/biome 2.6.10, i18next 27.2.11, react-i18next 18.0.3, react-router 8.5.3, zod 4.6.7, @testing-library/react 16.3.3, @testing-library/user-event 14.6.14, @testing-library/jest-dom 8.0.0, jsdom 31.0.1, @fontsource-variable/figtree 5.3.0, hono 4.13.23, @hono/node-server 2.1.11, drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, @types/pg 8.23.1. The latest @types/node is 26.6.11; the 24 line matches the Node.js version.

**The browser for the browser tests.**
- The pre-installed Playwright is 1.63.0 with Chromium build 1243 under `/opt/pw-browsers`. `@playwright/test` 1.65.2 expects build 1255 and a plain launch fails with "Executable doesn't exist"; `@playwright/test` 1.63.0 launches and runs a test with no options. 1.65.2 also works when given the pre-installed browser's path through an environment variable.
- Playwright's `webServer` takes a list of servers, each with its own command, address and environment; a run with two servers and two projects reached both, one at 390 pixels wide in `nl-NL` and one at 1280 in `en-GB` (types in `playwright/types/test.d.ts`, and a run).

**Creating the roles and databases.**
- In this environment PostgreSQL accepts the `postgres` superuser only over the local socket from the operating system's `postgres` user, and password logins over `127.0.0.1` (`pg_hba.conf`). A Node.js script therefore needs one hand-run step first: `su postgres -c "psql …"` to give a login a password.
- With the superuser's password set that way, a script connecting over `127.0.0.1` created both roles and databases owned by the owner role with no further grants. A login with only the rights to create roles and databases was refused twice — creating a database for another owner, and copying a template — until it was also made a member of the owner role.
- Copying a template database is refused while any connection to the template is open. Dropping a database took 110 to 360 ms; copying one about 20 ms.
- drizzle-orm's migrator, run as the owner role, applied two migration files in 18 ms and did nothing on a second run in 2 ms. It keeps its record in a schema of its own, `drizzle`, which the application role cannot read.

**The isolation policy on `organisations`.**
- With row-level security enabled and not forced, a policy `id = nullif(current_setting('app.organisation_id', true), '')::uuid` for reading and writing, and only `SELECT` granted: the owner role saw both of two rows; the application role saw none outside a transaction, exactly its own inside one after `select set_config('app.organisation_id', <id>, true)`, and none again after the commit, when the setting reads as an empty string. Its insert, update, delete and truncate were each refused with error 42501.
- drizzle-kit 0.31.11 generated that table from a schema file — `pgPolicy` in the table's third argument, `pgRole(…).existing()`, `.enableRLS()` — as `CREATE TABLE`, `ENABLE ROW LEVEL SECURITY` and a `CREATE POLICY … USING … WITH CHECK …`, with no grant. `drizzle-kit generate --custom --name <name>` adds an empty SQL file after it in the journal for the hand-written grants.

**Reading the catalogue.** As the owner role, queries over `pg_class`, `pg_policy`, `pg_constraint`, `pg_attribute`, `pg_proc` and `aclexplode` return, for every table: whether row-level security is enabled and forced; each policy with whether it has a reading and a writing condition and for which roles; each foreign key's columns in order; the privileges per role on the table and, separately, on single columns; and every `SECURITY DEFINER` function with who may execute it. A grant on single columns appears only in the column's own privilege list, and `information_schema.column_privileges` does not tell it from a grant on the whole table. A default grant to everyone, such as execute on a new function, shows only through `acldefault`.

**Hono 4.13.23** (installed source, and runs through `app.request()`).
- `bodyLimit({ maxSize, onError })` from `hono/body-limit` refuses an oversize body with status 413 by throwing, so `app.onError` can give it the shared shape. It counts the bytes of a body sent without a length.
- `requestId()` from `hono/request-id` adopts an id the caller sends. The server's own id needs its own few lines.
- `app.onError` receives the thrown object itself. A header set before `await next()` is on the response when the handler answers with `c.json`. An unknown path, and a known path with another method, both go to `app.notFound`.
- After `await next()` the matched route pattern of a mounted route reads `/api/things/:id`, from `c.req.routePath` and from `routePath(c)` and `routePath(c, -1)` of `hono/route` alike; for an unknown path it reads `/*`.
- `app.routes` lists every registered route with its method and full path, mounted ones included; `inspectRoutes` from `hono/dev` also marks which entries are middleware.
- `serve()` from `@hono/node-server` started from a TypeScript entry file run by `node` directly; on `server.close()` it refused new connections and let a request in flight finish.

**The database pool** (pg 8.23.1, with pg-pool 3.14.0). The pool has an `onConnect` option: for a new connection it waits for that function before handing the connection to the caller, and when the function fails it closes the connection and passes the error to the caller (read in `pg-pool`'s `index.js`). A query against a port nothing listens on is rejected in a few milliseconds; against a listener that never answers, after the pool's connection timeout. When the database stops while a connection sits idle, the pool emits an `error` event, and a process with no handler for it exits; with a handler, the first query after the database is back succeeds.

**Vitest 5.1.2.**
- `vitest run --project unit --project web` runs those two projects and does not run the integration project's setup. `vitest run <file>` runs one file.
- Corrects the note in `.ndf/project/testing.md` (Suite execution): `vitest related <file> --run` runs the tests that import the file in every project, the integration project and its setup included, unless projects are named.
- A worker limit set on one project and not on another stops the run with "Projects … have different 'maxWorkers' but same 'sequence.groupOrder'"; set at the root, a limit of two kept eight test files on pool ids 1 and 2 on a machine with four processors. (Probe, after the design review.)
- Coverage is configured at the root only; a setting inside a project is ignored without a message. A run in which no project has a test exits with a failure; one empty project among others does not.
- Testing Library removes a rendered component after each test only when a global `afterEach` exists; without Vitest's `globals` option the setup file must call `cleanup` itself.

**Vite 8.4.1.** With `build.assetsInlineLimit: 0` the build wrote the font, the style sheet and the script as separate files, an entry page with no inline script or style, and no `data:` address anywhere; served under `Content-Security-Policy: default-src 'self'` it loaded in Chromium with no error. `vite preview` forwards `/api` when `preview.proxy` is set. The font package holds `files/figtree-latin-wght-normal.woff2` and is licensed OFL-1.1.

**Biome 2.6.10.** `biome check .` lints, checks formatting and import order without writing, and exits with a failure on a violation; one root configuration covers the workspace, with overrides per directory. `style/noJsxLiterals`, off by default, flags text written between tags and not text in attributes such as `aria-label`. `security/noDangerouslySetInnerHtml` is on by default in a package that depends on React. CSS and JSON files are checked too.

**react-router 8.5.3, i18next and TypeScript.** `createBrowserRouter`, `createMemoryRouter`, `RouterProvider`, a route's `loader` and `ErrorBoundary`, and `redirect` exist under those names, and a two-route test in jsdom passed. A component under `I18nextProvider`, on an instance made as the feature's findings describe, rendered Dutch, re-rendered in English after `changeLanguage`, and threw on a missing key. `import … with { type: 'json' }` type-checks, runs under `node` and builds in Vite; without the attribute `node` refuses it. A class with a private constructor is accepted under `erasableSyntaxOnly`; a constructor parameter property is not. The `typescript` 7.0.2 package holds the `tsc` program and entry points it marks unstable, and no compiler interface a test could rely on.

**Not verified.** Whether another developer's machine lets a script reach the superuser the same way; the README states the one hand-run step for a default PostgreSQL install on Linux. How the app looks in a browser other than Chromium.

## Impact analysis (brownfield only)

No application code exists. This phase changes these existing files:

- `.claude/hooks/pre-commit-tests.sh` — `FAST_TESTS` is set (S6). The script already refuses a commit once code exists and no command is set, so the task that adds `package.json` sets it in the same commit.
- `CLAUDE.project.md` — the opening paragraph and the note under Verification commands (S6). No Key rule changes.
- `.ndf/project/testing.md` — the three notes of S6; the fresh-checkout recipe is added; the rendered-output recipe's `unproven` marker changes when the task that runs it has run it.
- `.ndf/project/architecture.md` — "Where state lives" gains the language choice kept in the browser (S19); written at the feature's close with the rest of the map.
- `.gitignore`, `README.md`, `.nvmrc` and the root configuration files are new.

No existing test covers any of them.

`Names searched:` `pre-commit-tests.sh`, `hooks.config.sh`, `CLAUDE.project.md`, `testing.md`, `architecture.md`, `README`.
- `decisions.md`, "[2026-12-06][f] — Design review: what was added, changed and accepted" — names Key rule 1 in `CLAUDE.project.md` and the access matrix in `testing.md`. Keeps to it: this phase edits neither; it changes only the opening paragraph, the Verification note and the three notes named in S6.
- `decisions.md`, "[2026-12-06][d] — Design: how sign-in, isolation and sessions are built" — names Key rule 1 in `CLAUDE.project.md`; its item (2), row-level security enabled but not forced and the owner role's uses, is what S7 and S8 build. Keeps to it.
- `decisions.md`, "[2026-12-06][a] — The owner's team overview is part of this feature" — names Key rule 2 in `CLAUDE.project.md`. Keeps to it: nothing here touches it.
