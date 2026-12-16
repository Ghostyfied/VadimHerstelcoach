# Spec: foundation — phase hosting

The last of the feature's four phases. The whole feature's requirements,
numbered 1 to 36, are in `cross-phase.md` (Spec); this phase's own requirements
are numbered H1 to H19 and each says which of those it serves. Where the two
differ, `cross-phase.md` governs. This phase builds on the three phases before it
(`phase-skeleton/`, `phase-sign-in/` and `phase-people-and-teams/`, each with its
`spec.md` and `design.md`). When this plan was written the skeleton was being
built (13 of its 17 tasks done, on its own branch) and the other two were
planned, not built. The phase is built in a session on the owner's own computer,
which runs Docker Desktop, so the container check runs as part of the build
(`decisions.md`, entry [2026-12-10]).

## Problem

After the first three phases the app runs only as `pnpm dev` processes on a
developer's machine, next to a database the developer installed. Nothing
packages it for a server, nothing lets a phone add it to its home screen,
nothing backs the database up, and the owner has no instructions for putting it
on a host. A backup that has never been restored may not restore, and a lost
disk would then lose every client's record. This phase builds the containers,
the production setup, backup and restore, the hosting guide and the
installable app, and proves them together once on a machine with Docker.

## Requirements (P1)

**The images** — serves requirements 2 and 3.

- **H1.** The repository builds two images. The *server image* runs the server from its TypeScript source on the Node.js version `.nvmrc` names, keeps the workspace layout (`cross-phase.md`, Research findings, "Project structure"), holds the production dependencies only, holds no test file of the project — no `*.test.ts` file outside `node_modules`, where two libraries ship test files of their own, and nothing from `apps/api/test-support` — runs as a user that is not root, and also holds the PostgreSQL 16 client tools the backup and restore scripts need. The *proxy image* holds the web app's built files and the proxy configuration on the `caddy:2` image. Neither image holds a secret, the environment file or a `.git` folder.

**Local containers** — serves requirement 2.

- **H2.** One command, given in the README, starts the database, the migration, the server, the proxy and the mail viewer on a developer's machine. The app is reached on a local address over plain HTTP through the proxy, as on the host apart from what H3 lists. The emails the server and the host commands send land in the mail viewer.
- **H3.** The local override — the file `compose.local.yaml` together with the settings file `local.env`, which carries the addresses and the mail settings — sets what differs from the host: `APP_ENV=development`; a `PUBLIC_BASE_URL` of `http://localhost:` followed by the proxy's local port — the address the README tells the developer to open, because the cross-site request check compares it with the browser's `Origin`; the proxy's site address written with `http://`; and SMTP to the mail viewer without TLS. Its secrets are files in a folder that git ignores, which one command given in the README fills with freshly generated values and gives the file rights H8 asks for; none is committed, and the production example's placeholders are not used. The refusals that `APP_ENV=production` makes therefore do not apply locally; the `sign-in` phase's tests cover them.
- **H4.** Every port the local stack publishes is bound to the machine itself (`127.0.0.1`) and is set in the environment file. The defaults avoid 3000, 3100, 5432 and 5433, which other software or the project's own development database holds on the owner's machine. The database publishes no port.

**Production files** — serves requirement 3.

