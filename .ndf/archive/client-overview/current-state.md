# Current state: client-overview

Written at the feature's close, 2026-12-18. The feature was built from one flat task list of 23
tasks on top of `foundation`, `exercise-library` and `schema-and-training`, all shipped; Task 1
checked the plan against the built `schema-and-training` before any code. Decisions made without
the owner during the build are in `decided-without-owner.md` (entries 1–13).

## What was built

- **Shared contracts** (Task 2, widened by [2026-12-18][t] and [y]): `packages/shared/src/trajectory.ts`
  — the trajectory's input, change and end, the client's and the team's views of a trajectory, its
  week, `FIRST_DATE`/`LAST_DATE`, `trajectoryWeeksSchema`, `endDateForWeeks`;
  `packages/shared/src/overview.ts` — the signals, the client list's row (`ClientRowOverview`, its
  trajectory with `startDate`), the open items, the client's overview, the feed page and its limit,
  the practice's and a client's inactivity days.
- **Database** (Task 3): four tables — `trajectories`, `trajectory_changes`, `handled_marks`,
  `client_inactivity_days` — and `organisations.inactivity_days`, with no `DELETE` grant, and two
  triggers that keep an ended trajectory and an undone mark final.
- **Trajectories** (Tasks 4–7, in `training/`): the pure rules (state, week, the checks on a start and
  a change), the one writer and its readers, the start, change and end routes with a current and a
  waiting next slot and the next's promotion; logging and editing a training refused with `conflict`
  while no trajectory runs; the trajectory on the today view.
- **The team's readers** (Task 8): a client's training tally and open trainings since a time, the
  feed's training events, and the team's training route (`GET /clients/:clientId/trainings/:trainingId`).
- **Inactivity days** (Tasks 9, 10): the practice's number, the owner's practice settings route, and
  a client's own number.
- **Overview** (Tasks 11–15, the new `overview/` module): the rules for open items, signals and the
  feed; the one writer of handled marks; a client's overview and feed; marking handled and undoing;
  the client list's rows through `people`.
- **Web** (Tasks 16–21): the owner's practice settings page; the client list's filters and rows; the
  team's training page; the client's page with its signal cards, open bar, "Handled"/"Undo", open
  items, feed, trajectory panel and inactivity-days panel; the trajectory on the client's today screen
  and a save refused while it is not running.
- **Browser test** (Task 22): `e2e/client-overview.spec.ts` — a training becoming an open item and a
  colleague's "handled" clearing it; a client whose trajectory ended.
- **Documents** (Task 23): `testing.md`'s access matrix, critical paths and honest-record scan;
  `conventions.md`'s domain words.

## Key decisions

- The owner's choices at clarify ([2026-12-17][a], [b]): a trajectory ends by hand, and a next may wait in a second slot until the current ends; logging and editing need a running trajectory; an edit after the handled time opens the training again; only the newest mark can be undone; the inactivity days are the practice's, 7 to start, or a client's own.
- Open items and signals are worked out on every read, never stored; only active clients have them.
- A mark carries the newest item time the screen showed; marks of one client are made one after the
  other under an advisory lock, and the clock is read after the lock, so the newest mark is the last
  stored; an undo takes no lock ([p]).
- The client list asks the shared check for each client and skips one whose membership ended during
  the request ([r]); the client's page loads its overview once for its panels ([x]).
- A trajectory's dates carry their year everywhere; trainings and marks keep the shorter form ([y]).
- A refused save re-reads today once; a failed re-read keeps the conflict's own handling ([z]).
- Looks that differ from the concept are recorded in design.md's Verification ground truth, each with
  its reason ([s], [u], [x], [z]).

## Locked interfaces

- `ClientRowOverview`, `ClientOverview`, `FeedPage`, `TrajectoryView`, `ClientTrajectory` and the
  trajectory input/change/end schemas in `packages/shared`, as the system description states them.
- `authorise.clientAsPractitioner` before every overview, mark, undo, inactivity-days, feed and
  trajectory route (kind B); `GET /clients` stays kind C with a per-client check.
- `overview/handled-marks.data.ts` is the only writer of `handled_marks`;
  `training/trajectories.data.ts` of `trajectories` and `trajectory_changes`;
  `overview/inactivity-days.data.ts` of `client_inactivity_days`.
- The open-item provider shape a later feature implements to put its items in the inbox
  (`chat`, `execution-videos`, `reports-and-record`): `{ kind, id, itemTime, … }` in
  `packages/shared/src/overview.ts#openItemSchema` — in this version the kind `training`, with its
  workout, times and `morePain` (architecture/overview.md).
- Changed in earlier features' modules: `training/trainings.data.ts#storedOfRequest`, exported with a
  client scope ([a]); `accounts/accounts.data.ts#practitionerNames`, a new reader ([m]);
  `clientSummaryFields`, which takes a team scope too ([n]); `overview/handled-marks.data.ts#lockMarking`
  ([p]).
- Follow-ups left at the close: `open-questions.md`, the `[OPEN]` entry.

## Conventions established

- The domain words "open item", "handled mark" and "inactivity days" (`conventions.md`).
- One screen-reader-only rule (`apps/web/src/ui/screen-reader.module.css`), one marked field style
  (`apps/web/src/ui/marked-field.module.css`), and the shared whole-number and date fields.
- A trajectory's date is written with `when.ts#dayWithYearOf`.

## Lessons learned

- Plan-guardian's per-task reviews caught most cross-task gaps early, but two shared-contract gaps
  (the row's start date, the overview loaded once) only surfaced when a later web task needed them;
  a design that names a screen's text should name the contract field behind it.
- The rendered-output checks found something on every screen they ran on — mostly small typography
  and spacing against the concept; the recorded incidental list kept the re-runs short.
- Two tests failed only under machine load during this feature's runs and passed alone and on a
  retry: `passwords.test.ts`'s timing test (commit gates and full runs from Task 12 on) and
  `exercise-form.test.tsx`'s "retries an upload that did not arrive…" (the commit gate of Task 19's
  close-out, passing 5 of 5 alone); neither belongs to this feature.
