# Tasks: client-overview

Built on `main` once `schema-and-training` has shipped and been merged into it, and `main` merged into `feature/client-overview` (spec.md, Assumptions). Planned against `main` at `e27cc46` and the `schema-and-training` plan on `origin/feature/schema-and-training` at `4478d2e` (pre-Tasks checkpoint, 2026-12-18: both unchanged since the design; its `decisions.md` [2026-12-17][b] `[affects: feature-client-overview]` — "client-overview reads trainings through a kind A route of its own" — is met by Task 8's route). Names marked *planned* in design.md are `schema-and-training`'s; Task 1 checks every one of them against the built code before any other task starts. Migration numbers follow `schema-and-training`'s pair, `0010`/`0011`. Tasks are built in the order they appear here.

## Backward-traceability tables (M+ only)
**Coverage map: spec P1 requirements → tasks**
| Requirement | Task(s) |
|---|---|
| 1 — a training as an open item; edited shown as edited | 8, 11, 13, 19 |
| 2 — the "handled" mark and its `upTo` | 2, 12, 14, 19, 22 |
| 3 — the handled time | 11, 14 |
| 4 — undo of the newest mark, once | 11, 12, 14, 19 |
| 5 — the three signals, for active clients only | 8, 11, 13, 15, 17, 19 |
| 6 — nothing stored by a scheduled job | 9, 11 |
| 7 — the practice's inactivity days, owner-only | 3, 9, 16 |
| 8 — a client's own inactivity days | 3, 10, 13, 20 |
| 9 — starting a trajectory; dates; weeks | 2, 4, 6, 20 |
| 10 — current and next; planned, running, ended | 4, 5, 6, 20 |
| 11 — one current and one next; promotion; `expectedSlot` | 3, 5, 6, 20 |
| 12 — changing dates; errors | 4, 5, 6, 20 |
| 13 — nothing deletes a trajectory, a mark or a change | 3, 5, 12 |
| 14 — logging only while the current trajectory runs; replay | 7, 21, 22 |
| 15 — "week x of y" and the today screen without a running trajectory | 4, 7, 21, 22 |
| 16 — the client's view of their trajectory, kind E, allow-listed | 2, 7 |
| 17 — the client list's rows and filters | 13, 15, 17, 22 |
| 18 — the client's page and its panels | 13, 19, 20, 22 |
| 19 — the feed, its limit, opening a training | 2, 8, 11, 13, 18, 19 |
| 20 — each route's callers by kind; a refused call changes nothing | 6, 7, 8, 9, 10, 13, 14, 15 |
| 21 — translations; PC and phone | 16, 17, 18, 19, 20, 21 |
| 22 — organisation isolation; the honest-record list | 3, 5, 7, 8, 9, 10, 12 |
| 23 — no pain value or note text in logs | 8, 13, 15 |

**Design-stage verification map: V-fixtures → tasks**
| V-fixture | Task |
|---|---|
| The client list's filters, badge and signal flag (`Herstelcoach-concept-v0.2.html`; design.md, Verification ground truth) | 17 |
| The client's page: the open bar with "Handled", its done state with "Undo", and the signal cards | 19 |
| The practice setting's one control | 16 |
| The client's "Week x of y" with a progress bar | 21 |
| The list and the client's page at PC width, and the today screen at phone width, together (spec.md, Verification) | feature close — the close-level `**Verification:**` in spec.md |

---

## Task 1: Check the plan against the built `schema-and-training`

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=pq · promotions=0 · waivers=0 · dispatches=2 · runtime=n/a
**Class:** C1
**Reviewers (declared):** none
**Files affected:**
- `.ndf/active/client-overview/spec.md`, `design.md`, `tasks.md`, `decisions.md` (modified only where a premise does not hold)

**Acceptance criteria:**
- `/implement` builds no other task of this list until `schema-and-training` is merged into `main` and `main` into `feature/client-overview`; until then this task stops with that as the reason.
- Each name design.md marks *planned* is read in the built code and found as the design uses it, or the plan is corrected first through `/implement`'s plan-correction rungs: `authorise.clientSelf`, `ClientSelfScope` and `isClientSelfScope`; `idSchema`; `TodayView`, `TrainingView`, `TrainingInput` and `TrainingEdit` in `packages/shared/src/training.ts`; the training tables' `logged_at`, `logged_on`, `edited_at`, `request_id` and the per-line pain values `less`, `same`, `more` or null; `logTraining`'s path to a stored request id and `editTraining` in `training/me.service.ts`; `trainingById` and `trainings.data.int.test.ts`; `localDay` in `training/today.rules.ts` and `organisationTimeZone` in `accounts/organisations.data.ts`; the honest-record scan's list of client-record tables and list of allowed removals in `apps/api/test-support/source-rules.ts`; `mayNotReadTheDatabaseClock` holding `training/`; the `training` row of the directions table; the expected schema's seventeen tables; the web paths `apps/web/src/screens/client-home/`, `training/` and `trainings/`, and `e2e/schema-and-training.spec.ts`; testing.md's kind E and the kind A example; the migrations `0010`/`0011`; a factory of logged trainings in `apps/api/test-support/factories.ts`; and the tests Task 7 modifies, `me.trainings.routes.int.test.ts` and `me.today.routes.int.test.ts`.
- The source rules this plan extends are found by their names (`mayNotReadTheDatabaseClock`, the owner-routes rule that names `ownerRead` and `ownerChange`), and the rule numbers design.md cites for them, 9 and 23, are those in the built `source-rules.test.ts`.
- The isolation level `db.inOrganisation`'s transactions run at is read in `apps/api/src/db/` and found to be READ COMMITTED, PostgreSQL's default, on which design.md #fm-end-during-save relies; any other level is a plan correction before Task 7.
- What was checked, and anything corrected, is one entry in `decisions.md`.

**Test plan:**
- None: a reading of the built code against the plan. Where a fact is a runtime one (the isolation level as a connection sees it), a throwaway probe in a scratch test folder that is not tracked, removed after.

---

## Task 2: Shared contracts for trajectories and the overview

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `packages/shared/src/trajectory.ts` (new)
- `packages/shared/src/trajectory.test.ts` (new)
- `packages/shared/src/overview.ts` (new)
- `packages/shared/src/overview.test.ts` (new)
- `packages/shared/src/index.ts` (modified: re-exports)

**Acceptance criteria:**
- `dateSchema` accepts a `YYYY-MM-DD` day the calendar has (`z.iso.date()`) in the years 2000 to 2099, and refuses 1999-12-31, 2100-01-01, 2027-02-29, a time, and text in another form. `endDateForWeeks(startDate, weeks)` is the start date plus `7 × weeks − 1` days through `Date.UTC` on the date's parts: 4 weeks from 2027-03-01 is 2027-03-28, across a clock change and a leap day alike.
- `TrajectoryInput` is `{ startDate, endDate }` or `{ startDate, weeks }` with `weeks` a whole number from 1 to 104; `TrajectoryChange` is `{ expectedSlot, startDate, endDate }` and `TrajectoryEnd` `{ expectedSlot }`, with `expectedSlot` `current` or `next`; `TrajectoryView` and `ClientTrajectory` hold exactly the fields of design.md (Components and interfaces, Shared contracts). `ClientTrajectory` is a union by `state` (`none`, `planned`, `running`, `ended`) with no author, no slot, and nothing about marks, signals or a next trajectory.
- `Signal`, `ClientRowOverview`, `OpenItem`, `ClientOverview`, `HandledInput`, `FeedItem`, `FeedPage` and `PracticeSettings` hold exactly the fields design.md lists. `OpenItem` and `FeedItem` are unions by `kind`; `OpenItem` has the one kind `training` today.
- `HandledInput`'s `upTo` must match `YYYY-MM-DDTHH:mm:ss.SSSZ` and not be before the year 2000; a time without milliseconds, with an offset, or in 1999 is refused. Whether it is after now is the server's check (Task 14).
- `InactivityDaysInput` is `{ days }`, a whole number from 1 to 90 or `null`; `PracticeSettings` is `{ inactivityDays }`, a whole number from 1 to 90.
- `feedLimitSchema` reads the query's `limit` text: a multiple of 30 from 30 to 600 is accepted as a number; 0, 15, 45, 630, `30.0`, `-30` and text are refused.
- Every object schema is `z.strictObject` at every level; ids go through `idSchema` (*planned*).

**Test plan:**
- Unit tests per schema, each with one table of accepted and refused inputs.
- A test that each response schema refuses an unknown key: these are the allow-lists the route tests of tasks 6, 7, 8, 13 and 15 compare against.
- No external call.

---

## Task 3: The four tables, the practice column, their grants and triggers, and the factories

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/schema.ts` (modified: `organisations.inactivityDays`, `trajectories`, `trajectoryChanges`, `handledMarks`, `clientInactivityDays`)
- `apps/api/src/db/migrations/` (new: `0012_…`, generated, and `0013_…`, the hand-written grants and two triggers, and the journal `meta/_journal.json`)
- `apps/api/src/db/migrations.test.ts` (modified: the pair pinned statement by statement)
- `apps/api/src/db/overview-tables.int.test.ts` (new)
- `apps/api/src/db/schema-checks.expected.ts` (modified)
- `apps/api/test-support/factories.ts` (modified: `makeTrajectory`, `makeHandledMark`, `makeInactivityDays`)
- `apps/api/test-support/route-tests.ts` (modified: `stateOf` lists the four tables and the practice column)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: the honest-record list)

**Acceptance criteria:**
- The tables, the column, their keys, composite references, checks and the partial unique index are those of design.md (Data model): the client columns on every table; every author column a composite reference with its role checked `'practitioner'`; `slot` checked `current` or `next`; `end_date >= start_date`; `ended_by`/`ended_at` and `undone_by`/`undone_at` both null or both set; `inactivity_days` and a client's `days` from 1 to 90; ids from `defaultRandom()`; times through the `time` helper; dates in Drizzle's string mode.
- The grants are exactly those of design.md (Grants and triggers); no `DELETE` on any of the four tables. The two triggers refuse an update of a `trajectories` row whose `ended_at` is set, and of a `handled_marks` row whose `undone_at` is set, in the way of `0007_team_grants_and_trigger.sql`'s `team_memberships_end_is_final`.
- `expectedSchema` pins the four tables, the column, the grants and the triggers' functions — twenty-one tables in all — and the schema checks pass; `migrations.test.ts` pins the new pair; `drizzle-kit generate` produces nothing new after them.
- `overview-tables.int.test.ts`, against PostgreSQL, as `team-tables.int.test.ts` does for the team tables, shows: a second open trajectory of a client in the same slot refused by the partial index, and one in the other slot accepted; an ended trajectory and an undone mark refused an update by the triggers; a trajectory change pointing at another client's trajectory refused; a mark or a trajectory authored by a client account refused; a `DELETE` on each table refused to the application role; a new organisation's `inactivity_days` 7.
- The honest-record scan's list of client-record tables gains `trajectories`, `trajectory_changes` and `handled_marks`; its list of allowed removals stays empty; a planted `.delete(` of each fails the scan.
- Every new table has `isolationPolicy` and row-level security.

**Test plan:**
- The existing schema checks and migration tests, extended.
- `overview-tables.int.test.ts` as above.
- The honest-record scan's planted-example test, extended.
- Factories let the database make row ids, as the existing ones do.

---

## Task 4: The trajectory rules

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/api/src/training/trajectories.rules.ts` (new)
- `apps/api/src/training/trajectories.rules.test.ts` (new)

**Acceptance criteria:**
- `trajectoryState`, `weekOf`, `checkStart(dates, open: { current, next })` and `checkChange(stored, others, dates, today)`, each taking the resolved `{ startDate, endDate }`, behave as design.md (Module contracts, `training/trajectories.rules.ts`) states; dates are compared as `YYYY-MM-DD` strings and day counts go through `Date.UTC` on the date's parts, never a local `Date`.
- `weekOf`: the first and last day of the first week are week 1; 4 weeks from the start give y = 4; an end date 28 days after the start (29 days included) gives y = 5; a part week at the end counts as one; a running trajectory past its end date shows week y of y.
- `checkStart` answers the slot `current` when no current is open and `next` when only a current is open; `ConflictError` when both are open; `InvalidInputError` for an end before the start, and for a next whose start date is not after the current's.
- `checkChange` answers `ConflictError` for an ended trajectory and for a change of a running one's start date; `InvalidInputError` for an end before the start, a next's start date not after the current's, and a planned current's start date not before an open next's.
- The trajectory's state and its slot are kept apart as design.md has them: `trajectoryState` answers `next` for the next slot whatever its dates.
- A backdated start (design.md #fm-backdated): `checkStart` accepts a start date before today, and `trajectoryState` answers `running` for a current whose start date is today or in the past, and `planned` only while today is before it.

**Test plan:**
- Unit tests, one table per function, with today injected; the week cases above are those of the spec's "week x of y" success criterion.

---

## Task 5: Storing and reading trajectories

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/trajectories.data.ts` (new)
- `apps/api/src/training/trajectories.data.int.test.ts` (new)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: only `training/trajectories.data.ts` writes `trajectories` and `trajectory_changes`)

**Acceptance criteria:**
- The functions are those of design.md (Module contracts, `training/trajectories.data.ts`); each checks its scope first and refuses another scope at run time, and filters every statement by the scope's client.
- `openTrajectories(ctx, scope, { lock })` answers `{ current, next }`, each a row or `null`, read in one statement ordered by slot, `for update` when `lock`.
- `insertTrajectory` answers `ConflictError` when the partial unique index refuses it, through `isUniqueViolation` with the index's name; another unique violation is not taken for it.
- `updateDates` takes a row `openTrajectories` returned with `lock`, updates its dates only while it is not ended, and inserts the change row with the held row's old dates and the new ones.
- `endTrajectory` is a conditional update that answers `ConflictError` when no row comes back; when the ended row was the current, `promoteNext` makes the client's waiting next the current in the same transaction and touches no other client's next.
- `trajectoryOf` answers `null`, with no query, for an id not in the database's form; `trajectoriesOf` answers the open current, else the newest ended, and the open next; `trajectoryForClient` and `runningTrajectoryHeld` take a `ClientSelfScope` (*planned*) and select no author column; `runningTrajectoryHeld` is one `select … for share` of the running current, or `null`.
- Each data function shows, against PostgreSQL, that a second organisation's trajectories and a second client's of the same organisation can be neither read nor changed nor promoted.
- The only-writers rule fails on a planted write of either table from another file.

**Test plan:**
- `trajectories.data.int.test.ts`, with the factories of Task 3: the cases above, the two isolation cases per function, and a scope check per function with a forged scope object.
- The only-writers rule's planted-example test.

---

## Task 6: Starting, changing and ending a trajectory

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/trajectories.service.ts` (new)
- `apps/api/src/training/trajectories.routes.ts` (new)
- `apps/api/src/training/trajectories.routes.int.test.ts` (new)
- `apps/api/src/training/trajectories.race.int.test.ts` (new)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified: `trajectoriesRoutes` in `appRouteSets` and its pinned list)
- `packages/shared/src/trajectory.ts` and `index.ts` (modified: `trajectoryStartResponseSchema`, the 201 answer)

**Acceptance criteria:**
- `POST /clients/:clientId/trajectories`, `PUT /clients/:clientId/trajectories/:trajectoryId` and `POST /clients/:clientId/trajectories/:trajectoryId/end` are kind B: each asks `authorise.clientAsPractitioner` first inside the organisation's transaction and answers each caller of the access matrix as kind B lists; a refused call changes nothing (`route-tests.ts`'s snapshot). A refused body is answered only to a caller the route allows, through the shared `apps/api/src/http/request-body.ts#bodyOf`, as the people routes do.
- Each of `start`, `change` and `end` reads the clock once — only `change` reads the organisation's time zone and takes today with `localDay` (`decisions.md` [2026-12-18][g]) — and in one transaction reads the open trajectories with `lock`, checks with the rules of Task 4 — handing them the resolved `{ startDate, endDate }` — and writes, as design.md (Module contracts, `training/trajectories.service.ts`) states. A start with `weeks` checks the end date `endDateForWeeks` gives against `dateSchema` again.
- A change hands `updateDates` the very row object `openTrajectories(ctx, scope, { lock: true })` answered in the same transaction — not a copy, a spread or a view of it — once per locked read (`decisions.md` [2026-12-18][e]).
- A change or an end of an id not among the locked open rows answers `not_found` when `trajectoryOf` answers `null` and `conflict` when it is ended; one whose slot is not the request's `expectedSlot` answers `conflict` with nothing changed (design.md #fm-stale-slot).
- The spec's integration criterion for starting, changing and ending holds through the HTTP API, except its "readable in the feed", which Task 13 tests: weeks set the end date, and an end date from weeks outside the years 2000 to 2099 answers `invalid_input`; a first start dated before today is accepted and the trajectory runs at once (#fm-backdated); a second start makes the next; a next not after the current, and a date outside 2000 to 2099, answer `invalid_input`; a third start, a start-date change on a running one and any change to an ended one answer `conflict`; ending the current makes the next the current, running from its start date; an end date before the start date answers `invalid_input`; ending client X's current leaves client Y's next untouched; an id that is no trajectory of the client answers `not_found`.
- On two database connections: two starts at once answer one 201 and one `conflict`, with one trajectory stored; a change of dates and an end of the same trajectory at once leave either the changed trajectory ended or the change refused with `conflict`; an end of the current while the next is changed waits, then the next becomes the current with its new dates; ending the current, then ending the id that was the next with `expectedSlot: 'next'`, answers `conflict` with nothing ended.
- A practitioner removed from the team between the shared check and the write: no client row lock is taken, and the accepted window is written in `decisions.md` [2026-12-18][g].

**Test plan:**
- Route tests per caller of kind B, as the people routes' tests do, and the integration cases above.
- `trajectories.race.int.test.ts` with two connections from the test pool, each step awaited in a fixed order so the test cannot pass by timing.

---

## Task 7: Logging only while the trajectory runs, and the trajectory on the today view

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/me.service.ts` (*planned*; modified: the running-trajectory check in `logTraining` and `editTraining`, and `trajectory` in `today`)
- `apps/api/src/training/trainings.data.ts` and `trainings.data.int.test.ts` (*planned*; modified: `storedOfRequest` exported with a client scope)
- `apps/api/src/training/me.trainings.routes.int.test.ts` and `me.today.routes.int.test.ts` (*planned*), and the other *planned* tests that log or edit a training (modified: the client gets a running trajectory with `makeTrajectory` first)
- `apps/api/src/training/trajectory-gate.int.test.ts` (new)
- `packages/shared/src/training.ts` (*planned*; modified: `TodayView` gains `trajectory: ClientTrajectory`) and its test
- `apps/web/test-support/fake-api.ts` and the *planned* web tests that build a `TodayView` (modified: a running trajectory in each)
- `e2e/schema-and-training.spec.ts` and `e2e/client-home.spec.ts` (*planned* and existing; modified: the client gets a running trajectory before logging)
- `apps/api/test-support/databases.ts` (`heldDatabase`) and `route-tests.ts` (`oneThenTheOther`), moved there from `trajectories.race.int.test.ts` for a second user; `apps/web/src/layouts/signed-in-layout.test.tsx` (a `TodayView` mock)

**Acceptance criteria:**
- `logTraining` looks up the stored request id right before the insert, through `storedOfRequest` (the built `logTraining` finds it only inside `insertTraining`), and answers a stored one — the stored training when it is of the same workout and version, `ConflictError` otherwise — whatever the trajectory; only then does it call `runningTrajectoryHeld` and throw `ConflictError` on `null`, in the same transaction as the insert. `editTraining` calls `runningTrajectoryHeld` before it writes, in the same transaction.
- `storedOfRequest(ctx, scope: ClientSelfScope, training, schemaVersionId)` is exported, checks the scope with `isClientSelfScope` first, filters by the scope's client, and answers `{ id, created: false }` for the client's training of that request id when it is of the same workout and version, `ConflictError` when it is of another, and `null` when there is none; `insertTraining`'s `on conflict` path calls it, so the rule is written once, and still throws its "neither stored nor found" error when it answers `null` there; against PostgreSQL, a second organisation's and a second client's training of the same request id are not read.
- `today` adds `trajectory`, built field by field from `trajectoryForClient` into `ClientTrajectory`: `none`, `planned` with its dates, `running` with its dates and `weekOf`, `ended` with its dates and `endedOn`, the day of `ended_at` in the organisation's time zone. A next trajectory is never in it.
- The spec's client-logging criterion holds: with a planned, a running, an ended and no trajectory, only with a running one is a training stored or changed; the others answer `conflict` with nothing stored; a stored request id sent again after the trajectory ended answers as a stored one does; reading trainings, a training, the workouts and the today view works in every case.
- On two database connections: an end of the current trajectory waits while a client's save holds it, and the training saved first is kept; a save after a committed end answers `conflict` with nothing stored. The isolation level Task 1 confirmed is the one this relies on.
- The today view's keys are compared with `ClientTrajectory`'s allow-list, and a response holds no author, mark, signal or next trajectory (Requirement 16).
- Every existing test that logs or edits a training passes with a running trajectory made first; the web tests' mocks of `TodayView` pass the shared schema's `parse`.

**Test plan:**
- `trajectory-gate.int.test.ts` for the four states, the replay and the two-connection cases.
- `trainings.data.int.test.ts` gains `storedOfRequest`'s cases: found, none, another workout, another version, a forged scope, and the two isolation cases; in `trajectory-gate.int.test.ts`, `logTraining` with a stored request id of another workout, while no trajectory runs, throws the lookup's `ConflictError` (told apart from the trajectory's by its message), so the lookup comes first.
- The *planned* tests updated, and `pnpm e2e` run once, since logging is on critical path 2: the browser tests give the client a running trajectory through `apps/api/test-support/factories.ts#makeTrajectory`, as `e2e/library.spec.ts` makes exercises.

---

## Task 8: The team's readers of trainings and the team's training route

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/training/trainings.data.ts` (*planned*; modified: `trainingTallyOf`, `openTrainingsOf`, `trainingEventsOf`, `trainingForTeam`)
- `apps/api/src/training/trainings.data.int.test.ts` (*planned*; modified)
- `apps/api/src/training/team-trainings.routes.ts` (new)
- `apps/api/src/training/team-trainings.routes.int.test.ts` (new)
- `apps/api/test-support/factories.ts` (modified: `makeTraining` takes a pain per line; it stores every line with none)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified: `teamTrainingsRoutes`)
- `apps/api/src/training/me.service.ts` (modified: `clientTrainingView`, the route's service, reusing `viewOf`)

**Acceptance criteria:**
- The four readers are those of design.md (Module contracts, `training/trainings.data.ts`): each checks `isClientTeamScope`, or `isClientScope` for `trainingForTeam`, first, and filters by the scope's client.
- `trainingTallyOf(ctx, scope, since)` is one aggregate statement: the number of trainings whose item time (`coalesce(edited_at, logged_at)`) is later than `since` (all when `null`), the newest of those item times, whether one of them has a line with pain `more` as a boolean worked out in SQL, and the newest `logged_on` over all the client's trainings whatever `since`.
- `openTrainingsOf` answers per open training the provider shape `{ kind: 'training', id, workoutName, loggedAt, editedAt, itemTime, morePain }` with the times as `Date`, which `overview` (Task 13) writes as ISO strings with milliseconds; `trainingEventsOf` answers `{ id, workoutName, loggedAt, editedAt, morePain }` per training; neither reads a pain value into memory.
- `GET /clients/:clientId/trainings/:trainingId` is kind A: it asks `authorise.client` first and answers the team and the client themself the stored training as `TrainingView` (*planned*), and every other caller as the access matrix's kind A lists; another client's training id under this client's id answers `not_found`, to the team and to the client; `trainingForTeam` answers `null`, with no query, for an id not in the database's form.
- A route test capturing the log with `captureLog` finds no pain value and no note text in it.
- Each reader shows that a second organisation's trainings and a second client's of the same organisation are not read.

**Test plan:**
- `trainings.data.int.test.ts` gains the readers' cases: a training before and after `since`, an edit after it, pain `more` on one line, on no line and none reported, the newest `logged_on` unchanged by `since`, and the isolation cases.
- `team-trainings.routes.int.test.ts` per caller of kind A, with the response's keys compared with `TrainingView`'s allow-list.
- "One aggregate statement" and "neither reads a pain value into memory" are verified by code review, not a test (`decisions.md` [2026-12-18][i] (5)).

---

## Task 9: The practice's inactivity days

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=4 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/organisations.data.ts` (modified: `practiceInactivityDays`, `setPracticeInactivityDays`)
- `apps/api/src/accounts/organisations.data.int.test.ts` (modified)
- `apps/api/src/overview/overview.service.ts` (new: `practiceSettings`, `setPracticeSettings`)
- `apps/api/src/overview/practice-settings.routes.ts` (new)
- `apps/api/src/overview/practice-settings.routes.int.test.ts` (new)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified: `practiceSettingsRoutes`)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified, below)

