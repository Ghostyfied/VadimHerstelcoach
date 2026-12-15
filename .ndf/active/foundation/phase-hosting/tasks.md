# Tasks: foundation — phase hosting

Built in the session on the owner's computer, which runs Docker Desktop (`decisions.md`, entry [2026-12-10]), after the `skeleton`, `sign-in` and `people-and-teams` phases have merged into the integration branch (`meta.yml`, `depends_on`). Requirements H1 to H19 are in `spec.md`; how each is built is in `design.md`.

**Before Task 4 on the owner's computer.** The backup round-trip test (Tasks 4 and 5) runs `pg_dump`, `pg_restore` and `psql` of PostgreSQL 16, 16.10 or later, from `PATH`, as part of `pnpm test`. No PostgreSQL 16 is installed on the owner's computer; its database runs as the container `herstelcoach-postgres` on port 5433 (`skeleton` branch, `decisions.md`, entry [2026-12-07][d]). Task 4 also needs, once, the database superuser's address (`DATABASE_ADMIN_URL`) exported for `pnpm db:test:setup` and for the setup's own tests that create its new databases and roles, which are skipped without it. Both are the owner's: installing the PostgreSQL 16 client tools is a change to the owner's computer, and the superuser's address is a secret the owner gives. `/implement` asks the owner for both in one ask before Task 4, and Task 10 records the requirement in `CLAUDE.project.md` (Required tooling) and `.ndf/project/testing.md`. The tools of version 17 or later do not fit (spec, Research findings, Images).

## Backward-traceability tables (M+ only)

**Coverage map: spec P1 requirements → tasks**

| Requirement | Task(s) |
|---|---|
| H1 — the two images | 6 (built and checked in 10) |
| H2 — one command for the local stack | 8 (run in 10) |
| H3 — the local override and generated local secrets | 8 |
| H4 — local ports on `127.0.0.1`, not 3000, 3100, 5432, 5433 | 8 |
| H5 — the production Compose file, its services and start order | 7 |
| H6 — the init script's roles, database and rights | 5 (`database-rights.sql`), 7 (the init script); the local setup's matching revoke of `TEMPORARY`, 4 |
| H7 — `APP_ENV=production`, explicit address and port | 7 |
| H8 — secrets as files, each given only to its services | 1 (`_FILE` passwords), 7 (Compose secrets), 8 (`generate-secrets.sh`), 9 (the host's owners and modes) |
| H9 — the proxy configuration and its limits | 6 (checked in 10) |
| H10 — restart, no restart on a failing health check, stop time | 2 (stop deadline), 7 (restart policies, grace period) |
| H11 — the example environment file; placeholders refused | 1 (the refusal), 7 (`production.env.example`) |
| H12 — the backup command | 4 |
| H13 — the restore command and its refusals | 5 |
| H14 — the hosting guide | 9 |
| H15 — installable | 3 |
| H16 — the Compose configuration test | 7 (production), 8 (local) |
| H17 — the backup round-trip test | 4, 5 |
| H18 — the container check | 10 |
| H19 — the project's records | 8 (README), 10 (`testing.md`, `CLAUDE.project.md`, the README's tools); `architecture.md` Deployment is written at the phase's close from the shipped files (`design.md`, Description) |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The container check (`design.md`, Verification ground truth, steps 1–9) | 10 |
| Both images build; `caddy validate` passes in the proxy image's build | 6 |

**Design component → tasks**

| Component | Task(s) |
|---|---|
| Settings: `_FILE` passwords, `withPasswordFromFile`, `.invalid` refusal (`config.ts`, `cli/migrate.ts`) | 1 |
| Stopping the server (`startServer`, `serveApp`, `stopDeadlineMs`) | 2 |
| Installable (`web-manifest.ts`, `index.html`, icons) | 3 |
| Backup (`backup.sh`), the `deploy` test project and workspace package, the backup test's databases and check roles and the local revoke of `TEMPORARY` (`local-settings.ts`, `local-databases.ts`), the factories' way to the source database (`databases.ts`) | 4 |
| Restore (`restore.sh`, `restore-check.sql`, `database-rights.sql`, `end-sessions-and-links.sql`), and what its test needs from the server's `src` (`schema-catalogue.ts`, `session-check.ts`) | 5 |
| Images (`server.Dockerfile`, `proxy.Dockerfile`, `.dockerignore`), `Caddyfile`, `run.sh` | 6 |
| Compose production file, `production.env.example`, init script | 7 |
| Local override, `local.env`, `generate-secrets.sh`, stack scripts | 8 |
| Hosting guide (`HOSTING.md`) | 9 |
| The container check and the records | 10 |

**Contracts between tasks**, stated once:

- The setting names `DATABASE_PASSWORD_FILE`, `MIGRATION_DATABASE_PASSWORD_FILE` and `SMTP_PASSWORD_FILE` (Task 1) are the names the Compose file gives (Task 7).
- `backup.sh` and `restore.sh` read only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and, for the backup, `BACKUP_DIR` (Tasks 4 and 5). `run.sh` sets `PGPASSWORD` from the file `MIGRATION_DATABASE_PASSWORD_FILE` names, for that process only, starts each script by a path with a slash and hands it no other variable beginning with `PG` than those five (Task 6): "reads only" is true of the scripts' own text, and `run.sh` makes it true of the PostgreSQL client they start. The Compose file gives `cli` and `restore` `PGHOST`, `PGUSER` and `PGDATABASE`, and `cli` `BACKUP_DIR` (Task 7); `PGPORT` is left to the client's default, and `PGPASSWORD` comes from `run.sh` alone.
- A backup file is named `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump` (Task 4); the guide (Task 9) and the container check (Task 10) use that name.
- The scripts find their SQL files at `../db/` from their own folder, in the repository and in the server image (`/app/deploy/scripts` and `/app/deploy/db`) (Tasks 5 and 6).
- `restore-check.sql` takes the two role names as the psql variables `owner_role` and `app_role`; `database-rights.sql` reads `app_role` alone (Task 5). The init script (Task 7) and `restore.sh` (Task 5) set both, to `herstelcoach_owner` and `herstelcoach_app`.
- `run.sh <command> [arguments]` accepts `migrate`, `setup`, `owner-recovery`, `backup` and `restore <file>` (Task 6); the Compose file's `cli` command `migrate` and the restore service's entrypoint `run.sh restore` (Task 7) and the guide's commands (Task 9) use exactly those.
- `end-sessions-and-links.sql` sets `ended_at` in `public.sessions`, `public.invitations`, `public.password_resets` and `public.second_step_links`, the tables and column `cross-phase.md` (Design, Data model) names and the `sign-in` phase builds.

---

## Task 1: Passwords from files, and production refuses the example's placeholders

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=6 · runtime=12m
**Files affected:**
- `apps/api/src/config.ts`, `apps/api/src/config.test.ts` (modified)
- `apps/api/src/cli/migrate.ts`, `apps/api/src/cli/migrate.test.ts` (modified)

**Acceptance criteria:**
- `withPasswordFromFile(url, file)` returns `url` with the file's content set as its password. An empty file, a file that cannot be read, and an address that already carries a password are each refused, under the setting's name and never with its value, the way each caller already reports a refused setting: the two loaders name it among the settings they refuse together, and `runMigrationCommand` writes its one line to standard error and returns 1. How the helper hands a refusal to its caller is the task's.
- `loadConfig` accepts `DATABASE_PASSWORD_FILE`: when set, the password from the file is in the `DATABASE_URL` it returns, and the production refusal of the local development password applies to it as to one written in the address.
- `loadConfig` refuses `MIGRATION_DATABASE_PASSWORD_FILE` as it refuses `MIGRATION_DATABASE_URL`, naming the setting.
- `loadHostConfig` and `runMigrationCommand` accept `MIGRATION_DATABASE_PASSWORD_FILE` in the same way for `MIGRATION_DATABASE_URL`.
- `SMTP_PASSWORD_FILE` is accepted in place of `SMTP_PASSWORD` by both `loadConfig` and `loadHostConfig`; giving both is refused, naming the two settings. In the rule that `SMTP_USER` and a password are accepted only together (`readMail` in `config.ts`), the file counts as the password.
- With `APP_ENV=production`, an address under `.invalid` in `PUBLIC_BASE_URL`, in `SMTP_HOST` or in the domain of `MAIL_FROM` is refused by both loaders; the message names the setting and does not contain its value. With `APP_ENV=development` the same values are accepted.
- A password file is read the way the `sign-in` phase reads its `_FILE` keys: `readKeyFile` in `config.ts`, which takes the file's text without the white space around it.

