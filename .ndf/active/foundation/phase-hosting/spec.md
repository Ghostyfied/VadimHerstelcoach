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

- **H1.** The repository builds two images. The *server image* runs the server from its TypeScript source on the Node.js version `.nvmrc` names, keeps the workspace layout (`cross-phase.md`, Research findings, "Project structure"), holds the production dependencies only, holds no test file — no `*.test.ts` file and nothing from `apps/api/test-support` — runs as a user that is not root, and also holds the PostgreSQL 16 client tools the backup and restore scripts need. The *proxy image* holds the web app's built files and the proxy configuration on the `caddy:2` image. Neither image holds a secret, the environment file or a `.git` folder.

**Local containers** — serves requirement 2.

- **H2.** One command, given in the README, starts the database, the migration, the server, the proxy and the mail viewer on a developer's machine. The app is reached on a local address over plain HTTP through the proxy, exactly as on the host apart from HTTPS. The emails the server and the host commands send land in the mail viewer.
- **H3.** The local override sets what differs from the host: `APP_ENV=development`; a `PUBLIC_BASE_URL` of `http://localhost:` followed by the proxy's local port — the address the README tells the developer to open, because the cross-site request check compares it with the browser's `Origin`; the proxy's site address written with `http://`; and SMTP to the mail viewer without TLS. Its secrets are files in a folder that git ignores, which one command given in the README fills with freshly generated values; none is committed, and the production example's placeholders are not used. The refusals that `APP_ENV=production` makes therefore do not apply locally; the `sign-in` phase's tests cover them.
- **H4.** Every port the local stack publishes is bound to the machine itself (`127.0.0.1`) and is set in the environment file. The defaults avoid 3000, 3100, 5432 and 5433, which other software or the project's own development database holds on the owner's machine. The database publishes no port.

**Production files** — serves requirement 3.

- **H5.** A production Compose file for one Ubuntu 24.04 machine runs the services `cross-phase.md` (Design, Deployment files) names: the database (`postgres:16`, a data volume, no published port) with an init script that creates the two roles; the one-shot `cli` service on the owner role, used for the migration, the two host commands and the backup; the server (no published port); the proxy (ports 80 and 443, a volume for its certificates); and the restore service, which `docker compose up` never starts. The server starts after the migration has completed, the migration after the database answers on its network address. The local stack is this file plus a local override (H2, H3), not a second copy.
- **H6.** The init script, which runs once when the database's data volume is new, creates `herstelcoach_owner` and `herstelcoach_app` with the attributes `cross-phase.md` (Design, Data model, Roles) and `phase-skeleton/spec.md` (S7) require and with their passwords from their secret files, creates the application's database owned by the owner role, and sets the database-level rights the design names on it. The server's own role check passes on its first connection.
- **H7.** The server and the `cli` service run with `APP_ENV=production` (`decisions.md`, entry [2026-12-07][c]). The server is told explicitly the address and port it listens on inside the container network, so no unrelated variable in its environment changes them.
- **H8.** Every secret — the database superuser's password, the two roles' passwords, the key that encrypts authenticator secrets, the key that hashes sign-in addresses and the mail server's password — is kept in a file on the host outside the repository, readable by its owner only, and is given only to the services that use it: the roles' passwords to the database service, whose init script creates the roles with them, and each to the services that log in as that role; the superuser's to the database service, and to the restore service only if the design has the restore run as the superuser. None is a build argument, and none is written into an image or the repository. The server is never given the owner role's or the superuser's password.
- **H9.** The proxy configuration does what `cross-phase.md` (Design, Deployment files) says — `/api/*` to the server with the path unchanged, everything else from the built files with a fallback to the entry page, the response headers listed there, no trusted proxies — and, in addition, limits the size of a request's headers, the time a client may take to send a request, and the number of open connections, so a slow or crowded client cannot hold the server's connections.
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

