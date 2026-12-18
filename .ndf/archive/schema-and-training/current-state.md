# Current state: schema-and-training

Written at the feature's close, 2026-12-18. The feature was built from one flat task list of 21
tasks (Task 20, added by the scope-correction [2026-12-17][c], built after Task 12; Task 21, a
style fix the close's whole-feature check called for, [2026-12-18][aa]) on top of
`foundation` and `exercise-library`, both shipped; the plan was first corrected against their built
code, as it had been written against a dropped branch of the library ([2026-12-17][c]).

## What was built

- **Shared contracts** (Task 1): `packages/shared/src/client-schema.ts` and `training.ts` — the
  schema's input, stored document and editor view; the today view, the workout to train, a
  training's input, edit, view, summary and list; the "updates seen" input; one id schema in the
  database's form of a UUID; the text rules `plainName` and `plainNote`, counted in UTF-16 units.
- **Access** (Task 2): `authorise.clientSelf` and `ClientSelfScope`, the seventh scope class — a
  client on their own record; every practitioner, the owner included, `not_allowed`.
- **Data** (Tasks 3, 8, 9): five tables — `schema_versions` (one immutable JSON document per save),
  `trainings`, `training_lines`, `training_sets` and `client_updates_seen` — in migrations `0010`
  and `0011`, with no DELETE grant, every training table carrying the client; the data functions
  of `apps/api/src/training/`, each checking its scope first.
- **Server** (Tasks 5–12, 20): the module `apps/api/src/training/` — today in the organisation's
  time zone (`today.rules.ts`), settling a save's lines against the newest version
  (`client-schema.rules.ts`), building and editing a training (`trainings.rules.ts`), the schema
  routes for the treatment team and the client's own routes under `/me`; in `library/`, the client's
  route for a ready uploaded video through the one `answerVideoFile` both video routes share.
- **Source rules** (Tasks 4, 5, 8, 9): rules 30–33, rule 9 widened to `training/`, the directions
  row of `training`.
- **Web app** (Tasks 13–17): the client audience in the guards; the client's home as the today
  screen; the training screen; the list of trainings and the edit of one; the schema editor with
  its draft reducer, exercise picker and conflict notice, opened from "Schema" on the client's page.
- **Browser test and guide** (Tasks 18, 19): `e2e/schema-and-training.spec.ts` (critical path 2 up
  to the client's list of trainings, and critical path 3, phone and desktop); `.ndf/project/
  testing.md` (access kind E, the honest-record scan as built) and the domain words in
  `.ndf/project/conventions.md`.

- **The close's fix** (Task 21): the concept's heading rule on the today card's heading and the
  training screen's block headings.

What is left open is in `open-questions.md`: the length of the today screen's list of what changed,
the owner's privacy notice, a cap on video streams, a word on the library's archive action, one
description statement corrected on the last check, and `foundation`'s question whether a file that
is not a test may import a test file.

## Key decisions

Stated in the system description with their `Decided:` lines; the ones to know first:
- A schema is saved whole, as one immutable version, only when based on the newest; a unique
  (client, number) settles two saves at once, and the editor keeps the draft on a `conflict`
  ([2026-12-17][b] (1), (2)).
- A line keeps the exercise, measure and prescription it was saved with; the exercise's name,
  instructions and video follow the library. A logged training copies the names, measure and
  prescription at saving, so a later change to the schema or the library changes nothing in it
  ([2026-12-17][b] (3), (4); [2026-12-17][c] (2)).
- The client's own routes are a new access kind, E, through `authorise.clientSelf`; any client of
  the organisation may play any ready uploaded video of its exercises, archived ones included
  ([2026-12-17][b] (5); [2026-12-17][c] (1)).
- A training is stored once per request id the page made; a reload starts a new one
  ([2026-12-17][b] (6); design.md #fm-duplicate-done).
- Clients of one organisation are kept apart by the client columns and references in the database
  and by the data functions' filter on the scope, not by a second row-level policy ([2026-12-17][f] (6)).
- An empty note is no note; an edit that changes nothing writes nothing and is no `conflict`
  ([2026-12-17][l]).
- The limits — at most 14 workouts, 10 blocks and 100 lines in a workout, 30 in a block, 200 in a
  schema; names 80 and the note 2,000 UTF-16 units — keep the largest schema and training under the
  100 KiB body limit ([2026-12-17][c] (4), [2026-12-17][d]).
- On the screens: an `invalid_input` answer shows a hint and no retry; forms hold what was typed and
  outline what is wrong instead of refusing keystrokes; the editor offers no save that would change
  nothing ([2026-12-18][v], [x], [y]).

## Locked interfaces

Read them from the system description: `.ndf/project/architecture.md` and the pages
`training.md` (new), `access.md`, `library.md`, `data-isolation.md` and `people.md`. In short:
- Routes: `GET` and `PUT /api/clients/:clientId/schema` (kind B); `GET /api/me/today`,
  `POST /api/me/updates/seen`, `GET /api/me/workouts/:workoutKey`, `POST` and `GET /api/me/trainings`,
  `GET` and `PUT /api/me/trainings/:id`, `GET`/`HEAD /api/me/exercises/:exerciseId/video-file`
  (kind E).
- Shared contracts: `schemaInputSchema`, `schemaDocumentSchema`, `schemaViewSchema`,
  `todayViewSchema`, `workoutForTrainingSchema`, `clientVideoSchema`, `trainingInputSchema`,
  `trainingEditSchema`, `trainingViewSchema`, `trainingSummarySchema`, `trainingListSchema`,
  `updatesSeenInputSchema`; `idSchema`, `plainName`, `plainNote`, `withinUnits`.
- Shared limits: `PLAIN_NAME_MAX_LENGTH`, `MAX_WORKOUTS`, `MAX_BLOCKS_IN_WORKOUT`,
  `MAX_LINES_IN_BLOCK`, `MAX_LINES_IN_WORKOUT`, `MAX_LINES_IN_SCHEMA`, `MAX_SETS`,
  `MAX_VERSION_NUMBER`, `NOTE_MAX_LENGTH`, `maxAmountOf` and `amountFits`, `weightKgSchema`.
- Access: `authorise.clientSelf`, `ClientSelfScope`, `isClientSelfScope`; seven scope classes, four
  open checks.
- Source rules: 30, the honest-record scan, with `clientRecordTables` and its empty list of allowed
  removals for later features to extend; 31, a file of `training/` takes only `linkOf` and `stateOf`
  of `library/videos.rules.ts`; 32, only `library/` and `training/exercise-reads.data.ts` use the
  `exercises` table; 33, only `training/trainings.data.ts` updates the three training tables.
- In `library/`: `linkOf` now in `videos.rules.ts`; `exerciseVideoForClient`, `openVideoForClient`,
  `answerVideoFile`; `UploadedVideoPlayer` takes a required `src`. In `http/`: `bodyOf` in
  `request-body.ts`.

## Conventions established

- In `.ndf/project/conventions.md`: the domain words "schema version", "exercise line" and
  "training line"; text lengths counted in UTF-16 units; a route reads its body with `bodyOf`
  before the access check; a form field keeps the text typed, and an `invalid_input` answer offers
  no retry; an optional text sent empty is stored as `null` ([2026-12-18][aa] (5)).
- In `.ndf/project/testing.md`: access kind E, "the client's own action", told apart from the
  account routes under `/me`; the honest-record scan as built; the tests that keep a scheduled job
  from changing a schema.
- A source rule's known limits are pinned by tests that fail on purpose if the rule starts catching
  them (rules 30, 32, 33).
- Each data function checks the scope it takes before any query, and a copy or a cast scope is
  refused — tested per function ([2026-12-17][j]).
- A screen's new design tokens are values the concept uses, added to `tokens.css` and pinned by its
  test; a part a second screen needs moves to a shared file (`ui/use-modal-dialog.ts`,
  `prescription/prescription-fields.ts`, `screens/training/training-form.tsx`, `language/locales.ts`).

## Lessons learned

- The rendered-output checks failed first on Tasks 13, 14 and 17 — the today card, the training
  screen and the schema editor each came back short of the concept's look — and passed only once
  each screen was measured against the concept's own values (spacing, sizes, tints) and every
  intended departure was written down as such ([2026-12-17][u], [2026-12-18][v], [y];
  `decided-without-owner.md` 12–14). Measure the reference first, then build.
- The plan's records drifted from the builds again and again — contracts, criteria, file lists —
  and were brought back with K1 and K2 entries after each task; the close's sweep of the parked
  findings brought spec, design and tasks to the shipped wording (the button is "Save training",
  the today screen as built, the editor as built). A criterion written before the screen exists
  should name behaviour, not labels.
- Zod 4's `.max` counts code points, not UTF-16 units; a byte budget must be counted the way the
  bytes are written ([2026-12-17][d]).
- A missing import edge does not keep a timer out of a module; what keeps a scheduled job from
  acting is a scope only a signed-in user's `Actor` yields ([2026-12-17][j]).
- A plan written against another feature's plan, rather than its code, needs reading against the
  built code before the first task ([2026-12-17][c]) — the same lesson `exercise-library` learned.
