# Conventions: Herstelcoach

These began as the defaults for the stack in `CLAUDE.project.md`, before any
code existed; the `foundation` feature built the code base on them. The non-negotiable rules
are the Key rules in `CLAUDE.project.md`; this document covers what keeps the
code base consistent. Where the two seem to disagree, the Key rules govern.

## Codebase conventions

### Layout
Layout, as the `foundation` feature built it:

- `apps/web/` — the React web app.
- `apps/api/` — the Hono server: routes, business rules, data access, scheduled jobs.
- `packages/shared/` — Zod schemas, types, and the Dutch and English translation files, used by both.
- `e2e/` — Playwright browser tests.
- `deploy/` — Dockerfiles, the Docker Compose files, an example environment file, backup and restore scripts, and a short hosting guide.

The framework's write gate only covers the directories named in
`NDF_SOURCE_ROOTS` in `.claude/hooks/hooks.config.sh`. It names `apps`,
`packages`, `e2e` and `deploy`.

### Naming
- Files and directories: kebab-case (`client-list.tsx`, `session-report.ts`). In `apps/api`, a routes file is named `<name>.routes.ts` and a services file `<name>.service.ts`; the source rules tell them by these names.
- React components and types: PascalCase. Functions and variables: camelCase. Constants: UPPER_SNAKE_CASE only for true constants.
- Database tables and columns: snake_case, tables plural (`session_reports`). JSON in the API: camelCase.
- API paths: kebab-case plural nouns (`/clients/:clientId/session-reports`).
- Domain words follow the product definition's English terms: organisation, practitioner, owner, client, treatment team, trajectory, schema, workout, block, exercise, training, set, effort, pain, goal, phase, sub-goal, session report, internal note, video feedback, chat message, signal, intake submission, appointment, availability, payment, account, invitation, session, second step, recovery code, password reset, sign-in attempt, identity lookup, team membership, team overview, audit log, exercise library, measure, favourite, instruction video, video link, unarchive, schema version, exercise line, open item, handled mark, inactivity days. An open item is something of an active client that came in after their handled time and is shown to their treatment team until it is handled — in this version a training logged or edited since; a handled mark is one member's "handled" for a client, up to a time, which clears the open items up to it for the whole team and can be undone while it is the newest and not yet undone; inactivity days are the number of days without a logged training, while a trajectory runs, before the "nothing logged" signal is on — the practice's number, or a client's own. A schema version is one saved state of a client's schema, numbered from 1 and never changed; an exercise line is one exercise of a block with its prescription (sets, amount, weight); a logged training's own copy of one, with what was done, is a training line. "Audit log" is the code name for what the product documents call the app's log; it is a database table and has nothing to do with the application's own log output. One word per concept, in code, tests and documents; the list grows as features add concepts, and a new concept is added here with its one word. The translation files carry the Dutch and English interface terms. An instruction video is a video of the exercise library, uploaded or linked; a client's own video is an execution video, and the two are never called by one word. An archived exercise is unarchived; "restore" is the backup's word.
  Decided: feature-exercise-library [2026-12-11][e] — Research and Design: the planner's choices

### TypeScript
- Strict mode. No `any`; data from outside (HTTP bodies, query strings, environment, database JSON) is `unknown` until parsed with a Zod schema.
- A limit on the length of a text is counted in UTF-16 units (`String.length`) by an explicit check in the shared schema, never by Zod's `.max`, which counts code points.
  Decided: feature-schema-and-training [2026-12-17][d] K2 correction: design.md, tasks.md, spec.md — names and notes counted in UTF-16 units, more refused in names, the version number's cap, one line key per training
- Named exports; a default export only where a tool requires one.
- No non-null assertions on values that come from outside the function.

### Server structure
- A rule that decides something on its own (access, a signal, a proposal, a payment state) is a pure function in a `*.rules.ts` file beside the service that uses it: it takes its data as arguments and touches no database.
- Three layers in `apps/api/`, called downwards only: routes (HTTP, validation, calling the shared authorisation function) → services (business rules) → data access (the only layer that touches Drizzle).
- Every data-access function takes the organisation-bound database context as its first argument. The only exceptions are the two that Key rule 1 names, the identity lookups and the store of failed sign-in attempts, and the host commands' context, which only `apps/api/src/cli` opens on the owner role (Key rule 1).
- A route handler opens the organisation's transaction itself, once, through the one helper for it, and sends email only after that helper has returned. No middleware wraps a request in a transaction.
- A route with a body reads it with `apps/api/src/http/request-body.ts#bodyOf` before the access check and the transaction, and takes the parsed value only after the access check, so a refused caller is answered "not allowed" or "not signed in" whatever the body holds.
  Decided: feature-schema-and-training [2026-12-17][q] Task 10: the schema routes, as built
