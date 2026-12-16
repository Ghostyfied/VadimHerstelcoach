# Testing: Herstelcoach

This document sets how the project tests. The scripts and helpers it names
exist since the feature `foundation`. Commands are the ones in
`CLAUDE.project.md` (Verification commands).

## Test taxonomy

| Family | Tool | Location | Target |
|---|---|---|---|
| Unit — pure rule functions (no database, no network), shared Zod schemas, helpers | Vitest | beside the source, `*.test.ts` | 90% of lines in rule functions and `packages/shared`; every branch of a rule that decides access, a signal, a proposal or a payment state |
| Integration — routes, services and data access against a real PostgreSQL, through the HTTP API | Vitest, Hono's in-process request, PostgreSQL 16 | beside the source, `*.int.test.ts` | 80% of lines in `apps/api` services and data access; every route: one success case, its validation failures, and the callers the access matrix below lists for its kind; every data-access module: the organisation-isolation test Key rule 1 requires |
| Component — React components with behaviour (forms, the training flow, lists with filters) | Vitest with Testing Library in a simulated browser environment | beside the source in `apps/web`, `*.test.tsx` | 60% of lines in `apps/web`; every form: valid submit, invalid input, failed save keeps the entered values |
| Browser — whole paths through the running app | Playwright (Chromium, phone and desktop sizes) | `e2e/` | critical paths only, listed under Suite execution; no coverage percentage |
| Deployment — the Compose configuration read through the Docker client, the secrets, backup, restore and container scripts, and the backup's round trip against a real PostgreSQL | Vitest, project `deploy`; the Docker client and the PostgreSQL 16 client tools (Test infrastructure setup) | `deploy/`, `*.test.ts` | no coverage percentage; every rule the phase's design names for these files. The running containers are the container check's (Verification recipes) |

**Access matrix.** Every route that needs a fully signed-in user is one of the
four kinds A to D or an account route, and each is tested with the callers
listed for it. A test asserts
both the response and, when access is refused, that nothing was changed.

*Kind A — a route about one client's data, open to the client and to the
treatment team* (for example reading trainings, or the chat):

1. a practitioner on the client's treatment team — allowed;
2. a practitioner of the same organisation who is not on the team — answered "not found";
3. a user of another organisation — answered "not found";
4. the client themself — allowed for their own data, and the response contains no internal note or internal report;
5. another client — answered "not found";
6. nobody signed in — answered "not signed in";
7. the owner, on a client whose team they are not on — answered "not found", exactly like caller 2.

*Kind B — a practitioner-only route about one client* (for example changing a
schema, writing a note or a report, confirming a sub-goal): callers 1, 2, 3, 6
and 7 as in kind A, and in place of callers 4 and 5:

8. the client themself, and any other client — "not allowed" for their own record, "not found" for another's.

