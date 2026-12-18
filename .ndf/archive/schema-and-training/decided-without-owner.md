# Decided without the owner — schema-and-training

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

## 15. The whole-feature check's two style gaps fixed at the close instead of halting (2026-12-18, feature close)

**Where it would have stopped:** `/implement` Step 12 d-ter halts the close for the owner when the whole-feature acceptance check fails. It failed on two unrecorded gaps against the concept: the today card's heading lacked the concept's heading rule (letter-spacing -0.01em, balanced wrapping — "Volgende training: zaterdag 19 / december" broke badly), and the training screen's block headings lacked its letter-spacing.
**Chosen:** a close-time Task 21 applies the rule; the check ran again on the fixed code (`decisions.md` [2026-12-18][aa] (1)).
**Why:** the gaps are a two-line style fix, not a scope or re-planning question, and the owner ranks usability high.
**To change it later:** `.title` in `apps/web/src/screens/client-home/today-section.module.css` and `.blockHeading` in `apps/web/src/screens/training/training-page.module.css`.

## 14. The schema editor departs from the concept on a phone, and refuses a save that changes nothing (2026-12-18, Task 17)

**Where it would have stopped:** the rendered-output check failed the editor on two unrecorded departures from `fSchema` — at phone width each line becomes stacked rows instead of the concept's table scrolling sideways, and fields are 16 px instead of 15 — and the plan review found the editor's disabled "Save" for an unchanged draft answers the parked question of empty versions without a record.
**Chosen:** keep both departures and the disabled "Save" (`decisions.md` [2026-12-18][y] (3), (7)); match the concept everywhere else.
**Why:** the owner ranks usability high: a sideways-scrolling table hides the field being typed in, a 15 px field makes iOS zoom the page, and an empty version shows the client a change that is not one.
**To change it later:** the `@media (max-width: 640px)` block in `schema-editor.module.css`; the `unchanged` check in `schema-editor-page.tsx`.

## 13. The training form checks what the server would refuse, and effort is buttons, not a slider (2026-12-18, Task 14)

**Where it would have stopped:** the concept's effort control is a slider, which design.md lists as binding; a slider cannot start empty (Key rule 4). And the reviews found that a value over a measure's limit, or a pasted tab in the note, was refused by the server with a "Try again" that could never succeed.
**Chosen:** eleven buttons under the concept's reading; the form checks the limits per measure from one shared `maxAmountOf` and the note's rule before sending, turns a tab into a space, and answers `invalid_input` with a hint instead of a retry (`decisions.md` [2026-12-18][v]).
**Why:** the owner ranks usability high; losing a logged training to an unexplained refusal is the failure the pilot's definition of done names.
**To change it later:** a slider with a "not filled in" state in `apps/web/src/screens/training/training-form.tsx` (the effort control); the checks in `training-draft.ts#checkSet` and the note handling in `training-form.tsx#NoteField` and the pages' saves.

## 12. The today card brought to the concept's look, with seven new tokens and a rest-day log button (2026-12-18, Task 13)

**Where it would have stopped:** the rendered-output check failed Task 13: the today card was a white panel with the app's small button, where the concept's `pToday` card is tinted with a large button, and its rest day has a "Log training" button. Either matching the concept or recording the differences as intended was open; the app's tokens had no tint, second ink or large button.
**Chosen:** match the concept (`decisions.md` [2026-12-17][u] (9)–(11)): seven tokens in `tokens.css`, `size="large"` on `Button`/`LinkButton`, a hero card, and a rest-day "Log a training" button that opens the "Log another workout" list. Kept as intended divergences: the next training day written in full, no duration, the done card keeping the workout's name. The second check passed.
**Why:** the owner ranks usability high; the today card is the client's main way into a training, and a larger target with one clear action serves that. The full day name reads more easily than "vr 18 dec".
**To change it later:** the tokens' values in `tokens.css`; the short date in `when.ts#dayOf`; the rest-day button in `today-section.tsx#RestDayCard`.

## 11. The client's video route goes through a service, against the design's direct call (2026-12-17, Task 20)

**Where it would have stopped:** Task 20's simplicity review (MEDIUM): the design has the client's file route call `exerciseVideoForClient` itself, which breaks the three-layer rule of `.ndf/project/conventions.md` (routes → services → data access). A plan that contradicts a convention is the owner's to settle.
**Chosen:** follow the convention. `exercises.service.ts#openVideoForClient` reads the upload and answers the one fixed `not_found`; the route calls it as the practitioner route calls `open`. K1 on Task 20's files and design.md's contracts (`decisions.md` [2026-12-17][t]).
**Why:** the convention is project-wide and the deviation bought nothing; every other route goes through a service, and the "no row is `not_found`" decision is a business rule.
**To change it later:** call `exerciseVideoForClient` from the route again and move the `null` check there; nothing else depends on the service function.