**Acceptance criteria:**
- `GET /practice-settings` and `PUT /practice-settings` are kind D, registered only with `ownerRead` and `ownerChange`: the owner reads and, with a fresh second step, changes `{ inactivityDays }`; without a fresh second step the change answers `second_step_required` and changes nothing; every other caller is answered as kind D lists.
- A new organisation reads 7; a value outside 1 to 90 or not whole answers `invalid_input`.
- `setPracticeInactivityDays` checks its scope with `isOwnerChangeScope` first and writes only `inactivity_days`; a second organisation's setting can be neither read nor changed.
- The source rules gain, each with a planted example: the directions table's `overview` row (`db`, `access`, `http`, `accounts`, `training`), named in the `app.ts` and `server.ts` rows, while `training` may not import `overview`; `cli` and `background.ts` cannot import `overview` or `training` (the spec's scheduled-job criterion, Requirement 6); `mayNotReadTheDatabaseClock` gains `overview/`; the owner-routes rule gains `overview/practice-settings.routes.ts`; only `accounts/organisations.data.ts` writes `organisations`.
- The body is the whole strict `{ inactivityDays }`, as design.md has it; a later practice setting changes this route (architecture/overview.md, Invariants).

**Test plan:**
- `organisations.data.int.test.ts` gains the read, the change and the isolation cases.
- `practice-settings.routes.int.test.ts` per caller of kind D, as `apps/api/src/http/owner-routes.int.test.ts` tests the owner's routes.
- The source rules' planted-example tests.

