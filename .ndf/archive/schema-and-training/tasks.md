# Tasks: schema-and-training

Built on `main` as it stands with `foundation` and `exercise-library` shipped (read 2026-12-17, after the plan was corrected against their code: `decisions.md` [2026-12-17][c]). Migration numbers follow the library's last pair, `0008`/`0009`. Tasks are built in the order they appear here: Task 20, added by that correction, sits after Task 12, before the screens that use it.

## Backward-traceability tables (M+ only)
**Coverage map: spec P1 requirements → tasks**
| Requirement | Task(s) |
|---|---|
| 1 — workouts, names, weekdays | 1, 6, 10, 16, 17 |
| 2 — blocks and lines in order | 1, 6, 16, 17 |
| 3 — a line's prescription and what it records | 1, 6, 10, 17 |
| 4 — limits; `invalid_input` | 1, 6, 10 |
| 5 — a version per save, never changed | 3, 4, 8, 10 |
| 6 — only the treatment team changes or opens the schema | 5, 8, 10 |
| 7 — the editor's actions; nothing reaches the client before Save | 16, 17 |
| 8 — archived exercises; kept and added lines | 6, 10, 17 |
| 9 — `conflict` and the way out of it | 8, 10, 17 |
| 10 — who saved the opened version | 8, 10, 17 |
| 11 — the today screen, today in the organisation's time zone | 5, 8, 11, 13, 18 |
| 12 — rest day, next training day, done today | 5, 11, 13 |
| 13 — what changed, until marked seen | 8, 9, 11, 13 |
| 14 — no schema yet | 11, 13 |
| 15 — any workout on any day | 11, 12, 13 |
| 16 — the training flow, instructions and video after a tap | 1, 8, 11, 14, 20 |
| 17 — change values, mark not done, nothing more | 7, 12, 14 |
| 18 — effort, pain and note, optional | 1, 7, 12, 14 |
| 19 — what saving a training stores | 7, 9, 12, 14 |
| 20 — logged against the version opened | 7, 12 |
| 21 — failure keeps everything; one training per request id | 9, 12, 14 |
| 22 — the list of trainings | 12, 15 |
| 23 — editing a training; conflict | 3, 7, 9, 12, 15 |
| 24 — a training never changes afterwards | 3, 12 |
| 25 — the client's own routes, kind E | 2, 3, 9, 11, 12, 19, 20 |
| 26 — "Schema" entry; PC and phone | 13, 14, 15, 17, 18 |
| 27 — translations | 13, 14, 15, 17 |
| 28 — organisation isolation | 3, 8, 9, 20 |
| 29 — allow-listed responses; no note or pain in logs | 1, 11, 12 |

**Design-stage verification map: V-fixtures → tasks**
| V-fixture | Task |
|---|---|
| Concept look of the today screen (`Herstelcoach-concept-v0.2.html`, `pToday`; design.md, Verification ground truth) | 13 |
| Concept look of the training flow (`pTraining`) | 14 |
| Concept look of the schema editor (`fSchema`) | 17 |
| The three screens together at phone and PC width (spec.md, Verification) | feature close — the close-level `**Verification:**` in spec.md |

---

