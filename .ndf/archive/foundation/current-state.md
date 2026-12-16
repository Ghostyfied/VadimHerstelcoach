# Current state: foundation

Written at the feature's close, 2026-12-16. The feature shipped in four phases, each merged into
`feature/foundation/integration` as one squash commit and tagged
`feature-foundation-phase-<phase>-complete`; the step-by-step commits are on the phase branches.

## What was built

- **`skeleton`** (17 tasks): the pnpm workspace — the server (`apps/api`, Hono), the web app
  (`apps/web`, React and Vite), the shared contracts (`packages/shared`, Zod) and the browser tests
  (`e2e`, Playwright); the tooling (Biome, TypeScript, Vitest projects, the pre-commit hook); the
  database with its two roles, row-level security bound to one organisation per transaction, and the
  identity lookups that run before an organisation is known; the request chain, the error shape, the
  health route; the web app's shell and look, measured against the concept file.
- **`sign-in`** (22 tasks): accounts and their states; sign-in with a password and an authenticator
  code, recovery codes, the count of failed attempts per keyed hash of the address; sessions of three
  kinds; invitations, password resets and second-step setup links, each a single-use token behind
  `#`; the account's own settings; the two host commands (`setup`, `owner-recovery`); the mailer and
  its three templates in Dutch and English; the screens for all of it.
- **`people-and-teams`** (15 tasks): practitioners, clients and their treatment teams; the one shared
  access check and the scopes it hands out; the owner's routes, with a fresh second step for a
  change; the team overview and the audit log of the owner's team changes; the client list, the
  client's home, the client summary with its team panel, the practitioners page.
- **`hosting`** (10 tasks): the server and proxy images, one Compose project for a host and, with an
  overlay, for a developer's computer (with a mail viewer); secrets as files; the Caddy proxy with
  its headers and limits; the backup (newest 14 kept) and the restore, which ends every session and
  open link; the hosting guide `deploy/HOSTING.md`; the app installable from a phone's home screen;
  the server's stop deadline.

Migrations `0000` to `0007` hold the schema. The whole suite, the browser tests, the container check
and the README's fresh-checkout walk are the feature's evidence; the last of each is recorded in
`decisions.md` (the close's entry, [2026-12-16][b]; the README walk's, [2026-12-13][g]) and
`.ndf/project/testing.md`. At the close the
whole suite passed (6,061 tests), the container check passed all nine steps, and the browser tests
passed on a rerun after one failure that the owner accepted as a known gap (open question "A fresh
code refused when the server's wall clock steps back").

## Key decisions

The decisions that later features build on are stated in the system description with a `Decided:`
line naming their entry in `decisions.md`; the ones to know first:
- One organisation per database transaction, row-level security on every organisation table, and the
  owner role never in the running server (`architecture/data-isolation.md`).
- Access decided in one place, handing out scopes that data functions require
  (`architecture/access.md`); the owner's changes need a second step no older than 15 minutes.
- No database clock in the server's rules: every time a rule reads comes from the injected clock
  (source rule 9; entries [2026-12-11][b] and [2026-12-11][c]). The restore's ending of sessions
  and links, a host script outside the server, uses the database's own `now()`, as the `hosting`
  design states.
- Squash merges of each phase, chosen by the owner for `skeleton` and `sign-in` and kept after
  (entries [2026-12-10][n], [2026-12-13][i]).
- Recovery codes after a restore stay as the backup has them; the guide says what to do about a
  stolen code (entry [2026-12-15][m]).

## Locked interfaces

Read them from the system description, not from here: `.ndf/project/architecture.md` and its pages
`access.md`, `accounts.md`, `data-isolation.md` and `people.md`. In short: the HTTP API under `/api`
with its shared request and response schemas in `packages/shared`; `authorise` and its five checks;
`inOrganisation` and the organisation context; `appendAuditEntry`; the mailer's `send`; the
middleware order of `createApp`; the source rules in `apps/api/test-support/source-rules.ts`; the
Compose services and the secrets folder in `deploy/`.

## Conventions established

In `.ndf/project/conventions.md` and `.ndf/project/testing.md`: a secret is a file; a new module is
one line in the source rules' table; every user-visible text is a key in both translation files; a
browser test makes its own organisation and accounts; the container check, the rendered-output check and
the fresh-checkout check are proven recipes, and the real-system exercise is proven for a read through
the API.

## Lessons learned

- A plan written before the code it builds on must be read against that code before its first task:
  each of the three later phases began with a correction for what the earlier phases had actually
  built (entries [2026-12-10][o], [2026-12-13][j], [2026-12-14][o]).
- A web component test that waits for the address and then reads the list of requests races the next
  screen's first request; wait for the list itself (open question "Web tests that read the requests
  right after the address changes").
- A timing test that compares two durations fails on a loaded machine; run heavy suites one at a time
  before reading such a failure as a fault.
- Agents on the owner's machine cannot touch any `.env` file, and the Compose project's name is shared
  by every checkout: give Compose values in the shell, and run the container check from a fresh clone.
- The description check against the code takes all three of its rounds on a large phase; what the last
  round corrects stays recorded as an open question for the next close to settle.
