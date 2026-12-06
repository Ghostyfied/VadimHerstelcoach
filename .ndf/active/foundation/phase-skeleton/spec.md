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
no account anywhere in it, so each piece is proven before anything depends on
it.

## Requirements (P1)

**Workspace and commands** — serves requirements 1 and 4.

- **S1.** The repository is one pnpm workspace with the packages `apps/api`, `apps/web`, `packages/shared` and `e2e`. The versions of every dependency are pinned by `package.json` and the committed lockfile, and `.nvmrc` names the Node.js version.
- **S2.** The five verification commands of `CLAUDE.project.md` exist and pass: `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck`, `pnpm e2e`. `pnpm test:fast` needs no database and no browser. `pnpm test:coverage` produces the coverage report that `.ndf/project/testing.md` asks for.
- **S3.** `pnpm db:test:setup` prepares everything the tests need in a local PostgreSQL 16: the owner role and the application role, a migrated template database, one database per test worker, and one for the browser tests. Running it again leaves a working setup. When it cannot do its work — no rights to create roles, or no worker number from the test runner — it stops with a message that says what is missing.
- **S4.** `pnpm dev` starts the server and the web app on the developer's machine against a development database that `pnpm db:dev:setup` prepares. This is how the app is run until the `hosting` phase adds the containers.
- **S5.** The README gives the fresh-checkout steps in order: the tools to install, installing the project, preparing the databases, running the five commands, starting the app.
- **S6.** The project's own records describe the real project: `FAST_TESTS` in `.claude/hooks/pre-commit-tests.sh` runs `pnpm test:fast`; the opening paragraph and the note under Verification commands in `CLAUDE.project.md` no longer say that no code exists; `.ndf/project/testing.md` states as confirmed, or corrects, the three things it left to the first feature — the two ways to run chosen tests, that the pre-installed Chromium works with the pinned Playwright, and the coverage command.

**Database and isolation** — serves requirement 28.

- **S7.** The server, and every test of server code, connects to the database as the application role, which is not a superuser, cannot bypass row-level security, cannot create roles and owns nothing. The owner role runs the migrations and the test factories and nothing else.
- **S8.** The first table, `organisations`, is created by a migration. Row-level security is enabled on it, not forced, with one policy that has both a reading and a writing condition on the organisation's own id. The application role may read it and may not insert, change or delete a row.
- **S9.** `inOrganisation(source, fn)` behaves as `cross-phase.md` (Design, Database access) defines it: one transaction on the application pool, the organisation set as its first statement, committed when `fn` resolves and rolled back when it throws; the database handle it passes throws when read after the transaction has ended; and what it is given is never a bare id. Outside it the application role reads no organisation's rows.
- **S10.** The schema checks of `cross-phase.md` (Design, Data model) exist as one test that reads the database's catalogue: row-level security and a two-sided policy on every table bar a named list of exceptions, the organisation in every foreign key between organisation tables, the application role's grants exactly as listed, and the `SECURITY DEFINER` functions exactly as listed. In this phase the lists hold one table, no exception and no function.
- **S11.** Migrations are applied by one command that runs as the owner role. A test over the server's imports fails when a module imports against the directions `cross-phase.md` (Design, Module decomposition) lists, when anything outside `cli` imports the owner pool, and when a routes or services file imports the application pool directly.
- **S12.** `apps/api/test-support` provides what later phases' tests build on: a factory per table that inserts through the owner role (in this phase `makeOrganisation`), emptying the tables before each test, and a helper that returns an application-role context for one organisation.

**Server** — serves the health check of requirement 2 and the error, logging and request rules of `.ndf/project/conventions.md`.

- **S13.** `GET /api/health` is public and answers whether the server can reach its database: success when it can, a failure status when it cannot. The response says nothing else.
- **S14.** A thrown error of the five kinds in `.ndf/project/conventions.md` is turned, in one place, into the shared error shape and its status code. A path that matches no route is answered "not found" in the same shape. Any other error is logged by its class only and answered with one generic error; a database error's message is never logged.
- **S15.** Every request gets a request id that the server generates itself and returns in a response header, and one log line holding method, route pattern, status, duration and that id — never a path with its query, a header or a body. Every route has a limit on the size of the request body.
- **S16.** Every request that is not a GET or HEAD is refused unless its content type is `application/json` and it comes from the app's own address, as `cross-phase.md` (Design, The cross-site request check) defines. The server reads its settings — the database address and `PUBLIC_BASE_URL` among them — once at start, and refuses to start when one is missing or malformed.
- **S17.** Routes are declared through one helper that records every route with the kind of caller it accepts. In this phase the only kind is "public" and the only route is the health check; the `sign-in` phase adds the session kinds to the same helper.

**Shared contracts and the web shell** — serves requirement 31 and the parts of requirement 33 that need no account.

