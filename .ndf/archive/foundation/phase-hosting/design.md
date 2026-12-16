# Design: foundation — phase hosting

**Depends on:** phase-skeleton, phase-sign-in, phase-people-and-teams

How the `hosting` phase builds requirements H1 to H19 of its `spec.md`. It
builds against the feature's contract in `cross-phase.md` (Design): Deployment
files, Host commands, Roles, Grants, Data model, Verification ground truth and
Failure modes. Where this file and `cross-phase.md` differ, `cross-phase.md`
governs; this design changes it in the same change in two places: the restore
runs as the owner role, not the superuser (Roles; Deployment files; the failure
mode "The owner role's credentials leak"; Host commands), and Key rule 1 in
`CLAUDE.project.md` names the restore script among the owner role's uses and
keeps the superuser to creating databases and roles. The reasons are in
`decisions.md`, entry "[2026-12-10] — Hosting design: the planner's choices".

The names below were read in the built code on the `skeleton` branch (`origin/feature/foundation/phase-skeleton` at `f83af32`, and again at `e2b6fd7`, after its Task 15, before the task list was written); the `sign-in` and `people-and-teams` phases were planned, not built, when this design was written, so their names came from their designs. On 2026-12-14, before the phase's first task, the names were read again in the built code of all three phases and corrected here (`decisions.md`, entries [2026-12-14][o] and [2026-12-14][p]). It consumes these contracts of the earlier phases (`phase-skeleton/design.md`,
`phase-sign-in/design.md` and `phase-people-and-teams/design.md`, Components and
interfaces) and changes the ones marked *changed*; the task that makes each
change says so:
- `loadConfig` and `loadHostConfig` in `apps/api/src/config.ts` — *changed*: the database and mail passwords can be given as files, and production refuses the example file's placeholders (Settings, below).
- `runMigrationCommand` in `apps/api/src/cli/migrate.ts` — *changed*: reads the owner role's password from a file when one is named.
- `startServer` in `apps/api/src/server.ts`, and `serveApp` there, through which the server and the test server (`apps/api/test-support/test-server.entry.ts`) start it — *changed*: a stop that is still waiting after 20 seconds closes the connections left open.
- `roleOptions` in `apps/api/test-support/local-databases.ts` — reused: the init script creates the two roles with the same attributes, and a test holds the two to each other. The file does not export it; the text checks read the file as text, so it is not changed for them.
- `runDatabaseSetup` in `apps/api/test-support/local-databases.ts` and the names in `local-settings.ts` — *changed*: `pnpm db:test:setup` also makes the backup test's two databases and three check roles, so the backup test needs no superuser (Tests that run without Docker, below); and both setup commands revoke `TEMPORARY` from `PUBLIC` on every database they make, as the owner role (Database init and rights, below).
- The factories in `apps/api/test-support` — reused: the backup test fills a database with them. They write through the owner connection of the test worker's own database (`workerOwnerPool` in `databases.ts`) — *changed*: `databases.ts` gains one function that points that connection at the backup test's source database, and what the backup test needs from the server's `src` reaches it through the test support (Tests that run without Docker, below).
- The health route (`GET /api/health`), the host commands `setup` and `owner-recovery`, the migration runner, and the browser-test setup in `e2e/` — used as they are.
- `apps/web/vite.config.ts` and `apps/web/index.html` — *changed*: the manifest and the icons (Installable, below). `e2e/built-files.spec.ts`, which lists the kinds of file the build holds — *changed*: the icons and the manifest are among them.

## Approach options considered (M+ only)

**A. One Compose file with a local override; secrets as Compose secret files the
server reads through `_FILE` settings; backup and restore as shell scripts on
the PostgreSQL 16 tools in the server image; the restore as the owner role.**
(Chosen.) The host and the developer run the same file, so what the container
check proves is what the host runs, apart from what the override changes. The
`_FILE` form is the one the `sign-in` phase already uses for its keys, so no
password ever sits in an environment value. The shell scripts are short, read
only the standard PostgreSQL connection variables, and run against any
PostgreSQL in a test. Running the restore as the owner role keeps the
superuser's password inside the database container (Research findings, Backup
and restore).

**B. A separate Compose file for local use.** Simpler to read on its own, but
two files that state the same services drift, and the container check would
prove the local file rather than the one the host runs. Rejected for that
reason, and because H5 asks for an override.