*Kind C — a practitioner route that is not about one client* (the client list,
the intake submissions list, the exercise library, the agenda, availability,
a practitioner's own settings):

9. a practitioner — allowed, and the response holds only their own organisation's rows; the client list holds only clients whose team they are on;
10. a client — "not allowed"; nobody signed in — "not signed in";
11. a user of another organisation — never receives or changes this organisation's rows, and an identifier from this organisation is answered "not found".

*Kind D — an owner-only route, whether or not it touches client data* (adding
or removing a practitioner, organisation settings, the organisation export,
the deletion-log entry, the team overview and its team changes):

12. a practitioner without the owner mark, and any client — "not allowed"; nobody signed in — "not signed in";
13. the owner of another organisation, using an identifier from this organisation — answered "not found";
14. the owner, on a route that changes something other than the re-confirmation route (which is how a fresh code is given), when their last authenticator code is older than the feature's design allows or was never entered — answered "second step required";
15. the owner — allowed. On the three paths that reach client data without team membership (organisation export, deletion-log entry, team overview) the test also asserts that the log entry was written — for the team overview, on each team change — and nothing else changed, and that the team overview's response holds only each client's name and treatment team.

*Account routes — for any signed-in user, about themself* (the current user,
changing language or password): allowed for every caller with a full session;
nobody signed in — "not signed in". Signing out is accepted from a session of
any kind.

*Session kinds.* A practitioner who has entered only a password holds a
second-step session, not a full one; a setup session comes only from an
invitation or a second-step setup link. Every registered route that is not
public is called with each of those two kinds of session and must refuse,
except the routes the feature's design lists for that kind. Public routes take
no notice of a session.

*Public routes* have no signed-in caller and are outside the matrix: the intake
submission, sign-in, password reset, accepting an invitation, opening a
second-step setup link, and the payment
provider's notifications. They are covered by their own tests: the
identity-lookup test below, the sign-in and token tests named in the security
carve-out, and the notification signature test.

**Coverage** is measured with Vitest's coverage report over the full tier and
reported at each task's close; the command is `pnpm test:coverage`. Rule
functions live in files of their own (`*.rules.ts`), so the 90% target is read
per file; the other files of services and data access are held to the 80%
target. The targets are what the test-quality review
weighs; falling short is a review finding, not an automatic failure of the run.

**Other required tests, one per Key rule that the matrix does not reach:**

- Schema checks (Key rules 1 and 3): one test reads the database's catalogue and fails unless every table of the application's schema, bar the exceptions named on the list beside the test, has row-level security enabled with exactly one policy, for the application role alone, whose `USING` and `WITH CHECK` parts are both the isolation condition on the table's organisation column, every foreign key between organisation tables includes the organisation, and the application role's grants and the `SECURITY DEFINER` functions are exactly those on a list kept beside the test. A feature that adds a table, a grant or an identity lookup extends that list in the same change.
- Owner role (Key rule 1): a test over the imports of the files under `apps/api/src` fails if a file outside `cli` (the host commands and the migration runner) imports the owner pool — the tests reach the owner role through `apps/api/test-support`, which that test does not read — and a test over the Compose configuration fails if the server's container is given that role's secret or the database superuser's.
- Identity lookups (Key rule 1): each lookup that runs before an organisation is known returns one row for its exact key and nothing for any other input, and a public intake submission is written only into the organisation of the intake page it came from.
- Sensitive data (Key rule 5): integration tests capture the application log and fail if message text, note text, an intake answer, a pain value, or anything shaped like a card number or a bank account number appears in it; a test over the database schema fails on a column meant for card or bank details; the email fake fails a test whose email carries anything beyond the template, the recipient's name and email address.
- Honest record (Key rule 3): a test scans the data-access layer and fails if any statement deletes from a client-record table, the two allowed removals being the only listed exceptions; an update to a note, a report or video feedback sets edited-at; editing a schema leaves the prescription stored with an already-logged training unchanged.
- A practitioner decides (Key rule 4): no scheduled job can confirm a sub-goal, start a phase or change a schema; a test asserts that the job code has no path to those services. The refusal for a client caller is caller 8 of the matrix.
- Two languages (Key rule 6): the Dutch and English translation files have identical sets of keys; component and browser tests run with a translation function that fails on a missing key. Hard-coded text in a component is caught by a lint rule where the linter offers one, and otherwise in review.

## Test infrastructure setup

- Tests need a PostgreSQL 16 server on the machine. Nothing else has to run: the server under test is started in-process by the tests. The tests reach it at `127.0.0.1`, on port 5432 unless `LOCAL_DATABASE_PORT` names another.
- In a cloud session the database server is installed but stopped; `pg_ctlcluster 16 main start` starts it. Probed on 2026-12-06 in this environment: the server started, reported PostgreSQL 16.15, and a row-level security policy keyed on a session setting returned only the matching organisation's row to a role without superuser rights.
- The tests connect as the application's database role, which is not a superuser and does not own the tables, so row-level security applies to it exactly as in production. Migrations run as a separate owner role. A test that connects as a superuser proves nothing about isolation and is not allowed.
- `pnpm db:test:setup` creates the two roles and migrates one database per test worker — four of them — and one for the browser tests; `pnpm db:dev:setup` does the same for the development database. The README has the steps. Every test run brings its databases up to the latest migration before the first test. Worker databases are named from Vitest's pool id, which the feature's research found reliable in the installed version but undocumented; a worker without a database fails at its start with a clear message.
- Browser tests start the web app and the server themselves against their own database. The project pins Playwright 1.63.0, whose Chromium build is the one pre-installed in cloud sessions; on a machine without it, `pnpm --filter @herstelcoach/e2e exec playwright install chromium` fetches that build, and the browser's system libraries are installed as root (the README says which).
- No test needs a Docker daemon; the tests of the Compose files use only the Docker client. The containers are checked separately, by the container check recipe (Verification recipes).
- The tests of the deployment files are the Vitest project `deploy` (`deploy/**/*.test.ts`), part of `pnpm test` and not of `pnpm test:fast`. Beyond PostgreSQL they need: the Docker client with its Compose plugin, for the Compose configuration test, which fails naming it when it is missing; the PostgreSQL 16 client tools, 16.10 or later, first on `PATH`, for the backup and restore test, whose scripts name the version they found when it is not; `script`, of util-linux, under which the secrets script's terminal test runs; and the backup test's two databases and three check roles, which `pnpm db:test:setup` makes — a run without them stops and says to run it.

## Test data conventions

- Test data is built by small factory functions in code (`makeOrganisation`, `makeClient`, …), one per table, kept in one test-support module per app. Each takes only the fields the test cares about and fills the rest with valid values. No fixture files and no shared seed database.
- Every integration test creates what it needs, including at least a second organisation whenever it tests data access, and never relies on data another test left behind.
- Two connections per test: the factories insert through the owner role, which the policies do not restrict, and commit; the code under test runs on its own connection as the application role. That is what lets a test create a second organisation's rows and then prove the application role cannot reach them.
- Isolation between tests: the owner connection empties the tables before each test. Test files run in parallel, each worker against its own database; tests within a file run one after the other. The browser tests are the exception: their database and the server's outbox are emptied once, before the server starts, and each test makes an organisation and accounts of its own with the same factories and finds its emails by their recipient, so that the spec files run in parallel on the one database.
- Names, email addresses and health details in tests are invented. No real person's data is ever used in a test or a fixture.
- Time is injected: code that depends on "now" (inactivity, 90 days, 6 months, week x of y) takes a clock, and tests set it. No test sleeps or depends on the real date, except to wait on a real limit of the code under test (Suite execution, Timing a wait in a test).

## Mocking conventions

- The database is never mocked. Data access and routes are tested against the real PostgreSQL. The one exception: a stand-in for the database connection is allowed only to force a failure that the real database cannot be made to produce — a rollback that fails, for one — when it fakes no data and the outcome is also tested against the real PostgreSQL; the test names what the stand-in imitates and its source.
  Decided: feature-foundation [2026-12-11][j] The owner rules: a stand-in for the database connection is allowed for a failure the real database cannot produce
- Our own modules are not mocked, and data access is never faked. The only other exception is in component tests of the web app: its calls to our own API are answered by a fake at the HTTP boundary, and every faked response must parse with the shared Zod schema for that route — or, for a faked error, with the shared schema of the one error shape — so a fake cannot drift from the real API. A rule worth testing on its own is written as a pure function that takes its data as arguments and is unit tested; a service that reads or writes data is tested in an integration test.
- External services are reached through one adapter module each (payment provider, email sending, file storage). Tests replace the adapter with a fake that records what was asked of it; for email that is the file mailer (`apps/api/src/mail/mailer.ts#fileMailer`), whose outbox a test reads with `apps/api/test-support/outbox.ts#readOutbox`, so a test asserts the template name and that the body contains no user-written text.
- A fake or mock of an external API's response names its contract source in the test: the provider's documentation URL, or the values recorded from a real call in the provider's test mode. A mock with no source is marked "no source — implementation-derived".
- The payment provider's incoming notifications are tested with recorded example payloads from its documentation, including a payload with a wrong signature, which must be rejected.

## Framework-trust

Not tested, because the library's own tests cover it:

- React's rendering, hooks lifecycle and reconciliation; Vite's bundling.
- Hono's routing and middleware dispatch as such.
- Drizzle's SQL generation for ordinary queries, and drizzle-kit's generation of migration files.
- Zod's parsing behaviour for its built-in types.
- PostgreSQL's own behaviour: constraints, transactions, the row-level security engine.
- Playwright's and Vitest's own machinery.
- The translation library's lookup and fallback behaviour.

**Security carve-out — always in test scope, whatever library is involved:**
our configuration and use of anything where a silent failure would be a
security incident. That includes: the row-level security policies we write and
that the application role is subject to them; the shared authorisation function
and every route's call to it; sign-in, the second sign-in step, sessions,
password reset and invitation tokens, including expiry and reuse; the Zod
schemas at every API boundary; the allow-list that keeps internal notes and
internal reports out of client responses; verification of the payment
provider's notification signatures; upload limits and file-type checks; the
owner's export, deletion-log and team-overview paths, including that the
team overview returns only names and teams and that each team change writes
its log entry; and that logs and emails contain no
sensitive content. It also includes how passwords are hashed, how secrets
(session tokens, the authenticator secret of the second step, provider keys)
are stored and compared, and sign-in attempt limiting if it is built. A library
is trusted only for its internals, such as the hashing algorithm itself; that
we call it, with which settings, and what we do with its answer is tested.

## Quality evaluation criteria

Beyond "the tests pass", a task's result is good when:

- Each acceptance criterion has a test that fails if the behaviour is removed; a test that passes with the implementation deleted is a defect.
- Access rules are tested by trying to break them (the access matrix), not only by using them correctly.
- A rule about time is tested on both sides of its boundary: the day before and the day of.
- "Not reported" is tested as empty: a bare "done" leaves effort and pain null, and no chart or signal treats null as a value.
- Interface work is checked in both languages and at a phone and a desktop width, and no text falls back to a translation key.
- A client reaches today's training in at most two taps; a browser test counts them.
- A screen is usable within two seconds on a phone with a normal mobile connection. This is measured at the pilot, not asserted in the suite (see Known testing gaps).

## Verification recipes

How an acceptance criterion is verified against a ground truth a unit test
cannot capture. Each recipe is linear: one method, one run. A recipe is
`unproven` until a task runs it and records that here.

<!-- rendered-output check (heavy, linear) — proven 2026-12-10 (foundation, phase skeleton, Task 16: the start page against the concept at 1280 pixels wide); run again 2026-12-13 (foundation, phase sign-in, Task 19: the sign-in screen, which replaced the start page)
     method: start the web app and server against the browser-test database, open the page in Chromium through Playwright at the stated width, and read the element's computed style or measured box — or capture the page — then compare with the RE-OPENED reference.
     ground-truth reference: for look and feel, `Herstelcoach-concept-v0.2.html`, opened in the same browser at the same width; the feature's design.md element checklist says which elements are binding and which divergences are intended (the concept predates several scope decisions, and its brand colours are placeholders). An unrecorded divergence is a finding.
     sister surfaces: the practitioner and client views of the same thing (a schema, a training, a chat thread) are checked against each other where a task touches one of them.
     preconditions: PostgreSQL running; Chromium; the page reachable without real credentials (a test account created by the factories).
     cost/secrets: one render; reuse a running dev server if one is up; no project secrets needed. -->

<!-- real-system exercise (heavy, linear) — proven 2026-12-10 for a read through the HTTP API (foundation, phase skeleton, Task 15); a run that reads database state is still unproven
     method: drive the running server once through its HTTP API and read the response and the resulting database state. Behaviour that can only be observed in the browser uses the rendered-output check instead. A step on the payment provider's own test page is done by the owner by hand; the recipe then reads the resulting state.
     ground-truth reference: the observable behaviour the feature's design.md names (status code, response fields, rows written, log entry present).
     preconditions: PostgreSQL running; for the payment provider, its test mode and a test key; for email, the file mailer's outbox or a local mail catcher.
     cost/secrets: a single run. A real provider key or any `.env` content requires the owner: the recipe states so and stops rather than guessing. -->

<!-- container check (heavy, linear) — proven 2026-12-15 (foundation, phase hosting, Task 10: one run of all nine steps from a fresh clone on the owner's computer, which passed with no file changed, and the same day a second run by an independent verifier on the task's final code, which showed the same; Docker Desktop with engine 29.7.2 and Compose v5.4.0; what each step showed is in the list below this block; step 8's new volume name was given in the shell's environment, not written into the clone's `deploy/.env`, which the agent's permissions keep it from touching); cannot run in a session without a Docker daemon
     method: nine steps, in this order, one run. Every `docker compose` command runs in the clone's `deploy/`; the browser steps (6, 7, 8) and the computing of a second-step code run from the working checkout, which has Playwright and Chromium, against `http://localhost:8480`. A step that fails is fixed in the file that owns it, the fix committed, and the check run again from step 1 in a new clone.
       1. `pnpm stack:init`, then `pnpm stack:up` in a clean checkout — a fresh clone of the branch in a folder of its own, made after every fix is committed, with no container or volume of the `herstelcoach` project left on the Docker daemon (the stack taken down with its volumes, and step 8's renamed volume removed), so that nothing left behind is used and the init script runs on an empty volume; a stack another checkout started is taken down there first, since the project's name, its database volume and its two ports are the same in every checkout. It returns with `db`, `server`, `proxy` and the mail viewer healthy and `cli` exited with 0. Recorded: that `up -d --wait` returned although `cli` had exited; that `cli`, `server` and `restore` run one image; and, by a query as `postgres` inside the `db` container, that `PUBLIC` holds neither `CONNECT` nor `TEMPORARY` on `herstelcoach` and the application role can connect — the first run of `database-rights.sql` outside a transaction.
       2. A listing inside each image shows no `*.test.ts` file outside `node_modules`, no `test-support` folder, no `.env`, no secrets file and no `.git` folder; the server image's user is not root; `pg_dump --version` and `pg_restore --version` report 16. `deploy/scripts` in the server image holds `generate-secrets.sh` and `stack-init.sh` beside the three the containers run: scripts, not secrets, and the listing says so.
       3. `docker compose ps` shows only `127.0.0.1` bindings, on 8480 and 8425.
       4. Through the proxy: `GET /api/health` answers 200 with the database reachable; the responses to `/` and `/api/health` carry exactly one of each security header (Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, Referrer-Policy) and no `Server`, and `/api/health` carries `Cache-Control: no-store`; a request with a 20 KiB header is answered 431; the content type of `/manifest.webmanifest` is recorded; one of the web app's script files asked for with `Accept-Encoding: gzip` comes with `Content-Encoding: gzip`, and `/api/health` asked the same way without. With the server stopped (`docker compose stop server`): the proxy's status, headers and body for `/api/health` are recorded (whether `X-Content-Type-Options` is there and `Server` still removed), what the app's first screen shows on a reload, and what the proxy's own log then holds — whether Caddy wrote the request's address and path there with no `log` directive; `docker compose start server` brings the server back healthy.
       5. The server image started on its own (`docker run --rm`) with `APP_ENV=production`, the addresses of `deploy/production.env.example`, and keys and passwords made by `deploy/scripts/generate-secrets.sh --local` into a throwaway folder mounted read-only, exits with a message naming `PUBLIC_BASE_URL`.
       6. The guide's `docker compose run --rm -T cli setup …`, as written, puts one email to the owner's address in the mail viewer (read through its API); its link opens the invitation screen; after a password is set, the second-step setup screen shows its code; a code computed from the shown secret is confirmed, the ten recovery codes are shown once and marked as saved (the button `setup.saved`), and the owner lands on the client list; the session cookie is kept for step 8. Then the owner invites one address twice through the practitioners page's invitation form; the second is answered `email_unavailable` (409), and the database's log (`docker compose logs db`) is read for that address: with terse logging it holds the error's message and not the address.
       7. Chromium in full headless mode with a persistent context, on `http://localhost:8480`: `Page.getInstallabilityErrors` returns none, and no service worker is registered.
       8. `docker compose run --rm -T cli backup`; `docker compose down`; `DB_VOLUME` changed in `deploy/.env`; `docker compose up -d db`; `docker compose run --rm -T restore /backups/<file>`; `docker compose up -d --wait`; the owner signs in again with the password and a code and lands on the client list; the cookie kept from step 6 is answered "not signed in". Recorded: that the backup got its name in the mounted folder (the script links, it does not rename, so hard links work there); the restore's exit status and its last line, never its whole output, which can quote a row when a load fails. Once, after `docker compose down` and before the real `docker compose up -d db`: `db` started with `DB_VOLUME` naming a throwaway volume and `SECRETS_DIR` a copy of the local secrets in which the application role's password file is empty, both given on the command line — the init refuses; what the container does next under its restart policy, and what its second start on that volume serves, is recorded; the container is removed, then the throwaway volume.
       9. The guide's `owner-recovery`, health check and logs commands, each run once as written, with the result recorded — and every other command the guide gives that can run against the local stack: its update commands (`pull --ignore-buildable`, `build --pull`, `up -d --wait`), `docker compose ps`, the stop commands (`kill --signal SIGTERM server`, `kill server`, and what Docker's restart policy then does), and `up -d --force-recreate --wait server` after a secret's file was changed. Recorded once as well: that `docker compose run … cli` starts the mail viewer when it is not running, as after step 8's `down`, and leaves it running; and that the stack came up reading the secrets as Docker Desktop shares them, which says nothing about a Linux host.
     ground-truth reference: what each step names — every service healthy and `cli` exited 0; the listings, ports, statuses, headers and messages as stated; the owner on the client list after the setup's email and again after the restore, and the old session refused; every guide command doing what the guide says it does. An unexpected observation is recorded with whether a file was changed for it (a fix commit) or the guide says it.
     preconditions: a running Docker daemon with Docker Compose, on the owner's computer (Docker Desktop); the network, for the builds and the image pulls; ports 8480 and 8425 free; Playwright's Chromium in the working checkout. Cloud sessions have the Docker client but no daemon (checked 2026-12-06), so this recipe does not run there.
     cost/secrets: two image builds and one run of each step. The local secrets are made by `pnpm stack:init` into the clone's git-ignored `deploy/secrets.local`, never a production secret; the owner's address is a made-up one under `example.test`, and the password the walk sets is made up by the script and kept only in a throwaway folder. Nothing recorded holds a secret, a password, a session cookie's value, a recovery code, a second-step secret or the restore's whole output. When the check ends, the stack is taken down with its volumes, step 8's volume removed, and the clone and the throwaway scripts removed. -->

**Container check, run of 2026-12-15** (foundation, phase hosting, Task 10), in a fresh clone of `feature/foundation/phase-hosting` with no container or volume of the project on the daemon. Every step passed; no file needed a change. What each step showed:

1. `pnpm stack:init` ran in the clone with no `pnpm install` and exited 0: six secret files of mode `0444` in a folder of mode `0700`, `backups.local` made with mode `0700`, `local.env` copied to `deploy/.env`. `pnpm stack:up` exited 0 with `db`, `mail`, `server` and `proxy` healthy and `cli` "Exited" with 0 — `up -d --wait` accepted the exited `cli`; `cli` logged `Migrations applied.`. The `cli` and `server` containers ran one image id, and the configuration gives `cli`, `server` and `restore` the image `herstelcoach-server` (the build printed "Building" for it twice and named one image). As `postgres` in the `db` container: `herstelcoach`'s ACL `{herstelcoach_owner=CTc/herstelcoach_owner,herstelcoach_app=c/herstelcoach_owner}`; `PUBLIC` without `CONNECT` and without `TEMPORARY`; the application role with `CONNECT`, without `TEMPORARY`, and holding a live connection (the server's); both roles able to log in and without any of the five other attributes; `log_error_verbosity` `terse`.
2. Listed as root with `find / -xdev`: neither image holds a `*.test.ts`, `*.test.tsx` or `*.spec.ts` file outside `node_modules` (198 `*.test.ts` files of libraries lie inside the server's `node_modules`), a `test-support` folder, a `.env*` file, a `.git` folder or a secret-like file — the only `*.pem` names are the system's CA bundle. The server image runs as `node` (uid 1000) from `/app`, which holds `THIRD-PARTY-NOTICES.md`, `package.json`, `node_modules`, `apps/api` (`node_modules`, `package.json`, `src`), `packages`, `deploy/db` with the three SQL files and `deploy/scripts` with `backup.sh`, `restore.sh`, `run.sh`, and `generate-secrets.sh` and `stack-init.sh`, which are scripts, not secrets. `pg_dump`, `pg_restore` and `psql` report 16.16; Node.js v24.23.0. The proxy image holds Caddy v2.11.9 and under `/srv` only the built web app (the entry page, the manifest, three icons, one script, one style sheet, two fonts).
3. `docker compose ps`: `mail` `127.0.0.1:8425->8025/tcp`, `proxy` `127.0.0.1:8480->8480/tcp`; `db` shows `5432/tcp`, exposed by its image and not published; `server` none.
4. `/api/health` answered 200 `{"database":"reachable"}`. `/` and `/api/health` each carried `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options` and `Referrer-Policy` once and no `Server`; `/api/health` carried `Cache-Control: no-store` once, and also `Via: 1.1 Caddy`. A 20 KiB header was answered 431 on both. `/manifest.webmanifest` came as `application/manifest+json`. The web app's script file asked for with `Accept-Encoding: gzip` came with `Content-Encoding: gzip`; `/api/health` asked the same way came without. With the server stopped (`docker compose stop server`), `/api/health` was answered `502 Bad Gateway` with an empty body and only `Server: Caddy`, `Date` and `Content-Length: 0`: none of the four headers, no `Cache-Control`, and `Server` not removed. A separate probe of the built proxy image the same day, with the server unreachable and a request carrying a made-up `Cookie` and `Authorization`: Caddy's own error line held the visitor's address, the path and the status, and both headers' values as `REDACTED`. The app's first screen, reloaded, stayed on `/` with no heading and the generic error ("Er ging iets mis. Probeer het opnieuw.") and its retry button. The proxy's log then held, with no `log` directive, one `http.log.error` line per failed request, with the client's address and port, the method, host and path, and the request's headers (`User-Agent`, `Accept`, `Accept-Language` and the `Sec-*` headers; no cookie was sent), and the status 502; it also holds an info line for each of its health check's requests to the admin endpoint, every 10 seconds. `docker compose start server` also ran `cli` again (the migration, exit 0) and brought the server back healthy in about 10 seconds.
5. Secrets made by `generate-secrets.sh --local` into a throwaway folder, mounted read-only; `docker run --rm` of the server image with `APP_ENV=production` and the example file's addresses printed `Invalid server settings: PUBLIC_BASE_URL, SMTP_HOST, MAIL_FROM. Values are not shown.` and exited 1.
6. The guide's `docker compose run --rm -T cli setup --org … --name … --email … --role physio --language nl`, its placeholders filled with a made-up owner under `example.test`, printed `Created the organisation and its owner, and sent the owner an invitation email.` and exited 0; the mail viewer's API held one email to that address ("Je uitnodiging voor Herstelcoach"). In Chromium its link opened `/invitation` with the owner's name; after a password, `/setup` showed the key, and later in step 9 its scan code drawn; a code computed from the key was confirmed; ten different recovery codes in groups of four were shown; `setup.saved` led to `/clients` ("Cliënten", the owner's name in the top bar), and `/setup` again led there with the codes gone. The session cookie, `__Host-session` (HttpOnly, SameSite Lax, Secure), was kept. One address invited twice through the practitioners page's form: 201, one email to it, then 409 `email_unavailable` with the form's alert. `docker compose logs db` then held `ERROR: duplicate key value violates unique constraint "accounts_email_unique"` and the statement with `$1`, `$2`, … in place of values; no line held the address.
7. Chromium's full headless mode with a persistent context (user agent `HeadlessChrome/153.0.0.0`, where the headless shell gives the full version): `Page.getInstallabilityErrors` returned `[]`, the manifest was read with no error, and no service worker was registered. The same call on the mail viewer's page, which has no manifest, returned `no-manifest`.
8. `docker compose run --rm -T cli backup` printed `herstelcoach-20261215T153755Z.dump 52036 bytes` and exited 0; the file got its name in the mounted folder (mode `0600`, owner uid 1000) and no partial file stayed, so the hard link works there. `docker compose down` removed the containers and the network and left the volumes. The throwaway start (`DB_VOLUME=herstelcoach-check-init`, `SECRETS_DIR` a copy with an empty `app_db_password`) returned at "Started"; the init script printed `/run/secrets/app_db_password is missing, cannot be read or holds only white space` and the container exited; under `unless-stopped` Docker started it again once, and that start skipped initialisation ("Database directory appears to contain a database"), recovered and reported healthy, serving only `postgres`, `template0` and `template1` with no role of the app. The container and the throwaway volume were removed. With `DB_VOLUME=herstelcoach-local-db-2`: `docker compose up -d db` returned at "Started" and the init made the database and both roles with the ACL of step 1; the restore exited 0 with the last line `DO`; `docker compose up -d --wait` exited 0, all healthy, the two stored sessions ended. The step-6 cookie was answered 401 `not_signed_in`, and in the browser `/clients` led to the sign-in screen; the owner signed in with the password and a code and landed on `/clients`. Compose then warned at every command that the old volume "carries the compose label "db-data" but does not match the compose file", until the guide's `docker volume rm` of it (with the local name).
9. `docker compose ps` listed `db`, `mail`, `proxy` and `server` healthy, `cli` not listed; the guide's health check, in its local form on `http://localhost:8480`, answered `{"database":"reachable"}`. `docker compose logs --tail 100 server` held only request lines (request id, method, route, status, duration); the search for `background job dropped` found none. `docker compose run --rm -T cli owner-recovery`, with the mail viewer stopped beforehand, started the mail viewer first and left it running, printed the guide's two lines and exited 0; the owner's next sign-in said a setup link was sent, the email arrived, and its link led through `/setup-link` to the setup screen, whose scan code was drawn, and to `/clients`. `owner-recovery --email …` printed `Nothing changed: the owner has set a password, so their email address cannot be corrected here.` and exited 1. `setup` with no option printed `Usage: pnpm cli setup …` and exited 2; an unknown word printed `usage: run.sh migrate | setup <options> | owner-recovery <options> | backup | restore <file>` and exited 2; `setup` run again was refused with exit 1. The nightly line's two commands, run by hand into a local log, wrote the date, Compose's `Container …` lines and then the backup's line. A changed mail password file, written as a new file and moved into place, was not seen by the running server until `docker compose up -d --force-recreate --wait server` (exit 0), which recreated the server and ran `cli` again; the setup-link email above was sent after it. `docker compose up -d --wait` with nothing changed exited 0 and ran `cli` again. The update: `git pull` "Already up to date."; `docker compose pull --ignore-buildable` skipped the two built images and pulled `postgres:16` and the mail viewer; `docker compose build --pull` exited 0 with every layer from the cache; `docker compose up -d --wait` recreated `cli` and `server` and exited 0. Every `--build` gave the server image a new id, so `cli` and `server` were recreated each time. `docker compose kill --signal SIGTERM server` ended the idle server at once with exit code 0, and `docker compose kill server` with 137; after neither did Docker restart it, and the proxy answered 502 meanwhile; `docker compose up -d --build --wait` brought it back healthy. A stop that hangs could not be made, so the second signal's effect on a hanging stop was not seen. The secrets were read as Docker Desktop shares them — files `0444` of uid 1000, the same uid inside the containers — which says nothing about a Linux host.

