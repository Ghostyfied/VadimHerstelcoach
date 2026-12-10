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
| H6 — the init script's roles, database and rights | 5 (`database-rights.sql`), 7 (the init script) |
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
| H19 — the project's records | 8 (README), 10 (`testing.md`, `CLAUDE.project.md`); `architecture.md` Deployment is written at the phase's close from the shipped files (`design.md`, Description) |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The container check (`design.md`, Verification ground truth, steps 1–9) | 10 |
| Both images build; `caddy validate` passes in the proxy image's build | 6 |

**Design component → tasks**

| Component | Task(s) |
|---|---|
| Settings: `_FILE` passwords, `withPasswordFromFile`, `.invalid` refusal (`config.ts`, `cli/migrate.ts`) | 1 |
| Stopping the server (`startServer`, `stopDeadlineMs`) | 2 |
| Installable (`web-manifest.ts`, `index.html`, icons) | 3 |
| Backup (`backup.sh`), the `deploy` test project, the backup test's databases and check roles (`local-settings.ts`, `local-databases.ts`) | 4 |
| Restore (`restore.sh`, `restore-check.sql`, `database-rights.sql`, `end-sessions-and-links.sql`) | 5 |
| Images (`server.Dockerfile`, `proxy.Dockerfile`, `.dockerignore`), `Caddyfile`, `run.sh` | 6 |
| Compose production file, `production.env.example`, init script | 7 |
| Local override, `local.env`, `generate-secrets.sh`, stack scripts | 8 |
| Hosting guide (`HOSTING.md`) | 9 |
| The container check and the records | 10 |

**Contracts between tasks**, stated once:

- The setting names `DATABASE_PASSWORD_FILE`, `MIGRATION_DATABASE_PASSWORD_FILE` and `SMTP_PASSWORD_FILE` (Task 1) are the names the Compose file gives (Task 7).
- `backup.sh` and `restore.sh` read only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and, for the backup, `BACKUP_DIR` (Tasks 4 and 5). `run.sh` sets `PGPASSWORD` from the file `MIGRATION_DATABASE_PASSWORD_FILE` names, for that process only (Task 6). The Compose file gives `cli` and `restore` those variables (Task 7).
- A backup file is named `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump` (Task 4); the guide (Task 9) and the container check (Task 10) use that name.
- The scripts find their SQL files at `../db/` from their own folder, in the repository and in the server image (`/app/deploy/scripts` and `/app/deploy/db`) (Tasks 5 and 6).
- `database-rights.sql` and `restore-check.sql` take the two role names as the psql variables `owner_role` and `app_role` (Task 5); the init script (Task 7) and `restore.sh` (Task 5) set them to `herstelcoach_owner` and `herstelcoach_app`.
- `run.sh <command> [arguments]` accepts `migrate`, `setup`, `owner-recovery`, `backup` and `restore <file>` (Task 6); the Compose file's `cli` command `migrate` and the restore service's entrypoint `run.sh restore` (Task 7) and the guide's commands (Task 9) use exactly those.
- `end-sessions-and-links.sql` sets `ended_at` in `public.sessions`, `public.invitations`, `public.password_resets` and `public.second_step_links`, the tables and column `cross-phase.md` (Design, Data model) names and the `sign-in` phase builds.

---