- **H5.** A production Compose file for one Ubuntu 24.04 machine runs the services `cross-phase.md` (Design, Deployment files) names: the database (`postgres:16`, a data volume, no published port) with an init script that creates the two roles; the one-shot `cli` service on the owner role, used for the migration, the two host commands and the backup; the server (no published port); the proxy (ports 80 and 443, a volume for its certificates); and the restore service, which `docker compose up` never starts. The server starts after the migration has completed, the migration after the database answers on its network address. The local stack is this file plus a local override (H2, H3), not a second copy.
- **H6.** The init script, which runs once when the database's data volume is new, creates `herstelcoach_owner` and `herstelcoach_app` with the attributes `cross-phase.md` (Design, Data model, Roles) and `phase-skeleton/spec.md` (S7) require and with their passwords from their secret files, creates the application's database owned by the owner role, and sets the database-level rights the design names on it. The server's own role check passes on its first connection.
- **H7.** The server and the `cli` service run with `APP_ENV=production` (`decisions.md`, entry [2026-12-07][c]). The server is told explicitly the address and port it listens on inside the container network, so no unrelated variable in its environment changes them.
- **H8.** Every secret — the database superuser's password, the two roles' passwords, the key that encrypts authenticator secrets, the key that hashes sign-in addresses and the mail server's password — is kept in a file on the host outside the repository, in a folder that only the host's administrator can open. Each file can be read by the container users of the services it is given to, can be changed by none of them, and cannot be read by any other user of the host. Compose mounts a secret file with the host file's owner and mode, and one file can be shared by containers that run as different users — the owner role's password by the database service and `cli`, for example (Research findings, Compose). The owner, group and mode that achieve this are the design's. Each secret is given only to the services that use it: the roles' passwords to the database service, whose init script creates the roles with them, and each to the services that log in as that role; the superuser's to the database service only (the restore runs as the owner role; Research findings, Backup and restore). None is a build argument, and none is written into an image or the repository. The server is never given the owner role's or the superuser's password.
- **H9.** The proxy configuration does what `cross-phase.md` (Design, Deployment files) says — `/api/*` to the server with the path unchanged, everything else from the built files with a fallback to the entry page, the response headers listed there on every answer the app or the server gives (an answer the proxy makes by itself, such as its 502 while the server is down, carries none of them; `decisions.md`, entry [2026-12-15][l]), no trusted proxies — and, in addition, limits the size of a request's headers and the time a client may take to send a request's headers and body, so a slow client cannot hold a connection open for long. It compresses the web app's built files on the way out, and no answer under `/api` (`decisions.md`, entry [2026-12-15][c]). The proxy does not cap the number of open connections: Caddy has no option for it (Research findings), and the cap on simultaneous password checks (`cross-phase.md`, Design, Sign-in) stays the server's protection against being kept busy.
- **H10.** The containers restart after a crash or a reboot of the host. A failing health check does not restart the server, because the health check shares the database connections with real work and answers "unreachable" when they are all busy. A stop gives the server time to finish the background work it drains before it exits (`cross-phase.md`, Design, Emails).
- **H11.** An example environment file names every setting the production files read, with a placeholder for each value the owner must choose and no working secret. The server refuses the placeholders in production, as the `sign-in` phase's settings refuse the development keys.

**Backup and restore** — serves requirement 3.

- **H12.** The backup command, run in the `cli` service as the owner role, writes one dated file of the whole database to a backup directory on the host's own disk, readable by its owner only, and keeps the newest 14 files, removing older ones. It reads only the standard PostgreSQL connection variables and the backup directory, so the same script runs against any PostgreSQL in a test.
- **H13.** The restore command loads a backup file into the application's database while that database is still empty: on the host, on a new data volume, after the init script (H6) has made the two roles and the empty database. It refuses, changing nothing, when the database already holds tables, or when either role is missing or has other attributes than H6 gives it; it stops at the first error, so a failed restore leaves the database as it was. Afterwards the database-level rights are those H6 sets, and every session and every open invitation, password-reset and second-step setup link is ended, so a restored database brings none of them back to life. It reads only the standard connection variables and the file's path. On the host it runs in the restore service, which `docker compose up` never starts.

**The hosting guide** — serves requirement 3.

- **H14.** A hosting guide in `deploy/` that a non-programmer can follow, step by step, with every command written out: what kind of host to rent (Ubuntu 24.04, inside the EU) and what to install on it; generating the secrets files and filling in the environment file; pointing a domain name at the host; starting the app and checking that it is healthy; running the setup command and completing the owner's invitation; choosing and setting an email service that keeps data inside the EU; scheduling the daily backup, encrypting a backup before it leaves the host, and copying it only to storage inside the EU; keeping a copy of the authenticator-secret key off the host; restoring a backup; running `owner-recovery`, including what to do when the owner's mailbox itself is lost; and installing a new version of the app. It names every step of the container check (H18).

**Installable** — serves requirement 34.

- **H15.** The web app has a manifest with a name, a short name, a start address, a standalone display mode, the brand colour, and icons of 192 and 512 pixels that the app serves itself; `index.html` links it and gives an icon for iOS. The app registers no service worker and caches nothing for offline use. The name shown under the icon comes from the translation files (Key rule 6).

**Checks that run without Docker** — serves requirements 2 and 3.