- **S18.** `packages/shared` holds the error shape and its codes, the health response, the Dutch and English translation files, and `createTranslator(language)`. The two translation files have identical keys. A text asked for under a key that does not exist fails a test instead of showing the key.
- **S19.** The web app shows no text that does not come from the translation files. Before sign-in the language is the first of the browser's preferred languages that is Dutch or English, and Dutch when neither is among them; a switch on the page changes it, and the choice is kept for that browser.
- **S20.** The web app's shell carries the look of `Herstelcoach-concept-v0.2.html` as far as it applies without an account: the Figtree font served by the app itself, the text size and colours, the brand colour as a token, the primary and secondary button, the panel, the page heading and the top bar. One layout for the screens before sign-in fits a phone and is centred on a PC. It has one start page, which shows whether the server can be reached and offers to check again, and one page for an address that does not exist. Every response from the server is parsed with its shared schema, and an error is shown through one shared mechanism as a translated text chosen by its code. The web app contacts no third-party host, and its build puts no asset inline.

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
- **S3.** After `pnpm db:test:setup` on a PostgreSQL that has none of the roles or databases, `pnpm test` and `pnpm e2e` pass; running the setup a second time succeeds and they still pass. Run without the rights to create roles, it exits with a failure status and a message naming what is missing.
- **S4.** After `pnpm db:dev:setup`, `pnpm dev` serves the start page, and the page reports the server as reachable.
- **S6.** A commit made with a failing unit test is refused by the pre-commit script. `CLAUDE.project.md` does not contain "No code exists". The three notes in `.ndf/project/testing.md` are stated as confirmed or corrected. A write to a file under `apps/` on a branch that is not a feature branch is refused by the framework's write gate.
- **S7, S8, S9.** Tests with two organisations show: inside `inOrganisation` for the first, the application role reads the first organisation's row and not the second's; outside it, none; its insert, update and delete on `organisations` are each refused. Forty interleaved calls for the two organisations on a pool of two connections each see only their own organisation, and afterwards a connection taken from the pool has no organisation set. A function that throws leaves nothing written. Reading the database handle after the call has returned throws. Passing a bare id does not type-check.
- **S10.** The schema test passes on the migrated database. For each rule it also shows the failure: a table without row-level security, a policy with only a reading condition, a foreign key without the organisation, a grant that is not on the list, and a `SECURITY DEFINER` function that is not on the list are each reported by name.
- **S11.** The import test passes on the code as built and fails on a file, added by the test in a temporary place, that breaks each of its three rules.
- **S12.** Two test files run at the same time against different databases, and a row one test created is gone before the next test starts.
- **S13.** The health route answers success with the database running. Given a database address nothing listens on, it answers the failure status within its time limit, in the shared shape.
- **S14.** For each of the five kinds a test route that throws it is answered with that kind's code and status. An unknown path is answered "not found" in the shared shape. A thrown database error is answered with the generic error, and the captured log holds neither its message nor any value from the statement.
- **S15.** Two requests get different ids; an id sent by the caller is not adopted. The captured log line for a request to a path with a query holds the route pattern and not the query. A body over the limit is refused.
- **S16.** A POST is refused when its content type is not JSON, when its `Origin` is another address or `null`, and when it has no `Origin` and `Sec-Fetch-Site` is not `same-origin`; it is accepted with the app's own `Origin`, and without `Origin` when `Sec-Fetch-Site` is `same-origin`. A GET needs none of this. Starting the server without `PUBLIC_BASE_URL` fails with a message that names it.
- **S17.** The list of registered routes holds the health check, marked public, and a route registered in any other way fails a test.
- **S18.** A test compares the key sets of the two translation files. Asking the translator for an unknown key throws in a unit test and in a component test.
- **S19.** Browser tests show the start page in Dutch for a browser that prefers Dutch, in English for one that prefers English, and in Dutch for one that prefers German; after the switch the page is in the other language and stays so after a reload. No text on either page equals a translation key.
- **S20.** Browser tests at 390 and 1280 pixels wide show the start page reporting the server as reachable, reporting it as not reachable when the server is stopped and recovering on "check again", and the not-found page for an unknown address. A component test shows the translated text for an error code. During the browser tests no request goes to a host other than the app's own. The built files contain no inline script, no inline style and no `data:` address. The rendered-output check compares the start page with the concept file on the binding elements listed in `cross-phase.md` (Design, Verification ground truth) that this phase builds: font, text size and colours, the brand token, the two buttons, the panel, the page heading and the top bar.

**Verification:** real-system exercise — the fresh-checkout recipe this phase adds to `.ndf/project/testing.md` (Verification recipes): a fresh clone of the phase's branch into an empty directory, the README's steps run exactly as written, ending with the five verification commands passing. `VERIFY-AT-IMPLEMENT`: the recipe cannot be run at planning, because nothing exists to install; it stays `unproven` until the phase's close runs it. Constrains: the README and the root `package.json` scripts.

## Open questions (linked from open-questions.md)

None of this phase's own. The feature's two open questions in `.ndf/active/foundation/open-questions.md` — who runs the container check, and which email service the real host uses — bear on `hosting` and `sign-in`, not on this phase.

## Assumptions (M+ only)

Load-bearing for this phase; Research checks the first three.

- **The pre-installed Chromium can be used by the Playwright version the project pins.** If not, `pnpm e2e` cannot pass in a cloud session without a browser download.
- **A script can obtain the rights to create roles and databases after one documented step.** If not, S3 needs a different shape — a hand-run SQL file, for example.
- **The linter can flag text written directly into a screen.** If not, hard-coded text is caught by the browser tests' language checks and in review only (`.ndf/project/testing.md`, Other required tests, Two languages).
- **A start page that is replaced one phase later is worth building.** It is the only screen that can exist without an account, and the shell, the API client and the browser tests need one screen to be proven on.

Decisions from Clarify, all discretionary (the planner's):

- Dutch is the language when the browser prefers neither Dutch nor English: the practice and its clients are Dutch.
- The language chosen with the switch is kept in the browser's own storage. It is a language code and nothing about a person.
- The first table is `organisations` alone. The first table with an `organisation_id` column arrives with `sign-in`, whose data-access modules carry their own two-organisation tests as Key rule 1 requires; here the pattern is proven on `organisations` and the schema test's failure cases.
- The injected clock is left to `sign-in`, the first phase with a rule about time.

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