## Task 1: Passwords from files, and production refuses the example's placeholders

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/config.ts`, `apps/api/src/config.test.ts` (modified)
- `apps/api/src/cli/migrate.ts`, `apps/api/src/cli/migrate.test.ts` (modified)

**Acceptance criteria:**
- `withPasswordFromFile(url, file)` returns `url` with the file's content set as its password. It refuses, with an error naming the setting and never the value, an empty file, a file that cannot be read, and an address that already carries a password.
- `loadConfig` accepts `DATABASE_PASSWORD_FILE`: when set, the password from the file is in the `DATABASE_URL` it returns, and the production refusal of the local development password applies to it as to one written in the address.
- `loadConfig` refuses `MIGRATION_DATABASE_PASSWORD_FILE` as it refuses `MIGRATION_DATABASE_URL`, naming the setting.
- `loadHostConfig` and `runMigrationCommand` accept `MIGRATION_DATABASE_PASSWORD_FILE` in the same way for `MIGRATION_DATABASE_URL`.
- `SMTP_PASSWORD_FILE` is accepted in place of `SMTP_PASSWORD` by both `loadConfig` and `loadHostConfig`; giving both is refused, naming the two settings.
- With `APP_ENV=production`, an address under `.invalid` in `PUBLIC_BASE_URL`, in `SMTP_HOST` or in the domain of `MAIL_FROM` is refused by both loaders; the message names the setting and does not contain its value. With `APP_ENV=development` the same values are accepted.
- A password file is read the way the `sign-in` phase reads its `_FILE` keys.

**Test plan:**
- Unit, in `config.test.ts` and `migrate.test.ts`: each criterion above with files written to a temporary folder; each refusal's message checked to name the setting and not to contain the value; the existing tests of the two loaders and of `runMigrationCommand` still pass unchanged.
- No external API is mocked.

---

## Task 2: A stop closes the connections still open after 20 seconds

**Status:** NOT STARTED
**Class:** C2
**Reviewers (declared):** tqg, pg
**Files affected:**
- `apps/api/src/server.ts`, `apps/api/src/server.int.test.ts` (modified)

**Acceptance criteria:**
- `startServer` takes an optional `stopDeadlineMs`, 20 000 when not given. After the first stop signal the server stops accepting connections as it does now; if connections are still open when the deadline passes, it calls `server.closeAllConnections()`, and then `onClosed` runs.
- A stop with no connection open finishes without waiting for the deadline.
- The callback `server.ts` passes as `onClosed`, which drains the background work before the pool ends (`phase-sign-in/design.md`, Clock and queue), still runs on every stop, after the connections have closed.

**Test plan:**
- Integration, in `server.int.test.ts`, with a short `stopDeadlineMs`: a client that opens a request and never finishes it does not keep the server from stopping past the deadline, and `onClosed` runs once; a stop with no open connection finishes before the deadline; the existing stop tests pass unchanged.
- `server.ts` is also changed by the `sign-in` phase, which passes the draining `onClosed`; this task changes it as `sign-in` built it.

---

## Task 3: The web app can be added to a phone's home screen

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/web-manifest.ts`, `apps/web/web-manifest.test.ts` (new)
- `apps/web/icons/icon.svg`, `apps/web/public/icons/icon-192.png`, `apps/web/public/icons/icon-512.png`, `apps/web/public/icons/apple-touch-icon.png` (new)
- `e2e/installable.spec.ts` (new)
- `apps/web/vite.config.ts`, `apps/web/vite-config.test.ts`, `apps/web/index.html` (modified)

**Acceptance criteria:**
- `webManifest()` is a Vite plugin in `webConfig`'s plugins. It serves `/manifest.webmanifest` from the development server and emits it into the build, so `vite preview` serves it too.
- The manifest has `name` and `short_name` equal to `app.title` in `packages/shared/src/translations/nl.json`, `lang` `nl`, `start_url` `/`, `display` `standalone`, `background_color` `#ffffff`, a `theme_color` equal to the brand token in `apps/web/src/styles/tokens.css`, and two icons, `/icons/icon-192.png` (192×192) and `/icons/icon-512.png` (512×512), purpose `any`.
- `index.html` links the manifest and `/icons/apple-touch-icon.png` (180×180), and has no `apple-mobile-web-app-title`.
- The three PNGs are drawn from `apps/web/icons/icon.svg`, a white "H" on the brand colour.
- No service worker is registered, and nothing is cached for offline use.
- In the browser tests, the manifest is served with each field above, both icons are served at their sizes, and no service worker is registered.
- The app is installable in Chromium.
  - Verification: real-system exercise — the container check, step 7 (`design.md`, Verification ground truth), run in Task 10: `Page.getInstallabilityErrors` in Chromium's full headless mode with a persistent context; the browser tests' default headless shell reports no error in every case (spec, Research findings, Installable).

**Test plan:**
- Unit (web project), `web-manifest.test.ts`: the plugin's output has each field; the name equals `app.title` in `nl.json`; the theme colour equals the brand token read from `tokens.css` by the test, not by the plugin.
- `vite-config.test.ts`: the plugin is in `webConfig`'s plugins; the existing cases pass unchanged.
- Browser, `e2e/installable.spec.ts`, with the browser tests' shared fixture: fetches the manifest and checks each field; fetches both icons and reads each PNG's width and height from its header; `navigator.serviceWorker.getRegistrations()` is empty. `pnpm e2e` runs, because the task changes what every page links.
- Design-review note (simplicity-challenger, LOW, listed at the design): how the test reads the brand colour from `tokens.css` is the task's to choose; the plugin itself parses no CSS.