## 10. The check-first helper and the organisation sub-select kept per data file (2026-12-17, Task 9)

**Where it would have stopped:** Task 9's simplicity review (MEDIUM): `selfScopeChecked` is copied in three data files and the organisation sub-select in four; and (TENSION with the plan) rule 33's alias handling repeats rule 30's rename ban. Unfixed blocking findings go to the owner.
**Chosen:** keep both as they are (`decisions.md` [2026-12-17][o] (6)); the regex pieces rules 30 and 33 shared were taken into module-level constants. The simplicity reviewer accepted this on re-review.
**Why:** each copy is four lines and follows the library's own data file; the alternative widens the access module the source rules pin. Rule 33 standing alone stays right if rule 30's list changes.
**To change it later:** export `selfScopeChecked`/`teamScopeChecked` and an `organisationOf(accountId)` SQL helper from one module outside `access/`, and use them in the four data files.

## 9. The rule for a ready upload left in three files (2026-12-17, Task 8)

**Where it would have stopped:** Task 8's simplicity review (MEDIUM): the rule for a ready upload is written in three files; a blocking finding not fixed goes to the owner.
**Chosen:** leave the three three-line copies (`library/exercises.routes.ts`, `library/video-file.routes.ts`, `training/exercise-facts.rules.ts`; `decisions.md` [2026-12-17][n] (2)). A first choice, moving them into Task 20, was dropped at the close-out: it would have widened that task by five files and a new interface.
**Why:** the callers want different things of the rule, and the database's check constraint is what keeps the three columns together; a shared helper would buy little.
**To change it later:** one `uploadOf(row, now)` in `library/videos.rules.ts`, used by the three files, with its name added to rule 31's `trainingMayTakeOfLibrary`.

## 8. An empty note is no note; an edit that changes nothing is no conflict (2026-12-17, Task 7)

**Where it would have stopped:** Task 7's review and re-review: plan-guardian (MEDIUM, twice) — an empty note kept as `""` would mark an untouched training edited, and what an edit that changes nothing answers was unsettled (a parked MEDIUM). A MEDIUM on a re-run halts for the owner.
**Chosen:** a note sent empty is stored as no note; an edit that changes nothing answers the stored training and writes nothing, even on a stale copy; a set typed with exactly the prescribed values counts as "as prescribed". `decisions.md` [2026-12-17][l]; Task 12's criteria carry the route side.
**Why:** a client should never see "edited" on a training they did not change, and a stale copy that changes nothing overwrites nothing.
**To change it later:** in `apps/api/src/training/trainings.rules.ts`, `noteOf` (the empty note), `buildTraining`'s `asPrescribed` comparison (typed prescribed values) and `applyEdit`'s `null` for an edit that changes nothing; in `apps/api/src/training/me.service.ts`, `editTraining`'s answer of the stored training on that `null`, before `updateTraining`'s check; and Task 12's edit criteria.

## 7. No source rule against timers; the scope a save needs keeps scheduled jobs out (2026-12-17, Task 5)

**Where it would have stopped:** Task 5's security review (MEDIUM): requirement 6 (no scheduled job can change a schema) rested in the design on `cli` and `background.ts` being unable to import `training`, while code in `server.ts` or a module may run on a timer. A security-reviewer finding goes to the owner.
**Chosen:** no new rule against timers; the design now names the guard that holds — a save takes a `ClientTeamScope` that only a signed-in practitioner's `Actor` yields, checked first by every data function — beside the missing import edge (`decisions.md` [2026-12-17][j]).
**Why:** a job acts for no user and has no `Actor`, so it cannot get the scope; a ban on timers would have to reach every module the server loads to mean anything.
**To change it later:** a source rule naming `setInterval`, `setTimeout`, `node:timers` and `Background` in `training/`, `app.ts` and `server.ts`, with planted examples.

## 6. A non-test file importing a test file left to `foundation`'s rule 1 (2026-12-17, Task 4)

**Where it would have stopped:** Task 4's security review (MEDIUM, a gap that was there before): a file under `apps/api/src` that is not a test may import a `*.test.ts` file, and test files are exempt from almost every source rule, rule 30 included. A security-reviewer finding goes to the owner.
**Chosen:** not changed in this feature; recorded as an open question for `foundation`'s hardening (`open-questions.md`).
**Why:** the gap is in rule 1's direction check, which `foundation` owns and this feature's tasks do not touch, and it was there before this feature. A test file that uses the test runner would fail loudly if the server loaded it; one that does not would not.
**To change it later:** one check in `checkDirections` (`apps/api/test-support/source-rules.ts`) that a file that is not a test resolves no import to a `*.test.ts` file, with a planted test.

