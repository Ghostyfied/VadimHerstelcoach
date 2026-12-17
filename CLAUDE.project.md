# Herstelcoach

The exact version of every tool and library is pinned in the `package.json`
files and the committed lockfile, which govern. The Stack below names the major
versions the project is built on, as chosen on 2026-12-06. The README gives the
steps from a fresh checkout to a running app.

## Stack
- Language: TypeScript 7 on Node.js 24 LTS, one language for web app and server. Package manager: pnpm 10 (workspace).
- Web app: React 19 built with Vite 8, installable to a phone's home screen. Installable only: no offline caching and no push notifications. It holds no rules of its own and talks to the server only through the HTTP API.
- Server: Hono 4 on Node.js — an HTTP API that holds every business and access rule.
- Database: PostgreSQL 16, accessed through Drizzle ORM with drizzle-kit migrations; row-level security on organisation data.
- Validation: Zod 4 schemas shared between web app and server.
- Tests: Vitest 5 (unit, React components with Testing Library, and integration against a real PostgreSQL), Playwright (browser tests). Lint and format: Biome 2.
- Deployment: Docker containers started with Docker Compose, from the files in `deploy/`. The same files run as a local stack on a developer's computer (`pnpm stack:init`, `pnpm stack:up`); no host exists until the owner sets one up with `deploy/HOSTING.md`. Day-to-day development runs from a checkout with `pnpm dev`, not from the containers.
- Dependency cache path: `node_modules/` (pnpm keeps package sources under `node_modules/.pnpm/`) — used by the inspect-over-execute rule for `Read`/`Grep` on installed library source.

## Key rules
Derived from the five principles and the version-one scope in `.ndf/project/project.md`, each stated so a violation can be detected in a diff or by a test.

1. **Organisation isolation.** Every table that stores an organisation's data has a non-null `organisation_id`. Code reaches those tables only through a database context bound to one organisation: taken from the signed-in user for a request, from the account an identity lookup returned for sign-in, an invitation, a password reset or a second-step setup link, from the intake page's organisation for a public intake submission, and set per organisation by a scheduled job. A row-level security policy on each such table rejects rows of any other organisation. The only lookups that run before an organisation is known are the ones that establish identity: an account by email address at sign-in, a session, password-reset, second-step setup link or invitation by its token, and an intake page by its public address. Each returns one row by that exact key and nothing else. Failed sign-in attempts are counted per keyed hash of the email address, in a table that holds no organisation's data. The owner database role, which the policies do not bind, is used only by migrations, the host commands, the backup and restore scripts, test factories and the backup test, and the database's superuser only to create databases and their roles — neither ever by the running server. Every data-access module has a test proving that a second organisation's rows can be neither read nor changed.
2. **Team-scoped access, decided on the server.** Every API route that reads or writes a client's data calls the one shared authorisation function for (user, client) before touching data; no route writes its own team check, and the web app never decides access. Owner-only routes call the one shared owner check. A client reaches only their own data, through the same shared function. Exactly three user-invoked code paths reach a client's data without team membership, all owner-only: the organisation export, which writes its log entry in the same transaction as the export; the deletion-log entry, which writes only that entry; and the team overview, which returns only each client's name and treatment team, and whose team changes each write their log entry in the same transaction as the change. Scheduled jobs act for no user: they do only what rule 3, the signals and the payment schedule name. A response to a client is built from an allow-list of fields and never contains internal notes or internal reports.
3. **Honest record.** No code deletes rows from a table that is part of a client's record: trainings and sets, effort and pain, notes, reports, video feedback, chat messages, goals, appointments, payments, and the intake answers of someone who became a client. Clients, practitioners and library exercises are archived or deactivated, and an appointment is cancelled by status, never deleted. A schema edit does not alter trainings already logged: a logged training keeps what was prescribed when it was done. Notes, reports and video feedback store author, created-at and edited-at, and every update to one sets edited-at. The only deletions of client or prospect data in the code base are two: a scheduled removal of execution video files 6 months after upload, and the removal of the answers of an intake submission that did not lead to a client — by the decline action, or by a scheduled job 90 days after it was submitted. Backup files are copies outside the record: the backup keeps the newest 14 and removes older ones.
4. **Only what a person entered; a practitioner decides.** Effort and pain are nullable with no default, and no code fills them in. The one value stored without being typed is the prescribed sets when a client taps "done", marked "as prescribed". Confirming a sub-goal, starting a phase and changing a schema each require an authenticated practitioner as the actor; no scheduled job and no client action may do them.
5. **Sensitive data stays put.** No column, file or log line holds bank or card details; payments go only through the payment provider's hosted page, and the app stores the provider's references. Emails are built from fixed templates; the only personal data in one is the recipient's name and email address, never message text, note text or a health detail. Application logs never contain message text, note text, intake answers or pain values. Deployment files keep the database, file storage and backups on the host, which is inside the EU, or on storage inside the EU.
6. **Two interface languages.** Every text the interface or an email shows comes from the Dutch and English translation files; no user-visible text is hard-coded. Content written by users is stored once, with no translation field; the intake questions are the only content with a Dutch and an English text.

## Verification commands
These scripts are in the root `package.json`. `pnpm test` and `pnpm e2e` need the local databases that `pnpm db:test:setup` prepares; the README has the steps. They also need ffmpeg and ffprobe, with `FFMPEG_PATH` and `FFPROBE_PATH` set; see Required tooling.

```bash
pnpm test        # whole Vitest suite: unit, component and integration tests, against a local PostgreSQL
pnpm test:fast   # unit and component tests only, no database; run on every commit
pnpm lint        # Biome: lint and format check
pnpm typecheck   # TypeScript, all workspace packages
pnpm e2e         # Playwright browser tests; when they run is set in .ndf/project/testing.md
```

## Required tooling
- PostgreSQL 16 on the machine that runs the tests.
- The PostgreSQL 16 client tools, 16.10 or later, first on `PATH`, for `pnpm test`: the backup and restore test runs `pg_dump`, `pg_restore` and `psql`, and the scripts refuse any other version.
- The Docker client with its Compose plugin, for `pnpm test`: the Compose configuration test runs `docker compose config`, which needs no daemon.
- `script`, of util-linux, for `pnpm test`: the secrets script's terminal test runs under it.
- Docker with Docker Compose, to run or deploy the containers. A session without a running Docker daemon can still run every verification command, but cannot build or start the containers.
- Chromium for Playwright.
- ffmpeg and ffprobe (the `ffmpeg` package of Ubuntu or Debian), for `pnpm test`, `pnpm e2e` and `pnpm dev`: the server checks at its start that both answer their version. The tests and `pnpm e2e` take their absolute paths from `FFMPEG_PATH` and `FFPROBE_PATH` in the environment, and stop naming the one that is not set; `pnpm dev` reads them from `.env`.
- No documentation MCP server is configured. Look up stack documentation in the installed package source under `node_modules/` first, then in the official documentation on the web. Context7 is recommended if it becomes available.