---

## Task 4: The backup command, and the `deploy` test project

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `deploy/scripts/backup.sh`, `deploy/backup-restore.test.ts`, `deploy/tsconfig.json` (new)
- `vitest.config.ts`, `tsconfig.json`, `README.md` (modified)
- `apps/api/test-support/local-settings.ts`, `apps/api/test-support/local-databases.ts` and their tests (modified)

**Acceptance criteria:**
- `backup.sh` runs with `set -eu` and `umask 077`, and reads only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and `BACKUP_DIR`.
- It stops before writing anything, naming the version it found, when `pg_dump --version` is not 16.10 or later within major version 16.
- It writes `pg_dump --format=custom` to `$BACKUP_DIR/.herstelcoach-<UTC stamp>.partial` and renames it to `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump`; a failed run leaves no partial file and no new `.dump` file.
- After a run, only the newest 14 `herstelcoach-*.dump` files remain; each has mode `0600`. It prints the file's name and size.
- A new Vitest project, `deploy` (Node environment, `deploy/**/*.test.ts`), is part of `pnpm test` and not of `pnpm test:fast`; `deploy/tsconfig.json` is in the root project references, so `pnpm typecheck` covers the project's tests.
- `pnpm db:test:setup` also makes `herstelcoach_backup_source` and `herstelcoach_backup_target`, owned by the owner role, and the three check roles `design.md` (Tests that run without Docker) names — `herstelcoach_check_nologin`, `herstelcoach_check_member` (a member of `herstelcoach_check_nologin`) and `herstelcoach_check_setting` (with a role-level setting) — none of which can log in; run again, it leaves them as they are. The README's setup step says to run it again once after this change.
- The backup test needs no superuser and runs on every `pnpm test`. When one of the two databases or three roles is missing, it stops with the README step of the setup.
- The test empties a database before each use, as the owner role: it refuses unless `current_database()` is `herstelcoach_backup_source` or `herstelcoach_backup_target`, drops the `public` schema and every other schema the owner role owns, and creates `public` again with owner `pg_database_owner`, `USAGE` for `PUBLIC` and its standard comment. It never touches the worker databases.
- The test sets every `PG*` variable of each script it runs itself; none is taken from the developer's shell.

**Test plan:**
- Integration (`deploy` project), `backup-restore.test.ts`: a source database migrated and filled with the factories for two organisations, including open sessions and links; `backup.sh` run as the owner role through the standard variables produces one `.dump` file of mode `0600` that `pg_restore --list` reads; fifteen runs leave the newest 14; a run with `PGPORT` pointing nowhere fails and leaves no partial file and no new file; a run with a fake `pg_dump` first on `PATH` that reports version 17 stops and names it.
- Integration, in the setup's own tests: the setup makes the two databases and three roles with the stated owner, attributes, membership and setting, and a second run leaves them unchanged; the setup's existing cases pass.
- Integration (`deploy` project): a database migrated, then emptied twice in a row, holds no schema but `public` and the system schemas, and its `public` schema's owner and rights (`pg_namespace`) and comment (`obj_description`) equal those of `template1`; emptying is refused, and nothing is dropped, on a database with another name (a worker database).
- Precondition: the PostgreSQL 16 client tools, 16.10 or later, on `PATH`, and `pnpm db:test:setup` run again, once, with `DATABASE_ADMIN_URL` exported; the setup's own tests for the new databases and roles are run with it exported too, once, and their result recorded (the note at the top of this file).
- No external API is mocked.

---

## Task 5: The restore command, its refusals and the round trip

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `deploy/scripts/restore.sh`, `deploy/db/restore-check.sql`, `deploy/db/database-rights.sql`, `deploy/db/end-sessions-and-links.sql` (new)
- `deploy/backup-restore.test.ts` (modified)