## Task 1: Shared contracts for the schema and the training

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `packages/shared/src/client-schema.ts` (new)
- `packages/shared/src/client-schema.test.ts` (new)
- `packages/shared/src/training.ts` (new)
- `packages/shared/src/training.test.ts` (new)
- `packages/shared/src/index.ts` (modified: re-exports)
- `packages/shared/src/schema-test-support.ts` (new: the two test files' helpers, not exported by the package; `decisions.md` [2026-12-17][e] (8))
- `apps/api/src/access/access.rules.test.ts` (modified: the parity table)

**Acceptance criteria:**
- Every id and key in both files goes through one shared id schema, `idSchema`, that accepts only a UUID in the database's own form (lower case, with hyphens), the pattern of `apps/api/src/access/access.rules.ts#isAccountId`, and never `z.uuid()`: an upper-case UUID is refused, and a lower-case one of any version is accepted. A parity test runs one table of cases — lower case of versions 1, 4 and 7 and of none, upper case, mixed case, no hyphens, braces, a trailing line break, too short — through `idSchema` and `isAccountId` and finds them agreeing on every case.
- **Text.** Every name goes through `plainName` — trimmed, 1–80 UTF-16 units, well-formed, no control character (U+0000–U+001F, U+007F–U+009F), no line or paragraph separator and no direction embedding, override or isolate (U+2028, U+2029, U+202A–U+202E, U+2066–U+2069) — and the note through `plainNote` — at most 2,000 UTF-16 units, well-formed, no control character but a line feed (U+000A) — the library's `storableText` rule (`packages/shared/src/library.ts`) made stricter. A name's characters are checked as sent, before trimming. A NUL, a lone surrogate, a tab or another control character, a separator or a direction embedding, override or isolate in a name (the marks LRM, RLM and ALM are accepted), and any control character but a line feed in the note, are refused; a name of 41 emoji (82 UTF-16 units) is refused, as Zod's own `.max` counts code points (`decisions.md` [2026-12-17][d]).
- A version number is at most 2,147,483,647, the largest the database's `integer` holds; a training's lines refuse a line key sent twice.
- `SchemaInput` holds exactly the fields in design.md (Shared contracts). It trims names and refuses an empty name or one over 80 UTF-16 units. It refuses a repeated weekday, more than 14 workouts, more than 10 blocks or 100 lines in a workout, more than 30 lines in a block, more than 200 lines in the schema (the totals in a `superRefine`), sets outside 1–10, an amount that is not a whole number, a weight outside 0–500 or not a multiple of 0.5, and a key used twice anywhere in the document.
- `SchemaDocument`, `SchemaView`, `TodayView`, `WorkoutForTraining`, `TrainingView` and `TrainingSummary` hold exactly the fields design.md lists, and parse with `z.strictObject` at every level. `SchemaDocument`, `SchemaView`, `WorkoutForTraining` and `TrainingView` lines carry their own `measure`, the library's `Measure`; `SchemaView`'s `exercise` holds only `id`, `name`, `archived` and the exercise's current `measure`. `WorkoutForTraining`'s `exercise` holds `id`, `name`, `instructions` and a `ClientVideo` or `null`: the library's flat link shape without a state — `{ kind: 'link', site, ref, key? }`, the fields of its `videoLinkSchema` beside `kind`, as `exerciseResponseSchema`'s link — or `{ kind: 'upload' }`.
- **Size.** `JSON.stringify` of a `SchemaInput` at every limit — 14 workouts, 140 blocks (10 a workout), 200 lines spread over them, every weekday on every workout, every name 80 characters of a three-byte character such as `€` (with control characters refused, the most bytes `JSON.stringify` writes for one UTF-16 unit of a name) — is under 100 KiB (102,400 bytes) in UTF-8, as is a `TrainingInput` for a workout of 100 lines (the most a workout holds) of 10 sets, every set with an amount and a weight, effort and pain on every line and a 2,000-character note of the same character. Measured on 2026-12-17: 75,505 and 59,751 bytes (`decisions.md` [2026-12-17][c] (4)); each test also asserts at least 20,000 bytes to spare, so a later field that eats the margin fails here first.
- `TrainingInput` refuses: effort outside 0–10 or not whole; a pain other than `less`, `same`, `more` or `null`; a note over 2,000 UTF-16 units or one `plainNote` refuses; an amount outside 1–3,600 or not whole; a weight outside 0–500 or not a multiple of 0.5. A set's amount and weight may be `null`.
- `TrainingEdit` carries `basedOnEditedAt` as an ISO time or `null`.
- `UpdatesSeenInput` is `{ upTo }`, an ISO time.

**Test plan:**
- Unit tests per schema, with one table of accepted and refused inputs for each.
- The two size tests, built with the schemas' own `parse`.
- The `idSchema`/`isAccountId` parity table in `apps/api/src/access/access.rules.test.ts`, which imports `idSchema` from `@herstelcoach/shared` (the shared package imports nothing of `apps/api`).
- A test that each response schema refuses an unknown key. These are the allow-lists the route tests of tasks 11 and 12 compare against.
- No external call.

---

## Task 2: The client-only access check

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/access/authorise.ts` (modified: `clientSelf`, `ClientSelfScope`, `isClientSelfScope`)
- `apps/api/src/access/authorise.test.ts` (modified)
- `apps/api/test-support/source-rules.ts` (modified: `scopeClasses` gains `ClientSelfScope`; `openChecks` gains `clientSelf`)
- `apps/api/src/source-rules.test.ts` (modified: its exact list of scope classes, "names the six scope classes", and rule 19's tests, "more than its three open checks")

**Acceptance criteria:**
- `authorise.clientSelf(actor)` gives a `ClientSelfScope` `{ organisation, clientId }` to a client, with `clientId` the actor's own account. It refuses a practitioner, the owner included, with `NotAllowedError('Only the client may do this.')`, and it runs no query.
- `isClientSelfScope` is true only for a scope that `clientSelf` made. A plain object with the same fields is not one.
- `scopeClasses` lists seven classes, `ClientSelfScope` the seventh, and `authorise.ts` still exports exactly those. `openChecks` gains `clientSelf`, so both of rule 19's patterns — `ownerCheckPattern` and, for `library/`, `ownerCheckBesideExerciseChangePattern` — accept `authorise.clientSelf` in any module, `library/` included, without taking it for an owner check; the tests' titles say seven scope classes and four open checks.

**Test plan:**
- Unit tests beside the existing ones for `practitioner(actor)`: a client, a practitioner, the owner, and a forged object.
- `apps/api/src/source-rules.test.ts` updated for the two lists, with a case for `authorise.clientSelf` in a file of `training/` and one of `library/`.

---

## Task 3: The five tables, their grants, the schema checks and the factories

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/schema.ts` (modified: `schemaVersions`, `trainings`, `trainingLines`, `trainingSets`, `clientUpdatesSeen`)
- `apps/api/src/db/migrations/` (new: `0010_…`, generated, and `0011_…`, the hand-written grants, and the journal `meta/_journal.json`)
- `apps/api/src/db/migrations.test.ts` (modified: the pair pinned statement by statement, as `the library migrations` are)
- `apps/api/src/db/training-tables.int.test.ts` (new)
- `apps/api/src/db/schema-checks.expected.ts` (modified)
- `apps/api/test-support/factories.ts` (modified: a schema version, a training with lines and sets, and the "updates seen" mark, `makeUpdatesSeen`; `decisions.md` [2026-12-17][f] (4))
- `apps/api/test-support/route-tests.ts` (modified: `stateOf` lists the five tables)

**Acceptance criteria:**
- The tables hold the columns, keys, composite references and checks in design.md (Data model). These include the client columns on every training table, `saved_by_role` checked `'practitioner'`, and `request_id` unique per client.
- `training_lines.measure` is checked against the library's three values, `repetitions`, `weighted_repetitions` and `seconds`.
- Every primary key is made by the database (`defaultRandom()`).
- Range checks cover `prescribed_sets`, `prescribed_amount` (1–3,600), `prescribed_weight_kg` (0–500), a set's `amount` (1–3,600), `weight_kg` (0–500) and `position` (1–10), `effort` (0–10), and the note (a `char_length` check of at most 2,000 characters — code points — a backstop under the shared rule's 2,000 UTF-16 units). A line's `position` has no range: it is unique per training, and a workout holds up to 100 lines.
- `as_prescribed` is checked false unless `done`.
- `numeric(5,1)` columns are read in number mode, and `logged_on` in string mode.
- Every table has `isolationPolicy` and row-level security.
- The grants are exactly those in design.md. No `DELETE` is granted on any table. `expectedSchema` pins the five tables and their grants — seventeen tables in all — and the schema checks pass. `migrations.test.ts` pins the new pair.
- `apps/api/src/db/training-tables.int.test.ts`, against PostgreSQL, shows the composite references in action:
  - a training line pointing at another client's training is refused;
  - a training pointing at another client's version is refused;
  - a version saved by a client account is refused.
- `drizzle-kit generate` produces nothing new after the migrations.

**Test plan:**
- The existing schema checks and migration tests, with the expected list extended and the new pair pinned.
- `training-tables.int.test.ts` for the composite references.
- Factories let the database make row ids, as the existing ones do, and make document keys and request ids with `crypto.randomUUID()`.

---