---

## Task 10: A client's own inactivity days

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/overview/inactivity-days.data.ts` (new)
- `apps/api/src/overview/inactivity-days.data.int.test.ts` (new)
- `apps/api/src/overview/overview.service.ts` (modified: `setDays`)
- `apps/api/src/overview/overview.routes.ts` (new: `PUT /clients/:clientId/inactivity-days`)
- `apps/api/src/overview/overview.routes.int.test.ts` (new)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified: `overviewRoutes`)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: only `overview/inactivity-days.data.ts` writes `client_inactivity_days`)

**Acceptance criteria:**
- `PUT /clients/:clientId/inactivity-days { days }` is kind B: a team member sets the client's own days (1 to 90) or clears them with `null`; out of range or not whole is `invalid_input`; every other caller is answered as kind B lists, and a refused call changes nothing. A refused body is answered through the shared `http/request-body.ts#bodyOf`, as Task 6's routes do.
- `inactivityDaysOf` and `setInactivityDays` check `isClientTeamScope` first and filter by the scope's client; `setInactivityDays` inserts or updates the client's one row with who set it and when.
- A second organisation's row and a second client's of the same organisation can be neither read nor changed.
- A team member removed between the shared check and the write follows Task 6's choice.

**Test plan:**
- `inactivity-days.data.int.test.ts` for set, clear, set again, and the isolation cases.
- `overview.routes.int.test.ts` per caller of kind B for this route; Task 13 adds the effect on the overview.