- A rule about time takes the current time from an injected clock; no SQL calls `now()` to decide a rule.
- A scheduled job calls services, as a route does, after setting the organisation it runs for.
- Migrations are generated with drizzle-kit, forward-only, and never edited after they have been merged.

### Error handling
- Services throw typed errors from one small set (not signed in, not found, not allowed, invalid input, conflict). A feature adds a code only for a case the user must be told apart from these, and lists it in its design. The exception: a service whose refusal must still commit what it wrote — the count of wrong answers on a session (`changePassword`, `reconfirm`) — returns the outcome, and its route throws the error once the transaction has committed. Errors are thrown, never returned as a response by a handler. One place in the server maps them to HTTP status codes and to one response shape, defined as a shared Zod schema: `{ "error": { "code": string, "message": string } }`.
- The web app shows a translated text chosen by `code`. `message` is for logs and developers and is never shown to a user. It travels in the answer all the same, so it is a fixed text, never built from a value of a request or a record.
- A request for another organisation's or another client's data is answered as "not found", so the API does not reveal that something exists. "Not allowed" is used only inside the user's own reach, such as a practitioner calling an owner-only route.
- No error is swallowed, with one exception: the owner pool's `error` listener (`apps/api/src/db/owner-pool.ts`) ignores an idle connection's error, which shows again as the next statement's failure (`decisions.md` of `foundation`, entry [2026-12-07][m], item (5)). An unexpected error is logged without sensitive content (Key rule 5) and returned as a generic error. A request is logged as method, route pattern, status, duration and request id; a database error's message is never logged, because it carries the statement's values.
- The web app shows errors through one shared mechanism; a failed save keeps what the user entered on the screen and offers a retry — except an `invalid_input` answer, which says to check the values and offers no retry, since a retry would send what was refused.
  Decided: feature-schema-and-training [2026-12-18][v] K2 correction: tasks.md, design.md — Tasks 14 and 15: the training screen as built, an `invalid_input` answer without a retry, and what Task 15 reuses from it
- A form field holds the text typed and marks a value outside its rule; it refuses no keystroke, apart from a text field's length cap (`maxLength`). The form checks what the shared schema checks before sending.
  Decided: feature-schema-and-training [2026-12-18][v] K2 correction: tasks.md, design.md — Tasks 14 and 15: the training screen as built, an `invalid_input` answer without a retry, and what Task 15 reuses from it

### Data conventions
- Times are stored as `timestamptz` in UTC. A training day and an appointment date are shown in the organisation's time zone. It is Europe/Amsterdam in version one, held as a setting on the organisation so a later organisation can differ.
- Money is stored as an integer number of cents with the currency code EUR.
- "Not reported" is `null`, never a sentinel value (Key rule 4). An optional text sent empty is stored as `null`.
  Decided: feature-schema-and-training [2026-12-17][l] K2 correction: tasks.md — a training's weight range after the shared parse, an empty note as no note, and an edit that changes nothing
- Identifiers exposed in URLs are random (UUID), never sequential numbers.

### Interface
- Mobile-first: the client screens are designed for a phone and laid out wider on a PC; the practitioner screens are designed for a PC and remain usable on a phone.
- Every text the interface or an email shows comes from the same Dutch and English translation files (Key rule 6). A translation key names what the text is for (`training.done.button`), not what it says.
- `Herstelcoach-concept-v0.2.html` is the reference for look and feel. It is not a specification of behaviour: where it differs from section 4 of `docs/01-product-definition.md`, section 4 governs. Brand colours in it are placeholders.
- A colour, a font size or a radius is a token in `apps/web/src/styles/tokens.css`, the one file that declares custom properties; every other style sheet reads tokens it declares and states no such value of its own (`apps/web/src/styles/style-sheets.test.ts` holds this).
  Decided: feature-foundation [2026-12-10][d] K1 correction: phase-skeleton design.md and tasks.md — the look as Task 14 built it
- Text for screen readers alone is hidden by the one shared rule, `apps/web/src/ui/screen-reader.module.css#only`; no other style sheet hides text that way (`style-sheets.test.ts` holds this).
  Decided: feature-client-overview [2026-12-18][u] The client list's filters and rows: the words, the address, the empty texts, one screen-reader style
- A labelled number or date field that marks a wrong value takes its look from the one shared sheet, `apps/web/src/ui/marked-field.module.css` (`WholeNumberField`, `DateField`); a field marks a wrong value and refuses no keystroke.
  Decided: feature-client-overview [2026-12-18][y] A trajectory's dates carry their year; the trajectory and days panels, and the fields they share
- A trajectory's date is written with its year (`apps/web/src/screens/client-home/when.ts#dayWithYearOf`); the date of a training keeps `dayOf`.
  Decided: feature-client-overview [2026-12-18][y] A trajectory's dates carry their year; the trajectory and days panels, and the fields they share