**Acceptance criteria:**
- `restore.sh <file>` runs with `set -eu`, reads only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and the file's path, and stops, naming the version found, when `psql` or `pg_restore` is not 16.10 or later within 16.
- It writes the dump's SQL with `pg_restore --file` to a temporary file it removes on exit; a damaged or truncated backup fails there, before the database is touched.
- `restore-check.sql` compares each of the six attributes `roleOptions` names, with the value it gives; a text check holds it to `roleOptions`, as the init script is held.
- It runs `psql -X -v ON_ERROR_STOP=1 --single-transaction`, with `owner_role` and `app_role` set to the two role names, on `restore-check.sql`, the dump's SQL, `database-rights.sql` and `end-sessions-and-links.sql`, in that order.
- `restore-check.sql` refuses, before any change and with a message naming the reason, in this order, the first that fails giving the message: a `public` schema holding any relation; a missing role; a role that is a member of any role; a role with role-level settings; a role whose attributes differ from the init script's (can log in; not a superuser; cannot create roles or databases, replicate or bypass row-level security).
- `database-rights.sql` revokes `CONNECT` on the current database from `PUBLIC` and grants it to `app_role`, and leaves `TEMPORARY` at PostgreSQL's default, pending the owner's answer to the `skeleton` branch's open question on temporary tables.
- `end-sessions-and-links.sql` sets `ended_at = now()` where it is null in `public.sessions`, `public.invitations`, `public.password_resets` and `public.second_step_links`.
- A backup restored into an empty database reproduces every row of every table, except `ended_at` in those four tables; the schema checks' catalogue rules pass on the restored database; every session and link open before the backup is ended, and a session token from before the backup is refused by the server's session lookup on the restored database.
- A refused or failed restore changes nothing.

**Test plan:**
- Integration (`deploy` project), extending `backup-restore.test.ts`:
  - The round trip: `backup.sh` on the filled source, `restore.sh` into the emptied target, both as the owner role; a row-by-row comparison of every table, except the four `ended_at` columns; the schema checks' catalogue rules run on the restored database; every session and link ended; a session token from the source refused on the restored database.
  - Refusals: `restore.sh` into the restored database again (it holds tables) is refused and a row count and the catalogue are unchanged. Then the target is emptied again, and `restore-check.sql` is run alone on it with `app_role`, and then `owner_role`, naming each of the three check roles in turn, and a name that does not exist: each refused, with the message naming its own reason (membership, the setting, the attributes, the missing role). The two fixed role names stay untouched for the other test workers.
  - A truncated backup file: refused before the database is touched.
  - A failure inside the load: the target is emptied, and the owner role creates in it, beforehand, a schema outside `public` that the dump also creates — the migration runner's own schema, `drizzle`, once the task has read the dump's `CREATE SCHEMA` for it. `restore-check.sql` looks only at `public`, so the check passes and the load fails on that statement. Afterwards the target has no relation in `public`, no schema but the one made beforehand, and its database-level rights are unchanged.
  - The version check: a fake `psql`, and then a fake `pg_restore`, first on `PATH`, reporting 17 and then 16.9: each stops the restore before the database is touched, naming the version found.
  - The text check of `restore-check.sql` against `roleOptions`.
  - `database-rights.sql`: after the restore, `PUBLIC` has no `CONNECT` on the database and the application role has.
- Design-review note (stack-canon-reviewer, listed at the design): that `pg_restore --file` itself writes `\restrict` into the SQL it emits was not verified; the task reads it in the emitted file before relying on it.
- No external API is mocked.

---

## Task 6: The two images, the proxy configuration and the command entry point

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `deploy/server.Dockerfile`, `deploy/proxy.Dockerfile`, `deploy/proxy/Caddyfile`, `deploy/scripts/run.sh`, `.dockerignore`, `deploy/compose.test.ts` (new)