---

## Task 11: The rules for open items, signals and the feed

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/api/src/overview/overview.rules.ts` (new)
- `apps/api/src/overview/overview.rules.test.ts` (new)
- `apps/api/src/training/trajectories.rules.ts` (modified: `daysBetween` exported, the one UTC day count)

**Acceptance criteria:**
- `handledTime`, `signals`, `newestMark`, `feedItems` and `feedSlice` are those of design.md (Module contracts, `overview/overview.rules.ts`): pure, with time handed in.
- The spec's first success criterion holds as far as pure rules can hold it — its open-item cases are held by Task 8's readers, and "no open item" for a client who is not active and "nothing logged" with a mark in force through the service by Task 13 (`decisions.md` [2026-12-18][k]): a training before and after the handled time; an edit after it; a mark whose item time is older than a training logged before the mark was sent; an undone mark and the earlier mark still in force; "more pain" on one line, on no line, and on a line with no report; nothing logged counted from the start date and from the last training — a start date already the inactivity days or more in the past, with nothing logged, is on at once (#fm-backdated) — and, with a "handled" mark in force, still from the last training and not from the start date, at exactly the number of days and one day short, on both sides of midnight in Europe/Amsterdam and across both clock changes; no "nothing logged" for a planned or ended trajectory; end date passed the day after the end date and not on it; no signal and no open item for an invited, a withdrawn and a deactivated client.
- `newestMark` picks the newest by `marked_at`, then id, undone or not, with `canUndo` only when it is not undone.
- `feedItems` sorts newest first by time, then id; `feedSlice(items, limit)` answers the newest `limit` and `hasMore` when there are more.

**Test plan:**
- Unit tests with tables of inputs; the day boundaries use instants on each side of local midnight in Europe/Amsterdam where the UTC day differs from the local one, and on the days of both clock changes.

---

## Task 12: Storing and undoing "handled" marks

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/overview/handled-marks.data.ts` (new)
- `apps/api/src/overview/handled-marks.data.int.test.ts` (new)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: only `overview/handled-marks.data.ts` writes `handled_marks`)