- **H16.** A test over the Compose configuration, as Compose itself resolves it, checks two configurations. The production file alone fails the test when: the server is given the owner role's or the superuser's password; a secret is a build argument or an environment value rather than a file; the server or the `cli` service lacks `APP_ENV=production`; the restore service would start with `docker compose up`; a service other than the proxy publishes a port. The production file with the local override fails it when: a published port is not bound to `127.0.0.1`, or is 3000, 3100, 5432 or 5433; the server or the `cli` service runs with `APP_ENV=production`. Both configurations are valid to Compose.
- **H17.** A backup taken with the backup script and restored with the restore script into an empty database reproduces every row of every table — except, in `sessions`, `invitations`, `password_resets` and `second_step_links`, the column that records a row's end, which the restore sets — and the schema checks pass on the restored database. Separately, the test shows that every session and link open before the backup is ended after the restore and refused, and that the restore refuses, changing nothing, a database that holds tables and a role that is missing or has other attributes. The test runs against the local PostgreSQL 16 the integration tests use.

**The container check** — serves requirements 2, 3 and 34, and the feature's close-level verification.

- **H18.** On the owner's computer, with the local stack: every container reports healthy; the health route reports the database reachable; after the setup command, one email to the owner's address is in the mail viewer; its link opens the invitation screen; the second-step setup screen shows its code; after setting a password and confirming a code the owner lands on the client list; Chromium reports the app installable and no service worker registered. Then a backup is taken with the backup command; the database is started on a new data volume, which the init script prepares; the restore command loads the backup into it; the rest of the stack is started; the owner signs in again, and the session from before the backup is refused. This is run once, during the build, and its result is recorded.
- **H19.** The project's records say what this phase built: the container check recipe in `.ndf/project/testing.md` gains the steps of H18 and is marked `proven` once H18 has run, and the "Containers" entry under Known testing gaps says what is now covered; the README gives the local stack's command and its ports; the system map's Deployment section describes the shipped files.

## Requirements (P2 — nice-to-have)

None.

## Out of scope

- Renting a host, registering a domain and choosing the email service; the owner does these later with the guide. HTTPS on a real domain name can only be seen then.
- Copying backups off the host automatically, and monitoring or alerts.
- An automated build or deployment pipeline; a new version is installed by hand, as the guide says.
- Offline use and push notifications (`.ndf/project/project.md`).

## Success criteria

- **Images (H1).** Inside each built image, a listing shows no `*.test.ts` file outside `node_modules`, no `test-support` folder, no `.env` file, no secrets file and no `.git` folder; the server image runs as a user other than root and holds `pg_dump` and `pg_restore` of major version 16.
- **Local stack (H2, H3, H4).** The README's one command brings every service to healthy; the app answers on the local address; an email sent by the setup command appears in the mail viewer; no published port is bound beyond `127.0.0.1`, and none is 3000, 3100, 5432 or 5433.
- **Production files (H5–H11).** The Compose configuration test (H16) passes. The init script's roles pass the server's role check on its first connection in the container check. The server started with one of the example file's placeholder addresses (under `.invalid`) refuses to start and names the setting. `caddy validate` accepts the proxy configuration, and a request through the proxy shows each header of H9; a request for one of the web app's files that offers to take it compressed gets it compressed, and one for `/api/health` does not; a request whose headers exceed the limit is refused by the proxy.
- **Backup and restore (H12, H13, H17).** The round-trip test passes, with its separate checks of the ending of sessions and links and of the restore's refusals; a fifteenth backup removes the oldest; a backup file is readable by its owner only.
- **Guide (H14).** Each topic H14 lists has its own section, and each command in the guide that can run on a local stack is run once during the container check exactly as written.
- **Installable (H15).** A browser test finds the manifest with each field H15 lists, both icons served by the app at their sizes, the name matching the translation files, and no service worker registered.
- **Container check (H18).** Run once on the owner's computer; its result is recorded with the task that runs it.

**Verification:** real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), in its extended form (H18), run once during the build in the session on the owner's computer.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: which email service the real host uses (deferred until the owner sets up the host).