**Test plan:**
- Unit, in `config.test.ts` and `migrate.test.ts`: each criterion above with files written to a temporary folder; each refusal's message checked to name the setting and not to contain the value; the existing tests of the two loaders and of `runMigrationCommand` still pass unchanged.
- No external API is mocked.

---

## Task 2: A stop closes the connections still open after 20 seconds

**Status:** COMPLETE
**Class:** C2
**Reviewers (declared):** tqg, pg
**Cost:** class=C2+security · reviewers=tqg,pg,sr · promotions=1 · waivers=0 · dispatches=7 · runtime=14m
**Files affected:**
- `apps/api/src/server.ts`, `apps/api/src/server.int.test.ts` (modified)
- `apps/api/test-support/test-server.entry.ts` (modified)

**Acceptance criteria:**
- `startServer` takes an optional `stopDeadlineMs`, 20 000 when not given, and `serveApp`, through which the server and the test server start it, hands one on. After the first stop signal the server stops accepting connections as it does now; if connections are still open when the deadline passes, it calls `server.closeAllConnections()`, and then `onClosed` runs.
- A stop with no connection open finishes without waiting for the deadline.
- The callback `serveApp` passes as `onClosed` (`drainThenClose`), which drains the background work before the pool ends (`phase-sign-in/design.md`, Clock and queue), still runs on every stop, after the connections have closed.
- The same stop signal sent a second time still ends the process at once (`decisions.md`, entry [2026-12-11][l]); the tests that hold that pass unchanged.

**Test plan:**
- Integration, in `server.int.test.ts`, with a short `stopDeadlineMs`: a client that opens a request and never finishes it does not keep the server from stopping past the deadline, and `onClosed` runs once; a stop with no open connection finishes before the deadline; the existing stop tests pass unchanged.
- `server.ts` is changed as the `sign-in` phase built it. Every stop test starts its server as a process of its own from `apps/api/test-support/test-server.entry.ts`, which calls `serveApp`; how the short deadline reaches that process is the task's.

---

## Task 3: The web app can be added to a phone's home screen

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=5 · runtime=14m
**Files affected:**
- `apps/web/web-manifest.ts`, `apps/web/web-manifest.test.ts` (new)
- `apps/web/icons/icon.svg`, `apps/web/public/icons/icon-192.png`, `apps/web/public/icons/icon-512.png`, `apps/web/public/icons/apple-touch-icon.png` (new)
- `e2e/installable.spec.ts` (new)
- `apps/web/vite.config.ts`, `apps/web/vite-config.test.ts`, `apps/web/index.html`, `e2e/built-files.spec.ts` (modified)

**Acceptance criteria:**
- `webManifest()` is a Vite plugin in `webConfig`'s plugins. It serves `/manifest.webmanifest` from the development server and emits it into the build, so `vite preview` serves it too.
- The manifest has `name` and `short_name` equal to `app.title` in `packages/shared/src/translations/nl.json`, `lang` `nl`, `start_url` `/`, `display` `standalone`, `background_color` `#ffffff`, a `theme_color` equal to the brand token in `apps/web/src/styles/tokens.css`, and two icons, `/icons/icon-192.png` (192×192) and `/icons/icon-512.png` (512×512), purpose `any`.
- `index.html` links the manifest and `/icons/apple-touch-icon.png` (180×180), and has no `apple-mobile-web-app-title`.
- The three PNGs are drawn from `apps/web/icons/icon.svg`, a white "H" on the brand colour.
- No service worker is registered, and nothing is cached for offline use.
- In the browser tests, the manifest is served with each field above, both icons are served at their sizes, the page links the manifest and the iOS icon and has no `apple-mobile-web-app-title`, and no service worker is registered.
- The browser test of the built files (`e2e/built-files.spec.ts`, "are the page, a script, a style sheet and the font files") names the icons and the manifest among the kinds of file the build holds; its other cases pass unchanged.
- The app is installable in Chromium.
  - Verification: moved — task 10 (decisions.md [2026-12-14][t]). It is step 7 of the container check (`design.md`, Verification ground truth), which is Task 10's own criterion: `Page.getInstallabilityErrors` in Chromium's full headless mode with a persistent context; the browser tests' default headless shell reports no error in every case (spec, Research findings, Installable).

**Test plan:**
- Unit (web project), `web-manifest.test.ts`: the plugin's output has each field; the name equals `app.title` in `nl.json`; the theme colour equals the brand token read from `tokens.css` by the test, not by the plugin.
- `vite-config.test.ts`: the plugin is in `webConfig`'s plugins; the existing cases pass unchanged.
- Browser, `e2e/installable.spec.ts`, with the browser tests' shared fixture (`e2e/fixtures.ts`): fetches the manifest and checks each field; fetches both icons and reads each PNG's width and height from its header; finds on the page one `link[rel=manifest]` to `/manifest.webmanifest`, one `link[rel=apple-touch-icon]` to `/icons/apple-touch-icon.png`, and no `meta[name=apple-mobile-web-app-title]`; `navigator.serviceWorker.getRegistrations()` is empty. `pnpm e2e` runs, because the task changes what every page links.
- Browser, `e2e/built-files.spec.ts`: the case that lists the kinds of built file gains `.png` and `.webmanifest`. `apps/web/public` does not exist yet; the task makes it.
- Design-review note (simplicity-challenger, LOW, listed at the design): how the test reads the brand colour from `tokens.css` is the task's to choose; the plugin itself parses no CSS. The brand token is `--colour-brand`, written there as `rgb(15, 95, 102)`.

---