**Acceptance criteria:**
- `insertMark`, `marksOf` and `undoMark` are those of design.md (Module contracts, `overview/handled-marks.data.ts`); each checks `isClientTeamScope` first and filters by the scope's client.
- `undoMark` is one conditional update — this mark, not undone, and no later mark of the client by (`marked_at`, `id`) — and answers `ConflictError` when no row comes back, so a mark made between a read and the update is not undone.
- Nothing deletes a mark; an undo sets only `undone_at` and `undone_by`.
- A second organisation's marks and a second client's of the same organisation can be neither read nor undone.

**Test plan:**
- `handled-marks.data.int.test.ts`: insert, read, undo the newest, undo of a mark with a later one, undo twice, and the isolation cases.

---

## Task 13: A client's overview and feed

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/overview/overview.service.ts` (modified: `rowOf`, `clientOverview`, `feed`)
- `apps/api/src/overview/overview.routes.ts` (modified: `GET /clients/:clientId/overview`, `GET /clients/:clientId/feed`)
- `apps/api/src/overview/overview.routes.int.test.ts` (modified)
- `apps/api/src/overview/overview.service.int.test.ts` (new)
- `apps/api/src/accounts/accounts.data.ts` and `accounts.data.int.test.ts` (modified: `practitionerNames`; `clientSummaryFields` takes a `ClientTeamScope` too)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: rule 22's `mayImportOfAccountsData` gains `practitionerNames`)
- `apps/api/src/people/clients.service.ts` (modified: `summary` refuses a team scope itself, since `clientSummaryFields` now takes one) and `apps/api/src/app.int.test.ts` (modified: the two GET routes pinned)

**Acceptance criteria:**
- Authors are named through `accounts/accounts.data.ts#practitionerNames(ctx, scope: ClientTeamScope, ids)`: it checks the scope first, answers `{ id, name }` for the organisation's practitioner accounts among `ids` in any state — a deactivated author keeps their name — and leaves out any other id — duplicates and texts not in the database's id form before any query, an empty list answering an empty map without one — answering a `Map` keyed by id; the service throws for an author it does not find; against PostgreSQL, a second organisation's practitioner and a client account are not named, and a forged scope is refused before any query; rule 22's list gains it, so a file outside `accounts` may import it, and the other names of `accounts.data.ts` stay refused (`decisions.md` [2026-12-18][m]).
- `GET /clients/:clientId/overview` and `GET /clients/:clientId/feed?limit=` are kind B, answered to each caller as kind B lists.
- `clientOverview` reads the client's state through `clientSummaryFields`, which now takes the `ClientTeamScope` as well as a `ClientScope` — its refusal test keeps refusing a copy or a cast of either and a scope of another class, with one message naming both scope classes, and gains a team scope answered (`decisions.md` [2026-12-18][n]) — their marks, open trainings since the handled time, trajectories and own inactivity days, and the practice's, reading the signals from `trainingTallyOf` and the open items from `openTrainingsOf` (`decisions.md` [2026-12-18][k]), and answers `ClientOverview` through the rules of Task 11: open items and signals only for an active client; `handled` the newest mark with who made it and, if undone, who undid it, and `canUndo`; `trajectory` and `next` as `TrajectoryView`s with who started and ended them; `days` with the client's own and the practice's. Times are written as ISO strings with milliseconds, so an item's `itemTime` is exactly what a mark sends back.
- Against PostgreSQL, through `clientOverview` and `rowOf` alike: an invited, a withdrawn and a deactivated client, each with an open training and a running trajectory past its inactivity days, has no open item and no signal; and with a "handled" mark in force whose item time is later than the client's last training, "nothing logged" still counts from that last training, not from the start date, at exactly the inactivity days and one day short (the halves of the spec's first success criterion the pure rules of Task 11 cannot hold, `decisions.md` [2026-12-18][k]).
- `rowOf(ctx, scope, clientState, practiceDays, today)` answers `ClientRowOverview` from the tally of Task 8, not from the open trainings, with the same signals and count `clientOverview` gives for the same record.
- `feed` answers `FeedPage`: newest first by time, then id; `limit=30` answers 30 items and `hasMore` when there are more; `limit=60` answers the same 30 and the next 30; a limit that is not a multiple of 30 from 30 to 600 answers `invalid_input` (`feedLimitSchema`); the feed takes only `limit`, never a page, an offset or a cursor.
- The feed shows every trajectory started, changed (old and new dates) and ended, every mark and undo, with who and when; and each training logged with `morePain`, and its latest edit — the rest of the spec's trajectory criterion ("every change is readable in the feed with who made it").
- A client with no own inactivity days follows a change of the practice's; a client's own days set and cleared through Task 10's route show in `days` (the spec's inactivity-days criterion).
- A route test capturing the log finds no pain value and no note text in it.

**Test plan:**
- `overview.service.int.test.ts` builds a record with the factories and reads it back; `overview.routes.int.test.ts` per caller of kind B, with the responses' keys compared with the shared schemas' allow-lists.

---