Two open questions recorded on the `skeleton` phase's branch, which reaches this branch when that phase merges, bear on this phase. "What the hosting phase must settle for the server process" is answered by H1, H7, H9 and H10, except its cap on the number of connections, which Caddy cannot set (H9). "A temporary table made by the application role stops every new connection" is settled: the right to make temporary tables is revoked from `PUBLIC` on the hosted database, by the init script (H6) and again by the restore (H13), and on the local test and development databases by the local setup (`decisions.md`, entry [2026-12-14][v], item (2)).

## Assumptions (M+ only)

Load-bearing: if one of these is wrong, the approach changes.

- **A check passed under Docker Desktop on the owner's computer shows the production files work on the Ubuntu host**, except HTTPS on a real domain name, the owners and modes of files shared with the containers, which Docker Desktop maps its own way, and the production settings with real values (`design.md`, Verification ground truth).
- **The server runs in its container straight from its TypeScript source** on the `node:24-slim` image, as long as the image keeps the workspace layout (`cross-phase.md`, Research findings).
- **A backup restored into an empty database brings back everything**, provided the two roles exist and the database is owned by the owner role before the load; the restore then sets the database-level rights again, because a restore into an existing database does not bring them back. Research checks both.
- **Nothing is deployed to a real host in this phase.**

Decisions from Clarify:

- *Locked (the owner):* the phase is built in the session on the owner's computer, which runs the container check (`decisions.md`, entry [2026-12-10]).
- *Discretionary (the planner's):* the guide is written in English, like the README and the rest of the project's documents; the backup keeps the newest 14 daily files; the local stack's default ports.
- *Deferred:* the email service for the real host (`open-questions.md`).

## Research findings (when Research ran)

Taken on 2026-12-10. "Probe" means run this session in a throwaway directory or
database outside the repository, removed or dropped afterwards. The findings of
`cross-phase.md` (Spec, Research findings) on containers, Compose, the proxy and
backup were read first and still hold; these add to them.

**Images**

- `node:24-slim`, built 2026-12-09 with Node.js 24.24.0, is based on Debian 12 (bookworm) and runs as the user `node`, uid 1000 (read from the image index on the `mirror.gcr.io` mirror; Docker Hub refused with a rate limit). Debian 12's own repository offers PostgreSQL client 15; client 16 (16.16) comes from the PostgreSQL project's apt repository (`bookworm-pgdg`), installed by the steps on postgresql.org's Debian download page.
- PostgreSQL 17's tools do not fit a 16 server: `pg_dump` 17 writes `SET transaction_timeout = 0;`, which a 16 server refuses, so `pg_restore --exit-on-error` 17 into 16 stops; and `pg_restore` 16 cannot read a custom-format file made by 17 ("unsupported version (1.16) in file header"). (Probe with the 17.12 tools against PostgreSQL 16.15, and the REL_17_STABLE source.) The backup and restore tools must be version 16.

**Compose**

- A file-based secret is bind-mounted read-only at `/run/secrets/<name>`, keeping the host file's owner and mode; Compose ignores `uid`, `gid` and `mode` for a file-based secret outside swarm (Compose file reference, "secrets", and the docker/compose source, `buildContainerSecretMounts`). A file readable only by root on the host is therefore unreadable to a container user such as `node` (uid 1000) or the database image's `postgres` (uid 999) — inferred from how bind mounts work; no container could be started here. For the same reason, a folder on the host that only its administrator can open should not stop a container reading a file mounted from it, because the daemon resolves the path; also inferred, not run.
- `docker compose config` (Compose 5.7.1) runs without a daemon and prints the merged configuration as JSON: secrets as `{source, target}`, environment always as a map, ports with `host_ip` and `published`, `depends_on` with its `condition`. A service with a profile is left out unless that profile is named (`--profile '*'` includes all). `config -q` does not notice a missing secret file. (Probe.)
- `docker compose up` does not start a service with a profile; `docker compose run --rm <service>` runs it without naming the profile (Compose documentation, "Using profiles"). Compose appends `ports` lists when it merges an override (planning-quality's reading; not probed).
- A restart policy acts when a container exits or the daemon starts; a failing health check only sets the container's status (Docker documentation, "Start containers automatically", and the Dockerfile reference). That standalone Docker never restarts an unhealthy container is inferred from this and not stated outright. `unless-stopped` restarts a container when the daemon starts at boot. A stop sends SIGTERM, then SIGKILL after 10 seconds unless `stop_grace_period` says otherwise.
- The `postgres:16` image reads `POSTGRES_PASSWORD_FILE` as root before switching user; its init scripts run as `postgres` (uid 999), only when the data directory is empty, and during that first start the server listens on the socket only, so `pg_isready -h 127.0.0.1` passes only once the real server is up (image documentation and entrypoint script).
- `pg` 8.23.1 takes a password from `PGPASSWORD`, from a `.pgpass` file only when that file has no group or world access, or from a `password` function, which its deprecation notice recommends over `.pgpass` (source of `lib/client.js` and `pgpass`, and a probe).

**Backup and restore** (probe against PostgreSQL 16.15 with an owner and an application role shaped as `cross-phase.md` describes)

- `pg_dump -Fc` as the owner role contains every table, row of both organisations, policy, table and column grant, function grant, trigger and the change to the `public` schema's grants. Restored with `pg_restore --exit-on-error --single-transaction` into an empty database, all of it matched the source on a catalogue comparison and an md5 of every row.
- The empty database must be owned by the owner role: created by the superuser, the owner role could not create a table in it afterwards ("permission denied for schema public"), so later migrations would fail.
- Database-level settings — `REVOKE TEMPORARY … FROM PUBLIC`, `GRANT CONNECT`, `ALTER DATABASE … SET` — are in the dump file but restored only with `pg_restore --create`, which recreates the original database name and cannot be combined with `--single-transaction`. A restore into an existing empty database must set them again itself.
- With a role missing, `--exit-on-error --single-transaction` stopped at the first error and left nothing behind; without `--exit-on-error` the restore carried on and left the tables owned by the superuser with no policies. Role attributes are not in a `pg_dump` file.
- Into a database that already holds the tables, the restore stopped and changed nothing; into one holding an unrelated table it succeeded silently. `select not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace)` tells whether the database is empty.
- Run as the owner role rather than the superuser, `pg_restore --exit-on-error --single-transaction` into an empty database the owner role owns exited cleanly and brought back ownership, table and column grants, the policies for the application role, the function grants and every row. The owner role could also set `REVOKE TEMPORARY ON DATABASE … FROM PUBLIC` again on its own database; afterwards the application role was refused a temporary table. The restore therefore needs no superuser password outside the database service. (Probe.)
- `pg_dump` as the owner role fails on any object another role owns, and on a table with `FORCE ROW LEVEL SECURITY`; with `--enable-row-security` it dumps no rows.

**Proxy** (probe with Caddy 2.11.9, downloaded and checked against its release checksum, and its documentation on caddyserver.com, "Global options", "header", "reverse_proxy", "Common patterns")

- `servers` options: `max_header_size` (default 16 KiB; a request header over about 20 KiB was answered 431 in the probe), `timeouts` `read_header` (default 1 minute), `read_body` (no default), `read_body_idle` and `write_idle` (1 minute), `idle` (5 minutes). Caddy has no option to cap the number of connections; its standard listener wrappers are `http_redirect`, `proxy_protocol` and `tls`.
- With `handle /api/*` forwarding to the server and `handle { try_files {path} /index.html; file_server }`, `/` and an unknown path were served the entry page, and a `header` with `>Cache-Control no-store` inside the `/api/*` block replaced the upstream's `Cache-Control`. A site-level `header` block without `defer` let the upstream's own `Content-Security-Policy` through as a second header, and its `Server` header passed through; with `defer` only the proxy's remained. `/api` without a slash and a missing `/assets/…` file were answered with the entry page and status 200.
- `caddy validate` accepted the configuration with the site address `example.com` and `http://localhost:8080`; with the address variable unset it refused it.
- No proxy is trusted by default: a client's own `X-Forwarded-For` and `X-Forwarded-Host` were ignored. `reverse_proxy` passes the request's `Host` unchanged and sets `X-Forwarded-For`, `-Proto` and `-Host`.

**Installable** (probe with Playwright's Chromium 158 on `http://localhost`, and developer.chrome.com, "Update install criteria", MDN "Making PWAs installable", Apple's Safari Web Content Guide)

- With a manifest (name, short name, start address, standalone, icons of 192 and 512 pixels) and no service worker, `Page.getInstallabilityErrors` returned no error and `navigator.serviceWorker.getRegistrations()` none, in Chromium's full headless mode with a persistent context. Without a usable icon it returned `no-acceptable-icon`; on a plain-HTTP address that is not `localhost` it returned `not-from-secure-origin`. Chromium's default headless shell reports no error in every case, so it cannot be used for this check. Chrome has not required a service worker for installing from the menu since version 112 on desktop.
- iOS takes the home-screen icon from `<link rel="apple-touch-icon">` and the title from `<meta name="apple-mobile-web-app-title">`, else from the page title; it reads the manifest's name and display mode. Which wins when both a title and a manifest name are given was not verified.

## Impact analysis (brownfield only)

Existing files this phase changes (as built on the `skeleton` branch, or as the `sign-in` and `people-and-teams` plans leave them):

- `apps/api/src/config.ts` and `loadHostConfig` — how the database passwords and the mail server's password are given as files, and the refusal of the example placeholders (H8, H11), to be settled in Design.
- `apps/api/src/server.ts` — how the address and port are read in a container (H7) and how long a stop may take (H10), if Design changes either.
- `apps/api/test-support/local-settings.ts` and `local-databases.ts` — the databases and roles the backup round-trip test (H17) uses, made by `pnpm db:test:setup`, to be settled in Design; and, since `decisions.md`, entry [2026-12-14][v], item (2), the revoke of the right to make temporary tables on every local database by both setup commands.
- `apps/web/index.html` and the web app's static files — the manifest and icons (H15); `packages/shared/src/translations/*.json` — the app's name for the manifest.
- `.env.example` — the settings of the containers (H11), or a separate example file in `deploy/`.
- `.gitignore` — the secrets files and the backup directory.
- `README.md` — the local stack's command and ports (H19).
- `.ndf/project/testing.md` — the container check recipe and the Known testing gaps entry (H19); `.ndf/project/architecture.md` — Deployment (H19).

Existing tests covering them: `config.test.ts`, `server.int.test.ts`, `env-example.test.ts` and `vite-config.test.ts` on the `skeleton` branch, and the settings tests the `sign-in` plan adds. No test covers containers, Compose files, backup or restore; nothing under `deploy/` exists.

`Names searched:` `config.ts`, `loadConfig`, `loadHostConfig`, `server.ts`, `startServer`, `index.html`, `vite.config.ts`, `.env.example`, `.gitignore`, `README`, `testing.md`, `architecture.md`, `pool.ts`, `local-databases.ts`, `deploy/`, `docker`, `Compose`, `manifest`. Entries in the feature's records that name them, with what this plan does:

- `decisions.md`, [2026-12-07][c] (`APP_ENV`, keys as files) — kept: H7 and H8.
- `decisions.md`, [2026-12-07][a] ("the `hosting` phase's environment file must carry real keys") — kept: H11 refuses the placeholders.
- `decisions.md`, [2026-12-06][g] (fixed role names; the init script creates them) — kept: H6.
- `decisions.md`, [2026-12-06][d] (the owner role used only by migrations, the host commands, the backup script and test factories) — extended by the design: the backup runs in `cli` (H12), and the restore also runs as the owner role, so the superuser's password stays in the database service; Key rule 1 names it (`decisions.md`, entry "[2026-12-10] — Hosting design: the planner's choices").
- `decisions.md`, [2026-12-06][h] (the containers read only the health route's status) — kept: H10.
- `decisions.md`, [2026-12-07] (the local mail viewer comes with the containers) — kept: H2.
- `open-questions.md`, "Who runs the container check, and how?" — resolved by `decisions.md`, entry [2026-12-10], and moved to `open-questions-resolved.md`.
- `open-questions.md`, "Which email service sends the emails on the real host?" — left open: the owner chooses it when setting up the host; H14 says how.

Not about this code: `decisions.md`, [2026-12-08], [2026-12-07][b], [2026-12-06][f] (they name `architecture.md` or `testing.md` only in their Impact lines, about other parts of those files).

Decided on the `skeleton` branch before it merged here: decision "[2026-12-07][d]" there (the owner's development database runs as its own container on port 5433) — kept: H4; decision "[2026-12-07][k]" there (the production check on the local password needs the production setting) — kept: H7; decision "[2026-12-10][b]" there (`API_URL` must be an address on the machine itself), which entry [2026-12-10][c] replaced (Vite reads the server's `PORT`, not `API_URL`) — no container runs Vite; and the two open questions named under Open questions above.