## Task 4: The backup command, and the `deploy` test project

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=46m
**Files affected:**
- `deploy/scripts/backup.sh`, `deploy/backup-restore.test.ts`, `deploy/tsconfig.json`, `deploy/package.json` (new)
- `vitest.config.ts`, `tsconfig.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `README.md` (modified)
- `apps/api/test-support/local-settings.ts`, `apps/api/test-support/local-databases.ts` and their tests (modified)
- `apps/api/test-support/databases.ts`, `apps/api/test-support/databases.test.ts` (modified)

**Acceptance criteria:**
- `backup.sh` runs with `set -eu` and `umask 077`, and reads only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and `BACKUP_DIR`.
- It stops before writing anything, naming the version it found, when `pg_dump --version` is not 16.10 or later within major version 16.
- It writes `pg_dump --format=custom` to `$BACKUP_DIR/.herstelcoach-<UTC stamp>.<process number>.partial` and gives it the name `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump` by a hard link, never over a backup of that name; a failed run leaves no partial file and no new `.dump` file, and a partial file a killed run left is removed by a later run once it is a day old (as built; `decisions.md`, entry [2026-12-15], which this wording follows).
- After a run, only the newest 14 backups remain among the names in the stamp format, the one just made always among them; a file of another name is neither counted nor removed; each backup has mode `0600`. It prints the file's name and size.
- A new Vitest project, `deploy` (Node environment, `deploy/**/*.test.ts`), is part of `pnpm test` and not of `pnpm test:fast`; `deploy/tsconfig.json` is in the root project references, so `pnpm typecheck` covers the project's tests.
- `deploy/` is a private workspace package, `@herstelcoach/deploy`, as `e2e/` is: `deploy/package.json` names `@herstelcoach/api` (the workspace's) and `@types/node` at the version `e2e/package.json` pins as development dependencies, and what else its tests import; `pnpm-workspace.yaml` lists `deploy`. Its tests reach the server's test support as the browser tests do, through `@herstelcoach/api/test-support/…`.
- `pnpm db:test:setup` also makes `herstelcoach_backup_source` and `herstelcoach_backup_target`, owned by the owner role and left empty — the setup migrates neither — and the three check roles `design.md` (Tests that run without Docker) names — `herstelcoach_check_nologin`, `herstelcoach_check_member` (a member of `herstelcoach_check_nologin`) and `herstelcoach_check_setting` (with a role-level setting) — none of which can log in; run again, it leaves them as they are. The new names are constants of `local-settings.ts`, the one test-support file its own test lets hold them. The README's setup step says to run it again once after this change.
- Both setup commands, `pnpm db:test:setup` and `pnpm db:dev:setup`, revoke `TEMPORARY` from `PUBLIC` on every database they make or find — the worker databases, the browser tests' database, the development database and the two backup databases — so the application role can make no temporary table in any of them, and a mistake fails in the tests before it reaches a host (`decisions.md`, entry [2026-12-14][v], item (2)). Run again, they leave that as it is. The revoke is issued as the owner role, which owns each database — Key rule 1 keeps the superuser to making databases and roles — and the owner role keeps the right itself: `checkSchema` makes its probe table as the owner role. The README says to run both commands again once after this change.
- The factories fill the backup test's source database: `apps/api/test-support/databases.ts` gains one function that points the owner connection the factories write through at `herstelcoach_backup_source`. It takes no database name — the name is the constant in `local-settings.ts`, so it can reach no worker database. It refuses a process that is not a Vitest worker and one that is a browser-test worker, the reverse of what `useBrowserTestDatabase` refuses. It throws when an owner connection to another database already exists in the process, where `useBrowserTestDatabase` keeps the one there is: a connection kept silently would let the factories fill a worker database. The backup test closes its connections when it ends (`closeWorkerConnections`), as the browser tests' fixture does. The factories' own signatures do not change. `sign_in_attempts`, which has no factory, gets its rows from the test.
- The backup test needs no superuser and runs on every `pnpm test`. When one of the two databases or three roles is missing, it stops with a message that says to run `pnpm db:test:setup`, as a worker without its database does.
- The test empties a database before each use, as the owner role: it refuses unless `current_database()` is `herstelcoach_backup_source` or `herstelcoach_backup_target`, drops the `public` schema and every other schema the owner role owns, and creates `public` again with owner `pg_database_owner`, `USAGE` for `PUBLIC` and its standard comment. It never touches the worker databases.
- The test sets every `PG*` variable of each script it runs itself; none is taken from the developer's shell.

**Test plan:**
- Integration (`deploy` project), `backup-restore.test.ts`: a source database migrated and filled with the factories for two organisations, including open sessions and links; `backup.sh` run as the owner role through the standard variables produces one `.dump` file of mode `0600` that `pg_restore --list` reads; with older backup files placed in the folder beforehand under distinct stamps, so that no two files share a second, a run that makes the fifteenth leaves the newest 14; a run with `PGPORT` pointing nowhere fails and leaves no partial file and no new file; a run with a fake `pg_dump` first on `PATH` that reports version 17 stops and names it.
- Integration, in the setup's own tests: the setup makes the two databases and three roles with the stated owner, attributes, membership and setting, and a second run leaves them unchanged; the setup's existing cases pass. The case "succeeds a second and a third time (needs DATABASE_ADMIN_URL)" holds the setup's closing line "Databases ready: …" to the databases it names today: whether that line names the two new ones is the task's, and the case says what the task chose.
- Integration, on the worker's own database and on every `pnpm test`: the application role is refused a temporary table, and the owner role is not.
- Integration, in the setup's own tests, which run where `DATABASE_ADMIN_URL` is exported: after the `test` target, after the `dev` target, and again after a second run of each, `has_database_privilege` gives the application role no `TEMPORARY` on any database that target makes — the worker databases, the browser tests' database and the two backup databases for `test`, the development database for `dev` — and gives it to the owner role on each.
- Unit, in `databases.test.ts`, beside the cases of `useBrowserTestDatabase`: the new function refuses a process that is not a Vitest worker and one that is a browser-test worker; it throws when an owner connection to another database exists; after it, `workerOwnerPool()` is a connection to `herstelcoach_backup_source` as the owner role.
- The task's verification runs `pnpm test:fast` and `pnpm test` and reads in their output that the first runs no file under `deploy/` and the second runs them.
- Integration (`deploy` project): a database migrated, then emptied twice in a row, holds no schema but `public` and the system schemas, and its `public` schema's owner and rights (`pg_namespace`) and comment (`obj_description`) equal those of `template1`; emptying is refused, and nothing is dropped, on a database with another name (a worker database).
- Precondition: the PostgreSQL 16 client tools, 16.10 or later, on `PATH`, and `pnpm db:test:setup` and `pnpm db:dev:setup` each run again, once, with `DATABASE_ADMIN_URL` exported; the setup's own tests for the new databases and roles are run with it exported too, once, and their result recorded (the note at the top of this file).
- No external API is mocked.

---

## Task 5: The restore command, its refusals and the round trip

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=45m
**Files affected:**
- `deploy/scripts/restore.sh`, `deploy/db/restore-check.sql`, `deploy/db/database-rights.sql`, `deploy/db/end-sessions-and-links.sql` (new)
- `deploy/backup-restore.test.ts` (modified)
- `apps/api/test-support/schema-catalogue.ts` (modified)
- `apps/api/test-support/session-check.ts`, `apps/api/test-support/session-check.int.test.ts` (new)

**Acceptance criteria:**
- What the test needs from the server's `src` reaches it through `apps/api/test-support`, as everything the browser tests use does; the exports of `apps/api/package.json`, which give `src/cli/migrate.ts` and the test support and nothing else of `src`, are not widened. Two things are needed, and each has its place (`decisions.md`, entry [2026-12-14][v], item (4)):
  - the expected schema for `checkSchema`: `apps/api/test-support/schema-catalogue.ts`, which holds `checkSchema`, also gives out `expectedSchema` of `apps/api/src/db/schema-checks.expected.ts`;
  - the server's session check on a database of the test's choosing: `apps/api/test-support/session-check.ts` holds one function that takes a database's name, a session token and a clock (as built: the fixture sessions expire on a fixed date, so the test gives the time; it refuses the development database with every other name that is not a local test database — `decisions.md`, entry [2026-12-15][a]) and answers whether the server's session check (`sessionResolution`) lets that token in, over a connection as the application role made for that database by its name from `local-settings.ts` — never through `workerAppPool`, which is bound to the worker's database. `databases.ts` is not changed by this task.
- `restore.sh <file>` runs with `set -eu`, reads only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and the file's path, and stops, naming the version found, when `psql` or `pg_restore` is not 16.10 or later within 16.
- It writes the dump's SQL with `pg_restore --file` to a temporary file it removes on exit; a damaged or truncated backup fails there, before the database is touched.
- `restore-check.sql` compares each of the six attributes `roleOptions` names, with the value it gives; a text check holds it to `roleOptions`, as the init script is held.
- It runs `psql -X -v ON_ERROR_STOP=1 --single-transaction`, with `owner_role` and `app_role` set to the two role names, on `restore-check.sql`, the dump's SQL, `database-rights.sql` and `end-sessions-and-links.sql`, in that order.
- `restore-check.sql` refuses, before any change and with a message naming the reason, in this order, the first that fails giving the message: a connection that is not the owner role's own — the session's role and the current role must both be `owner_role`, and that role no superuser (added in review, `decisions.md`, entry [2026-12-15][a], item (4)); a `public` schema holding any relation; a missing role; a role that is a member of any role, or that any role is a member of; a role with role-level settings, or any setting stored for this database; a role whose attributes differ from the init script's (can log in; not a superuser; cannot create roles or databases, replicate or bypass row-level security).
- `database-rights.sql` revokes `CONNECT` and `TEMPORARY` on the current database from `PUBLIC` and grants `CONNECT` to `app_role`, the one psql variable it reads, and then raises unless `PUBLIC` holds neither right there and `app_role` can connect: a role that may not change the rights only gets a warning from the revoke. The application role can then make no temporary table there; the owner role, which owns the database, still can (`decisions.md`, entry [2026-12-14][v], item (2)).
- `end-sessions-and-links.sql` first sets `search_path` to `pg_catalog, pg_temp` and `row_security` to `off`, then sets `ended_at = now()` where it is null in `public.sessions`, `public.invitations`, `public.password_resets` and `public.second_step_links`, and then raises when a row of those four still has no `ended_at`, or when `organisations` or a table of `public` with an `organisation_id` column has row-level security off or no policy. These checks after the load catch a damaged or altered backup; they are no proof against one written to pass them (`decisions.md`, entry [2026-12-15][a], item (5)).
- A backup restored into an empty database reproduces every row of every table, except `ended_at` in those four tables; the schema checks' catalogue rules (`checkSchema` in the test support) pass on the restored database; every session and link open before the backup is ended, and a session token from before the backup is refused on the restored database by the server's own session check — `sessionResolution` in `apps/api/src/http/session.ts`, or the app that carries it; the lookup beneath it returns an ended session as it returns any other, so the lookup alone shows nothing.
- A refused or failed restore of a backup that `backup.sh` made changes nothing.

**Test plan:**
- Integration (`deploy` project), extending `backup-restore.test.ts`:
  - The round trip: `backup.sh` on the filled source, `restore.sh` into the emptied target, both as the owner role; a row-by-row comparison of every table, except the four `ended_at` columns; the schema checks' catalogue rules run on the restored database; every session and link ended; a session token from the source refused on the restored database.
  - Refusals: `restore.sh` into the restored database again (it holds tables) is refused and a row count and the catalogue are unchanged. Then the target is emptied again, and `restore-check.sql` is run alone on it with `app_role`, and then `owner_role`, naming each of the three check roles in turn, and a name that does not exist: each refused, with the message naming its own reason (membership, the setting, the attributes, the missing role). The two fixed role names stay untouched for the other test workers.
  - A truncated backup file: refused before the database is touched.
  - A failure inside the load: the target is emptied, and the owner role creates in it, beforehand, a schema outside `public` that the dump also creates — the migration runner's own schema, `drizzle`, once the task has read the dump's `CREATE SCHEMA` for it. `restore-check.sql` looks only at `public`, so the check passes and the load fails on that statement. The message is the load's own "already exists", not one of `restore-check.sql`'s reasons. Afterwards the target has no relation in `public`, no schema but the one made beforehand, and its database-level rights are unchanged.
  - A failure after the load, which only one transaction survives: the target is emptied, and a wrapper named `psql`, first on `PATH`, passes everything on to the real one and adds a failing statement after `end-sessions-and-links.sql`. The restore exits with a failure, and afterwards the target has no relation in `public` — no `sessions` table among them (security-reviewer, raised on its re-check of the plan and named to the owner at the plan review).
  - The version check: a fake `psql`, and then a fake `pg_restore`, first on `PATH`, reporting 17 and then 16.9: each stops the restore before the database is touched, naming the version found.
  - Integration, in `session-check.int.test.ts`, on the worker's own database: the function lets in the token of a session that is live and refuses the token of one that is ended, and refuses every name that is not a local test database, the development database among them.
  - The text check of `restore-check.sql` against `roleOptions`, which `local-databases.ts` does not export: the check reads that file as text, so the file is not changed for it.
  - `database-rights.sql`: after the restore, `PUBLIC` has neither `CONNECT` nor `TEMPORARY` on the database and the application role has `CONNECT`.
  - Added in review, as built (`decisions.md`, entry [2026-12-15][a]): `restore-check.sql` run as the application role is refused first of all, on an empty target and on one that holds relations; with a setting stored for the target database, the order of the checks over two roles; a backup of a source in which a trigger keeps a row open (each of the four tables), or in which a table lost its row-level security or its policy (`organisations` among them), is refused after the load and leaves no relation in `public`; `end-sessions-and-links.sql`, run alone after `row_security` was turned on in the session, fails on a `sessions` table whose rows a forced policy hides, and ends nothing; `database-rights.sql` run as the application role fails and leaves the rights as they were. Held by text alone, because no test is a superuser: the session-role and superuser clauses of the first check, five of the six attributes, and the two settings `end-sessions-and-links.sql` starts with.
- Design-review note (stack-canon-reviewer, listed at the design): that `pg_restore --file` itself writes `\restrict` into the SQL it emits was not verified; the task reads it in the emitted file before relying on it.
- No external API is mocked.

---

## Task 6: The two images, the proxy configuration and the command entry point

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=13 · runtime=40m
**Files affected:**
- `deploy/server.Dockerfile`, `deploy/proxy.Dockerfile`, `deploy/proxy/Caddyfile`, `deploy/scripts/run.sh`, `.dockerignore`, `deploy/compose.test.ts` (new)

**Acceptance criteria:**
- `deploy/server.Dockerfile` builds from the repository root in two stages, from `node:<the version in .nvmrc>-slim`. The build stage installs pnpm at the version `packageManager` names and runs `pnpm install --frozen-lockfile --prod --filter @herstelcoach/api...`. The final stage installs `postgresql-client-16` from the PostgreSQL project's apt repository for bookworm with its signing key — fetched over HTTPS only, with the tool that fetched it removed again — copies only the files `design.md` (Images) lists — `THIRD-PARTY-NOTICES.md` among them, the notice that goes with every copy of the common-password list under `apps/api/src` — runs as `node` from `/app`, and starts `node apps/api/src/server.ts`.
- The root `.dockerignore` keeps out `.git`, `node_modules`, `**/node_modules`, `**/dist`, `**/*.tsbuildinfo`, `.env`, `**/.env`, `**/.env.*`, `deploy/secrets*`, `deploy/backups*`, `**/*.pem`, `**/*.key`, `**/*.dump`, `**/*.test.ts`, `**/*.test.tsx`, `apps/api/test-support`, `e2e`, `.ndf`, `.claude` and `docs`, and takes nothing back in with a `!` line.
- `deploy/proxy.Dockerfile` builds the web app with Vite's build run directly with the image's own Node.js, not through `pnpm run` — its Node stage is given `tsconfig.base.json` with the web app's source, after the install, because Vite reads `apps/web/tsconfig.json`, which extends it; its `caddy:2` stage copies `apps/web/dist` to `/srv` and the `Caddyfile` to `/etc/caddy/Caddyfile`, and runs `caddy validate` with `SITE_ADDRESS=example.com` set for that step only.
- The `Caddyfile` is the one `design.md` (Proxy) gives: `max_header_size 16KiB`; `read_header 10s`, `read_body 30s`, `idle 2m`; the site `{$SITE_ADDRESS}` with a deferred `header` block setting the four headers and removing `Server`; `handle /api/*` with `>Cache-Control no-store` and `reverse_proxy server:3000`; the fallback `encode zstd gzip`, `try_files {path} /index.html` with `file_server` from `/srv`; no `trusted_proxies`. It has no `log` directive and no `log_credentials` option, so the proxy is never told to record requests, their cookies or their bodies; a text check in `compose.test.ts` holds both absences.
- `run.sh <command> [arguments]` runs `migrate` as `node apps/api/src/cli/migrate.ts`; `setup` and `owner-recovery` with `node` on the entry file the root `cli` script names; `backup` and `restore <file>` with the two scripts, with `PGPASSWORD` set from the file `MIGRATION_DATABASE_PASSWORD_FILE` names, for that process only. Any other command, no command, and `backup` given an argument print the list and exit 2 — `backup` given an argument before the password file is looked at. A `backup` or `restore` whose password file is not named, cannot be read or is empty exits 1 and starts nothing. `restore` with no file is handed on as it is: `restore.sh` prints its own usage line and exits 2.
- `run.sh` starts `backup.sh` and `restore.sh` by a path that holds a slash, built from its own folder: `restore.sh` finds `../db` from the path it was started by, and `backup.sh` is started the same way. It gives them no variable whose name begins with `PG` but `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` and `PGPASSWORD`: the PostgreSQL client reads others — `PGOPTIONS` and `PGSERVICE` among them — that the scripts do not name, and the restore's first check rests on the connection being what those five say (`decisions.md`, entries [2026-12-15] and [2026-12-15][a]). `BACKUP_DIR` passes through to the backup. The password is in no process's arguments: it reaches the script through the environment alone.
- A test fails when the server Dockerfile's Node.js version differs from `.nvmrc`.
- Both images build.
  - Verification: real-system exercise — `docker build -f deploy/server.Dockerfile .` and `docker build -f deploy/proxy.Dockerfile .` on the owner's computer; the proxy build includes `caddy validate`. The listing inside each image is step 2 of the container check (Task 10).

**Test plan:**
- Unit (`deploy` project), `compose.test.ts`: the text check of the Dockerfile's Node.js version against `.nvmrc`; a text check that the server Dockerfile copies `THIRD-PARTY-NOTICES.md`; a text check that the `Caddyfile` holds no `log` directive and no `log_credentials`. `run.sh` is tested for its dispatch: an unknown command exits 2 with the list, and `backup` passes the password from the file in `PGPASSWORD` to a stub script without it appearing in the stub's arguments. For `backup` and for `restore <file>`, with stub scripts: the stub was started by a path that holds a slash; it sees the five `PG` variables and, for the backup, `BACKUP_DIR`; a `PGOPTIONS`, a `PGSERVICE` and a `PGSSLMODE` set for `run.sh` do not reach it, nor does a variable of a made-up name beginning with `PG`; `restore` hands on its file argument and nothing else.
- Unit (`deploy` project), `compose.test.ts`: a text check that the `Caddyfile` carries the limits and headers the criterion names — `max_header_size 16KiB`, the three timeouts, the four headers and `-Server` — since what they do is seen only in the container check's step 4, and the two time limits nowhere (the parked finding of 2026-12-10 on H9).
- The workspace lists `e2e` and `deploy`; `.dockerignore` keeps `e2e` out and the images need neither. That each build stage's install accepts the frozen lockfile with the manifests it is given is shown by the two builds, not assumed (`decisions.md`, entry [2026-12-14][p]).
- `run.sh`, `backup.sh` and `restore.sh` have the file mode `100755` in git, so the image can run them.
- Design-review note (security-reviewer, LOW, listed at the design): `*.dump` in `.dockerignore` — adopted at this task's review, with `.env.*`, `*.pem` and `*.key` (`decisions.md`, entry [2026-12-15][c]).
- Text checks added at this task's review (`decisions.md`, entry [2026-12-15][c]): each install line with its flags and filter; the proxy's final stage (`FROM caddy:2`, the two copies, the `caddy validate` step); the server's final stage (`USER node`, `WORKDIR /app`, the command, the client tools' package and repository line, the key fetched over HTTPS only and `curl` removed again); the two `handle` blocks of the `Caddyfile`, line for line, and that the deferred `header` block is a direct child of the site; pnpm's version in both Dockerfiles against `packageManager`; every pattern of `.dockerignore` and no `!` line. `run.sh`: the password file missing, not named and empty; a password holding a space, a quote and a `$`; a `PG` variable whose value holds a newline; `restore` with a file name holding a space and with no file; `backup` with an argument; `PGPORT` unset.
- No external API is mocked.

---

## Task 7: The production Compose file, its example environment and the database init script

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=48m
**Files affected:**
- `deploy/compose.yaml`, `deploy/production.env.example`, `deploy/db/init/10-roles-and-database.sh` (new)
- `deploy/compose.test.ts` (modified)

**Acceptance criteria:**
- `deploy/compose.yaml` has the project name `herstelcoach`; `cli`, `server` and `restore` share one image name, `herstelcoach-server`, and one build definition, and the proxy's image is `herstelcoach-proxy` (`decisions.md`, entry [2026-12-15][f]).
- `db` runs `postgres -c log_error_verbosity=terse`, and its health check has a `start_period` of 60 seconds. `cli`, `server` and `restore` have `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]`; `db` has neither.
- `deploy/compose.yaml` runs `db`, `cli`, `server`, `proxy` and `restore` as `design.md` (Compose) gives them, with every interpolated value written `${NAME:?}`, a Compose secret for each of the six files under `${SECRETS_DIR:?}`, and every service logging through `json-file` with `max-size: 10m` and `max-file: 3`.
- `cli` and `restore` set no `working_dir` and no `user`, and no service sets the service-level `read_only` (the read-only mounts — the secrets, the init folder, the restore's backup folder — stay): the entrypoint and the paths `run.sh` starts `node` on resolve from the image's `/app`, both run as the image's `node`, and the restore writes the dump's SQL to its own `/tmp` (no `tmpfs`; `design.md`, Compose). `cli` is given `PGHOST`, `PGUSER`, `PGDATABASE` and `BACKUP_DIR`, `restore` the first three, neither `PGPORT` nor `PGPASSWORD`; `cli` mounts the backup folder read-write and `restore` read-only; the restore's command is empty in the file — the backup's path is given when it is run.
- The proxy has `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]` and `security_opt: [no-new-privileges:true]` (`decisions.md`, entry [2026-12-15][d]).
- "The mail settings" the server and `cli` are given are the ones `readMail` in `config.ts` requires for sending through a mail server — `MAIL_TRANSPORT` (`smtp`; production refuses the file transport), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` and `MAIL_FROM` — with `SMTP_USER` and `SMTP_PASSWORD_FILE`. `MAIL_TRANSPORT=smtp` is fixed in the file; the others are taken from the environment file, `SMTP_SECURE` among them (`${SMTP_SECURE:?}`), so the local stack sets it in `local.env` and not in its override.
- `production.env.example` names every variable the production file requires — among them the ones the guide, written first, tells the owner to fill in: `SITE_ADDRESS`, `PUBLIC_BASE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `MAIL_FROM` and `SECOND_STEP_KEY_ID` (`decisions.md`, entry [2026-12-14][w]) — with placeholders under `.invalid` for addresses, `SECRETS_DIR=/etc/herstelcoach/secrets`, `BACKUP_DIR_HOST=/var/backups/herstelcoach` and `DB_VOLUME=herstelcoach-db`, and holds no secret.
- `10-roles-and-database.sh` refuses, before psql starts, a role's password file that is missing, unreadable or holds only white space, and its first SQL statement is `set log_min_error_statement = panic`.
- `10-roles-and-database.sh` reads each role's password with psql's `\set … \`cat /run/secrets/…\``, so no password appears in a process's arguments; creates `herstelcoach_owner` and `herstelcoach_app` with `login nosuperuser nocreaterole nocreatedb noreplication nobypassrls`; creates `herstelcoach` owned by the owner role; and includes `/herstelcoach/database-rights.sql` with `owner_role` and `app_role` set.
- The Compose configuration test, on the production file with `production.env.example`, fails when:
  - Compose does not accept the configuration, or the restore service is missing or has no profile;
  - the server is given `owner_db_password` or `postgres_password`, or `MIGRATION_DATABASE_URL`;
  - a service has build arguments;
  - an environment name ends in `PASSWORD` or `_KEY`, other than the `_FILE` names and `SECOND_STEP_KEY_ID`, or an environment value is an address carrying a password;
  - a service is given `NAPI_RS_NATIVE_LIBRARY_PATH`, which would name the file the password hashing loads its native part from;
  - a service does not log through `json-file` with `max-size: 10m` and `max-file: 3`;
  - the server or `cli` lacks `APP_ENV=production`, or the server lacks `HOST=0.0.0.0` and `PORT=3000`;
  - a service other than the proxy publishes a port;
  - `cli` or `restore` has a restart policy other than `no`, or `db`, `server` or `proxy` one other than `unless-stopped`;
  - the server does not wait for `cli` to complete successfully, `cli` for `db` to be healthy, or `restore` for `db` alone;
  - the server's `stop_grace_period` is not 30 seconds;
  - `cli` or `restore` has a `working_dir` or a `user`, or any service sets the service-level `read_only`;
  - `cli` lacks `PGHOST`, `PGUSER`, `PGDATABASE` or `BACKUP_DIR`, `restore` lacks one of the first three, or either is given `PGPORT` or `PGPASSWORD`;
  - the backup folder is not mounted at `/backups`, read-write for `cli` and read-only for `restore`;
  - the project's name is not `herstelcoach`; `cli`, `server` or `restore` has another image name than `herstelcoach-server` or another build than the server Dockerfile's;
  - `db`'s command is not `postgres -c log_error_verbosity=terse`, or a health check's command or timing is not the one `design.md` (Compose) gives for `db`, `server` and `proxy`;
  - `cli`, `server` or `restore` lacks `cap_drop: [ALL]` or `no-new-privileges:true`, or has a capability added;
  - the proxy's `cap_drop` is not exactly `[ALL]`, its `cap_add` is not exactly `[NET_BIND_SERVICE]`, or it lacks `no-new-privileges:true`.
- The test fails, and does not skip, when the Docker client is missing, with a message naming it.
- A text check fails when the init script's role options differ from `roleOptions` in `apps/api/test-support/local-databases.ts`, which that file does not export: the check reads the file as text, as Task 5's check of `restore-check.sql` does.
- A text check fails when `compose.yaml` interpolates a value in any form but `${NAME:?}`.

**Test plan:**
- Unit (`deploy` project), extending `compose.test.ts`: runs `docker compose config --format json --profile '*'` on the production configuration and asserts each criterion; each assertion is shown to fail once by running it on a configuration changed in the test to break that rule (a copy in a temporary folder).
- The init script runs for real only in the container check (Task 10, step 1, and step 8 on a new volume). Its refusal of a password file is the one part run here: a copy of the script with `/run/secrets` replaced by a temporary folder and a stand-in `psql` first on `PATH` exits 1, naming the file, and starts no `psql` when a file is missing, is a folder, is empty or holds only white space, and starts `psql` when both hold a password (`decisions.md`, entry [2026-12-15][g]).
- `10-roles-and-database.sh` has the file mode `100755` in git; a heredoc in it is quoted, and a `$` meant for the container in `compose.yaml` is written `$$` (stack-canon-reviewer, listed at the design).
- The proxy's health check uses `wget` (stack-canon-reviewer's note, listed at the design): the built proxy image holds it, and the admin endpoint answered it there with every capability dropped but `NET_BIND_SERVICE` (probed 2026-12-15).
- No external API is mocked: the test runs the installed Docker client, which needs no daemon for `config` (spec, Research findings, Compose).

---

## Task 8: The local stack, its secrets and the README

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=45m
**Files affected:**
- `deploy/compose.local.yaml`, `deploy/local.env`, `deploy/scripts/generate-secrets.sh`, `deploy/scripts/stack-init.sh` (new)
- `deploy/compose.test.ts`, `package.json`, `.gitignore`, `README.md` (modified)

**Acceptance criteria:**
- `deploy/compose.local.yaml` changes only what `design.md` (Compose) lists: `APP_ENV=development` for `server` and `cli`; the proxy's ports replaced with `!override` by `127.0.0.1:${PROXY_PORT}:${PROXY_PORT}`; the mail viewer `axllent/mailpit` at a fixed version tag, its web port at `127.0.0.1:${MAIL_VIEWER_PORT}:8025`, with a health check, the log limits every other service has (`json-file`, `max-size: 10m`, `max-file: 3`), `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]`, and `server` and `cli` depending on it (`decisions.md`, entry [2026-12-15][i]).
- `deploy/local.env` holds the values `design.md` (Compose, Environment files) lists — `SMTP_SECURE=false` among them, which `compose.yaml` requires of the environment file — and no secret.
- `generate-secrets.sh [--local] <folder>` refuses a folder that already holds any of the six files; refuses a path that exists and is not a folder, and a folder that holds anything else; takes a folder that exists and is empty — the guide makes it first, owned by root with mode `0700` — and sets its mode to `0700` before it writes the first file, so that the files, which every user may read, never lie in a folder others can enter; otherwise creates the folder with mode `0700`; writes each file with no trailing newline and mode `0444` — the passwords as 64 hexadecimal characters, the two keys as 32 random bytes in base64, from `openssl rand`; asks for the mail password without echoing it, or with `--local` uses a random value. It makes every value before it makes or changes the folder, so a missing or failing `openssl`, or a refused mail password, leaves nothing behind and no partial set. It refuses a mail password that is empty or begins or ends with a space or a tab — the server reads the file with the white space around it removed, and would send another password than the one given; other white space, a carriage return for one, is not looked for — and it refuses a symbolic link in place of the folder and an existing folder that the caller does not own. Each file is made with mode `0444` from the start, not made and then changed (`decisions.md`, entry [2026-12-15][i]).
- `pnpm stack:init` runs `deploy/scripts/stack-init.sh`, which runs `generate-secrets.sh --local deploy/secrets.local` — when the six files are all there it says so and leaves them; when only some are, the secrets script refuses and nothing else is made — makes `deploy/backups.local/` with mode `0700` when it is absent — made by the developer, not left to the Docker daemon, which would make it as root, where the `cli` service's user (uid 1000) cannot write — refusing a `backups.local` that is there and is not a folder, and copies `deploy/local.env` to `deploy/.env` when that file is absent; `pnpm stack:up` runs `docker compose up -d --build --wait` in `deploy/`.
- `.gitignore` lists `deploy/secrets*/` and `deploy/backups*/`, so a folder of another name beginning so is ignored as well.
- The Compose configuration test, on the two files with `local.env`, fails when a published port is not bound to `127.0.0.1` or is 3000, 3100, 5432 or 5433, or when the server or `cli` has `APP_ENV=production`; and Compose accepts the configuration.
- The README says that on Linux a developer whose user id is not 1000 gives `deploy/backups.local/` to that id (`sudo chown 1000 deploy/backups.local`), as the guide does for the host's backup folder, since the stack's backup runs as the image's user.
- The README gives the two stack commands and what they need — Docker with Docker Compose 2.24.4 or later, pnpm and `openssl`, and neither the project's install nor a database — the local addresses (the app on `http://localhost:8480`, the mail viewer on `http://localhost:8425`), and the local reset as one command line run in `deploy/`, `docker compose down -v && rm -rf -- secrets.local`, so that the secrets are never removed while the database's volume stays. It says each thing once, and that every copy of the repository on a computer, a git worktree included, shares one stack. Beside its sections on the host commands, which speak of `pnpm cli` on a developer's machine, it says how the same commands are run in the stack — `docker compose run --rm -T cli <command> …` in `deploy/` — and that the stack's emails are in the mail viewer, not in the email file. Where it describes `SMTP_SECURE`, it warns that outside production, with `SMTP_SECURE=false`, the mailer sends over a plain connection to a mail server that offers no encryption, password and links readable, and that this is meant for a mail viewer on the developer's own machine.