**C. Backup and restore as TypeScript commands in `apps/api/src/cli`.** They
could reuse the server's role check (`isApplicationRole`) for the restore's
refusals. They would still have to start `pg_dump`, `pg_restore` and `psql` as
processes, because a database client cannot replay a dump's `COPY` blocks; the
TypeScript would only wrap them. Rejected: more code for the same behaviour,
and the role check the restore needs (the owner role's attributes as well as
the application role's) is not the server's check.

**D. The restore as the superuser.** What `cross-phase.md` allowed. Rejected:
it gives the superuser's password to a second container, and the probe showed
the owner role can do the whole restore, including setting the database-level
rights again.

## Approach

`deploy/compose.yaml` runs five services: the database, the one-shot `cli`
service (the migration, the host commands and the backup), the server, the
proxy, and the restore service, which only `docker compose run` starts. Two
images are built from the repository: the server image (Node.js running the
TypeScript source in the workspace layout, production dependencies only, the
PostgreSQL 16 client tools, user `node`), used by the server, `cli` and
restore; and the proxy image (Caddy with the built web app). Every secret is a
file in a folder on the host, mounted by Compose only into the services that
use it. The environment file holds no secret, only addresses, ports and
folder names; every value it must supply is required by the Compose file
itself, so a missing one stops Compose. Locally the same file runs with
`deploy/compose.local.yaml`, which switches the app to development settings,
binds the ports to `127.0.0.1` and adds the mail viewer. A backup is one
custom-format `pg_dump` file; a restore checks the empty database and the two
roles, loads the dump, sets the database-level rights again and ends every
session and open link, all in one transaction. The web app gains a manifest,
built from the translation files, and three icons. A test over the Compose
configuration and a backup round-trip test run in `pnpm test`; everything that
needs a Docker daemon is a step of the container check, run once on the owner's
computer.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `deploy/` (new) — every file that runs the app in containers, and the hosting guide:
    - `compose.yaml` and `compose.local.yaml`; `production.env.example` and `local.env`;
    - `server.Dockerfile` and `proxy.Dockerfile`; `proxy/Caddyfile`;
    - `db/init/10-roles-and-database.sh`; `db/database-rights.sql`, `db/restore-check.sql` and `db/end-sessions-and-links.sql`;
    - `scripts/run.sh`, `scripts/backup.sh`, `scripts/restore.sh`, `scripts/generate-secrets.sh` and `scripts/stack-init.sh`;
    - `HOSTING.md`, the guide;
    - `compose.test.ts`, `backup-restore.test.ts`, `tsconfig.json` and `package.json`: `deploy/` is a private workspace package, as `e2e/` is, so its tests resolve Node.js's types and the server's test support.
  - `.dockerignore` (new, at the root) — what never enters an image.
  - `apps/api/src/config.ts`, `cli/migrate.ts` and `server.ts` (modified) — the settings, the migration's password and the stop deadline.
  - `apps/api/test-support/local-settings.ts` and `local-databases.ts` (modified) — the backup test's two databases and three check roles, made by `pnpm db:test:setup`, and the revoke of `TEMPORARY` from `PUBLIC` on every local database by both setup commands. `apps/api/test-support/databases.ts` (modified) — the factories' way to the backup test's source database. `apps/api/test-support/test-server.entry.ts` (modified) — the stop deadline handed to the test server. `apps/api/test-support/schema-catalogue.ts` (modified) and `session-check.ts` (new) — what the restore test needs from the server's `src`.
  - `apps/web/web-manifest.ts` (new), `vite.config.ts` and `index.html` (modified), `public/icons/` (new) — installability.
  - `e2e/installable.spec.ts` (new) — the browser test of H15. `e2e/built-files.spec.ts` (modified) — the kinds of file the build holds.
  - Root `package.json`, `vitest.config.ts`, `tsconfig.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` and `.gitignore` (modified) — the two stack commands, the `deploy` test project, the `deploy` type check, the `deploy` workspace package, the local secrets and backups folders.
- **Abstraction layers:** `deploy/` is infrastructure. It calls into the app only through the image's entry files: `apps/api/src/server.ts`, the migration runner and the host commands' entry file. The scripts depend on nothing in the app but the database's table names in `end-sessions-and-links.sql`. The app depends on nothing in `deploy/`. The web manifest is a build step of the web app; it reads the shared translation files, as the app does.
- **Module contracts:**
  - `run.sh <command> [arguments]` — the entry point of the `cli` and restore services. `migrate`, `setup`, `owner-recovery`, `backup` and `restore <file>`; anything else, and `backup` given an argument, prints the list and exits 2; a `backup` or `restore` whose password file is not named, cannot be read or is empty exits 1 and starts nothing.
  - `backup.sh` and `restore.sh <file>` — read only `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` and, for the backup, `BACKUP_DIR`.
  - `generate-secrets.sh [--local] <folder>` — writes the six secret files, making every value before it makes or changes the folder; refuses a folder that holds any of them or anything else, a path that is not a folder, a symbolic link, a folder of another user, and a mail password that is empty or has a space or a tab before or after it.
  - `stack-init.sh` — what `pnpm stack:init` runs: the secrets script with `--local` unless the six files are there, `backups.local` made with mode `0700`, and `local.env` copied to `.env`; each step is left out when what it makes is there.
  - `webManifest()` — a Vite plugin.
  - The settings below.
- **Data flows:**
  - Start-up: database healthy → `cli` runs `migrate` and exits 0 → server starts and becomes healthy → proxy.
  - A request: browser → proxy (`/api/*` to the server, else the built files) → server.
  - Backup: host timer or owner → `docker compose run --rm -T cli backup` → `pg_dump` as the owner role → a file in the host's backup folder.
  - Restore: owner → `docker compose up -d db` on a new volume (the init script makes the roles and the empty database) → `docker compose run --rm -T restore <file>` → `psql` replays check, dump, rights and endings in one transaction → `docker compose up -d --wait`.

## Proportionality (every design)

- **Surface area shipped** (as planned; built, the phase is 59 files and about 8,900 added lines outside the plan folder — the guide 1,440 lines and the Compose test 2,800 — the growth coming from what the reviews of Tasks 4 to 8 added, each recorded in `decisions.md`): about 30 files: 20 in `deploy/` (two Compose files, two environment files, two Dockerfiles, the proxy configuration, one init script, three SQL files, four shell scripts, the guide, two test files, a `tsconfig.json` and a `package.json`), the root `.dockerignore`, three changed server files with their tests, the changed test-support files (the local settings and setup, `databases.ts` and the test server's entry file), the manifest plugin with its test and three icons, one new and one changed browser test, and the root configuration. Roughly 700 lines of code and configuration and 400 of guide.
- **Failure mode prevented:** the host's disk fails and every client's record is lost, because the only backup was never restored and does not load. Behind it are three more: a secret leaks into an image, an environment value or the server's container; the server runs with the development settings in production; and a slow client holds connections open.
- **Cost-vs-value justification:** The phase is mostly configuration the owner asked for: everything needed to host. Two parts are heavier than strictly needed, and both are kept on purpose:
  - The restore checks the database and the roles before it loads, and ends the sessions in the same transaction. Without that, a restore into the wrong database or with a wrong role can leave a database that looks right and is not isolated. The probe showed exactly this happens without `--exit-on-error`.
  - The Compose configuration test makes the secret rules a failing test rather than a convention, at the cost of one test file.

  Monitoring, an automatic copy off the host and a deployment pipeline are left out (spec, Out of scope).

## Description (every design)

- `architecture.md` (the map) — Deployment: the five services, the two images, the secrets as files, the backup and restore and where each runs, the local override. How the parts connect: the backup and the restore also run on the owner role in short-lived containers. Where state lives: the secrets folder, the backup folder and the proxy's certificate volume on the host; the environment file holds no secret.
- No page is added. Deployment is one top-level unit already on the map (`deploy/`), and none of its facts is a contract another part enforces. The secret rules are enforced by the Compose test, which lives in `deploy/`.

The close writes them from the shipped files.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Images** (H1).
- `deploy/server.Dockerfile`, built from the repository root. It has two stages.
  - The build stage starts from `node:<.nvmrc version>-slim`, today `node:24.23.0-slim`; a test reads the version from `.nvmrc` and the Dockerfile and requires them to agree. It installs pnpm at the version `packageManager` names, then runs `pnpm install --frozen-lockfile --prod --filter @herstelcoach/api...`, so `packages/shared` comes in as a workspace link.
  - The final stage starts from the same image. It installs `postgresql-client-16` from the PostgreSQL project's apt repository for bookworm, with its signing key, following postgresql.org's Debian page; the key is fetched over HTTPS only, and the tool that fetched it is removed again. It copies the root `node_modules`, `apps/api/node_modules` (where pnpm links the server's own dependencies), `packages/shared/node_modules` (the install makes it: the shared package has a dependency of its own), `apps/api/package.json`, `apps/api/src`, `packages/shared`, the root `package.json`, `THIRD-PARTY-NOTICES.md` (the notice that goes with every copy of the common-password list in `apps/api/src`) and `deploy/scripts`, `deploy/db/*.sql`, and runs as `node` from `/app`.
  - It keeps the workspace layout rather than using `pnpm deploy`, pnpm's documented pattern for a workspace image: `pnpm deploy` would place `packages/shared` under `node_modules`, and Node.js refuses to strip types from a file there (`cross-phase.md`, Research findings, Project structure).
  - Command: `node apps/api/src/server.ts`. No pnpm is needed at run time: `run.sh` starts the migration runner and the host commands' entry file with `node` directly.
- The root `.dockerignore` keeps out:
  - `.git`, `node_modules`, `**/node_modules` (Docker matches a bare name at the root only), `**/dist` and `**/*.tsbuildinfo`;
  - `.env`, `**/.env`, `**/.env.*` and `deploy/secrets*`, `deploy/backups*`;
  - `**/*.pem`, `**/*.key` and `**/*.dump`, so a key or a backup left in a folder the images copy whole does not travel with it;
  - `**/*.test.ts`, `**/*.test.tsx`, `apps/api/test-support` and `e2e`;
  - `.ndf`, `.claude` and `docs`.

  It takes nothing back in with a `!` line.
- `deploy/proxy.Dockerfile`, built from the root.
  - A Node stage installs the workspace with the lockfile frozen and builds the web app by running Vite's build in `apps/web` with the image's own Node.js. The build does not go through `pnpm run`, which would act on `useNodeVersion` in `pnpm-workspace.yaml` (?). The stage copies the manifests and the lockfile, installs, and only then copies `tsconfig.base.json` — Vite reads `apps/web/tsconfig.json`, which extends it — and the source of `apps/web` and `packages/shared`.
  - The `caddy:2` stage copies `apps/web/dist` to `/srv` and `deploy/proxy/Caddyfile` to `/etc/caddy/Caddyfile`. It runs `caddy validate` with `SITE_ADDRESS=example.com` set for that step only, so an invalid configuration fails the build.

**Compose** (H2, H5, H7, H10).
- `deploy/compose.yaml`, project name `herstelcoach` (a top-level `name:`), so containers and the two Caddy volumes are not named after the folder, `deploy`, which any other project in a folder of that name would share. `cli`, `server` and `restore` share one definition — the image name `herstelcoach-server` and its build from `deploy/server.Dockerfile` — so the three run one image, and an update that rebuilds the server also gives the restore its new scripts; the proxy's image is named `herstelcoach-proxy`. A service that names an image and its build is built when the image is missing, so the guide's restore on a new host needs no build step of its own (`decisions.md`, entry [2026-12-15][f]).
  - **`db`** — `postgres:16`. Data volume `db-data`, named by the required variable `DB_VOLUME`, so the restore can start on a new one by changing a name. `POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password`. `./db/init` is mounted read-only at `/docker-entrypoint-initdb.d`, and `./db/database-rights.sql` read-only at `/herstelcoach/database-rights.sql`. Health check: `pg_isready -h 127.0.0.1 -U postgres`, so the first-start socket phase does not count, with a `start_period` of 60 seconds, every 5 seconds with a 5-second limit and 5 tries, so that a slow first start — `initdb`, the init script, the restart — is waited for and not reported unhealthy. Command `postgres -c log_error_verbosity=terse`: the database's log then holds an error's message without its `DETAIL`, `HINT` and `CONTEXT` lines, which can quote a row's values — an email address already in use, later a note's text (security-reviewer, at Task 7; Key rule 5 names the application's logs, and this is the same exposure). The client still gets the full error. Restart `unless-stopped`. No port.
  - **`cli`** — the server image.
    - Entrypoint `["deploy/scripts/run.sh"]`, command `["migrate"]`. Restart `no`.
    - Depends on `db` being healthy. No profile, so the server can wait for its run (`cross-phase.md`).
    - Environment:
      - `APP_ENV=production`;
      - `MIGRATION_DATABASE_URL=postgres://herstelcoach_owner@db:5432/herstelcoach` with `MIGRATION_DATABASE_PASSWORD_FILE`;
      - `PUBLIC_BASE_URL`, `ADDRESS_HASH_KEY_FILE` and the mail settings with `SMTP_PASSWORD_FILE` — here and for the server, the settings `readMail` in `config.ts` requires for sending through a mail server: `MAIL_TRANSPORT` (`smtp`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` and `MAIL_FROM`, with `SMTP_USER`;
      - `PGHOST=db`, `PGUSER=herstelcoach_owner`, `PGDATABASE=herstelcoach` and `BACKUP_DIR=/backups`.
    - Volume: the host's backup folder (`BACKUP_DIR_HOST`) at `/backups`.
  - **`server`** — the server image, default command.
    - Depends on `cli` having completed successfully.
    - Environment:
      - `APP_ENV=production`, `HOST=0.0.0.0` and `PORT=3000`, set explicitly (H7);
      - `DATABASE_URL=postgres://herstelcoach_app@db:5432/herstelcoach` with `DATABASE_PASSWORD_FILE`;
      - `PUBLIC_BASE_URL`;
      - `SECOND_STEP_KEY_FILE` and `SECOND_STEP_KEY_ID`, `ADDRESS_HASH_KEY_FILE`;
      - the mail settings with `SMTP_PASSWORD_FILE`.
    - Health check: `node -e` with a `fetch` of `http://127.0.0.1:3000/api/health` that exits 0 only on status 200, every 10 seconds with a 5-second limit, 3 tries, after a start period of 30 seconds. Decision [2026-12-06][h]: the status alone.
    - Restart `unless-stopped`. `stop_grace_period: 30s`. No port.
  - **`proxy`** — the proxy image.
    - Ports `80:80` and `443:443`. Volumes `caddy-data:/data` and `caddy-config:/config`. Environment `SITE_ADDRESS`.
    - Depends on `server` being healthy.
    - Health check: `wget -q -O /dev/null http://127.0.0.1:2019/config/`, Caddy's admin endpoint inside the container; the image holds `wget` and the endpoint answers there (probed on the built image, 2026-12-15); every 10 seconds with a 5-second limit, 3 tries.
    - `cap_drop: [ALL]`, `cap_add: [NET_BIND_SERVICE]` and `security_opt: [no-new-privileges:true]`: the image runs as root, as the official one does, and needs nothing of root's but binding ports 80 and 443 (probed on the built image: it starts and serves so; `decisions.md`, entries [2026-12-15][c] and [2026-12-15][d]).
    - Restart `unless-stopped`.
  - **`restore`** — the server image, profile `restore`.
    - Entrypoint `["deploy/scripts/run.sh", "restore"]`. Restart `no`.
    - Depends on `db` being healthy, and on nothing else, so the migration does not run before it.
    - Environment `PGHOST`, `PGUSER`, `PGDATABASE` and `MIGRATION_DATABASE_PASSWORD_FILE`. Volume: the backup folder at `/backups`, read-only.
    - Its command is the backup's path alone. Its `/tmp` is the container's own writable layer, removed with the container (`--rm`): the dump's SQL lies there in plain text while the restore runs, on the same disk that holds the database's own files, so a `tmpfs` would hide nothing and would bind the size of a restore to the host's memory (`decisions.md`, entry [2026-12-15][d]).
  - `cli`, `server` and `restore` have `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]`: they run as `node` and need no capability. `db` keeps the image's defaults: its entrypoint starts as root and changes user.
  - `cli` and `restore` set no `working_dir` and no `user`: the entrypoint `deploy/scripts/run.sh` and the paths it starts `node` on resolve from the image's `/app`, and both run as the image's `node`. No service sets the service-level `read_only`; the read-only mounts stay. Neither is given `PGPORT` or `PGPASSWORD`: the port is the client's default, and the password comes from `run.sh`.
  - Every service logs through the `json-file` driver with `max-size: 10m` and `max-file: 3`, so logs cannot fill the host's disk.
- Every interpolated value is written `${NAME:?}`, so a value missing from the environment file stops Compose. No service has `build.args`. A Compose secret is defined for each file under `${SECRETS_DIR:?}`.
- `deploy/compose.local.yaml` changes only what differs from the host:
  - `APP_ENV=development` for `server` and `cli`. `SMTP_SECURE` is not set here: `compose.yaml` takes it from the environment file (`${SMTP_SECURE:?}`), as the guide has the owner fill it in, and `local.env` gives `false` (`decisions.md`, entries [2026-12-14][w] and [2026-12-15][d]).
  - The proxy's ports replaced (`!override`) by `127.0.0.1:${PROXY_PORT}:${PROXY_PORT}`, its site address being `http://localhost:${PROXY_PORT}`.
  - The mail viewer `axllent/mailpit` at a fixed version tag, with `MP_SMTP_AUTH_ACCEPT_ANY=1` and `MP_SMTP_AUTH_ALLOW_INSECURE=1` (both read in the image, v1.35.1, on 2026-12-15, and seen to take the server's login in a running stack), so the server's SMTP login is used as on the host. Its web port is published at `127.0.0.1:${MAIL_VIEWER_PORT}:8025`, restart `unless-stopped`, and it has a health check (`/mailpit readyz`), the log limits of every other service, `cap_drop: [ALL]` and `no-new-privileges:true` — it runs as root in its image and needs no capability (probed). `server` and `cli` depend on it.
- Environment files:
  - `deploy/local.env` (committed, no secrets):
    - `COMPOSE_FILE=compose.yaml:compose.local.yaml`;
    - `PROXY_PORT=8480`, `MAIL_VIEWER_PORT=8425`;
    - `SITE_ADDRESS` and `PUBLIC_BASE_URL` both `http://localhost:8480`;
    - `SECRETS_DIR=./secrets.local`, `BACKUP_DIR_HOST=./backups.local`, `DB_VOLUME=herstelcoach-local-db`;
    - the mail viewer as SMTP host with its port, `SMTP_SECURE=false`, `SMTP_USER=herstelcoach`, `MAIL_FROM=herstelcoach@localhost`, `SECOND_STEP_KEY_ID=1`.
  - `deploy/production.env.example`: every variable the production file requires, with placeholders under the reserved `.invalid` domain for addresses (`app.example.invalid`, `smtp.example.invalid`, `herstelcoach@example.invalid`), `SECRETS_DIR=/etc/herstelcoach/secrets`, `BACKUP_DIR_HOST=/var/backups/herstelcoach` and `DB_VOLUME=herstelcoach-db`.
  - Compose reads `deploy/.env`: the developer's copy of `local.env`, or the owner's filled-in copy of the example on the host. Both are git-ignored by the existing `.env` rule. Every Compose command, in the README and in the guide, is therefore run in `deploy/` and is the same on both machines.
- Root scripts:
  - `pnpm stack:init` runs `deploy/scripts/stack-init.sh`, which runs `generate-secrets.sh --local deploy/secrets.local` unless the six files are there, makes `deploy/backups.local/` (mode `0700`) when it is absent, so that the folder is the developer's and not one the Docker daemon made as root, and copies `local.env` to `deploy/.env` when that file is absent. It is the one command of H3.
  - `pnpm stack:up` runs `docker compose up -d --build --wait` in `deploy/`. It is the one command of H2.

**Secrets** (H3, H8). Six files:

| File | Given to | Read there as |
|---|---|---|
| `postgres_password` | `db` | root, by the image's entrypoint |
| `owner_db_password` | `db` (init), `cli`, `restore` | `postgres` (999); `node` (1000) |
| `app_db_password` | `db` (init), `server` | `postgres` (999); `node` (1000) |
| `second_step_key` | `server` | `node` |
| `address_hash_key` | `server`, `cli` | `node` |
| `smtp_password` | `server`, `cli` | `node` |

- On the host the folder is `/etc/herstelcoach/secrets`, owned by root, mode `0700`, so no other user of the host can open it. The files are owned by root with mode `0444`: readable by the container users that need them, writable by none of them. Compose mounts each file read-only into the services that list it. Docker resolves the host path as root, so the folder's mode does not stop the mount (Research findings, inferred; see #fm-linux-file-rights).
- `generate-secrets.sh [--local] <folder>`:
  - Refuses a folder that already holds any of the files, so a database's passwords are never replaced under an existing volume; refuses also a folder that holds anything else, and a path that is not a folder.
  - Creates the folder with mode `0700` — a folder that exists and is empty is taken, and set to `0700` — and writes each file with no trailing newline and mode `0444`: passwords as 64 hexadecimal characters and keys as 32 random bytes in base64, from `openssl rand`.
  - Asks for the mail password without echoing it. With `--local`, a random value is used instead, which the mail viewer accepts. A password that is empty or has white space before or after it is refused: the server reads the file trimmed.
  - Makes every value first, and only then the folder and the files, so a failure leaves no partial set. Refuses a symbolic link in place of the folder and an existing folder the caller does not own. Each file is created with mode `0444`.
  - Locally the folder is `deploy/secrets.local/`, which `.gitignore` lists.
- On the host the guide runs the same script with `sudo` and the host folder.

**Settings** (H8, H11), in `apps/api/src/config.ts`, *changed*.
- `DATABASE_PASSWORD_FILE` (server): when set, `DATABASE_URL` must carry no password. The file is read the way the `sign-in` phase reads its `_FILE` keys, and an empty one is refused. The password is set into the connection address, so `createAppPool` is unchanged. The production refusal of the local development password applies to the password from the file too.
- `MIGRATION_DATABASE_PASSWORD_FILE`: the same for `MIGRATION_DATABASE_URL`, in `loadHostConfig` and in `runMigrationCommand` (*changed*). The server refuses it as it refuses `MIGRATION_DATABASE_URL` (decision [2026-12-06][h]).
- `SMTP_PASSWORD_FILE`: the alternative to `SMTP_PASSWORD`; giving both is refused. It counts as the password in the rule that `SMTP_USER` and a password are accepted only together.
- The new production refusal: an address under `.invalid` in `PUBLIC_BASE_URL`, `SMTP_HOST` or the domain of `MAIL_FROM`. The message names the setting, never its value.
- One helper, `withPasswordFromFile(url, file)`, does the reading and setting for the two database addresses. A refusal is reported the way its caller reports any refused setting: the loaders name it among the settings they refuse together, and `runMigrationCommand`, which uses neither loader, writes its one line to standard error and returns 1.
- The root `.env.example` is unchanged: the new settings are optional and used only by the containers.

**Stopping the server** (H10), `startServer`, *changed*.
- After the first stop signal the server closes as now. If connections are still open 20 seconds later (`stopDeadlineMs`, a parameter defaulting to 20 000, which tests set short), it calls `server.closeAllConnections()`, which ends a request still being answered as it ends a stalled one (#fm-slow-client).
- `startServer`'s `onClosed` callback then runs; `serveApp` passes one that drains the background work before it ends the pool (`drainThenClose`; `phase-sign-in/design.md`, Clock and queue), and hands `stopDeadlineMs` on.
- Compose's 30-second grace period leaves 10 seconds for that. Work still running then is ended by the kill. An email lost that way — a password reset or a second-step setup link; an invitation is never queued — has no "resend": the person asks again, for a reset after 5 minutes. The wait for the queued work (`drainThenClose`) has no limit of its own, and gets none in this phase, nor a line counting the jobs left (`decisions.md`, entry [2026-12-14][v], item (3), answering the `[foundation/sign-in][task-9]` bullet of the open question "What the hosting phase must settle for the server process"). The guide says what a stop can lose.
- The same stop signal sent a second time ends the process at once, by the owner's ruling (`decisions.md`, entry [2026-12-11][l]); this change leaves that as it is.

**Proxy** (H9), `deploy/proxy/Caddyfile`:
- A global `servers` block:
  - `max_header_size 16KiB`;
  - `timeouts`: `read_header 10s`, `read_body 30s` and `idle 2m`.

  `read_body` is a total limit, chosen because no request in this feature carries more than a small JSON body. The feature that adds video uploads revisits it (see #fm-slow-client).
- The site `{$SITE_ADDRESS}`:
  - A site-level `header { defer … }` sets:
    - `Content-Security-Policy "default-src 'self'; frame-ancestors 'none'"`;
    - `Strict-Transport-Security "max-age=31536000"`;
    - `X-Content-Type-Options nosniff` and `Referrer-Policy no-referrer`;
    - `-Server`.

    The deferred form leaves exactly one value of each, the proxy's, also on `/api` (Research findings). An answer the proxy makes by itself is outside it: with the server stopped, the container check of 2026-12-15 got a 502 with an empty body, `Server: Caddy` and none of the four headers. Left so: the body is empty, every other answer of the host carries the headers, and giving the proxy's own errors a shape needs the `handle_errors` block this design leaves out (`decisions.md`, entry [2026-12-15][l]).
  - `handle /api/*` sets `header >Cache-Control no-store` and runs `reverse_proxy server:3000`.
  - `handle` serves the rest: `root * /srv`, `encode zstd gzip`, `try_files {path} /index.html`, `file_server`. The web app's files are compressed on the way out, for a phone on a slow connection; answers under `/api` are not, so that no answer holding a person's data is compressed together with anything a request could choose (`decisions.md`, entry [2026-12-15][c]).
- No `trusted_proxies`.
- No `log` directive and no `log_credentials` option, as this file has had none since the design was written; a text check now holds it. The proxy is never told to record requests, so neither the session cookie nor a request's body reaches a log through this file. Caddy still writes a line of its own for a request it could not hand on — the check saw one per failed request, with the visitor's address, the path and the request's headers — with the values of `Cookie` and `Authorization` written as `REDACTED` (a probe of the built image, Caddy 2.11.9, on 2026-12-15) — and the guide tells the owner to treat that log as personal data. Caddy's documentation of `log` says that, where requests are logged, the `Cookie`, `Set-Cookie`, `Authorization` and `Proxy-Authorization` headers are written as `REDACTED` unless `log_credentials` is set.
- An unset `SITE_ADDRESS` fails validation, so the proxy will not start without one.
- `/api` without a slash and a missing asset are answered with the entry page. This is accepted: the server's routes are all under `/api/`, and the entry page shows its not-found screen.
- When the server is down, Caddy answers `/api/*` with its own error, a 502 with an empty body (?), which the web app reads as `unexpected`, so it does not tell the user that the server cannot be reached. This is the limit the owner kept for Vite's proxy (`skeleton` branch, `decisions.md`, entry [2026-12-10][e]), and it holds on the host too. The proxy sets no limit on how many requests one visitor sends: Caddy's standard build has none, and a build with a module for it is left to a later version (`decisions.md`, entry [2026-12-14][v], item (1)); the guide names the gap. No `handle_errors` block gives that answer the app's error shape: the web app reads a code it does not know as `unexpected` all the same, so saying "cannot be reached" there needs the web app and the shared error codes, which this phase does not change (`decisions.md`, entry "[2026-12-10] — Hosting design: the planner's choices", item 11). What the first screen then shows depends on the `sign-in` phase's screens, which read the session on load (`phase-sign-in/design.md`); the container check records what Caddy answers and what that screen shows.

**Database init and rights** (H6), `deploy/db/init/10-roles-and-database.sh`, run by the image as `postgres` over the local socket, once, on an empty data volume:
- It first refuses, with exit status 1, a role's password file that is missing, cannot be read by `postgres`, or holds nothing but white space: psql would take a failed `cat` as an empty password and create a role without one, and the image never runs the script again on that volume.
- Its first statement is `set log_min_error_statement = panic`, so that a failing `create role` is not written to the log with the password in it.
- Through `psql -v ON_ERROR_STOP=1`, it reads the two role passwords with `\set owner_password \`cat /run/secrets/owner_db_password\``, so a password never appears in a process's arguments. The application role's password is read the same way.
- It creates both roles with the options `local-databases.ts` uses (`login nosuperuser nocreaterole nocreatedb noreplication nobypassrls`) and `PASSWORD :'…'`.
- It creates `herstelcoach` owned by `herstelcoach_owner`, connects to it, and includes `/herstelcoach/database-rights.sql`.
- `deploy/db/database-rights.sql` is the one statement of the database-level rights, used by the init script and the restore:
  - It takes the database's name from `current_database()` and the application role's name from the psql variable `app_role`.
  - It revokes `CONNECT` and `TEMPORARY` from `PUBLIC` and grants `CONNECT` to `herstelcoach_app`, and then raises unless that is the result: a role that may not change the rights only gets a warning from the revoke.
  - The owner role owns the database and needs no grant.
  - It revokes `TEMPORARY` from `PUBLIC` too, so the application role can make no temporary table: one made by it would have the server's connection check refuse every new connection (`open-questions-resolved.md`, "A temporary table made by the application role stops every new connection"; `decisions.md`, entry [2026-12-14][v], item (2)). The init script and the restore both follow it, and the local setup revokes the same right on the test and development databases, so that a mistake fails in the tests. The owner role owns each database and keeps the right.

**Backup** (H12), `deploy/scripts/backup.sh`:
- `set -eu`, `umask 077`.
- Checks that `pg_dump --version` reports 16.10 or later within major version 16, and stops otherwise, naming the version found. 16.10 is the release whose `pg_dump` and `pg_restore` mark a dump's SQL so that `psql` refuses meta-commands inside it (`\restrict`).
- Writes `pg_dump --format=custom` to `$BACKUP_DIR/.herstelcoach-<UTC stamp>.<process number>.partial`, then gives it the name `herstelcoach-<UTC stamp>.dump` with a hard link — which fails, where a rename would overwrite, when a backup of that name is there — and removes the partial file. A failed backup therefore never counts as one of the 14, and a trap removes its partial file when the script exits with an error; a run that was killed leaves its partial file, which a later run removes once it is a day old, so repeated failures cannot fill the disk. The backup folder must allow hard links (as built at Task 4; `decisions.md`, entry [2026-12-15]).
- Removes, among the names in the stamp format only, every backup beyond the newest 14 by name, which sorts by time — never the one it has just made, even when the clock is behind the newest name. A file of another name in the folder is neither counted nor removed.
- Prints the file's name and size.
- Run on the host as `docker compose run --rm -T cli backup`. `run.sh` sets `PGPASSWORD` from the owner role's password file for that process only.

**Restore** (H13), `deploy/scripts/restore.sh <file>`, run as the owner role. All in one script:
1. `set -eu`; checks that the tools report 16.10 or later within 16, as the backup does.
2. `pg_restore --file=<temporary file> <file>` writes the dump's SQL to a file in the container's own `/tmp`, removed on exit. A damaged or truncated backup fails here, before the database is touched.
3. It runs `psql -X -v ON_ERROR_STOP=1 --single-transaction`, with the two role names as psql variables, on the joined input:
   - `restore-check.sql`;
   - the dump's SQL;
   - `database-rights.sql`;
   - `end-sessions-and-links.sql`.
- `restore-check.sql` refuses, with a message naming the reason and before any change:
  - when the connection is not the owner role's own — the session's role and the current role are both the owner role, and it is no superuser — because everything that limits the dump's SQL rests on that SQL running as the owner role (security-reviewer, at Task 5; `decisions.md`, entry [2026-12-15][a]);
  - when the `public` schema holds any relation (Research findings' query);
  - when either role is missing;
  - when either role is a member of any role, so neither can hold, for example, the right to run programs on the database server, or when any role is a member of one of them;
  - when either role has role-level settings, or a setting is stored for this database (`pg_db_role_setting`);
  - when either role's attributes differ from the init script's — can log in, and not a superuser, not able to create roles or databases, to replicate or to bypass row-level security.

  The checks run in this order and the first that fails gives the message, so a test can show each reason with a role that differs in that one way.

  A refusal raises an error, which ends `psql` with a failure and rolls everything back.
- `end-sessions-and-links.sql` sets `ended_at = now()` where it is null in `public.sessions`, `public.invitations`, `public.password_resets` and `public.second_step_links`. It starts by setting `search_path` to `pg_catalog, pg_temp` and `row_security` to `off`, because the dump's SQL ran before it in the same session, and it ends with two checks that raise: a row of those four tables still without an `ended_at`, and `organisations` or a table with an `organisation_id` column that has row-level security off or no policy. The two checks catch a damaged or altered backup; a backup written to pass them can, since its SQL runs first and can end the transaction itself (#fm-tampered-backup).
- The whole restore is one transaction, so the database is either fully restored with the sessions and links ended, or unchanged. Replaying a dump's SQL through `psql --single-transaction -v ON_ERROR_STOP=1` is what `pg_restore --single-transaction --exit-on-error` does in one step (PostgreSQL's `pg_restore` documentation). The research probe ran the latter; H17's test runs the former.
- On the host: `docker compose run --rm -T restore /backups/<file>`, after `docker compose up -d db` on a new `DB_VOLUME`; the guide gives the steps.

**Host commands in containers.** `run.sh` starts `migrate` as `node apps/api/src/cli/migrate.ts`. It starts `setup` and `owner-recovery` with `node` on the entry file the root `cli` script names. It refuses, with exit status 1 and nothing started, a `backup` or `restore` when the owner role's password file is not named, cannot be read or is empty; `backup` takes no argument, and one given prints the list like an unknown command. It starts `backup` and `restore` as above: each script by a path with a slash from `run.sh`'s own folder, with `PGPASSWORD` from the owner role's password file and no other variable beginning with `PG` than `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE`, so that nothing left in the container's environment changes how the PostgreSQL client connects (`decisions.md`, entries [2026-12-15] and [2026-12-15][a]). The guide gives each as `docker compose run --rm -T cli <command> …`.

**Installable** (H15).
- `apps/web/web-manifest.ts` exports `webManifest()`, a Vite plugin, added to `webConfig`'s plugins. It serves `/manifest.webmanifest` from the development server and emits it into the build.
- The manifest:
  - `name` and `short_name`: `app.title` from `packages/shared/src/translations/nl.json` ("Herstelcoach" in both files today);
  - `lang: "nl"`, `start_url: "/"`, `display: "standalone"`;
  - `background_color: "#ffffff"`, and `theme_color` a constant in the plugin that its test holds equal to the brand token in `apps/web/src/styles/tokens.css` (the plugin parses no CSS);
  - icons of 192 and 512 pixels at `/icons/icon-192.png` and `/icons/icon-512.png`, purpose `any`.
- The manifest is in Dutch, the app's first language and that of `index.html`. A manifest is one file for every visitor, and the name is the same in both languages.
- `index.html` gains `<link rel="manifest" href="/manifest.webmanifest">` and `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`, a 180-pixel icon. It gains no `apple-mobile-web-app-title`, which would be text written into the page: iOS falls back to the page's title, which the app sets from the translation files.
- The three PNGs sit in `apps/web/public/icons/`. They are drawn from one source, `apps/web/icons/icon.svg`: a white "H" on the brand colour.
- No service worker.

**Hosting guide** (H14), `deploy/HOSTING.md`, in English, one section per topic H14 lists, every command written out in a block of its own:
- Renting an Ubuntu 24.04 host inside the EU; installing Docker Engine and the Compose plugin from Docker's apt repository; a firewall that allows 22, 80 and 443.
- Cloning the repository to `/opt/herstelcoach`; `sudo deploy/scripts/generate-secrets.sh /etc/herstelcoach/secrets`; copying the example to `deploy/.env` and filling it in.
- The DNS record; `docker compose up -d --build --wait`; checking health.
- `docker compose run --rm -T cli setup …` and the owner's invitation; what the commands' exit statuses mean (status 1 after `setup` can mean "made, email not sent", after which `owner-recovery` sends a new invitation).
- Choosing an EU email service and setting `SMTP_*`.
- A daily backup from root's crontab.
- Encrypting a copy before it leaves the host with `gpg --symmetric --batch --passphrase-file /root/herstelcoach-backup-passphrase`, a file owned by root with mode `0600`, so the passphrase never appears in a command line. The passphrase and the copy of `second_step_key` are kept in a password manager, never in the place the encrypted copies are kept. Copying only to storage inside the EU, and deleting off-host copies after 30 days, so data the app has removed does not live on in old copies.
- Restoring only a backup the owner made and kept: a restore replays the file's SQL as the owner role, so a file from anywhere else is not trusted input. A restore brings back data removed after the backup was taken; the guide says so, and the feature that adds the scheduled removals runs them again after a restore.
- Checking the backups: the daily job's output is written to a log file, and the guide gives the command that shows the newest backup's date, to be looked at weekly.
- Keeping a copy of `second_step_key` off the host, and never changing it or `SECOND_STEP_KEY_ID` once authenticator apps are set up.
- Six short paragraphs, each in the section it belongs to — one for the known gap of item (1) of `decisions.md`, entry [2026-12-14][v], and five for notes of the earlier phases under its item (3): the missing limit on requests per visitor as a known gap of this version; the usage line that says `pnpm cli` and the container's form of the same command; one server container and the limits everyone shares; the search of the server's log for `background job dropped` in the weekly check; an email service that answers within seconds; and the second-step key above.
- Restoring.
- `owner-recovery`: for an active owner it resets the second step, ends their sessions, clears their failed attempts and refuses a corrected address.
- Installing a new version: a backup first, then the host's own updates (`apt-get update`, `apt-get upgrade`), `git pull`, `docker compose pull --ignore-buildable`, `docker compose build --pull` and `docker compose up -d --wait`. What a stop does: 20 seconds in, the server closes every connection still open, so a request it is still answering fails; at 30 seconds Docker ends it, and an email still queued is not sent and the person asks again; the way out of a stop that hangs, at the price of the emails still queued — the stop sent a second time, as the owner's ruling has it (`decisions.md`, entry [2026-12-11][l]), and `docker compose kill server`, which works whatever a second signal does to a server that is its container's first process (not measured).

On a lost mailbox the guide says plainly what no command can do. Every way back into the owner's account passes through their mailbox: `owner-recovery` clears the second step, and a practitioner without a confirmed second step reaches its setup only through an emailed link (decision [2026-12-07][b]); for an owner who has not set a password yet, it sends a new invitation, to a corrected address if one is given. An active owner's address is not changed by the command. So an owner who has lost their mailbox must first regain it from their email provider. The owner chose this over extending the command (`decisions.md`, entry "[2026-12-10] — Hosting design: the planner's choices", item 6).

The guide also has a section "The container check", which names every step of the check below, in its order, so the owner can see what was proven on their computer before the host existed (H14).

**Host baseline in the guide.** Beyond the firewall:
- SSH login by key only, with password login switched off.
- Automatic security updates (`unattended-upgrades`).
- The provider's disk encryption where it is offered.
- That membership of the `docker` group is equal to root on the host, so only the administrator is in it.
- That ports Docker publishes bypass the firewall, which is why only the proxy publishes any; the Compose test holds that rule.
- That `local.env` is never copied to a host: it switches the app to development settings.

**Tests that run without Docker.**
- `deploy/compose.test.ts` (H16) runs `docker compose config --format json --profile '*'`. Compose needs no daemon for this. It runs on two configurations:
  - the production file with `production.env.example`;
  - the two files with `local.env`.

  It asserts:
  - *Both configurations:*
    - Compose accepts them.
    - The restore service is present and has a profile.
  - *The production configuration:*
    - The server is not given `owner_db_password` or `postgres_password`, nor `MIGRATION_DATABASE_URL`.
    - No service has build arguments.
    - No environment name ends in `PASSWORD` or `_KEY` except the `_FILE` names and `SECOND_STEP_KEY_ID`, and no environment value is an address carrying a password (`scheme://user:password@…`).
    - The server and `cli` have `APP_ENV=production`; the server has `HOST=0.0.0.0` and `PORT=3000`.
    - Only the proxy publishes ports.
    - `cli` and `restore` never restart, so a migration or a restore is never run again by Docker.
    - The start order is as stated: the server waits for `cli` to complete successfully, `cli` for `db` to be healthy, and `restore` for `db` alone.
  - *The local configuration:*
    - Every published port is bound to `127.0.0.1` and is none of 3000, 3100, 5432 and 5433.
    - The server and `cli` do not have `APP_ENV=production`.

  The same file holds two text checks against drift between files that must agree: the init script uses `roleOptions`, and the server Dockerfile names the `.nvmrc` version. The proxy's limits are checked by `caddy validate` at build and by requests in the container check.
- `deploy/backup-restore.test.ts` (H12, H13, H17):
  - It needs no superuser, so it runs on every `pnpm test`, where the superuser's address is not in the environment (the `skeleton` branch's decision [2026-12-07][d], and its setup test that runs again only where `DATABASE_ADMIN_URL` is exported). `pnpm db:test:setup`, which already runs as the superuser, also makes:
    - two databases owned by the owner role, `herstelcoach_backup_source` and `herstelcoach_backup_target`, beside the worker databases, which the test never touches;
    - three roles that cannot log in, for the refusals: `herstelcoach_check_member`, a member of `herstelcoach_check_nologin`; `herstelcoach_check_setting`, with a role-level setting (`ALTER ROLE … SET`); and `herstelcoach_check_nologin` itself, which differs from the init script's roles only in that it cannot log in.

    The setup also revokes `TEMPORARY` from `PUBLIC` on every database it makes, these two and the worker, browser-test and development databases alike. A test on the worker's database holds, on every `pnpm test`, that the application role is refused a temporary table and the owner role is not; the setup's own tests, run where the superuser's address is exported, hold it for every database of both targets and after a second run.

    The setup leaves the two databases empty; the test migrates the source itself. When any of them is missing, the test stops with a message that says to run `pnpm db:test:setup`, as a worker without its database does.
  - It empties a database before each use, as the owner role, which owns the database: it first refuses unless `current_database()` is one of its two names, then drops the `public` schema and every other schema the owner role owns, and creates `public` again as a new database has it — owner `pg_database_owner`, `USAGE` for `PUBLIC` and its standard comment. A probe on 2026-12-10 against PostgreSQL 16.15 showed that the owner role, without the right to create databases, can drop and recreate `public` so, and that the schema's owner and rights then equal those of a new database. The `PG*` variables of every script it runs are set by the test, never taken from the developer's shell.
  - It migrates the source and fills it with the factories, for two organisations, including open sessions and links. The factories write through the worker's owner connection, so `databases.ts` gains one way to point that connection at the source database, by one function that takes no database name: the name is the constant in `local-settings.ts`. It refuses a process that is not a Vitest worker and one that is a browser-test worker, and it throws when an owner connection to another database already exists, where `useBrowserTestDatabase` keeps the one there is. The test closes its connections when it ends. `sign_in_attempts` has no factory; the test writes its rows.
  - What the test needs from the server's `src` — `expectedSchema` for the catalogue rules, and the session check as the application role on the restored database — reaches it through `apps/api/test-support`, as everything the browser tests use does; the exports of `apps/api/package.json` are not widened. `schema-catalogue.ts`, which holds `checkSchema`, also gives out `expectedSchema`. A new file there, `session-check.ts`, holds one function that takes a database's name, a session token and a clock and answers whether the server's session check lets the token in — the clock because the factories' sessions expire on a fixed date; it refuses every name that is not a worker database, the browser tests' database or one of the two backup databases, the development database among the refused; it makes its application-role connection by that database's name from `local-settings.ts`, never through `workerAppPool`, and has a test of its own on the worker's database. `databases.ts` gains Task 4's one function and nothing for this.
  - It runs `backup.sh`, then `restore.sh` into the emptied target, both as the owner role through the standard variables.
  - It compares every row of every table, except the `ended_at` of the four tables the restore ends. It runs the schema checks' catalogue rules on the restored database. It asserts that every session and link is ended, and that a session token from the source is refused by the server's session check (`sessionResolution`) on the restored database.
  - Refusals:
    - The restore into the restored database again, which holds tables, is refused and nothing changes.
    - `restore-check.sql` is run on its own on a database emptied for it, with `app_role`, and then `owner_role`, naming each of the three check roles in turn, and a name that does not exist. Each is refused, and the message names its own reason: membership, the setting, the attributes, and the missing role. The two fixed role names stay untouched for the other test workers.
    - A failure inside the load: the emptied target is given beforehand a schema outside `public` that the dump also creates (the migration runner's own), so the check passes and the load stops on it, with the load's own "already exists" and none of `restore-check.sql`'s reasons; afterwards the target holds no relation in `public` and its database-level rights are unchanged (#fm-restore-partial).
    - A failure after the load: a wrapper named `psql`, first on `PATH`, adds a failing statement after `end-sessions-and-links.sql`; the restore fails and the target holds no relation in `public`. The case above fails among the dump's first statements and would pass without the single transaction; this one would not.
    - The attribute check is held to `roleOptions` by a text check, as the init script is: `restore-check.sql` compares each of the six attributes `roleOptions` names, with the value it gives.
  - A fifteenth backup leaves the newest 14, each with mode `0600`; the older files are placed beforehand under distinct stamps, because a backup's name has a resolution of one second.
  - It needs the PostgreSQL 16 client tools on `PATH`; the scripts' version check names the problem if they are not.
- When the Docker client is missing, `compose.test.ts` fails with a message naming it; it does not skip.
- Both run in a new Vitest project, `deploy`: Node environment, `deploy/**/*.test.ts`, part of `pnpm test` and not of `pnpm test:fast`. `deploy/tsconfig.json` is added to the root project references, so `pnpm typecheck` covers them. `deploy/` is a private workspace package (`@herstelcoach/deploy`, listed in `pnpm-workspace.yaml`), as `e2e/` is: the root `node_modules` holds only the tools, so nothing under `deploy/` would otherwise resolve Node.js's types or `@herstelcoach/api/test-support/…`.
- `apps/web/web-manifest.test.ts` (web project): the plugin's output has each field, the name equals `app.title` in `nl.json`, and the theme colour equals the brand token.
- `e2e/installable.spec.ts` (H15) runs against the browser tests' running app. It fetches the manifest and checks each field. It finds the page's links to the manifest and the iOS icon, and no `apple-mobile-web-app-title`. It fetches both icons and reads each PNG's width and height from its header. It checks that `navigator.serviceWorker.getRegistrations()` is empty.

## Data model

No table changes. What the phase stores outside the database:
- Database-level rights on `herstelcoach`: `CONNECT` and `TEMPORARY` revoked from `PUBLIC`, and `CONNECT` granted to `herstelcoach_app` (`database-rights.sql`). On the local test and development databases the setup revokes `TEMPORARY` from `PUBLIC` as well.
- Backup files: `herstelcoach-<YYYYMMDDTHHMMSSZ>.dump`, PostgreSQL custom format, mode `0600`, in the host's backup folder. They are copies of the whole database, outside the record, and the newest 14 are kept (`decisions.md`, entry "[2026-12-10] — Hosting design: the planner's choices"; Key rule 3).
- The six secret files above, and the proxy's certificates in the `caddy-data` volume.

## External-system contracts (only when integrating new external systems)

- **Docker Compose** (5.7.1 probed at the design; the owner's computer had v5.4.0 on 2026-12-15, and what Tasks 6 to 8 read from Compose's own output was read from that version): file-based secrets, profiles, `depends_on` conditions, `!override`, `config --format json`; the spec's Research findings, Compose. Setting `COMPOSE_FILE` in `.env` is from Compose's documentation of its predefined environment variables, and was seen to hold with v5.4.0 on 2026-12-15: run in `deploy/` with no file named, Compose read both files from `COMPOSE_FILE` in `deploy/.env`. It is shown in the container check, where the guide's commands run in `deploy/`.
- **`postgres:16` image**: `POSTGRES_PASSWORD_FILE`, init scripts as `postgres` on an empty volume, the socket-only first start; the spec's Research findings, Compose.
- **PostgreSQL 16 tools**: `pg_dump -Fc`, `pg_restore --file`, `psql --single-transaction -v ON_ERROR_STOP=1`; PostgreSQL 16 documentation and the spec's Research findings, Backup and restore.
- **Caddy 2** (2.11.9 probed): the `servers` options, `header` with `defer` and `>`, `handle`, `try_files`, `reverse_proxy`; the spec's Research findings, Proxy. The admin endpoint used by the health check is Caddy's default `localhost:2019` (Caddy documentation, "Admin API") (?). It is shown in the container check.
- **Mailpit**: the SMTP port 1025 and web port 8025 are from its documentation; the two settings that accept any login without TLS were read in the image and seen working in a running stack on 2026-12-15. Both are shown again in the container check.
- **Web app manifest**: Chrome's install criteria and the iOS fallbacks; the spec's Research findings, Installable.

## Verification ground truth

**The container check (H18 and the spec's Verification line)** — a real-system exercise on the owner's computer with Docker Desktop. One linear run, its steps in this order. Each records what it observed.
1. `pnpm stack:init`, then `pnpm stack:up` in a clean checkout, a fresh clone in a folder of its own. The command returns with `db`, `server`, `proxy` and the mail viewer healthy, and `cli` exited with 0. A query as `postgres` in the `db` container shows the database-level rights the init script set.
2. The images:
   - A listing inside each shows no `*.test.ts` file outside `node_modules` (zod and pg-protocol publish test files inside their packages, which the install brings along; `decisions.md`, entry [2026-12-15][c]), no `test-support` folder, no `.env`, no secrets file and no `.git` folder.
   - The server image's user is not root, and `pg_dump --version` and `pg_restore --version` report 16.
3. Ports: `docker compose ps` shows only `127.0.0.1` bindings, on 8480 and 8425.
4. Through the proxy:
   - `GET /api/health` answers 200 with the database reachable.
   - The responses to `/` and to `/api/health` carry exactly one of each header of H9, and `/api/health` carries `Cache-Control: no-store`.
   - A request with a 20 KiB header is answered 431.
   - The content type of `/manifest.webmanifest` is recorded; one of the web app's script files asked for with `Accept-Encoding: gzip` comes compressed, and `/api/health` asked the same way does not.
   - With the server stopped (`docker compose stop server`), `/api/health` is answered by the proxy with a status, headers and body that are recorded (whether `X-Content-Type-Options` is there and `Server` is still removed among them), and what the app's first screen shows on a reload is recorded, with what the proxy's own log then holds; `docker compose start server` brings the server back healthy.
5. The production refusal: the server image is started on its own with `APP_ENV=production`, the example file's addresses, and generated keys and passwords. It exits with a message naming `PUBLIC_BASE_URL`.
6. The guide's command `docker compose run --rm -T cli setup …`, as written, run in `deploy/`.
   - One email to the owner's address is in the mail viewer (its API).
   - Its link opens the invitation screen. After a password is set, the second-step setup screen shows its code.
   - A code computed from the secret the screen shows is confirmed, the ten recovery codes are shown once and marked as saved, and the owner lands on the client list.
   - The owner invites one address twice; the database's log, read afterwards, holds the error and not the address.
7. Chromium, in full headless mode with a persistent context, on the local address: `Page.getInstallabilityErrors` returns none, and no service worker is registered.
8. Backup and restore:
   - `docker compose run --rm -T cli backup`.
   - `docker compose down`, then `DB_VOLUME` changed in `deploy/.env` to a new name.
   - `docker compose up -d db`, then `docker compose run --rm -T restore /backups/<file>`, then `docker compose up -d --wait`.
   - The owner signs in again with the password and a code and lands on the client list. The cookie kept from step 6 is answered "not signed in".
   - Once, before the restore: the database started on a throwaway volume with an empty password file for the application role. The init refuses; what the container and a second start then do is recorded.
9. Every other guide command that can run against the local stack is run once as written: `owner-recovery`, the health check, the logs, the update commands, the stop commands and the restart after a changed secret. Each is recorded.

Precondition: a Docker daemon, which the owner's computer has (`decisions.md`, entry [2026-12-10]).

What it cannot show, which `.ndf/project/testing.md` records under Known testing gaps (H19):
- HTTPS on a real domain name.
- Linux file ownership on bind mounts (#fm-linux-file-rights).
- The production configuration running with real settings: step 5 shows only that it refuses the placeholders.

## Failure modes

- **The backup does not restore** {#fm-backup-unrestorable}. The round-trip test restores a full backup on every `pnpm test`. The container check restores one through a new volume. A damaged file fails at `pg_restore --file`, before the database is touched.
- **A restore into the wrong database or with wrong roles** {#fm-restore-wrong-target}. `restore-check.sql` refuses a connection that is not the owner role's own, tables already present, a missing role, a role with other attributes, a role that is a member of another role or has members, and a role with role-level settings or a setting stored for the database, inside the transaction, before the dump's first statement.
- **A restore half done** {#fm-restore-partial}. One transaction with `ON_ERROR_STOP`: all or nothing, including the ending of sessions and links.
- **A restored database brings old sessions back** {#fm-restore-old-sessions}. The restore ends every session and open link in the same transaction.
- **A secret in an image, an environment value or the wrong container** {#fm-secret-leak}:
  - `.dockerignore` keeps secrets and `.env` out of the build.
  - The Compose test fails on build arguments, on password-like environment names and on the server holding the owner's or superuser's secret.
  - The image listing in the container check confirms it.
- **The server starts with development settings in production** {#fm-dev-settings}. `APP_ENV=production` is set in the production file and tested. The server refuses the example file's placeholders and the development password.
- **A missing setting** {#fm-missing-setting}. Every value the production file interpolates is required (`:?`), so Compose stops and names it.
- **The init script's roles differ from the local ones** {#fm-role-drift}. A text check holds the init script to `roleOptions`. The server's role check refuses a wrong application role on its first connection.
- **Linux file rights on the host** {#fm-linux-file-rights}. Docker Desktop shares files with its own mapping of owners and modes, so the container check cannot show that `postgres` (999) and `node` (1000) can read the secrets, or that `node` can write the backup folder, on Linux. The guide gives the exact `chown` and `chmod` commands: the secrets as described, and the backup folder owned by 1000 with mode `0700`. Its health check step catches a server that cannot read its password, because the server would not start. The init script refuses a role's password file that `postgres` cannot read, where psql would have made the role without a password; after a first start that failed so, the new volume is removed before trying again, because the image does not run the script a second time (`decisions.md`, entry [2026-12-15][f]).
- **A slow client** {#fm-slow-client}. The proxy limits header size and the time to send headers (10 seconds) and body (30 seconds). The server also cuts off connections still open 20 seconds into a stop. The cut does not tell a stalled client from a slow answer: a request the server is still answering then is ended with its connection (the test "given no deadline, closes the connections left open 20 seconds after the stop signal, and calls onClosed once, after they have closed" in `server.int.test.ts` cuts one whose handler is waiting). Its client sees a failure, and the handler runs on without its connection: a database statement it makes after the pool has closed fails and is logged by its class, and a job it queues after the queue has emptied is still taken — `run` in `background.ts` has no closed state. A second-step setup link's job only sends, so its email is sent or lost with the process, whichever comes first; a password-reset job looks the account up and stores its link inside the job (`requestReset` in `password-reset.service.ts`), so, taken after the pool has closed, it fails at its first statement, is logged as a failed background job and sends nothing. Accepted for a stop that has already waited 20 seconds; security-reviewer's reading of the transaction code on `[foundation/hosting][task-2]`, not exercised by a test, is that a change is committed before its answer is sent, so a cut request is either committed whole or not at all. Caddy cannot cap the number of connections. The server's cap on simultaneous password checks remains its protection against being kept busy (`cross-phase.md`, Sign-in).
- **A busy pool marks the server unhealthy** {#fm-busy-health}. Docker does not restart a container for a failing health check. The restart policy acts only when the process exits.
- **Logs fill the disk** {#fm-log-growth}. Each container's log is capped at three files of 10 MB.
- **The secrets are regenerated under an existing volume** {#fm-secrets-regenerated}. `generate-secrets.sh` refuses a folder that already holds them. The README says that a local reset removes the volume and the folder together.
- **Backups silently stop** {#fm-backups-stop}. A failed run removes its partial file — a killed one's stays, under a name that begins with a dot, until a run finds it a day old — and does not count as a backup, so the newest file's date shows when backups last worked; the guide's weekly check reads it. Monitoring and alerts are out of scope.
- **A tampered backup** {#fm-tampered-backup}. The restore replays the file's SQL as the owner role, which owns every table and could disable row-level security. The design treats a backup the owner made and kept encrypted as trusted, and says so in the guide; `psql` refuses meta-commands inside the dump's SQL (16.10 or later), the restore refuses any connection but the owner role's, and it refuses roles with memberships or settings that would widen what that SQL can do. After the load it checks that every session and link is ended and that every organisation table still has row-level security and a policy; those checks are a tripwire, not a barrier, since the file's SQL runs before them in the same session.
- **Version 17 tools are first on a developer's `PATH`** {#fm-tool-version}. Both scripts check for 16.10 or later within version 16 and name the version they found.
- **The certificate volume is lost** {#fm-certificates}. Caddy obtains new certificates. The guide says not to remove the `caddy-data` volume, because of the issuer's rate limits.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: which email service the real host uses (deferred). The question of temporary tables is settled: `database-rights.sql` and the local setup revoke the right (`decisions.md`, entry [2026-12-14][v], item (2)). Also settled, in the open question "What the hosting phase must settle for the server process", what the host's proxy answers for a server that is down, which Proxy (above) settles. The impact analysis's items left for this design are settled above:
- `config.ts` and `loadHostConfig`: Settings.
- `server.ts`: Stopping the server. `HOST` and `PORT` are unchanged and set explicitly.
- `index.html` and the translations: Installable.
- The environment examples: a separate file in `deploy/`; the root `.env.example` is unchanged.
- `.gitignore`: `deploy/secrets*/` and `deploy/backups*/`.
- `README.md`: the two stack commands, the ports and the local reset; how the host commands run in the stack and where its emails are; the warning on `SMTP_SECURE=false` outside production; and, with the records task, the two tools in "Install the tools".

The new test project's needs are recorded by the phase's record task (H19): `.ndf/project/testing.md` (the tier table and Test infrastructure setup) and `CLAUDE.project.md` (Required tooling) gain the Docker client, the PostgreSQL 16 client tools, 16.10 or later, and `script` of util-linux, for `pnpm test`, and so does the README's "Install the tools"; the README says to run both setup commands, `pnpm db:test:setup` and `pnpm db:dev:setup`, again once: the first for the backup test's databases and roles, and both for the revoke of `TEMPORARY` (`decisions.md`, entry [2026-12-14][v], item (2)). `backup-restore.test.ts` needs a database without the `.int.test.ts` name; the project split is what keeps it out of `pnpm test:fast`.