**Acceptance criteria:**
- `deploy/server.Dockerfile` builds from the repository root in two stages, from `node:<the version in .nvmrc>-slim`. The build stage installs pnpm at the version `packageManager` names and runs `pnpm install --frozen-lockfile --prod --filter @herstelcoach/api...`. The final stage installs `postgresql-client-16` from the PostgreSQL project's apt repository for bookworm with its signing key, copies only the files `design.md` (Images) lists, runs as `node` from `/app`, and starts `node apps/api/src/server.ts`.
- The root `.dockerignore` keeps out `.git`, `node_modules`, `**/dist`, `.env`, `**/.env`, `deploy/secrets*`, `deploy/backups*`, `**/*.test.ts`, `**/*.test.tsx`, `apps/api/test-support`, `e2e`, `.ndf`, `.claude` and `docs`.
- `deploy/proxy.Dockerfile` builds the web app with Vite's build run directly with the image's own Node.js, not through `pnpm run`; its `caddy:2` stage copies `apps/web/dist` to `/srv` and the `Caddyfile` to `/etc/caddy/Caddyfile`, and runs `caddy validate` with `SITE_ADDRESS=example.com` set for that step only.
- The `Caddyfile` is the one `design.md` (Proxy) gives: `max_header_size 16KiB`; `read_header 10s`, `read_body 30s`, `idle 2m`; the site `{$SITE_ADDRESS}` with a deferred `header` block setting the four headers and removing `Server`; `handle /api/*` with `>Cache-Control no-store` and `reverse_proxy server:3000`; the fallback `try_files {path} /index.html` with `file_server` from `/srv`; no `trusted_proxies`.
- `run.sh <command> [arguments]` runs `migrate` as `node apps/api/src/cli/migrate.ts`; `setup` and `owner-recovery` with `node` on the entry file the root `cli` script names; `backup` and `restore <file>` with the two scripts, with `PGPASSWORD` set from the file `MIGRATION_DATABASE_PASSWORD_FILE` names, for that process only. Any other command prints the list and exits 2.
- A test fails when the server Dockerfile's Node.js version differs from `.nvmrc`.
- Both images build.
  - Verification: real-system exercise — `docker build -f deploy/server.Dockerfile .` and `docker build -f deploy/proxy.Dockerfile .` on the owner's computer; the proxy build includes `caddy validate`. The listing inside each image is step 2 of the container check (Task 10).

**Test plan:**
- Unit (`deploy` project), `compose.test.ts`: the text check of the Dockerfile's Node.js version against `.nvmrc`. `run.sh` is tested for its dispatch: an unknown command exits 2 with the list, and `backup` passes the password from the file in `PGPASSWORD` to a stub script without it appearing in the stub's arguments.
- `run.sh`, `backup.sh` and `restore.sh` have the file mode `100755` in git, so the image can run them.
- Design-review note (security-reviewer, LOW, listed at the design, not adopted): `*.dump` in `.dockerignore`.
- No external API is mocked.

---

## Task 7: The production Compose file, its example environment and the database init script

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `deploy/compose.yaml`, `deploy/production.env.example`, `deploy/db/init/10-roles-and-database.sh` (new)
- `deploy/compose.test.ts` (modified)

**Acceptance criteria:**
- `deploy/compose.yaml` runs `db`, `cli`, `server`, `proxy` and `restore` as `design.md` (Compose) gives them, with every interpolated value written `${NAME:?}`, a Compose secret for each of the six files under `${SECRETS_DIR:?}`, and every service logging through `json-file` with `max-size: 10m` and `max-file: 3`.
- `production.env.example` names every variable the production file requires, with placeholders under `.invalid` for addresses, `SECRETS_DIR=/etc/herstelcoach/secrets`, `BACKUP_DIR_HOST=/var/backups/herstelcoach` and `DB_VOLUME=herstelcoach-db`, and holds no secret.
- `10-roles-and-database.sh` reads each role's password with psql's `\set … \`cat /run/secrets/…\``, so no password appears in a process's arguments; creates `herstelcoach_owner` and `herstelcoach_app` with `login nosuperuser nocreaterole nocreatedb noreplication nobypassrls`; creates `herstelcoach` owned by the owner role; and includes `/herstelcoach/database-rights.sql` with `owner_role` and `app_role` set.
- The Compose configuration test, on the production file with `production.env.example`, fails when:
  - Compose does not accept the configuration, or the restore service is missing or has no profile;
  - the server is given `owner_db_password` or `postgres_password`, or `MIGRATION_DATABASE_URL`;
  - a service has build arguments;
  - an environment name ends in `PASSWORD` or `_KEY`, other than the `_FILE` names and `SECOND_STEP_KEY_ID`, or an environment value is an address carrying a password;
  - the server or `cli` lacks `APP_ENV=production`, or the server lacks `HOST=0.0.0.0` and `PORT=3000`;
  - a service other than the proxy publishes a port;
  - `cli` or `restore` has a restart policy other than `no`, or `db`, `server` or `proxy` one other than `unless-stopped`;
  - the server does not wait for `cli` to complete successfully, `cli` for `db` to be healthy, or `restore` for `db` alone;
  - the server's `stop_grace_period` is not 30 seconds.