**Test plan:**
- Unit (`deploy` project), extending `compose.test.ts`: the local configuration's assertions, each shown to fail once on a configuration changed to break it. The override layers on a project named `herstelcoach`; Compose prints the relative `SECRETS_DIR` and `BACKUP_DIR_HOST` of `local.env` as absolute paths, so the test compares against the resolved path (`decisions.md`, entries [2026-12-15][f] and [2026-12-15][g]); the mail viewer has the log limits, `cap_drop` and `no-new-privileges` (entry [2026-12-15][i]).
- Unit (`deploy` project): `generate-secrets.sh --local` into a temporary folder writes six files of mode `0444` in a folder of mode `0700`, each of the stated length and alphabet, with no trailing newline; a second run into the same folder is refused and changes no file. Into a folder that exists, is empty and has mode `0755`, it writes the six files and leaves the folder with mode `0700`; into one that exists with mode `0700`, the same. With a stand-in `openssl` that fails on its third call or on its last, or none on `PATH`, the script fails and leaves no file and no folder it would have made. A mail password with white space before or after it is refused, and one with a leading dash, a `%`, a backslash, quotes and spaces inside is written exactly. A symbolic link to a folder, and a dangling one, are refused with nothing written through them. A refusal is told by its message as well as its status. A path that is a file is refused. A folder holding another file is refused, with no file written and its mode unchanged. That the folder's mode is `0700` before the first file is written is shown with stand-ins first on `PATH` that record and then do the real thing: `chmod` on an existing folder is called while the folder is still empty, and `mkdir` for a new one is called with `-m 0700`. The prompt that does not echo is run under a terminal the test makes with `script`, where the machine has it; the test says so where it cannot.
- Unit (`deploy` project), with `pnpm stack:init`'s steps run in a temporary copy of the layout (or the script that carries them, if the task puts them in one): `backups.local/` is made with mode `0700` when absent, and left as it is — its mode and a file in it — when present. Without `--local`, a mail password given on standard input is written to `smtp_password` exactly, with no trailing newline, and appears nowhere in the script's output.
- Shown on 2026-12-15 on the owner's computer (Linux under WSL2): `pnpm stack:init`, run in a fresh clone with nothing installed, ran the script through pnpm's shell and made the secrets, the backup folder and `deploy/.env`; `pnpm stack:up` there then brought the stack up (`decisions.md`, entry [2026-12-15][i]). Task 10's step 1 repeats it.
- `generate-secrets.sh` has the file mode `100755` in git.
- Not measured: against a mail server that offers STARTTLS the mailer may upgrade the connection even where TLS is not required, and then fail on a mail viewer's own certificate (`open-questions.md`, "What the hosting phase must settle for the server process", the `[foundation/sign-in][task-5]` bullet). The container check's step 6 shows it: an email that does not arrive there is a failed step, fixed under Task 10.
- No external API is mocked.