## Task 14: Marking a client handled, and undoing it

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/overview/overview.service.ts` (modified: `markHandled`, `undo`)
- `apps/api/src/overview/overview.routes.ts` (modified: `POST /clients/:clientId/handled`, `POST /clients/:clientId/handled/:markId/undo`)
- `apps/api/src/overview/handled.routes.int.test.ts` (new)
- `apps/api/src/overview/handled-marks.data.ts` and `handled-marks.data.int.test.ts` (modified: `lockMarking`, `decisions.md` [2026-12-18][p])
- `apps/api/src/app.int.test.ts` (modified: the two POST routes pinned)

**Acceptance criteria:**
- Both routes are kind B; a refused call changes nothing.
- `POST /clients/:clientId/handled { upTo }` stores a mark with who made it and when: `upTo` after now, before 2000 or out of its form is `invalid_input`; not later than the client's handled time is `conflict`.
- `POST /clients/:clientId/handled/:markId/undo` reads the client's marks first: a text that is no id, or an id not among this client's marks (another client's mark id included), is `not_found`; a mark that is not the newest, or is undone, is `conflict`; then `undoMark`, whose own `conflict` covers a mark made in between.
- The spec's "handled" criterion holds through the HTTP API, with the second team member's view read through `GET /clients/:clientId/overview` here and through the client list in Task 15: one member marks the client handled and the second member sees no open item; a training logged after the mark's item time stays open; undoing the newest mark opens the items again and records who undid it; a second undo, an undo of the mark before an undone one, or of a mark that is not the newest, answers `conflict`; no row is deleted, and the database refuses an update of an undone mark.
- Two members sending the same `upTo` store one mark; the second answers `conflict` (design.md #fm-two-marks).
- Marks of one client are made one after the other (`lockMarking`): a second mark sent at the same instant reads the first — `conflict` with an `upTo` not later than the first's, stored with a later one; a mark that waited is stored with the time after its wait, so the newest mark is the last stored; an undo does not wait, and a new mark not yet committed when it runs stands once committed (`decisions.md` [2026-12-18][p]).
- A team member removed between the shared check and the write follows Task 6's choice.

**Test plan:**
- `handled.routes.int.test.ts` with two practitioners on the client's team, a training logged with a fixed clock between reads, and the cases above.

---

## Task 15: The client list's rows

**Status:** COMPLETE
**Cost:** class=C2+security · reviewers=tqg,pg,sr,sc · promotions=1 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C2 +security
**Reviewers (declared):** tqg, pg, sr
**Files affected:**
- `packages/shared/src/people.ts` (modified: `clientListResponseSchema`'s entry gains `overview: ClientRowOverview`) and `people.test.ts` (modified)
- `apps/api/src/people/clients.service.ts` (modified: `list(ctx, scope: PractitionerScope)` becomes `list(ctx, actor, clock)`, as design.md's module contract has it)
- `apps/api/src/people/clients.routes.ts` (modified)
- `apps/api/src/people/clients.routes.int.test.ts` (modified)
- `apps/api/src/people/clients.service.int.test.ts` (modified: `list` called with the actor and a clock; its row in the table of copied and other-class scopes leaves that table, since `list` takes no scope, and in its place `list` with a client's actor is refused as `authorise.practitioner` refuses it, and a copy of an actor as `Not an Actor.`, before any query; `decisions.md` [2026-12-18][q])
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified: `people` may import `overview`)
- `apps/web/test-support/fake-api.ts`, `apps/web/src/screens/clients/client-list-page.test.tsx`, `apps/web/src/session/use-loaded.test.tsx` and any other web test that builds a client list entry (modified: each entry gains `overview`)
- `apps/api/src/overview/overview.service.ts` (modified: `todayOf`, which `clientOverview` uses too; `decisions.md` [2026-12-18][r])

**Acceptance criteria:**
- `GET /clients` stays kind C and answers the clients `clientsOf` answers for `authorise.practitioner(actor)`, by name; for each, `authorise.clientAsPractitioner(ctx, actor, client.id)` is asked before `rowOf` reads that client's facts, so no reader takes a bare client id; the practice's inactivity days, the time zone and today are read once for the list.
- A client whose membership ended after `clientsOf` read it, in the same request, is left out and the others are answered; only the check's `NotFoundError` is taken so (`decisions.md` [2026-12-18][r] (1)).
- Each entry carries `overview`: the open-item count, the signals and the trajectory as `ClientRowOverview`; a client who is not active has no open item and no signal.
- After a mark by one team member, a second member's list shows no open item for the client (the client-list half of Task 14's criterion, critical path 4's "handled" part).
- A practitioner on no client's team gets an empty list, as today.
- A route test capturing the log of `GET /clients`, for a client with an open training that has a note and a "more pain" line, finds no pain value and no note text in it (`decisions.md` [2026-12-18][q]).
- Every web test that mocks a client list parses its mock with the shared schema.

**Test plan:**
- `clients.routes.int.test.ts` gains the rows' cases with the factories; the web mocks updated in the same task so the suite stays green.

---

## Task 16: The owner's "Practice settings" page

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/practice-settings/practice-settings-page.tsx` (new), its module CSS and test (new)
- `apps/web/src/router.tsx`, `apps/web/src/router.test.tsx` and `e2e/protected-addresses.json` (modified: `/practice`, owner only)
- `apps/web/src/ui/navigation-rail.tsx` and `navigation-rail.test.tsx` (modified: "Practice settings" among the owner's entries)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `apps/web/test-support/fake-api.ts` (modified: `practiceSettingsAnswer`), `apps/web/src/layouts/signed-in-layout.test.tsx`, `e2e/first-run.spec.ts` and `e2e/look.spec.ts` (modified: the owner's five entries; the page among the look tests' signed-in screens; the phone rail's scrolling — `decisions.md` [2026-12-18][s])

**Acceptance criteria:**
- `/practice` shows the one control, "Signal when a client has logged nothing for this many days" (1 to 90), loaded with `useLoaded` and saved through `useOwnerChange`, which asks for the owner's code on `second_step_required`.
- The page refuses a value outside 1 to 90 before sending it, shows `invalid_input` from the server, and keeps the value entered after a failed save.
- The rail shows "Practice settings" to the owner and not to another practitioner; `/settings` stays the signed-in person's own page. At 390 pixels the owner's rail is one row that scrolls sideways inside the bar, with "Practice settings" reachable by scrolling, and the page itself does not scroll sideways (`decisions.md` [2026-12-18][s] (1)).
- Every text comes from both translation files.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, the practice setting's one control; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with mocked responses built through the shared schemas' `parse`; the router test with the new protected address; `pnpm e2e` once, since a screen changes.

---

## Task 17: The client list's filters and rows