Not run, because they need a host, root or a domain name, or stop a container by its name: the guide's sections 1 to 3 and 8, `crontab`, the `sudo` commands on the host's folders, the encrypted copies, and `docker stop` of a hanging `cli-run` container (whose names, `herstelcoach-cli-run-<id>`, contain `cli-run` as the guide says).

<!-- fresh-checkout check (heavy, linear) — proven 2026-12-10 at the close of the `skeleton` phase, with a PostgreSQL 16 container in place of the operating system's; run again 2026-12-13 (foundation, phase sign-in, Task 22), the same way and on to the README's end: the setup and owner-recovery commands and what follows them in a browser (`decisions.md` of `foundation`, entry [2026-12-13][g]); not proven: the README's three steps that install PostgreSQL, start it and set its superuser's password; also not run, because the machine already had them: installing Node.js, pnpm, and the browser and its libraries; and not run: the reset of the local roles
     method: clone the branch into an empty directory and run the README's steps exactly as written, in order, from "Install the tools" to the README's end, through "Make the practice and its owner", "Recover the owner's access" and "About the host commands", with what follows the setup command done in a browser; moving the ports, applying new migrations and resetting the roles are run only where the machine needs them. `pnpm dev` does not end by itself: it is judged by one request to the page and one to the health route, then stopped. Where a step cannot be run as written on the machine at hand, the check says so and stops rather than adapting the step. One adaptation is the owner's ruling (`decisions.md` of `foundation`, entry [2026-12-10][k]): on a machine with no PostgreSQL of the operating system's, a throwaway `postgres:16` container published on a free local port stands in for the three steps that install PostgreSQL, start it and set its superuser's password; the check names those three as not proven and removes the container and the clone when it ends.
     ground-truth reference: every step run exits successfully; `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` pass in the clone; the page answers and the health route reports the database reachable; the setup command prints its line and exits 0, and the owner reaches the signed-in page from the invitation in the email file.
     preconditions: pnpm 10 and a PostgreSQL 16 that has none of the project's roles or databases, which the developer can start and give a superuser password; the package registry and the Node.js download reachable; Chromium for Playwright and its system libraries; free ports for the server and the browser tests, or the settings the README names for a machine where they are taken.
     cost/secrets: one clone, one install and one run of each command. The superuser's password is the developer's own and is set by hand; no project secret is needed, and a real `.env` is the developer's to write. -->