## 5. Rule 30's known limits pinned, and the review's last finding fixed without a third review (2026-12-17, Task 4)

**Where it would have stopped:** Task 4's re-review: test-quality-gate's re-run raised a MEDIUM — the known-limit case for `sql.identifier` named a table that is not guarded, so it proved nothing. A MEDIUM on a re-run halts for the owner.
**Chosen:** the case names `trainings`; in the same commit, line comments are read inside `.delete(`, block comments are matched so that a run of them is read one way only, and a rename in an export with no `from` is pinned as a known limit. Committed as `[schema-and-training][task-4][fix] tqg: the sql.identifier limit names a guarded table; …`.
**Why:** a one-word fix the reviewer named; the rest closes LOWs of the security review at no cost.
**To change it later:** nothing to undo; a stricter rule would turn the known-limit cases into reported ones.

## 4. `edited_at` guarded by the one writer, not by a trigger (2026-12-17, Task 3)

**Where it would have stopped:** Task 3's security review (MEDIUM): the database does not force `trainings.edited_at` to be set, or keep it from moving back, when a training is changed. A security-reviewer finding goes to the owner.
**Chosen:** keep the design: `updateTraining` sets it in the same statement as the conflict check, and only `training/trainings.data.ts` may update the training tables (Task 9's source rule and tests). `decisions.md` [2026-12-17][f] (7).
**Why:** the design already guards it at the one writer; a trigger would duplicate that and decide on its own whether a set's change bumps the training's time.
**To change it later:** a migration adding a `BEFORE UPDATE` trigger on `trainings` (as `team_membership_end_is_final`), listed in `expectedSchema`'s triggers.

## 3. Clients of one organisation kept apart by the data functions, not by a per-client policy (2026-12-17, Task 3)

**Where it would have stopped:** Task 3's security review (MEDIUM): the one row-level policy on the training tables separates organisations only, so the database ties each row to its client but does not stop a statement in the organisation's context from reading or changing another client's rows. A security-reviewer finding goes to the owner. The review also noted (LOW) that the names copied into a training and the stored document have no length or shape check in the database, that a version's saver need not be on the team, and that `seen_at` can move back.
**Chosen:** keep the design (#fm-other-client): every data function takes a `ClientSelfScope` and filters by it, one module writes the training tables, and each data module's test includes a second client of the same organisation; the LOWs are carried by Task 7 (the training's names and prescription come from the stored version), Task 10 (the kind B access check on saving) and Task 9 (`markUpdatesSeen` never moves back). `decisions.md` [2026-12-17][f] (6).
**Why:** a per-client policy needs a second session setting and a change to the foundation's rule of one isolation policy per table; the composite references already make a row pointing at another client's impossible.
**To change it later:** add a session setting for the client's own routes, a second policy `client_account_id = setting` on the five tables that carry the client, and update the schema checks' policy rule.

## 2. A note keeps the separators and direction controls a name refuses (2026-12-17, Task 1)

**Where it would have stopped:** Task 1's re-review: test-quality-gate's re-run raised a MEDIUM — after the fix refused the line and paragraph separators and the direction controls in names, nothing said whether a note may hold them. A MEDIUM on a re-run halts for the owner.
**Chosen:** a note keeps them; tests pin it (`training.test.ts`, "accepts a note holding the line separator, which a name refuses" and the three rows beside it), and `plainNote`'s comment says why. Committed as `[schema-and-training][task-1][fix] tqg: pin that a note keeps …`; test-quality-gate was not run a third time.
**Why:** a note is shown as a block of its own, so the characters reach no text around it, and a client's pasted text is kept rather than refused (the owner ranks usability high, 2026-12-11).
**To change it later:** add the characters to `controlCharacterButLineBreak` in `packages/shared/src/training.ts` and turn the four rows into refusals.

## 1. The plan brought to the shared contracts as reviewed (2026-12-17, Task 1)

**Where it would have stopped:** Task 1's re-review: plan-guardian's re-run raised a MEDIUM — the fix of Task 1's review changed the text rules (lengths in UTF-16 units, more refused in names), capped the version number and refused a repeated line key, and the plan still said the old rules. A contract-shaped K2 correction asks the owner, and a MEDIUM on a re-run halts.
**Chosen:** the plan follows the code: `decisions.md` [2026-12-17][d] (spec Requirements 1, 2, 18; design Shared contracts; Tasks 1 and 9).
**Why:** each change answers a review finding on a security or correctness surface; the visible cost is that a name of more than 40 emoji is refused.
**To change it later:** count code points again (Zod's `.max`) and lower Task 1's size margin, or drop characters from `refusedInName` in `packages/shared/src/client-schema.ts`, with `decisions.md` and the plan following.