**Status:** COMPLETE
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/web/src/screens/clients/client-list-page.tsx`, its module CSS and test (modified)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `packages/shared/src/overview.ts` and its test (modified: the row's trajectory gains `startDate`), `packages/shared/src/people.test.ts` (modified: its list entry's trajectory), `apps/api/src/overview/overview.service.ts` (modified: `rowTrajectory` answers it; `rowOf`'s doc comment) and `overview.service.int.test.ts`, `apps/api/src/people/clients.routes.int.test.ts` (modified: the row's shape), `apps/api/src/people/clients.routes.ts` (modified: its doc comment only), and every other test that builds a client list row with a trajectory (`decisions.md` [2026-12-18][t])
- `apps/web/src/ui/screen-reader.module.css` (new), `apps/web/src/ui/button.module.css` and `button.tsx`, `apps/web/src/screens/schema-editor/schema-editor.module.css` and `workout-section.tsx`, `apps/web/src/styles/style-sheets.test.ts` (modified: one shared screen-reader-only rule; `decisions.md` [2026-12-18][u] (6))
- `apps/web/src/styles/tokens.css` (modified: `--shadow-raised`) and `e2e/look.spec.ts` (modified: the filter group's look at both widths) (`decisions.md` [2026-12-18][u] (9))

**Acceptance criteria:**
- Three filter buttons, "All", "Open items" and "Needs attention", each with its count and `aria-pressed`; the chosen one is kept in the address as `?filter=open|attention` with `useSearchParams` and `replace`, and none or an unknown value shows all. The list filters the answer it loaded and stays ordered by name.
- The row's trajectory in `ClientRowOverview` carries the current trajectory's `startDate` in every state; `rowOf` answers it, against PostgreSQL, for a planned, a running and an ended trajectory; `GET /clients` answers it for a running trajectory; and the shared schema refuses a row trajectory without it (`decisions.md` [2026-12-18][t]).
- A row shows the open-item badge, each signal on as a flag ("Nothing logged for 9 days", "More pain reported", "End date passed"), and the trajectory's "Week x of y", "Starts <date>" or "Trajectory ended" (`decisions.md` [2026-12-18][u] (1)), with "Next from <date>" when a next waits.
- Every text comes from both translation files; the page is designed for a PC and usable on a phone.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, the practitioner's client list (the filter group with counts, the badge at the right, the flag under the name); binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- First, red: the shared schema's test (`startDate` required on the row's trajectory) and `rowOf`'s and the route's integration tests (`startDate` for planned, running and ended); then component tests with mocked lists built through the shared schema's `parse`: the three filters and their counts, the address kept, the badge, the flags and each trajectory state; `pnpm e2e` once.

---

## Task 18: The team's training page

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/client-overview/team-training-page.tsx` (new) and its test (new)
- `apps/web/src/screens/trainings/stored-training-page.tsx` and its test (modified: its read-only display, `Stored`, exported with its edit action optional; `decisions.md` [2026-12-18][v])
- `apps/web/src/router.tsx`, `apps/web/src/router.test.tsx` and `e2e/protected-addresses.json` (modified: `/clients/:clientId/trainings/:trainingId`, practitioners)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `apps/web/test-support/fake-api.ts` (modified: a doc line; `decisions.md` [2026-12-18][w] (6))

**Acceptance criteria:**
- The page reads `GET /api/clients/:clientId/trainings/:trainingId` and shows the stored training read-only — workout, when, edited, each exercise with its sets, effort and pain, the note as text — through the read-only display of `apps/web/src/screens/trainings/` (`stored-training-page.tsx#Stored`), not a second one, and with no edit action, while the client's own page keeps its edit action ("Change", `trainings.change`).
- `not_found` shows the not-found text in the page (`ErrorNotice`), nothing of a training, and the link back to the client's page — as every other page shows an answer `not_found`; a client never reaches this address (`decisions.md` [2026-12-18][w]).
- Every text comes from both translation files.

**Test plan:**
- Component tests with a mocked `TrainingView` built through the shared schema's `parse`; the router test with the new protected address.

---