## Suite execution

- **Fast tier — every commit.** Unit and component tests only: no database, no browser; the command excludes the `*.int.test.ts` files and the `deploy` project. `FAST_TESTS` in `.claude/hooks/pre-commit-tests.sh` is this command (`pnpm test:fast`); the script runs it before a commit the coding agent makes and refuses the commit when it fails.
- **Full tier — once per task, on the task's final code.** `pnpm test` (unit, component and integration, with PostgreSQL, and the `deploy` project, with the tools Test infrastructure setup names), then `pnpm lint` and `pnpm typecheck`.
- **Running chosen tests.** `pnpm vitest run <files>` runs chosen test files; `pnpm vitest related <source files> --run` runs the tests that import the given source files. Both forms work in the installed Vitest 5.1.2. `vitest related` also runs the integration project, which needs the databases, unless the projects are named: `pnpm vitest related <source files> --run --project unit --project web`.
- **Timing a wait in a test.** A few tests must wait on a real limit of the code under test, such as the pool giving up on a database that stops answering; the rule that time is injected (Test data conventions) is about the application's own "now" and does not reach them. Such a test, when it asserts how long the wait took, measures it with `performance.now()`, never with `Date.now()`: a machine's wall clock can be set back while the test waits, and the test then fails though the code waited as long as it should. A limit after which a test stops waiting, such as the 15 seconds a started server gets to accept connections, asserts no duration and is outside this rule; a wall clock set back only lengthens such a wait, and one set forward ends it early.
- **Browser tests — once per task that changes a screen or a critical path, never per fix round.** `pnpm e2e`. A task that changes no screen and no route on a critical path does not run them.
- **Never run the browser tests at the same time as the Vitest integration tests against the same database.** They use separate databases; where a session has only one, they run one after the other.
- **Critical paths the browser tests cover**, each added by the feature that builds it:
  1. sign-in, including the second step for a practitioner, and sign-out;
  2. a client opens the app, reaches today's training in at most two taps, taps "done", and the practitioner sees the training as an open item;
  3. a practitioner changes a schema and the client's next training shows the change;
  4. a chat message from client to team and back, and "handled" clearing the open items for a second practitioner;
  5. a practitioner who is not on the team cannot reach the client;
  6. an intake submission from the public page reaching the submissions list, and its conversion into a client;
  7. a payment request paid and shown as paid. In the suite the payment provider adapter is replaced by its fake, including a fake hosted payment page, so no key and no network are needed. Paying through the provider's real test page is the real-system exercise recipe, run with the owner's test key. The details of this path are settled when the provider is chosen;
  8. a practitioner reaches the exercise library from the navigation, creates an exercise with a YouTube link, finds it under *Mine*, marks it and finds it under *Favourites*, and opens it with its player under the web app's policy. The test names the player's host to the page watch and answers the player's address itself with an empty page, so no test reaches YouTube or Vimeo; that a real player plays is the owner's check.