## Task 4: The honest-record scan

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,sr,pg,sc · promotions=2 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Files affected:**
- `apps/api/test-support/source-rules.ts` (modified)
- `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- **Honest-record scan.** As `.ndf/project/testing.md` (Other required tests) describes it: it fails on a Drizzle `.delete(` of `schemaVersions`, `trainings`, `trainingLines` or `trainingSets`, or a `delete from` naming one of their tables, in any file under `apps/api/src` that is not a test (`*.test.ts`, `*.int.test.ts`). It keeps the list of client-record tables, and the list of allowed removals as the only exceptions — empty until a feature builds one of the two — in one place for later features. It is the next free rule number after 29.
- The rule names no file that does not exist yet; the two rules that name `training/` files arrive with those files (tasks 8 and 9).
- The rule fails on a planted example and passes on the tree as it stands.

**Test plan:**
- A planted-example test in `apps/api/src/source-rules.test.ts`, in the way the existing rules are tested.

---

## Task 5: Today in the organisation's time zone

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/today.rules.ts` (new)
- `apps/api/src/training/today.rules.test.ts` (new)
- `apps/api/test-support/source-rules.ts` (modified: the directions table gains `training`, which may import `db`, `access`, `http`, `accounts` and `library` (narrowed by rule 31), and the `app.ts` and `server.ts` rows name `training`; the file-level allowance of `training/` to `library/videos.rules.ts`; `mayNotReadTheDatabaseClock` gains `training/`)
- `apps/api/src/source-rules.test.ts` (modified: its copy of the directions table and its list of modules; the allowance's planted examples)

**Acceptance criteria:**
- `localDay(now, 'Europe/Amsterdam')` reads the weekday and date from `Intl.DateTimeFormat('en-US', …).formatToParts`. Around each clock change it gives:
  - Saturday for `2026-03-28T22:59Z` and Sunday for `2026-03-28T23:00Z`;
  - Saturday for `2026-10-24T21:59Z` and Sunday for `2026-10-24T22:00Z`;
  - the right day on both sides of midnight UTC.
  
  These are the values in spec.md (Research findings).
- `workoutsOn(document, weekday)` gives the workouts of that weekday in document order. A workout with no weekday is never among them.
- `nextTrainingDay(document, today)` gives the first later date within seven days whose weekday has a workout, or `null` when no workout has a weekday. It counts on the date string through `Date.UTC`.
- **Directions.** `training` may import `db`, `access`, `http`, `accounts` and `library`, the last narrowed by the allowance below (rule 31), as rule 29 narrows `library`'s import of `accounts`; the `app.ts` and `server.ts` rows name it in this same task, since the test builds its expectation of those rows from its list of modules. No entry is made for `packages/shared`, which names no part. The directions test shows `cli/` and `background.ts`, where job code lives, refused when they import `training` — one part of the test that no scheduled job can change a schema (`.ndf/project/testing.md`, Other required tests; spec.md Requirement 6); the other is that a save takes a scope only a signed-in practitioner's `Actor` yields (Tasks 8 and 10; `decisions.md` [2026-12-17][j]).
- **What `training/` takes of `library/`.** Beside rule 29's `libraryMayTakeOfAccounts`, a file-level allowance lets a file of `training/` import from `library/` only `linkOf` and `stateOf` of `library/videos.rules.ts`, by an import that lists them in braces and nothing beside them. A planted import of `library/exercises.data.ts`, of another name of `videos.rules.ts`, a whole-file or default import, and passing one on, are each reported. (`linkOf` arrives in `videos.rules.ts` with task 8; the allowance names the file, which exists, and the test plants the import.)
- **Database clock.** Rule 9 refuses a read of the database's clock under `training/` too; it fails on a planted example there.

**Test plan:**
- Unit tests with fixed instants. No clock and no database.
- The directions, allowance and rule 9 cases in `apps/api/src/source-rules.test.ts`.

---

## Task 6: Settling a saved schema's lines

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/client-schema.rules.ts` (new)
- `apps/api/src/training/client-schema.rules.test.ts` (new)

**Acceptance criteria:**
- `settleLines(input, newest, exercises)` keeps a line when `newest` has its key with the same exercise. A kept line keeps that line's `measure`, also when the exercise is now archived or its measure changed in the library.
- Any other line is added:
  - it takes its `measure` from `exercises`;
  - an exercise not in the map answers `NotFoundError`;
  - an archived exercise answers `ConflictError`.
- It throws `InvalidInputError` in three cases:
  - an amount outside its measure's range (repetitions 1–300 for `repetitions` and `weighted_repetitions`, seconds 1–3,600 for `seconds`);
  - a weight missing on a `weighted_repetitions` line, or present on another;
  - a key used twice in the document.
- `exerciseCount(workout)` counts the workout's lines.

**Test plan:**
- Unit tests over each case of design.md (Line settling).
- One test settles the first schema, with no `newest`.

---

## Task 7: Building and editing a training

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/trainings.rules.ts` (new)
- `apps/api/src/training/trainings.rules.test.ts` (new)
- `apps/api/src/training/client-schema.rules.ts` (modified: `amountFits` and `weightFits` exported, shared with `settleLines`; `amountFits` later moved to `packages/shared/src/client-schema.ts`, `decisions.md` [2026-12-18][v] (5))

**Acceptance criteria:**
- `buildTraining` copies these from the version it is built against: the workout's name, each exercise's name at this moment, each line's measure, and each line's prescription.
- It requires every line of the workout exactly once, by key, each with the workout's set count. An unknown workout or line key answers `NotFoundError`, and any other difference answers `InvalidInputError`.
- A done set needs an amount within its line's range, and a weight exactly when the line's measure is `weighted_repetitions`; the weight's range and step (0–500, in steps of 0.5) are held by the shared `trainingInputSchema`/`trainingEditSchema`, which every input passes first (`decisions.md` [2026-12-17][l]).
- A set that is not done carries an amount and a weight only when the client entered them. They are held to the same ranges, and a weight is refused on a line whose measure is not `weighted_repetitions`.
- `asPrescribed` is set only on a done set whose amount and weight equal the prescription.
- The training's `loggedAt` is `now`, and its `loggedOn` is the date of the `today` it is given (`localDay`), never the UTC date of `now`.
- Effort, pain and the note are kept as sent, and `null` stays `null`; a note sent empty is stored as no note (`null`), in a new training and in an edit, so an untouched note field is never a change (`decisions.md` [2026-12-17][l]).
- `applyEdit(stored, edit, now)` applies the same rules. A set whose amount, weight or done mark changed loses `asPrescribed`, and no set gains it. When something changed, `editedAt` is `now`; it returns `null` when nothing changed.

**Test plan:**
- Unit tests:
  - an untouched training;
  - a changed set;
  - a not-done set with and without values;
  - a weight on a seconds line;
  - an out-of-range value on a not-done set;
  - a missing line, an extra line and a wrong set count;
  - edits that toggle `done`;
  - a note sent empty, stored as no note;
  - edits that change nothing — an untouched training, its lines in another order, an empty note for no note — returning `null`.

---

## Task 8: Reading versions, exercises and the organisation's time zone

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/schema-versions.data.ts` (new)
- `apps/api/src/training/schema-versions.data.int.test.ts` (new)
- `apps/api/src/training/exercise-reads.data.ts` (new)
- `apps/api/src/training/exercise-reads.data.int.test.ts` (new)
- `apps/api/src/training/exercise-facts.rules.ts` (new)
- `apps/api/src/training/exercise-facts.rules.test.ts` (new)
- `apps/api/src/library/videos.rules.ts` (modified: gains `linkOf`) and its test (modified)
- `apps/api/src/library/exercises.service.ts` and `apps/api/src/library/exercises.routes.ts` (modified: `linkOf` moved out; they import it from `videos.rules.ts`)
- `apps/api/src/accounts/organisations.data.ts` (modified: `organisationTimeZone`)
- `apps/api/src/accounts/organisations.data.int.test.ts` (modified)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: the reader rule for `exercises`)

**Acceptance criteria:**
- `newestVersion`, `versionByNumber` and `versionsSavedAfter` return the client's versions only. The two that return a document parse it with `SchemaDocument`, and a document that does not parse throws rather than reading as empty; `versionsSavedAfter` returns each version without its document (number, saver, time), newest first, saved strictly after `since` (`null` for all), so an old document that does not parse cannot break the today screen; `insertVersion` refuses a document that does not parse before storing it (`decisions.md` [2026-12-17][n]).
- Each version read carries its number, `savedAt` and who saved it, `{ id, name }`, read from `accounts` by `saved_by` in the same statement; a practitioner deactivated since keeps their account row and is shown by the name it holds (`decisions.md` [2026-12-17][m]).
- After a later save, `versionByNumber` reads an earlier version back unchanged — document, number, saver and time (`decisions.md` [2026-12-17][m]).
- **The scope first.** Every function of `schema-versions.data.ts` checks the scope it takes before any query — `insertVersion` with `isClientTeamScope`, the readers with the check of the scope class they accept (`isClientTeamScope` or `isClientSelfScope`) — and refuses a copy of a real scope or an object cast to one; a test of each shows the refusal and that nothing was read or written (requirement 6; `decisions.md` [2026-12-17][j]).
- `insertVersion` uses `insert … on conflict (organisation_id, client_account_id, number) do nothing returning`. It answers `ConflictError` when no row comes back, without catching an error inside the transaction.
- `linkOf` moves, unchanged, from `library/exercises.service.ts` to `library/videos.rules.ts`; the library's callers import it from there and the library's tests pass unchanged.
- `exercisesByIds` returns the organisation's exercises by id as stored — `id`, `name`, `measure`, `instructions`, `archived_at` and the six video columns — and decides nothing about a video. An id not in the database's form is left out before any query.
- `exerciseFacts(row, now)` gives `archived` (from `archived_at`) and a `ClientVideo` or `null`: a linked video made with `linkOf`, in the flat shape; an upload only when `stateOf(row, now)` gives `ready` — not while being prepared, not failed, not one still being prepared 15 minutes after upload (tested on both sides of the 15 minutes). It takes `linkOf` and `stateOf` from `library/videos.rules.ts` and nothing else of it (rule 31); a type it needs, such as `VideoState`, comes from `@herstelcoach/shared`. With `linkOf` moved, `source-rules.test.ts`'s "finds %s exporting %s" names `linkOf` of `videos.rules.ts` beside `stateOf`.
- `organisationTimeZone` returns the stored zone.
- **Reader of `exercises`.** A source rule lets only files under `library/` and `training/exercise-reads.data.ts` use the `exercises` table imported from `db/schema` (aliased imports included), not the word `exercises`, so the rules' `exercises` parameters do not trip it. `db/schema.ts`, the migrations, `schema-checks.expected.ts` and test support are exempt, written like the existing rules' exemptions. It fails on a planted example.
- Each module's isolation test shows two things:
  - a second organisation's rows can be neither read nor changed;
  - for the version functions, a second client of the same organisation's versions are never returned.

**Test plan:**
- Integration tests against PostgreSQL with the factories of task 3.
- One test of two inserts of the same number, where the second answers `conflict`.
- A version saved by a practitioner deactivated since, read back with the name the account row holds; an earlier version read back unchanged after a later save (`decisions.md` [2026-12-17][m]).
- Unit tests of `exerciseFacts` with fixed instants.

---

## Task 9: Storing, reading and editing trainings, and the "updates seen" mark

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/trainings.data.ts` (new)
- `apps/api/src/training/trainings.data.int.test.ts` (new)
- `apps/api/src/training/updates.data.ts` (new)
- `apps/api/src/training/updates.data.int.test.ts` (new)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: the writer rule for the training tables)

**Acceptance criteria:**
- Every function takes a `ClientSelfScope`, checks it with `isClientSelfScope` first, and filters every statement by `scope.clientId`.
- `insertTraining(ctx, scope, training, schemaVersionId)` takes the id of the stored version the training was built against (`StoredVersion.id`) beside `buildTraining`'s rows, and stores it as `schema_version_id` (`decisions.md` [2026-12-17][n]).
- `insertTraining` returns `{ id, created: true }` and writes the lines and sets in the same transaction. The same request id returns the stored id with `created: false` and writes nothing. The same request id with another workout key or version answers `ConflictError`. The same request id from a second client, or a second organisation, stores that client's own training.
- `trainingById` returns `null` for an id that is not in the database's form, and for another client's training.
- `trainingsOf` lists newest first; `trainingsLoggedOn` gives a day's trainings.
- `updateTraining` takes `basedOnEditedAt` and `now` and changes the training only when `edited_at is not distinct from` the value sent; otherwise it answers `ConflictError` and changes nothing. It sets `edited_at` from `now`, never from the database's clock, so a stored `edited_at` has the millisecond precision of the injected clock's `Date` and compares equal to the ISO string the previous answer carried; `basedOnEditedAt: null` matches only a training never edited. Two edits in a row, each sent with the previous answer's `editedAt`, both succeed.
- **Writer of the training tables.** A source rule lets only `training/trainings.data.ts` update `trainings`, `trainingLines` or `trainingSets` (the tables imported from `db/schema`, aliased imports included), with the same exemptions as the reader rule of task 8. It fails on a planted example.
- `markUpdatesSeen(upTo)` stores the later of the stored time and `upTo`, and never moves it back; `updatesSeenAt` reads the stored time, `null` when the client has none.
- Each module's isolation test covers a second organisation and a second client of the same organisation.

**Test plan:**
- Integration tests against PostgreSQL, including:
  - a concurrent pair of inserts with one request id;
  - a stale edit;
  - the two-edit round trip through ISO strings.

---

## Task 10: The schema routes

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/client-schema.service.ts` (new)
- `apps/api/src/training/client-schema.routes.ts` (new)
- `apps/api/src/training/client-schema.routes.int.test.ts` (new)
- `apps/api/src/app.ts` (modified: `appRouteSets(videoParts)` gains the schema routes)
- `apps/api/src/app.int.test.ts` (modified: its pinned list of routes gains the two schema routes)

**Acceptance criteria:**
- `GET` and `PUT /clients/:clientId/schema` answer every caller of kind B as `.ndf/project/testing.md`'s access matrix lists, through `authorise.clientAsPractitioner`. A refused call changes nothing (`stateOf`).
- **The scope first.** `schemaView` and `saveSchema` check their `ClientTeamScope` with `isClientTeamScope` before any query, and refuse a copy of a real scope or an object cast to one, storing nothing; tested. With Task 8's check in `insertVersion`, this is what keeps a scheduled job, which has no `Actor`, from saving a schema (requirement 6; `decisions.md` [2026-12-17][j]).
- The route parses the body with the shared `SchemaInput` before `saveSchema` is called, so `settleLines` only ever sees a parsed input (`decisions.md` [2026-12-17][k]).
- `saveSchema` does its work in one transaction:
  - it reads the newest version;
  - it answers `conflict` unless `basedOn` is its number, or `null` with none;
  - it settles the lines against it and inserts the next number;
  - it records who saved and when.
- Each value outside requirements 1 to 4 answers `invalid_input`.
- The view's `version` carries its number, who saved it (`{ id, name }`, as Task 8 reads it from `accounts`) and when; a client with no schema reads `version: null` and no workouts.
- After a later save, `GET` answers the newest version; an earlier version reads back unchanged at the data layer (`versionByNumber`, Task 8's test), as no route answers one (`decisions.md` [2026-12-17][p]).
- An archived exercise on an added line answers `conflict`, while a kept line whose exercise was archived later stays and reads back marked.
- A `basedOn` older than the newest, or past it up to 2,147,483,647, answers `conflict` and stores nothing; a larger number is refused by the shared parse as `invalid_input` (`decisions.md` [2026-12-17][d]).
- `GET /clients/:clientId/schema` answers each line's exercise with its current `measure` beside the line's own; after the exercise's measure is changed in the library (`PUT /api/exercises/:exerciseId`), a kept line keeps its measure and the two differ.
- `app.int.test.ts`'s list of routes names `GET` and `PUT /api/clients/:clientId/schema` as `.full` routes.

**Test plan:**
- Integration tests through the HTTP API.
- The access-matrix test for kind B on both routes.

---

## Task 11: The client's today, "updates seen" and workout routes

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/me.service.ts` (new: `today`, `markSeen`, `workoutForTraining`)
- `apps/api/src/training/me.routes.ts` (new)
- `apps/api/src/training/me.today.routes.int.test.ts` (new)
- `apps/api/src/app.ts` (modified)
- `apps/api/src/app.int.test.ts` (modified: the three routes of this task in its pinned list)
- `apps/api/test-support/route-tests.ts` (modified: a list of the callers of kind E, beside `notOwners` and `notPractitioners`)

**Acceptance criteria:**
- Each route allows the client themself alone, on their own record. It answers:
  - a practitioner (on the team, not on it, and the owner): `not_allowed`;
  - nobody signed in: `not_signed_in`;
  - a user of another organisation: never one of this organisation's rows.
  
  A refused call changes nothing.
- With an injected clock, `GET /me/today` answers:
  - today's workouts, with a workout logged today marked with its time;
  - the next training day on a rest day;
  - `schema: null` for a client with no schema;
  - each version saved since the client's mark, with who saved it and when.
- A stored time zone `localDay` refuses (unknown to `Intl`, or empty) is a server fault (500) on `GET /me/today`, never answered with a default zone (#fm-local-day; `decisions.md` [2026-12-17][i]).
- The "logged today" mark follows the organisation's day. A training logged at `2026-12-16T23:30Z` (00:30 on the 17th in Amsterdam) marks the workout done on the 17th's today screen, not the 16th's. One logged at `2026-06-16T22:30Z` (00:30 on the 17th, summer time) does the same.
- `POST /me/updates/seen { upTo }` keeps a version saved after `upTo` on the list. A `upTo` after now answers `invalid_input`.
- `GET /me/workouts/:workoutKey` answers the newest version's workout with each exercise's id, name, instructions and `ClientVideo` (through `exerciseFacts` with the injected clock): a linked video in the flat shape, a ready upload as `{ kind: 'upload' }`, and `null` for no video or an upload not ready. A key that is not in the database's form, or unknown, answers `not_found`.
- `app.int.test.ts`'s list of routes names `GET /api/me/today`, `POST /api/me/updates/seen` and `GET /api/me/workouts/:workoutKey`.
- Each response's keys match the shared schema's allow-list and nothing else.

**Test plan:**
- Integration tests through the HTTP API, with the kind E callers added to `route-tests.ts` as a list of their own, beside `notOwners` and `notPractitioners`.

---

## Task 12: Logging, listing, reading and editing trainings

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/me.service.ts` (modified: `logTraining`, `listTrainings`, `trainingView`, `editTraining`)
- `apps/api/src/training/me.routes.ts` (modified)
- `apps/api/src/training/me.trainings.routes.int.test.ts` (new)
- `apps/api/src/app.int.test.ts` (modified: the four trainings routes in its pinned list)

**Acceptance criteria:**
- **Parse, then build.** The routes parse the body with the shared `trainingInputSchema` or `trainingEditSchema` before the service runs, so a weight outside 0–500 or off the 0.5 step answers `invalid_input` and stores nothing (tested); the body is read with `bodyOf` but released only after `authorise.clientSelf`, so a refused caller is answered `not_allowed` or `not_signed_in` whatever the body holds (`decisions.md` [2026-12-17][q] (1)). `logTraining` loads the version by `input.versionNumber` — not the newest (requirement 20) — builds with `input.workoutKey`, and passes that version's `id` to `insertTraining` (`decisions.md` [2026-12-17][l]). A `versionNumber` that is no version of the client's — another client's, past the newest, or any with no schema — and a `workoutKey` that is no workout of that version answer `not_found` (`decisions.md` [2026-12-17][s] (1)).
- **Logging.** `POST /me/trainings` answers 201 with the training, and a second send of the same request id answers 200 with the same training, which is stored once. Another client's equal request id stores that client's own training, and the same request id for another workout answers `conflict`.
- **What a stored training reads back.** Untouched sets read back with the prescribed values and are marked "as prescribed"; changed sets carry the entered values; a not-done set has no amount or weight unless one was sent. Effort, pain and note are empty when not sent, and a note sent empty reads back as no note. A training logged at `2026-12-16T23:30Z` reads back with `loggedOn` `2026-12-17`, and one logged at `2026-06-16T22:30Z` with `2026-06-17`.
- **Version and later changes.**
  - A training logged against an older version keeps that version's prescription.
  - Changing the exercise's name and measure in the library (`PUT /api/exercises/:exerciseId`), and saving a new version, leave a logged training unchanged.
  - A workout with no weekday, and one of another weekday, can be logged.
  - Lines left out, sent twice, or with another set count answer `invalid_input`; a line key the workout does not have answers `not_found`, as Task 7's `buildTraining` does (`decisions.md` [2026-12-17][s]).
- **Listing and reading.** `GET /me/trainings` lists newest first. `GET /me/trainings/:id` answers `not_found` for another client's or another organisation's training, and for an id not in the database's form.
- **Editing.** `PUT /me/trainings/:id`:
  - stores the changes, sets edited-at, and clears "as prescribed" on a changed set;
  - deletes no row;
  - reads the stored training and applies `applyEdit` first: an edit that changes nothing answers 200 with the stored training and writes nothing, whatever `basedOnEditedAt` it was sent with, since nothing would be overwritten (tested with a stale `basedOnEditedAt` too);
  - answers `conflict` and changes nothing when an edit that would change something carries a stale `basedOnEditedAt` — the check `updateTraining` makes in its one statement (`decisions.md` [2026-12-17][l]).
- **Access and logs.** Every route answers the kind E callers as in task 11. Each response's keys match the allow-list. The log, captured with `apps/api/test-support/log-capture.ts#captureLog` while a training with a note and a pain value is logged and edited, contains neither. `app.int.test.ts`'s list of routes names `POST` and `GET /api/me/trainings`, and `GET` and `PUT /api/me/trainings/:id`.

**Test plan:**
- Integration tests through the HTTP API.
- The kind E access-matrix test.
- The log check with `captureLog`, in this test file, as the built route tests do theirs.

---

## Task 20: A client plays an uploaded instruction video

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/library/exercises.data.ts` (modified: `exerciseVideoForClient`)
- `apps/api/src/library/exercises.data.int.test.ts` (modified)
- `apps/api/src/library/exercises.service.ts` (modified: `openVideoForClient`; `decisions.md` [2026-12-17][t])
- `apps/api/src/library/video-file.routes.ts` (modified: `answerVideoFile` taken out of the practitioner route; `GET /me/exercises/:exerciseId/video-file`)
- `apps/api/src/library/video-file.int.test.ts` (modified)
- `apps/api/src/app.int.test.ts` (modified: the client's video route in its pinned list)
- `apps/web/src/ui/uploaded-video-player.tsx` (modified: a required `src`)
- `apps/web/src/ui/uploaded-video-player.test.tsx` (modified)
- `apps/web/src/screens/library/exercise-page.tsx` (modified: passes the practitioner route's address) and `apps/web/src/screens/library/exercise-page.test.tsx` (modified)

**Acceptance criteria:**
- `exerciseVideoForClient(ctx, scope, id)` checks its scope with `isClientSelfScope` first, answers `null` for an id not in the database's form before any query, and otherwise selects only `video_id`, `video_state` and `video_uploaded_at` of the organisation's exercise, archived or not. Its contract says the scope proves only a signed-in client of this organisation; its `clientId` filters nothing.
- The practitioner route's file answer is taken out once into `answerVideoFile` (design.md, Module contracts), and `readyVideoOf` takes the three upload columns. The practitioner route calls it and answers exactly as before — the existing `video-file.int.test.ts` cases pass unchanged.
- `GET /me/exercises/:exerciseId/video-file` (kind E, any client of the organisation) calls `authorise.clientSelf`, `exercises.service.ts#openVideoForClient` (which reads with `exerciseVideoForClient`) and `answerVideoFile`, and serves a ready uploaded video to any client of the organisation: an exercise in their schema, one in no schema of theirs, and an archived one. The answer is the same as the practitioner route's: the same headers, 206 with `Content-Range` for one range, 416 for a range outside the file, the whole file for several ranges or a bad header, headers only for `HEAD`, and `not_found` logged as `video file missing` when the file is gone.
- It answers `not_found` for an exercise with no video, one with a linked video, one being prepared, one still being prepared after 15 minutes, a failed one, one of another organisation, an unknown id, an id not in the database's form, and one whose file is missing (logged as `video file missing`) — with one fixed message, so the bodies of all nine are identical, which the test asserts; every practitioner, the owner included, `not_allowed`; nobody signed in `not_signed_in`. A refused call changes nothing.
- The practitioner route is unchanged, and a client still gets `not_allowed` there.
- `UploadedVideoPlayer` takes the file's address as a required `src`; the library's exercise page passes the practitioner route's address, and its test still finds it there.
- `app.int.test.ts`'s list of routes names `GET /api/me/exercises/:exerciseId/video-file` as a `.full` route.
- `exercises.data.ts`'s isolation test shows `exerciseVideoForClient` never reads a second organisation's exercise.

**Test plan:**
- Integration tests through the HTTP API in `video-file.int.test.ts`, with the planted files of `apps/api/test-support/video-files.ts` and the kind E callers of task 11.
- The isolation case in `exercises.data.int.test.ts`.
- A component test of the player with a given `src`; the library page's test with the practitioner address.

---

## Task 13: The client audience and the today screen

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=15 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/web/src/session/guards.tsx` (modified: `Audience` and `isFor` gain `client`; `RequireRole`)
- `apps/web/src/screens/client-home/client-home-page.tsx` and `client-home-page.test.tsx` (modified: the today screen above the team panel)
- `apps/web/src/screens/client-home/` (new components and tests)
- `apps/web/src/ui/button.tsx`, `button.module.css` and the button's test (modified: `expanded`, `size="large"`), `apps/web/src/styles/tokens.css` and `style-sheets.test.ts` (modified: seven tokens of the today card, `decisions.md` [2026-12-17][u] (9)), `apps/web/test-support/fake-api.ts` (modified: `todayAnswer`), `apps/web/src/session/guards.test.tsx` (modified: the client audience, and every guarded address derived from the route table), and the two web tests that list a client home's requests (`signed-in-layout.test.tsx`, `sign-in-page.test.tsx`)
- `e2e/client-home.spec.ts` (modified)
- `router.tsx`, `router.test.tsx` and `e2e/protected-addresses.json` are not changed here: the client's home is the shared index route, and the first client-only routes come in Tasks 14 and 15 (`decisions.md` [2026-12-17][u])
- `e2e/look.spec.ts`, `e2e/invitation.spec.ts`, `e2e/password-reset.spec.ts` and `e2e/settings.spec.ts` (modified only where they assert the client home's heading, `home.greeting`, or its team texts and the today screen moves them)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- A client's home shows the today screen with the team panel below. A practitioner never reaches a client route, and a client never reaches a practitioner route.
- The screen shows these states:
  - today's workouts as cards with name, number of exercises and "Start training";
  - a workout logged today shows "Done at <time>" and "Log again";
  - a rest day names the next training day, and names none when no workout has a weekday; a rest day is one where no workout's `today` flag is set — `nextTrainingDate` is answered on training days too, so it does not tell them apart (`decisions.md` [2026-12-17][r]);
  - "Log another workout" lists every workout, shown when the schema has a workout; a rest day's card has a "Log a training" button that opens that list (`decisions.md` [2026-12-17][u] (4), (10)); "My trainings" opens the list of trainings;
  - with no schema, "Your team has not set your schema yet".
- The updates list shows who saved each version and when. "Got it" sends the newest `savedAt` shown.
- Every text comes from both translation files.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, `pToday`; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with mocked responses built through the shared schemas' `parse`, so a mock cannot carry a field the contract lacks.
- The guard's client audience tested with a page put into the real route table (`guards.test.tsx`); the router's protected addresses change in Tasks 14 and 15.
- `e2e/client-home.spec.ts` updated for the new home, the other four specs kept passing, and `pnpm e2e` run once, in its phone and desktop projects.

---

## Task 14: The training screen

**Needs:** Task 20 (the client's video route and `UploadedVideoPlayer`'s `src`), built before this task.
**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=14 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/web/src/screens/training/` (new)
- `apps/web/src/router.tsx`, `apps/web/src/session/guards.test.tsx` and `e2e/protected-addresses.json` (modified: `/training/:workoutKey`; `router.test.tsx` reads the JSON and needs no change)
- `apps/web/src/styles/tokens.css` and `style-sheets.test.ts` (modified: the training screen's tokens, each a value the concept uses), `apps/web/test-support/fake-api.ts` (modified: `workoutAnswer`, `trainingAnswer`), `packages/shared/src/client-schema.ts` and `index.ts` (modified: `maxAmountOf` and `amountFits` moved here from `apps/api/src/training/client-schema.rules.ts`, which with `trainings.rules.ts` now reads them, and the weight schema and `amountFits` exported for the form's checks), `apps/web/src/language/locales.ts` (new: `locales`, moved from `apps/web/src/screens/client-home/when.ts`) (`decisions.md` [2026-12-18][v])
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- `/training/:workoutKey` sits in the router under `RequireSession status="full"` and a new `RequireRole audience="client"` group — the router's first client-only routes (`decisions.md` [2026-12-17][u]); a practitioner and the owner sent there go to `/clients`, and the router test and `e2e/protected-addresses.json` name it. `guards.test.tsx` derives the client group's addresses with its `addressesFor('client', routes)`, subtracts them in its check against `e2e/protected-addresses.json`, and sends a practitioner from each to `/clients`.
- The page shows the blocks as headings. Each line is an expandable row with its prescription (`3 × 10 @ 12,5 kg`, `3 × 30 sec`). Opened, a row shows:
  - the instructions as text, never as HTML;
  - a linked video in `LinkedVideoPlayer` with `load="tap"`, so no player before the tap; a ready upload in `UploadedVideoPlayer` with `src` set to the client's address, `/api/me/exercises/:exerciseId/video-file`; no video otherwise; a linked video's `VideoLink` is the flat `ClientVideo` without its `kind` (not the library's `linkIn`, whose input type carries an upload `state`), so `pnpm typecheck` passes;
  - one row per set, filled with the prescription.
- The client can change a set's values and mark a set or a whole line not done. A set marked not done is sent with no amount or weight unless the client typed one.
- Effort 0–10 and pain less/same/more start unset, can be cleared, and are sent only for lines where the client set them. There is one note, held to 2,000 UTF-16 units by the field's `maxLength` and sent as `null` when empty.
- The training is saved with "Save training" (`training.save`).
- The page is keyed by `workoutKey`. It makes a request id with `crypto.randomUUID()` when it opens, and a new one on the next opening after a successful save (the page then goes to today). The id and the draft are never written to the browser's storage, as `apps/web/test-support/kept-in-browser.ts#keptInBrowser` shows.
- A failed save keeps every value, and shows `ErrorNotice` with "Try again", which sends the same request id — except an `invalid_input` answer, which shows `training.notAccepted` and no retry; the form checks the per-measure limits and the note's rule before sending (`decisions.md` [2026-12-18][v] (5)–(7)).
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, `pTraining`; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests: no linked video's player before the tap; the uploaded player's address; no video for a line whose `video` is `null`; values kept with a retry after a failed save; the same request id on the retry and a new one after success; effort and pain only where set; the not-done set's body.
- The checks added with `decisions.md` [2026-12-18][v]: an `invalid_input` answer shows the hint to check the values and no retry; a pasted tab in the note becomes a space; a character the note may not hold is named at the note, nothing is sent, and the message clears once fixed; an amount over its measure's limit, a value that is no number and a weight off the half-kilo steps are outlined and not sent (`training-page.test.tsx`, `training-draft.test.ts`).
- `guards.test.tsx`: a practitioner and the owner sent from each client address end at `/clients`.
- `pnpm e2e` run once.

---

## Task 15: The trainings list and the edit of a training

**Needs:** Task 14 (the router's client group and the training form), built before this task.
**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/trainings/` (new)
- `apps/web/src/router.tsx`, `apps/web/src/session/guards.test.tsx` and `e2e/protected-addresses.json` (modified: `/trainings`, `/trainings/:id`; `router.test.tsx` reads the JSON and needs no change)
- `apps/web/src/screens/training/training-page.tsx` and `training-draft.ts` with their tests (modified: the form's parts — the exercise rows, set rows, effort, pain and note — moved for the edit to reuse, and a draft built from a stored training's values, so a stored set that differs from the prescription opens with its own values; `decisions.md` [2026-12-18][v]); `apps/web/src/screens/training/training-form.tsx` and `training-form.module.css` (new: the form's shared parts and their classes, moved out of `training-page.tsx` and its sheet), `training-page.module.css` (rewritten: the page's own classes); `apps/web/test-support/fake-api.ts` (modified: `trainingListAnswer`) (`decisions.md` [2026-12-18][w])
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- `/trainings` and `/trainings/:id` sit in Task 14's `RequireRole audience="client"` group (`decisions.md` [2026-12-17][u]); a practitioner and the owner sent there go to `/clients`, and the router test and `e2e/protected-addresses.json` name them.
- The list shows trainings newest first, each with its workout name, its date and an "edited" mark when edited.
- A training shows its stored values, with what was prescribed beside what was done, and "edited at <time>" when edited.
- "Change" opens the training form with the stored values. "Save changes" sends the edit with the `editedAt` it opened with, an empty note as `null`. The form checks the values and the note before sending, and an `invalid_input` answer shows the check-values hint with no retry, as on the training screen (`decisions.md` [2026-12-18][v] (5)–(7)). An edit that changes nothing is answered 200 with the stored training even from a stale copy (Task 12), and the page treats it as any successful save: it reads the training again and closes the form (`decisions.md` [2026-12-18][w] (2)).
- The save runs through `useChange` (`apps/web/src/session/use-change.ts`). On a `conflict` the form is kept, `trainings.editConflict` is shown, and the client is offered two choices: "Save mine over it", which resends with the newer `editedAt`, and "Discard mine".

**Test plan:**
- Component tests of the list, the detail, an edit, and both conflict choices.
- `pnpm e2e` run once.

---

## Task 16: The schema editor's draft

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/schema-editor/schema-draft.ts` (new)
- `apps/web/src/screens/schema-editor/schema-draft.test.ts` (new)
- `apps/web/src/prescription/prescription-fields.ts` (new: the fields' parsing and weight text, moved from `apps/web/src/screens/training/training-draft.ts`, which with its test and the training screens imports them from there), `packages/shared/src/client-schema.ts` and `index.ts` (modified: `setsSchema` and the count limits `MAX_WORKOUTS`, `MAX_BLOCKS_IN_WORKOUT`, `MAX_LINES_IN_BLOCK`, `MAX_LINES_IN_WORKOUT`, `MAX_LINES_IN_SCHEMA` exported), and the training screens' imports of the moved helpers (`training-form.tsx`, `stored-training-page.tsx`) (`decisions.md` [2026-12-18][x])

**Acceptance criteria:**
- The draft is a pure reducer over a draft opened from a `SchemaView` (`draftOf`), which holds the fields as typed text. It adds, renames, moves and removes workouts, blocks and lines, sets a workout's weekdays, and sets a line's sets, amount and weight.
- Every new workout, block and line gets a new key. A kept line keeps its key.
- `toInput(draft, basedOn)` gives a `SchemaInput` that the shared schema accepts.
- `open` replaces the draft; `refreshExercises(view)` brings each line's exercise facts and measure up to a reloaded view as `settleLines` would settle them; `checkPrescription(line)` judges a line by its own measure; `saveProblems(draft)` names, in draft order and with the key concerned, every reason the draft cannot be saved (`decisions.md` [2026-12-18][x] (6), (7)).

**Test plan:**
- Unit tests of each action.
- A round trip from a `SchemaView` to a `SchemaInput` with no change.

---

## Task 17: The schema editor screen and its "Schema" entry

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/schema-editor/` (new: the screen, the exercise picker, the conflict notice)
- `apps/web/src/screens/clients/client-summary-page.tsx` (modified: "Schema")
- `apps/web/src/router.tsx` and `e2e/protected-addresses.json` (modified: `/clients/:clientId/schema`, under the practitioners' `RequireRole`; `router.test.tsx` and `guards.test.tsx` read the route table and the JSON)
- `apps/web/src/styles/tokens.css` and `style-sheets.test.ts` (modified: the editor's tokens, each a value of the concept), `apps/web/test-support/fake-api.ts` (modified: `schemaViewAnswer`); `apps/web/src/ui/use-modal-dialog.ts` (new: the modal dialog's open, focus, close and Escape handling) and `apps/web/src/owner/reconfirm-dialog.tsx` (modified: uses it, its behaviour and tests unchanged); `apps/web/src/screens/library/library-page.tsx` (modified: `listPath` exported for the picker); `apps/web/src/screens/schema-editor/schema-draft.ts` and its test (modified: every `SaveProblem` carries `key`, `null` for the whole schema) (`decisions.md` [2026-12-18][y])
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- "Schema" on the client's summary opens the editor, built on Task 16's draft (`schema-draft.ts`).
- The editor shows the workouts as sections, with weekday toggles, blocks and lines. Each line shows its sets, its amount with its unit, kg when the line's measure is `weighted_repetitions`, an archived mark, and a "measure changed" mark (`schemaEditor.measureChanged`) on a line whose `measure` differs from its exercise's current one, telling the practitioner to replace the line to use the new measure. The editor also shows who saved the version it opened and when — "Saved by you, <time>" when that is the signed-in practitioner, else "Saved by <name>, <time>" — and after a successful save opens the answer as the new version (`decisions.md` [2026-12-18][y] (2)).
- "Add exercise" opens a picker, a modal dialog, over the library's unarchived exercises, with search, grouped "My exercises" (one's own and favourites, from `GET /api/exercises?filter=mine&search=…`) and "Organisation" (the rest of `GET /api/exercises?filter=all&search=…`), a colleague's exercise naming its maker; a picked exercise's line takes the item's `measure`, and the picker closes ([y] (6)).
- "Save" sends the whole schema once. Nothing reaches the client before the save. "Save" is disabled, with "No changes to save.", while the draft would save the same schema as the version opened ([y] (3)). A draft that cannot be saved is not sent: the editor says why and marks the place — each reason of `saveProblems`, with the workout, block or line it concerns (`decisions.md` [2026-12-18][x] (7)).
- When a save answers `conflict`, the draft is always kept, and the editor reads the schema again (the save runs through `useChange`, whose reload is that read); the draft's lines then take the reloaded view's exercise facts through `refreshExercises`, so the archived and "measure changed" marks are those of the newest copy ([x] (6)):
  - With a newer version, it names who saved it and when. It offers "Save mine over it", which resends the draft based on the newer number, and "Discard mine and open the newest".
  - Without a newer version, it reads the library's unarchived exercises again and marks each added line whose exercise is no longer among them.
  - A known limit, carried from `decisions.md` [2026-12-18][x] (8): a line added with an exercise the reloaded view does not show keeps the measure it was picked with; if the library changed that exercise's measure in between, the server settles the line with the new one.
- The editor is designed for a PC and usable on a phone.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, `fSchema`; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests:
  - adding, renaming, reordering and removing, then one save;
  - both conflict causes and both choices on a newer version;
  - the archived mark;
  - the "measure changed" mark, shown for a line whose measure differs from its exercise's and not for one whose measure matches;
  - a draft that cannot be saved showing its reasons at their places and sending nothing;
  - the archived and "measure changed" marks brought up to the reloaded copy after a conflict.
- `pnpm e2e` run once.

---

## Task 18: A browser test of critical paths 2 and 3

**Needs:** Tasks 13, 14, 15, 17 and 20 built before it.
**Status:** COMPLETE
**Cost:** class=C1 · reviewers=tqg,pg · promotions=1 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C1
**Reviewers (declared):** tqg
**Files affected:**
- `e2e/schema-and-training.spec.ts` (new)
- `e2e/fixtures.ts` (modified only if `makePractice` needs more; exercises are made with `apps/api/test-support/factories.ts#makeExercise`, as `e2e/library.spec.ts` does; `makePractice` also returns the organisation, for its time zone)
- `apps/api/package.json` (modified: `./src/training/today.rules.ts` exported, so the spec works out today with the server's own `localDay`, as `e2e/prepare-database.ts` imports `./src/cli/migrate.ts`; `decisions.md` [2026-12-18][z])

**Acceptance criteria:**
- In both the phone and the desktop project of `e2e/playwright.config.ts`, a practitioner opens the client's page, follows "Schema", and saves a schema with a workout on today's weekday.
- The client opens the app and reaches today's training in at most two taps. They tap "Save training" (`training.save`), and the training appears in their list (`decisions.md` [2026-12-18][z] (4)).
- The practitioner changes the schema, and the client's next training shows the change.

**Test plan:**
- `pnpm e2e`. When the test's exercise has a linked video and the client taps it, the provider's address is answered with `e2e/fixtures.ts#answerWithEmptyPage`, since the page watch fails a test on any request to another host.

---

## Task 19: The testing guide and the domain words

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=pq · promotions=0 · waivers=0 · dispatches=1 · runtime=n/a
**Class:** C1
**Reviewers (declared):** none
**Files affected:**
- `.ndf/project/testing.md` (modified)
- `.ndf/project/conventions.md` (modified)

**Acceptance criteria:**
- `testing.md`'s access matrix gains kind E, "the client's own action", with its callers as spec.md Requirement 25 states them; its opening sentence, "one of the four kinds A to D or an account route", says five kinds, and the matrix tells the kind E routes under `/me` from the account routes there, which every caller with a full session may call. The client's video route is kind E, with the one difference that it admits any client of the organisation, not only one acting on their own record: its row expects another client of the same organisation to be served (`decisions.md` [2026-12-17][c] (1)).
- The schema read is listed as kind B.
- Critical paths 2 and 3 name the browser test of task 18.
- The honest-record scan is described as built, with its list of tables.
- The rule that no scheduled job can change a schema names its tests: the directions case of task 5, and the scope-first tests of tasks 8 and 10 (`decisions.md` [2026-12-17][j]).
- `conventions.md` adds the domain words "schema version" and "exercise line".

**Test plan:**
- None: planning documents only; `planning-quality` reads them.

---

## Task 21: Headings on the client's screens follow the concept's heading rule

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=tqg · promotions=0 · waivers=0 · dispatches=3 · runtime=n/a
**Class:** C1
**Reviewers (declared):** tqg
**Files affected:**
- `apps/web/src/screens/client-home/today-section.module.css` (modified: `.title`)
- `apps/web/src/screens/training/training-page.module.css` (modified: `.blockHeading`)
- `apps/web/src/styles/style-sheets.test.ts` and `tokens.css` (modified only if the token rule needs it)
- `apps/api/src/training/exercise-reads.data.ts` (modified: a comment, `decisions.md` [2026-12-18][aa] (2))

**Acceptance criteria:**
- Added at the feature's close (`decisions.md` [2026-12-18][aa] (1)): the whole-feature rendered-output check found the concept's heading rule (`letter-spacing: -0.01em; text-wrap: balance`) missing on the today card's heading and the training screen's block headings. Both now follow it; the other headings of the client's screens are checked and follow it where the concept's applies.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, `pToday`, `pTraining`; the whole-feature check at the close, run again.
- No other visual change: `style-sheets.test.ts` and the screens' tests pass.
- `exercisesByIds`' comment says its ids come from a stored document or from the lines of a parsed save (`decisions.md` [2026-12-18][aa] (2)).

**Test plan:**
- `style-sheets.test.ts` and the screens' component tests; the rendered-output check measures the headings.