## Task 19: The client's page: signals, open items, "Handled" and the feed

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/client-overview/overview-panel.tsx`, `feed-panel.tsx` (new), their module CSS and tests (new)
- `apps/web/src/ui/alert-icon.tsx` (new) and its test (new): the concept's alert triangle the client list's flags draw inline today, lifted so the signal cards and the list share it; `apps/web/src/screens/clients/client-list-page.tsx`, its module CSS and test (modified: the list draws it) (`decisions.md` [2026-12-18][u] (8))
- `apps/web/src/screens/clients/client-summary-page.tsx` and its test (modified: the panels above the team panel)
- `apps/web/test-support/fake-api.ts` (modified)
- `apps/web/src/screens/client-overview/team-training-address.ts` (new): `teamTrainingAddress(clientId, trainingId)` and its test (new), the one place the panels build the team's training page's address, in a module of its own that imports nothing (`decisions.md` [2026-12-18][w] (5), [x] (9))
- `apps/web/src/ui/alert-icon.module.css` (new), `apps/web/src/styles/tokens.css` and `style-sheets.test.ts` (modified: `--colour-warn-soft`, `--radius-card`), and `apps/web/src/screens/clients/team-panel.test.tsx`, `create-client-form.test.tsx`, `apps/web/src/session/guards.test.tsx`, `apps/web/src/screens/schema-editor/schema-editor-page.test.tsx` (modified: the overview's and the feed's answers in their in-order fakes) (`decisions.md` [2026-12-18][x] (7), (10))
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- `OverviewPanel` shows the signals as cards, the open items (workout, when, "edited", "more pain"), each a link to the team's training page of Task 18, and "Handled" only while there are open items; "Handled" sends the newest `itemTime` the panel shows, exactly as the server gave it. After a mark it shows "Handled by <name>, <day, month and time>" with "Undo" while `canUndo`, or "Undone by <name>". A `conflict` reloads the panel.
- `FeedPanel` shows the feed newest first, each item's text by its kind, a training linking to the team's training page, and "Show more" while `hasMore`, which asks again with 30 more and replaces the list.
- The page loads the overview once with `useLoaded` and hands it to the panels; the feed loads with `useLoaded` beside it; each panel changes with `useChange`, and a change in one reloads the overview and the feed (`decisions.md` [2026-12-18][x]).
- The signal cards and the client list's flags draw the one `AlertIcon` of `apps/web/src/ui/alert-icon.tsx`, decorative (hidden from screen readers), its size given by the caller — the list's 14 pixels kept, so the client list's tests and its rendered look stay as they are (`decisions.md` [2026-12-18][u] (8)).
- Every text comes from both translation files; the page is designed for a PC and usable on a phone.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, the client's open bar with "Afgehandeld", its done state with "Ongedaan maken", and the signal cards; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with mocked responses built through the shared schemas' `parse`: marking handled (the `upTo` sent is the newest shown), undoing, a `conflict` reloading, "Show more", and an open item's and a feed training's link going to `teamTrainingAddress(clientId, trainingId)`; `pnpm e2e` once.

---

## Task 20: The client's page: trajectory and inactivity days

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/client-overview/trajectory-panel.tsx`, `trajectory-form.tsx`, `inactivity-days-panel.tsx` (new), their module CSS and tests (new)
- `apps/web/src/screens/clients/client-summary-page.tsx` and its test (modified)
- one shared file under `apps/web/src/ui/` (new), with its own test (new): the whole-number parse with the 1–90 range, and the days field with its unit and wrong-value mark, its texts passed in or under neutral keys; each page still builds its own body (`{ inactivityDays }` for the practice, `{ days }` for the client); moved from `apps/web/src/screens/practice-settings/practice-settings-page.tsx` and its module CSS (modified), and used by both pages (`decisions.md` [2026-12-18][s] (5)); as built, `apps/web/src/ui/whole-number-field.tsx`, `date-field.tsx`, `marked-field.module.css` and their tests (`decisions.md` [2026-12-18][y] (2))
- `apps/web/src/screens/client-home/when.ts` and its test, `apps/web/src/screens/clients/client-list-page.tsx`, `apps/web/src/screens/client-overview/feed-panel.tsx`, `overview-panel.tsx` and their tests (modified: a trajectory's dates with their year), `packages/shared/src/trajectory.ts`, its test and `index.ts` (modified: `FIRST_DATE`, `LAST_DATE`, `trajectoryWeeksSchema`), `apps/web/test-support/fake-api.ts` (modified: `trajectoryStartAnswer`) (`decisions.md` [2026-12-18][y] (1), (3), (9))
- `packages/shared/src/translations/nl.json`, `en.json` (modified)

**Acceptance criteria:**
- `TrajectoryPanel` shows each state as design.md (Screens, *Client's page*) describes: none, planned or running, a waiting next, ended with nothing open; "End trajectory" and "Remove the next trajectory" ask first with `AskFirst`; "Set up the next trajectory" opens the same form while a current is open and no next. A change or an end sends the slot the panel showed as `expectedSlot`; a `conflict` reloads.
- `TrajectoryForm` takes a start date and either an end date or a number of weeks, showing the end date `endDateForWeeks` gives; the start date cannot be changed while running; a date outside 2000 to 2099, an end before the start, or weeks outside 1 to 104 are refused before sending; `invalid_input` from the server is shown; a failed save keeps the values entered.
- `TrajectoryPanel` and `InactivityDaysPanel` sit inside `client-summary-page.tsx#ClientRecord`, between `OverviewPanel` and `FeedPanel`, and read the overview `ClientRecord` loaded — no request of their own for it; they show nothing while it is loading or failed, which `OverviewPanel` shows; a change in either reloads the overview and the feed (`decisions.md` [2026-12-18][x]).
- `InactivityDaysPanel` shows the days that apply and whose they are, a form for the client's own (1 to 90) with the same handling of invalid input and a failed save, and "Use the practice setting", which clears them. Its field, unit ("day"/"days") and parse are the practice settings page's, moved to one shared place both pages use — no second copy — and the practice settings page's tests stay green unchanged in what they assert (`decisions.md` [2026-12-18][s] (5)).
- Every text comes from both translation files; the page is designed for a PC and usable on a phone.

**Test plan:**
- Component tests with mocked responses built through the shared schemas' `parse`: start, set up a next, change dates, end with the question asked first, remove a next, a stale-slot `conflict` reloading, set and clear the client's days; the two panels show nothing while the page's overview loads or has failed, and ask for no overview of their own.

---

## Task 21: The trajectory on the client's today screen, and a refused save

**Status:** COMPLETE
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/client-home/` (*planned* today screen; modified: a trajectory card) and its tests
- `apps/web/src/screens/training/` (*planned* training page; modified: a `conflict` on "done" or on saving an edit) and its tests
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `apps/web/src/screens/training/trajectory-gate.ts` and its test (new), `apps/web/src/screens/trainings/training-edit.tsx` and `stored-training-page.test.tsx` (modified: the edit's `conflict`), `apps/web/src/screens/client-home/today-section.module.css` (modified), `e2e/client-home.spec.ts` and `e2e/look.spec.ts` (modified), `apps/web/src/styles/tokens.css` and `style-sheets.test.ts` (modified: `--colour-surface-3`) (`decisions.md` [2026-12-18][z] (5), (6))

**Acceptance criteria:**
- With a running trajectory the today screen shows a card with "Week x of y" and a progress bar. Without one it shows no "Start training" and no "Log another workout", and one line: "Your trajectory starts on <date>", "Your trajectory ended on <date>", or "Your team has not started your trajectory yet". "My trainings" stays whenever the client has a schema (`decisions.md` [2026-12-18][z] (2)). A trajectory's date is written with its year, through the same helper of `apps/web/src/screens/client-home/when.ts` the client's page and the client list use (`decisions.md` [2026-12-18][y] (1)).
- On the training page, a `conflict` on "done" or on saving an edit reloads `GET /me/today`; when the trajectory is not running the page keeps everything entered and says "Your trajectory is not running, so this training cannot be saved"; otherwise the *planned* handling of an edit conflict applies.
- Every text comes from both translation files; the today screen keeps its phone-first layout.
- The look matches the concept.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, the client's "Week x van y" with its progress bar; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with mocked `TodayView`s built through the shared schema's `parse`, one per trajectory state, and the training page's `conflict` on "done" and on an edit; `pnpm e2e` once.

---

## Task 22: A browser test of the inbox and the client's week

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=tqg · promotions=0 · waivers=0 · dispatches=2 · runtime=n/a
**Class:** C1
**Reviewers (declared):** tqg
**Files affected:**
- `e2e/client-overview.spec.ts` (new)
- `e2e/fixtures.ts` (modified only if `makePractice` needs a second practitioner on the client's team)

**Acceptance criteria:**
- In both the phone and the desktop project of `e2e/playwright.config.ts`: a client with a running trajectory logs a training; a practitioner on the team sees it as an open item in the list and on the client's page; a second practitioner on the team marks the client handled, and the first no longer sees it open (critical path 2's last step, and the "handled" part of critical path 4).
- A client whose trajectory was ended sees why on the today screen and has no workout to start. The "ended on" line carries its date with the year (`decisions.md` [2026-12-18][y] (1)); the spec asserts the line by its translation key's words around the date, or builds the expected date in the browser (`page.evaluate`) with the same `Intl` form `when.ts#dayWithYearOf` writes — not a date hard-coded in one form, nor one Node's ICU writes, which can differ from Chromium's; the fixture ends the trajectory at midday, so its day is the same in the organisation's time zone.
- Open items are found by what a reader hears: the list's badge is read as "<n> open item(s)" (its digit is hidden from screen readers, `decisions.md` [2026-12-18][u] (4)); the client's page's open bar and "Handled" button by their names.

**Test plan:**
- `pnpm e2e`. Trajectories and exercises are made with `apps/api/test-support/factories.ts`, as `e2e/library.spec.ts` makes exercises.

---

## Task 23: The testing guide and the domain words

**Status:** COMPLETE
**Cost:** class=C1 · reviewers=pq · promotions=0 · waivers=0 · dispatches=1 · runtime=n/a
**Class:** C1
**Reviewers (declared):** none
**Files affected:**
- `.ndf/project/testing.md` (modified)
- `.ndf/project/conventions.md` (modified)

**Acceptance criteria:**
- `testing.md`'s access matrix lists this feature's routes by kind: kind A's example is now built (`GET /clients/:clientId/trainings/:trainingId`); the overview, mark, undo, inactivity-days, feed and trajectory routes are kind B; `/practice-settings` is kind D; the today view's trajectory is kind E.
- Critical path 2's last step and the "handled" part of critical path 4 name the browser test of Task 22.
- The honest-record scan's description lists the three new tables.
- `conventions.md` adds the domain words "open item", "handled mark" and "inactivity days".

**Test plan:**
- None: planning documents only; `planning-quality` reads them.