---

## Task 9: The hosting guide

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** sr
**Cost:** class=C1+security · reviewers=sr · promotions=0 · waivers=0 · dispatches=3 · runtime=13m
**Files affected:**
- `deploy/HOSTING.md` (new)

**Acceptance criteria:**
- The guide is in English and has one section for each topic H14 lists, in this order: the host to rent and what to install; generating the secrets and filling in the environment file; the domain name; starting the app and checking health; the setup command and the owner's invitation; the email service inside the EU; the daily backup, its encryption and its copies inside the EU; the copy of `second_step_key` off the host; restoring a backup; `owner-recovery`, with the lost-mailbox paragraph `design.md` (Hosting guide) gives; installing a new version; and "The container check", naming each of its steps in order.
- Every command is written out in a block of its own, and every Compose command is run in `deploy/`.
- The host baseline of `design.md` (Host baseline in the guide) is in the first section: SSH by key only, `unattended-upgrades`, disk encryption, the `docker` group, published ports and the firewall, never copying `local.env` to a host.
- The secrets folder is owned by root with mode `0700` and its files mode `0444`; the backup folder is owned by uid 1000 with mode `0700`; both with the exact `chown` and `chmod` commands (#fm-linux-file-rights).
- Encryption uses `gpg --symmetric --batch --passphrase-file /root/herstelcoach-backup-passphrase`, a file owned by root with mode `0600`; the passphrase and the copy of `second_step_key` are kept in a password manager, never beside the encrypted copies; off-host copies are deleted after 30 days.
- The restore section says to restore only a backup the owner made and kept, that a restore brings back data removed after the backup, and gives the steps of `design.md` (Restore) with a new `DB_VOLUME`.
- The backup section writes the daily job's output to a log file and gives the command that shows the newest backup's date, to be looked at weekly; it says not to remove the `caddy-data` volume.
- The sections on the setup command and on `owner-recovery` say what the commands' exit statuses mean — status 1 after `setup` can mean "made, email not sent", after which `owner-recovery` sends a new invitation — and that a recovery of an active owner resets their second step, ends their sessions, clears their failed attempts and refuses a corrected address (`open-questions.md`, "What the hosting phase must settle for the server process", the `[foundation/sign-in][task-18]` bullet).
- The section on installing a new version says what a stop does: the server is given 30 seconds; 20 seconds in, it closes every connection still open, and a request it is still answering then fails for the person who sent it, who tries again, and can leave one error line in the server's log; and an email still queued when it is killed — a password reset or a second-step setup link — is not sent, so the person asks again, for a reset after 5 minutes. It gives the way out of a stop that hangs, at the price of the emails still queued: the stop sent a second time, which the `[foundation/sign-in][task-9]` bullet there and `decisions.md`, entry [2026-12-11][l], name, and `docker compose kill server`, which this task adds as the way that works whatever a second signal does in a container.
- The guide also says, each in the section it belongs to and in a short paragraph (`decisions.md`, entry [2026-12-14][v], items (1) and (3)):
  - that nothing in front of the app limits how many requests one visitor sends to sign-in, password reset and the emailed links, as a known gap of this version: someone who floods those addresses can slow the app or keep others out, and can crowd out password-reset emails, until the flood stops; someone who holds a valid password can pile up session records by signing in over and over, which nothing removes; guessing a password stays limited per email address by the app itself;
  - that a host command called wrongly prints a usage line that says `pnpm cli …`, and that on the host the same command starts with `docker compose run --rm -T cli`;
  - to run exactly one server container, and the limits every user shares: ten database connections, 10 seconds for a database statement, four password checks at a time;
  - in the weekly check, the command that searches the server's log for `background job dropped`, the line written when an email was not sent because the queue was full;
  - that the email service must answer within a few seconds, because a send that is slow holds up the emails behind it;
  - never to change `second_step_key` or `SECOND_STEP_KEY_ID` once people have set up their authenticator apps, because their codes would be refused.
- Each command that can run against the local stack is run once, as written, in the container check.
  - Verification: moved — task 10 (decisions.md [2026-12-14][t]). They are steps 6, 8 and 9 of the container check (`design.md`, Verification ground truth), which are Task 10's own criteria.

**Test plan:**
- No automated test: the guide is prose and commands. Its commands are run in Task 10.
- Not measured: whether a stop signal sent a second time ends a server that is its container's first process, as it ends one started from a shell (`startServer` leaves the second signal to the process's default). The guide therefore gives `docker compose kill server` beside the second stop, and says which of the two is sure.
- Design-review notes (security-reviewer, LOW, listed at the design): decrypting a copy into the `0700` folder; `--pinentry-mode loopback` with `--passphrase-file`; deleting off-host copies is a manual step.