- The test fails, and does not skip, when the Docker client is missing, with a message naming it.
- A text check fails when the init script's role options differ from `roleOptions` in `apps/api/test-support/local-databases.ts`.

**Test plan:**
- Unit (`deploy` project), extending `compose.test.ts`: runs `docker compose config --format json --profile '*'` on the production configuration and asserts each criterion; each assertion is shown to fail once by running it on a configuration changed in the test to break that rule (a copy in a temporary folder).
- The init script runs for real only in the container check (Task 10, step 1, and step 8 on a new volume).
- `10-roles-and-database.sh` has the file mode `100755` in git; a heredoc in it is quoted, and a `$` meant for the container in `compose.yaml` is written `$$` (stack-canon-reviewer, listed at the design).
- The proxy's health check uses `wget`, which was not verified in `caddy:2` (stack-canon-reviewer, listed at the design); if the image has none, that is a correction of the plan under `/implement`.
- No external API is mocked: the test runs the installed Docker client, which needs no daemon for `config` (spec, Research findings, Compose).

---

## Task 8: The local stack, its secrets and the README

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `deploy/compose.local.yaml`, `deploy/local.env`, `deploy/scripts/generate-secrets.sh` (new)
- `deploy/compose.test.ts`, `package.json`, `.gitignore`, `README.md` (modified)

**Acceptance criteria:**
- `deploy/compose.local.yaml` changes only what `design.md` (Compose) lists: `APP_ENV=development` for `server` and `cli`; `SMTP_SECURE=false`; the proxy's ports replaced with `!override` by `127.0.0.1:${PROXY_PORT}:${PROXY_PORT}`; the mail viewer `axllent/mailpit` at a fixed version tag, its web port at `127.0.0.1:${MAIL_VIEWER_PORT}:8025`, with a health check, and `server` and `cli` depending on it.
- `deploy/local.env` holds the values `design.md` (Compose, Environment files) lists and no secret.
- `generate-secrets.sh [--local] <folder>` refuses a folder that already holds any of the six files; creates the folder with mode `0700`; writes each file with no trailing newline and mode `0444` — the passwords as 64 hexadecimal characters, the two keys as 32 random bytes in base64, from `openssl rand`; asks for the mail password without echoing it, or with `--local` uses a random value.
- `pnpm stack:init` runs `generate-secrets.sh --local deploy/secrets.local` and copies `deploy/local.env` to `deploy/.env` when that file is absent; `pnpm stack:up` runs `docker compose up -d --build --wait` in `deploy/`.
- `.gitignore` lists `deploy/secrets.local/` and `deploy/backups.local/`.
- The Compose configuration test, on the two files with `local.env`, fails when a published port is not bound to `127.0.0.1` or is 3000, 3100, 5432 or 5433, or when the server or `cli` has `APP_ENV=production`; and Compose accepts the configuration.
- The README gives the two stack commands, the local addresses (the app on `http://localhost:8480`, the mail viewer on `http://localhost:8425`), and the local reset: removing the database volume and `deploy/secrets.local/` together.

**Test plan:**
- Unit (`deploy` project), extending `compose.test.ts`: the local configuration's assertions, each shown to fail once on a configuration changed to break it.
- Unit (`deploy` project): `generate-secrets.sh --local` into a temporary folder writes six files of mode `0444` in a folder of mode `0700`, each of the stated length and alphabet, with no trailing newline; a second run into the same folder is refused and changes no file. Without `--local`, a mail password given on standard input is written to `smtp_password` exactly, with no trailing newline, and appears nowhere in the script's output.
- `VERIFY-AT-IMPLEMENT`: that `pnpm stack:init` runs `generate-secrets.sh` on the owner's computer through the shell pnpm uses for scripts; it constrains `package.json` (`stack:init`). The owner's operating system is not in the records.
- `generate-secrets.sh` has the file mode `100755` in git.
- No external API is mocked.