### Documentation and comments
- Comments explain non-obvious local behaviour. Design rationale and decisions live in the `.ndf/` records, not in comments, and code does not cite record ids or document line numbers.
- Exported functions in services and data access carry a one-line description when their name does not say everything.

## Commit and branch conventions
- Commits made by `/planning` and `/implement` use the framework's shapes (`[plan][...]`, `[<slug>][task-N]`). Any other commit has a one-line imperative subject that says what changed.
- Branches use the framework's shapes: `feature/<slug>`, `feature/<slug>/phase-<phase-slug>`, `feature/<slug>/integration`, `feature/<slug>-amendment-<NN>`, `hotfix/<slug>`, and `fix/<slug>` for `/fast-lane` only.
- Cloud sessions are started on a `claude/<name>` branch. Planning documents may be written there. Source and test code is written only on one of the framework's branch shapes.
- `main` holds finished, merged work only. A feature reaches `main` through a pull request that the owner merges, as a merge commit (no squash), so the per-task history stays readable. Planning-only work on a `claude/<name>` branch reaches `main` the same way.
- After the owner has merged a feature's pull request, the next agent session places the `feature-<slug>-complete` tag on the merge commit and deletes the merged branch, locally and on origin. If that session is not permitted to push a tag or delete a branch, it gives the owner the exact commands instead.

## Team workflow

### Code review
- The team is one product owner, who is not a programmer, working with coding agents. There is no human line-by-line code review.
- Review of code is done by the framework's reviewer agents during `/implement`. The owner reviews the plan before it is built and the result in the running app.
- A pull request is mergeable when the verification commands in `CLAUDE.project.md` pass and the feature's close-out is complete.

### Dependency management
- pnpm with a committed lockfile; versions are pinned by the lockfile.
- A new dependency is named in the feature's design with the reason it is needed. Small helpers are written, not installed.
- Security updates are applied when they appear; other updates are made between features, not inside one.

### Toolchain
- Node.js, pnpm and PostgreSQL in the versions the Stack in `CLAUDE.project.md` names (`.nvmrc` mirrors the Node.js version; `useNodeVersion` in `pnpm-workspace.yaml` pins the Node.js that pnpm runs the project's commands on, and `packageManager` in the root `package.json` pins pnpm), Docker with Docker Compose, and Chromium for Playwright.
  Decided: feature-foundation [2026-12-06][i] K2 correction: phase-skeleton/design.md, phase-skeleton/spec.md, phase-skeleton/tasks.md, .ndf/project/conventions.md — the workspace pins the Node.js and the pnpm its commands run on
- The repository's README gives the fresh-checkout steps: install, start the database, run the tests, start the app locally.

### Deployment
- Everything needed to host is part of the repository: Dockerfiles, Docker Compose files, an example environment file, backup and restore scripts, and a short hosting guide.
- The target is a self-managed host running Ubuntu 24.04 LTS inside the EU, which the owner sets up later. Until then the same containers run locally.
- Secrets are never committed. On a developer's machine they are in the git-ignored `.env`; in the containers each is a file in the secrets folder (A secret is a file, below). The repository holds only example files with placeholder values.

## Project-specific patterns

Patterns that follow from the product decisions and recur across features:

- **Propose, then confirm.** Where the app can infer something (a reached sub-goal, the next phase), it creates a proposal that a practitioner confirms or dismisses. It never applies the change itself.
- **Open items and "handled".** New things about a client (a training, a message, a video, a note, a "more pain" report) are open items for the whole treatment team until one member marks the client as handled. Features that add a new kind of item join this mechanism and do not invent their own unread state.
- **A secret is a file.** In the containers a secret reaches the app as a file in the secrets folder, named to it by a setting that ends in `_FILE`; no secret is a value in the Compose file or the environment file. A feature that needs a new secret adds it to `deploy/scripts/generate-secrets.sh`, to the secrets of `deploy/compose.yaml` — for the services that use it and no other — and to the hosting guide; the Compose test in `deploy/compose.test.ts` holds which service gets which.
  Decided: feature-foundation [2026-12-15][g] Task 7 of hosting: the Compose file, the example environment and the init script as built, and how its review rounds went
- **Archive, do not delete.** Clients, practitioners and library exercises are archived or deactivated; archived things stay readable where they were used.
- **Snapshot what was prescribed.** A logged training keeps the prescription it was done against, so later schema edits do not rewrite history.
- **Author and time on everything written.** Anything a person writes about a client carries who wrote it and when; notes, reports and video feedback also carry when they were last edited (Key rule 3).

Anti-patterns to refuse:

- A default value standing in for something nobody reported. The prescribed sets stored on "done", marked "as prescribed", are the one exception (Key rule 4).
- An access decision made in the web app, or a team check written inside a route.
- User-written text or a health detail in an email or a log line.
- A second word for an existing domain concept.