---

## Task 10: The container check, run once, and the records

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=43m
**Files affected:**
- `.ndf/project/testing.md`, `CLAUDE.project.md`, `README.md`, `deploy/HOSTING.md` (modified)
- `apps/web/src/screens/second-step/second-step-page.test.tsx`, `apps/web/src/screens/setup/setup-page.test.tsx` (modified)
- any file of Tasks 1–9 a failed step shows to be wrong (modified)

**Acceptance criteria:**
- The container check recipe in `.ndf/project/testing.md` (Verification recipes) gains the nine steps as this entry words them — `design.md` (Verification ground truth) gives the same nine more briefly — in order, before it is run.
- On the owner's computer, the container check is run once, in that order, and each step's observation is recorded in the recipe:
  1. `pnpm stack:init`, then `pnpm stack:up` in a clean checkout — a fresh clone of this branch in a folder of its own, made after every fix is committed, with no container or volume of the `herstelcoach` project left on the Docker daemon from an earlier task or an earlier run (the stack taken down with its volumes, and step 8's renamed volume removed), so that nothing left behind is used and the init script runs on an empty volume; the project's name, its database volume and its two ports are the same in every checkout, so the clone's stack is the only one of the project on the machine, and a stack another checkout started is taken down there first (entry [2026-12-15][j], item (8)) — returns with `db`, `server`, `proxy` and the mail viewer healthy and `cli` exited with 0. Recorded with it: that `up -d --wait` returned although `cli` had exited; that `cli`, `server` and `restore` run one image; and, by a query as `postgres` inside the `db` container, that `PUBLIC` holds neither `CONNECT` nor `TEMPORARY` on `herstelcoach` and the application role can connect — the first run of `database-rights.sql` outside a transaction (`decisions.md`, entries [2026-12-15][a] and [2026-12-15][g]).
  2. A listing inside each image shows no `*.test.ts` file outside `node_modules`, no `test-support` folder, no `.env`, no secrets file and no `.git` folder; the server image's user is not root; `pg_dump --version` and `pg_restore --version` report 16. `deploy/scripts` in the server image holds `generate-secrets.sh` and `stack-init.sh` beside the three the containers run: they are scripts, not secrets, and the listing says so (entry [2026-12-15][i]).
  3. `docker compose ps` shows only `127.0.0.1` bindings, on 8480 and 8425.
  4. Through the proxy, `GET /api/health` answers 200 with the database reachable; the responses to `/` and `/api/health` carry exactly one of each header of H9, and `/api/health` carries `Cache-Control: no-store`; a request with a 20 KiB header is answered 431; the content type the proxy gives `/manifest.webmanifest` is recorded (`decisions.md`, entry [2026-12-14][u]); one of the web app's script files, asked for with `Accept-Encoding: gzip`, comes with `Content-Encoding: gzip`, and `/api/health` asked the same way comes without (entry [2026-12-15][c]); with the server stopped, the proxy's status, headers and body for `/api/health` are recorded (whether `X-Content-Type-Options` is there and `Server` is still removed among them), and so is what the app's first screen shows on a reload, and what the proxy's own log then holds — whether Caddy wrote the request's address and path there with no `log` directive (entry [2026-12-15][e]); `docker compose start server` brings the server back healthy.
  5. The server image started on its own with `APP_ENV=production`, the example file's addresses and generated keys and passwords exits with a message naming `PUBLIC_BASE_URL`.
  6. The guide's `docker compose run --rm -T cli setup …`, as written, puts one email to the owner's address in the mail viewer (read through its API); its link opens the invitation screen; after a password is set, the second-step setup screen shows its code; a code computed from the shown secret is confirmed, the ten recovery codes are shown once and marked as saved (the button `setup.saved`, as `e2e/first-run.spec.ts` walks it), and the owner lands on the client list. Then the owner invites one address twice through the practitioners page's invitation form; the second is answered `email_unavailable` (409), and the database's log (`docker compose logs db`) is read for that address: with terse logging it holds the error's message and not the address (entry [2026-12-15][f]).
  7. Chromium in full headless mode with a persistent context, on `http://localhost:8480`: `Page.getInstallabilityErrors` returns none, and no service worker is registered.
  8. `docker compose run --rm -T cli backup`; `docker compose down`; `DB_VOLUME` changed in `deploy/.env`; `docker compose up -d db`; `docker compose run --rm -T restore /backups/<file>`; `docker compose up -d --wait`; the owner signs in again with the password and a code and lands on the client list; the cookie kept from step 6 is answered "not signed in". Recorded with it: that the backup got its name in the mounted folder — the script links, it does not rename, so this shows hard links work there (entry [2026-12-15]); the restore's exit status and its last line, never its whole output, which can quote a row when a load fails (entry [2026-12-15][a]). Once, after `docker compose down` and before the real `docker compose up -d db`: `db` started with `DB_VOLUME` naming a throwaway volume and `SECRETS_DIR` a copy of the local secrets in which the application role's password file is empty, both given on the command line — the init refuses, and what the container does next under its restart policy, and what its second start on that volume serves, is recorded; the container is removed, then the throwaway volume (entry [2026-12-15][f]).
  9. The guide's `owner-recovery`, health check and logs commands, each run once as written, with the result recorded — and with them every other command the guide gives that can run against the local stack: its update commands (`pull --ignore-buildable`, `build --pull`, `up -d --wait`), `docker compose ps`, the stop commands (`kill --signal SIGTERM server`, `kill server`, and what Docker's restart policy then does), and `up -d --force-recreate --wait server` after a secret's file was changed. Recorded once in the recipe as well: that `docker compose run … cli` starts the mail viewer when it is not running, as after step 8's `down`, and leaves it running (entry [2026-12-15][j]); and that the stack came up reading the secrets as Docker Desktop shares them, which says nothing about a Linux host (`#fm-linux-file-rights`).
  - Verification: real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), as extended above, on the owner's computer with Docker Desktop.