---

## Task 9: The hosting guide

**Status:** NOT STARTED
**Class:** C1 +security
**Reviewers (declared):** sr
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
- Each command that can run against the local stack is run once, as written, in the container check.
  - Verification: real-system exercise — the container check, steps 6, 8 and 9 (`design.md`, Verification ground truth), in Task 10.

**Test plan:**
- No automated test: the guide is prose and commands. Its commands are run in Task 10.
- Design-review notes (security-reviewer, LOW, listed at the design): decrypting a copy into the `0700` folder; `--pinentry-mode loopback` with `--passphrase-file`; deleting off-host copies is a manual step.

---

## Task 10: The container check, run once, and the records

**Status:** NOT STARTED
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Files affected:**
- `.ndf/project/testing.md`, `CLAUDE.project.md` (modified)
- any file of Tasks 1–9 a failed step shows to be wrong (modified)

**Acceptance criteria:**
- The container check recipe in `.ndf/project/testing.md` (Verification recipes) gains the nine steps of `design.md` (Verification ground truth), in order, before it is run.
- On the owner's computer, the container check is run once, in that order, and each step's observation is recorded in the recipe:
  1. `pnpm stack:init`, then `pnpm stack:up` in a clean checkout returns with `db`, `server`, `proxy` and the mail viewer healthy and `cli` exited with 0.
  2. A listing inside each image shows no `*.test.ts` file, no `test-support` folder, no `.env`, no secrets file and no `.git` folder; the server image's user is not root; `pg_dump --version` and `pg_restore --version` report 16.
  3. `docker compose ps` shows only `127.0.0.1` bindings, on 8480 and 8425.
  4. Through the proxy, `GET /api/health` answers 200 with the database reachable; the responses to `/` and `/api/health` carry exactly one of each header of H9, and `/api/health` carries `Cache-Control: no-store`; a request with a 20 KiB header is answered 431; with the server stopped, the proxy's status, headers and body for `/api/health` are recorded (whether `X-Content-Type-Options` is there and `Server` is still removed among them), and so is what the app's first screen shows on a reload; `docker compose start server` brings the server back healthy.
  5. The server image started on its own with `APP_ENV=production`, the example file's addresses and generated keys and passwords exits with a message naming `PUBLIC_BASE_URL`.
  6. The guide's `docker compose run --rm -T cli setup …`, as written, puts one email to the owner's address in the mail viewer (read through its API); its link opens the invitation screen; after a password is set, the second-step setup screen shows its code; a code computed from the shown secret is confirmed, and the owner lands on the client list.
  7. Chromium in full headless mode with a persistent context, on `http://localhost:8480`: `Page.getInstallabilityErrors` returns none, and no service worker is registered.
  8. `docker compose run --rm -T cli backup`; `docker compose down`; `DB_VOLUME` changed in `deploy/.env`; `docker compose up -d db`; `docker compose run --rm -T restore /backups/<file>`; `docker compose up -d --wait`; the owner signs in again with the password and a code and lands on the client list; the cookie kept from step 6 is answered "not signed in".
  9. The guide's `owner-recovery`, health check and logs commands, each run once as written, with the result recorded.
  - Verification: real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), as extended above, on the owner's computer with Docker Desktop.
- When all nine steps have passed, the recipe is marked `proven` with the date.
- `.ndf/project/testing.md`, Known testing gaps: the "Containers" entry says what the container check now covers, and the entry lists what it cannot show — HTTPS on a real domain name, Linux file ownership on bind mounts, and the production configuration running with real settings.
- `.ndf/project/testing.md`: Test infrastructure setup and the tier description say that the `deploy` project is part of `pnpm test` and not of `pnpm test:fast`, and that it needs the Docker client, the PostgreSQL 16 client tools of 16.10 or later on `PATH`, and the backup test's databases and roles, which `pnpm db:test:setup` makes.
- `CLAUDE.project.md`, Required tooling, names the PostgreSQL 16 client tools, 16.10 or later, for `pnpm test`, and the Docker client for the Compose configuration test.

**Test plan:**
- The check itself is the test: a real-system exercise, linear, once. A step that fails is fixed in the file that owns it, under this task, with the reviewers that file's change trips, and the check is run again from step 1.
- `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` pass on the task's final code.