- **Images (H1).** Inside each built image, a listing shows no `*.test.ts` file, no `test-support` folder, no `.env` file, no secrets file and no `.git` folder; the server image runs as a user other than root and holds `pg_dump` and `pg_restore` of major version 16.
- **Local stack (H2, H3, H4).** The README's one command brings every service to healthy; the app answers on the local address; an email sent by the setup command appears in the mail viewer; no published port is bound beyond `127.0.0.1`, and none is 3000, 3100, 5432 or 5433.
- **Production files (H5–H11).** The Compose configuration test (H16) passes. The init script's roles pass the server's role check on its first connection in the container check. The server started with an example placeholder in place of a secret refuses to start and names the setting. `caddy validate` accepts the proxy configuration, and a request through the proxy shows each header of H9; a request whose headers exceed the limit is refused by the proxy.
- **Backup and restore (H12, H13, H17).** The round-trip test passes, with its separate checks of the ending of sessions and links and of the restore's refusals; a fifteenth backup removes the oldest; a backup file is readable by its owner only.
- **Guide (H14).** Each topic H14 lists has its own section, and each command in the guide that can run on a local stack is run once during the container check exactly as written.
- **Installable (H15).** A browser test finds the manifest with each field H15 lists, both icons served by the app at their sizes, the name matching the translation files, and no service worker registered.
- **Container check (H18).** Run once on the owner's computer; its result is recorded with the task that runs it.

**Verification:** real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), in its extended form (H18), run once during the build in the session on the owner's computer.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: which email service the real host uses (deferred until the owner sets up the host).

Two open questions recorded on the `skeleton` phase's branch, which reaches this branch when that phase merges, bear on this phase. "What the hosting phase must settle for the server process" is answered by H1, H7, H9 and H10. "A temporary table made by the application role stops every new connection" awaits the owner's decision; the init script (H6) follows it.

## Assumptions (M+ only)

Load-bearing: if one of these is wrong, the approach changes.

- **A check passed under Docker Desktop on the owner's computer shows the production files work on the Ubuntu host**, except HTTPS on a real domain name.
- **The server runs in its container straight from its TypeScript source** on the `node:24-slim` image, as long as the image keeps the workspace layout (`cross-phase.md`, Research findings).
- **A backup restored into an empty database brings back everything**, provided the two roles exist and the database is owned by the owner role before the load; the restore then sets the database-level rights again, because a restore into an existing database does not bring them back. Research checks both.
- **Nothing is deployed to a real host in this phase.**

Decisions from Clarify:

- *Locked (the owner):* the phase is built in the session on the owner's computer, which runs the container check (`decisions.md`, entry [2026-12-10]).
- *Discretionary (the planner's):* the guide is written in English, like the README and the rest of the project's documents; the backup keeps the newest 14 daily files; the local stack's default ports.
- *Deferred:* the email service for the real host (`open-questions.md`).

## Impact analysis (brownfield only)

Existing files this phase changes (as built on the `skeleton` branch, or as the `sign-in` and `people-and-teams` plans leave them):

- `apps/api/src/config.ts` and `loadHostConfig` — how the database passwords and the mail server's password are given as files, and the refusal of the example placeholders (H8, H11), to be settled in Design.
- `apps/api/src/server.ts` — how the address and port are read in a container (H7) and how long a stop may take (H10), if Design changes either.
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
- `decisions.md`, [2026-12-06][d] (the owner role used only by migrations, the host commands, the backup script and test factories) — kept: the backup runs in `cli` (H12); the restore runs on the superuser, as `cross-phase.md` allows.
- `decisions.md`, [2026-12-06][h] (the containers read only the health route's status) — kept: H10.
- `decisions.md`, [2026-12-07] (the local mail viewer comes with the containers) — kept: H2.
- `open-questions.md`, "Who runs the container check, and how?" — resolved by `decisions.md`, entry [2026-12-10], and moved to `open-questions-resolved.md`.
- `open-questions.md`, "Which email service sends the emails on the real host?" — left open: the owner chooses it when setting up the host; H14 says how.

Not about this code: `decisions.md`, [2026-12-08], [2026-12-07][b], [2026-12-06][f] (they name `architecture.md` or `testing.md` only in their Impact lines, about other parts of those files).

On the `skeleton` branch, not yet on this one: decision "[2026-12-07][d]" there (the owner's development database runs as its own container on port 5433) — kept: H4; decision "[2026-12-07][a]" there (the production check on the local password needs the production setting) — kept: H7; decision "[2026-12-10][b]" there (`API_URL` must be an address on the machine itself) — kept: no container runs Vite; and the two open questions named under Open questions above.