- When all nine steps have passed, the recipe is marked `proven` with the date.
- The guide was written before the files it describes (`decisions.md`, entry [2026-12-14][w]). Step 9 therefore runs every command the guide gives that can run against the local stack, the update commands of its section on installing a new version among them, and each command or name the guide has that the built files do not bear out is corrected, in the guide or in the file, under this task. Once the check has run, the guide's section "The container check" says what ran and what it showed, in place of what is to be shown.
- The guide is corrected under this task for what Tasks 5 to 8 built after it was written (`decisions.md`, entries [2026-12-15][a], [c], [e], [f] and [g]): the stack's project is `herstelcoach`, so the certificate volume is `herstelcoach_caddy-data` and containers are `herstelcoach-<service>-1`; a first start of the database that failed is followed by removing the new volume before trying again, because the init script does not run twice; a restore that failed is followed by starting again on a new volume, and the guide's "leaving the database as it was" is said of a backup the backup command made; on a new host the first `restore` builds the server image before it runs; a changed secret file needs `docker compose up -d --force-recreate`, and a changed database password also a statement in the database; the database's log holds errors without their detail lines; the restore's output can quote a row and is not pasted anywhere; step 2 of its container check leaves `node_modules` out and step 4 reads `Content-Encoding`; where the guide has the owner type the mail password — at the secrets script and in its own snippet for changing it later, which reads the password without keeping white space around it — it says that a password with a space or a tab before or after it is refused by the script (entry [2026-12-15][i]).
- Record text the earlier tasks left to this one was made on 2026-12-15, at Task 8's close, and this task only reads it against the built files (`decisions.md`, entry [2026-12-15][j], Impact): `design.md` `#fm-slow-client` says what the stop's cut does to a password-reset email as the code has it (the job looks up and inserts inside itself); `design.md` (Open questions) has the README say to run both setup commands again once; Task 4's criteria and `design.md` (Backup) describe the backup script as built — the process number in the partial file's name, the link in place of a rename, only names in the stamp format counted, a day-old partial removed (`decisions.md`, entry [2026-12-15]; the parked findings of 2026-12-14 and 2026-12-15 in `open-questions.md`).
- `.ndf/project/testing.md`, Known testing gaps: the "Containers" entry says what the container check now covers, and the entry lists what it cannot show — HTTPS on a real domain name, Linux file ownership on bind mounts, and the production configuration running with real settings.
- `.ndf/project/testing.md`: Test infrastructure setup and the tier description say that the `deploy` project is part of `pnpm test` and not of `pnpm test:fast`, and that it needs the Docker client, the PostgreSQL 16 client tools of 16.10 or later on `PATH`, and the backup test's databases and roles, which `pnpm db:test:setup` makes.
- `CLAUDE.project.md`, Required tooling, names the PostgreSQL 16 client tools, 16.10 or later, for `pnpm test`, and the Docker client for the Compose configuration test.
- `README.md`, "Install the tools", names the same two, so that `pnpm test` passes in a fresh clone by the README alone. All three records also name `script`, of util-linux, which the secrets script's terminal test runs (`decisions.md`, entry [2026-12-15][j]).
- The test "sends … as typed, then asks for the session again and goes on to the client list" in `apps/web/src/screens/second-step/second-step-page.test.tsx` waits for the requests it expects, not only for the address: it read the list of requests as soon as the address had changed, a moment before the client list's request was sent, and failed so in the whole suite once on 2026-12-15 and now and then in the commit hook before (`decisions.md`, entry [2026-12-15][k]). No other line of the test changes, and no source file. The test in `apps/web/src/screens/setup/setup-page.test.tsx` that marks the recovery codes as saved and goes on to the client list reads its requests the same way and gets the same change (test-quality-gate, on this task).

**Test plan:**
- The browser steps (6, 7 and 8) and the computing of a second-step code run from the working checkout, which has the browser tests' tools, against `http://localhost:8480`; the clone needs no install, since the images install their own dependencies. When the check ends, the stack is taken down with its volumes and the clone is removed, as the fresh-checkout recipe does.
- The check itself is the test: a real-system exercise, linear, once. A step that fails is fixed in the file that owns it, under this task, with the reviewers that file's change trips, and the check is run again from step 1.
- `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` pass on the task's final code.