## Known testing gaps

- **HTTPS on a real domain.** The proxy's certificate handling can only be seen on a host with a domain name. Compensation: the hosting guide's last step is to open the site over HTTPS, and the owner reports the result when the host is set up.
- **Containers.** Cloud sessions cannot build or start the Docker containers, and no suite test starts them. Compensation: the container check recipe (Verification recipes) runs the local stack on the owner's computer with Docker Desktop: the stack's start and its health checks, what the images hold, the published ports, the proxy's headers, limits and compression and its answer while the server is down, the production refusal of the example's placeholders, the owner's first run from the setup command's email, installability, a backup restored onto a new volume, a first database start whose init refuses, and every other command of the hosting guide that can run against the local stack. The local stack runs the server in development mode, over plain HTTP, with its port published on the computer itself only. It cannot show: the server in production mode on real settings — only its refusal of the example's placeholders — the ports 80 and 443 the production file publishes, the host's firewall, and the refusal to send email unencrypted on port 587; HTTPS on a real domain name (the entry above); the ownership and modes of files on bind mounts under Linux, since Docker Desktop shares files with its own mapping — the guide gives the `chown` and `chmod` commands, and its health check catches a server that cannot read its password; and the production configuration running with real settings, since the check only shows it refusing the placeholders. Those three are seen on the host, when the guide is followed there.
- **Speed.** The two-second criterion is not asserted automatically. Compensation: measured by hand on a real phone during the pilot's first feedback round.
- **Real payment provider.** The suite uses a fake of the provider and recorded payloads; the provider's own test mode is exercised only through the real-system recipe with the owner's test key, and real money never moves in a test. Compensation: that recipe is run once the provider is chosen, and the owner makes one supervised real payment of a small amount before payments are offered to clients.
- **Real email delivery.** Tests assert what would be sent, not that it arrives. The local stack's mail viewer offers no encryption, so what the mailer does with a mail server that offers STARTTLS — upgrade, and check its certificate — is first met with a real mail service. Compensation: the owner receives a real invitation email during setup of the host.
- **Real devices.** Browser tests run in Chromium at phone and desktop sizes, not on physical iPhones or in Safari. Compensation: the pilot's practitioners and clients use their own phones; device-specific problems are collected in the feedback rounds.
- **Accessibility.** No automated accessibility checks are planned for version one.
- **Usability.** "No odd user paths" and "logged a training without being helped" are judged in the pilot, not by tests.
