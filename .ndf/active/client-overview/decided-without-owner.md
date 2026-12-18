# Decided without the owner — client-overview

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

## 13. A trajectory's dates are written with their year, also in the client list (2026-12-18, Task 20)

**Where it would have stopped:** Task 20 first wrote a trajectory's dates without a year, as the client list (Task 17) did; plan-guardian found that a trajectory of up to 104 weeks, often crossing a new year and possibly backdated, then reads ambiguously ("Monday 5 October to Sunday 3 January"), and a two-year one as ending before it starts. Adding the year also changes the already-built client list.
**Chosen:** every trajectory date — on the client's page, in its form, in the feed, in the "end date passed" signal, in the client list's "Starts …" and "Next from …", and on the client's today screen (Task 21) — carries its year (`decisions.md` [2026-12-18][y] (1)).
**Why:** these dates are the record of when coaching runs; a wrong year read off the screen is a real error, and you rank usability high. The dates of trainings and marks keep the shorter form.
**To change it later:** the year helper in `apps/web/src/screens/client-home/when.ts` and its callers in `client-overview/trajectory-panel.tsx`, `trajectory-form.tsx`, `feed-panel.tsx`, `overview-panel.tsx` and `clients/client-list-page.tsx`.

## 12. The client's page words "more pain" for any open training, and shows the mark's date (2026-12-18, Task 19)

**Where it would have stopped:** the rendered-output check of Task 19 found the page departing from the concept where you see it: the "more pain" card reads "Meer pijn gemeld. Bekijk de openstaande trainingen …" where the concept says "… bij de laatste training. Bekijk de notitie …"; the mark's line reads "Afgehandeld door <name>, <day, month and time>" where the concept shows a time alone; the card's text is 14 pixels against 14.5; the feed has no per-kind dots.
**Chosen:** keep them (`decisions.md` [2026-12-18][x] (4), (6)); the open bar's "meldingen" was changed to the concept's.
**Why:** the signal is on for "more pain" on any open training, not only the last, and that training need not have a note, so the concept's words would sometimes be untrue; a mark can be days old, so a time alone would mislead; 14 pixels is the app's small size; the dots carry no information the text does not.
**To change it later:** the keys `overview.signal.morePain*`, `overview.handledBy` and `overview.undoneBy` in the translation files; `apps/web/src/screens/client-overview/overview-panel.module.css` and `feed-panel.tsx`.

## 11. The client list says "Trajectory ended", and "All" is the bare address (2026-12-18, Task 17)

**Where it would have stopped:** plan-guardian's review of Task 17 found the built page departing from the plan's words in places you see: "Trajectory ended" where the plan quotes "Ended", "All" leaving no `filter` in the address where the library writes `filter=all`, and the filters hidden on an empty list with a text when a filter leaves nobody.
**Chosen:** keep all three as built (`decisions.md` [2026-12-18][u] (1)–(3)). Two look choices against the concept, found by the rendered-output check: on a PC the filter group is only as wide as its buttons, where the concept's fills its narrow list column — ours would stretch three buttons across some 960 pixels ((9)); the badge's number is 12 pixels, the app's unit size, against the concept's 11 ((5)).
**Why:** each row also shows the account's state ("Active"), beside which a bare "Ended" reads as the client having ended; the plan's own address is `?filter=open|attention`; three zero counts over an empty list say nothing.
**To change it later:** the keys `clients.trajectory.ended`, `clients.noneOpen`, `clients.noneAttention` in the translation files, and `filterOf` / `choose` in `apps/web/src/screens/clients/client-list-page.tsx`; for the group's width, the `@media (max-width: 860px)` block and `width: fit-content` in `client-list-page.module.css`, and the look test "the filters, as the concept's …" in `e2e/look.spec.ts`.

## 10. The client list's row carries the trajectory's start date (2026-12-18, before Task 17)

**Where it would have stopped:** Task 17's implementer halted `plan-suspect`: the row is to show "Starts <date>" for a planned trajectory, but the shared contract built in Tasks 2, 13 and 15 carries no start date; adding a field to a shared contract is a design change the owner would otherwise make.
**Chosen:** the row's trajectory gains `startDate`, built in Task 17 (`decisions.md` [2026-12-18][t]).
**Why:** "Starts 4 January" tells the team more than "Planned"; the design's screen shows it; the same team already reads the date on the client's page, so nothing new is exposed.
**To change it later:** drop `startDate` from `clientRowOverviewSchema` (`packages/shared/src/overview.ts`) and `rowTrajectory` (`apps/api/src/overview/overview.service.ts`), and show "Planned" in the row.

## 9. On a phone the owner's navigation bar scrolls sideways (2026-12-18, Task 16)

**Where it would have stopped:** with "Practice settings" the owner has five entries in the navigation bar, and at phone width they no longer fit one row; `exercise-library` had decided to keep the row fitting (with four entries), and plan-guardian found the change reversed that.
**Chosen:** the row scrolls sideways inside the bar, as the concept's does (`decisions.md` [2026-12-18][s] (1)); measured 474 pixels of entries in English and 519 in Dutch against a 390-pixel window; a browser test proves the bar scrolls and that "Practice settings" can be scrolled into view.
**Why:** five labels cannot fit at a readable, tappable size; the practitioner's screens are made for a PC first; the concept's own phone bar scrolls.
**To change it later:** `apps/web/src/ui/navigation-rail.module.css` (the narrow bar's entries) and the 390-pixel rail test in `e2e/look.spec.ts`; the alternatives are smaller labels, two rows, or a menu button for the owner's entries. Not done, and worth a look: on a phone the current page's entry is not scrolled into view when a page opens, so on "Practice settings" the bar shows its first entries; scrolling the current entry into view is a small change to `navigation-rail.tsx`. The page's other differences from the concept — a "Save" button rather than saving on change, and the field's label at the app's 14-pixel small size rather than 13 — are in `decisions.md` [2026-12-18][s] (4).

## 8. The client list leaves out a client whose team the practitioner left while it loaded (2026-12-18, Task 15)

**Where it would have stopped:** plan-guardian's review of Task 15 (the security reviewer's too, as a LOW) found that a membership ended between the list's read of the clients and its per-client access check made the whole `GET /clients` answer `not_found`, a behaviour the plan never chose.
**Chosen:** that client is left out and the others are answered (`decisions.md` [2026-12-18][r] (1)); a test ends a membership at exactly that point.
**Why:** the practitioner is no longer on that client's team, so leaving them out is the true answer; a refused list for one row would be a spurious error on the practitioners' inbox, and you rank usability high.
**To change it later:** `teamScopeOrNone` and `list` in `apps/api/src/people/clients.service.ts`; the test "leaves out a client whose team the practitioner left after the list's clients were read…" in `clients.service.int.test.ts` then expects `NotFoundError`.

## 7. A new mark racing an undo is let through, not made to wait (2026-12-18, Task 14)

**Where it would have stopped:** test-quality-gate's review of Task 14 asked for a test that a new mark sent just before an undo of the previous newest makes the undo `conflict`; under the code both are answered. Making it `conflict` means the undo takes the marking lock too — a choice of behaviour, not a test fix.
**Chosen:** the undo takes no lock; both are answered, the older mark is undone and the new one stands, and a test pins it (`decisions.md` [2026-12-18][p] (2)).
**Why:** the end state is the one an undo arriving first would give; nothing is lost, each row names who made and who undid it, and two undos of the same mark are still one undone and one `conflict`.
**To change it later:** call `lockMarking` at the start of `undo` in `apps/api/src/overview/overview.service.ts`; the test "undoes the mark it read when a new mark sent just before it has not committed yet…" in `handled.routes.int.test.ts` then expects `conflict` for the undo.

## 6. The client's state for the overview is read by widening `clientSummaryFields` to the team scope (2026-12-18, Task 13)

**Where it would have stopped:** Task 13's implementer halted `plan-suspect`: the planned `clientSummaryFields` refuses the team scope the overview holds. Correcting it changes a built, security-checked reader, a decision the owner would otherwise make.
**Chosen:** `clientSummaryFields` takes a `ClientTeamScope` as well as a `ClientScope` (`decisions.md` [2026-12-18][n]).
**Why:** only an active team member holds a team scope, and they can read the same name and state through the general client check; it is the smallest change and adds no reader.
**To change it later:** `clientSummaryFields` in `apps/api/src/accounts/accounts.data.ts` and its refusal test; the alternative is a separate state reader on rule 22's list.

## 5. Authors' names come from a new reader in the accounts module, and Task 13 stays one task (2026-12-18, before Task 13)

**Where it would have stopped:** two parked MEDIUM findings name Task 13: no task says how author ids become names, and Task 13 may be too large for one cycle; a finding whose fix changes what was decided is the owner's.
**Chosen:** a new `practitionerNames(ctx, scope: ClientTeamScope, ids)` in `accounts/accounts.data.ts`, answering names in any state, built in Task 13 (`decisions.md` [2026-12-18][m]); Task 13 kept as one task.
**Why:** a deactivated author must keep their name in the record, which the existing active-only reader would lose; Task 13's review set already includes security-reviewer, so the new reader is reviewed for security there, and a separate task would add a cycle for one small function.
**To change it later:** the reader and rule 22's list (`apps/api/test-support/source-rules.ts`); splitting the feed out is a `/planning` change before Task 13 starts.

## 4. A no-change edit after the trajectory ended is refused, not answered as stored (2026-12-18, Task 7)

**Where it would have stopped:** the plan does not say what an edit that changes nothing answers while no trajectory runs; plan-guardian found the reading unrecorded and named the alternative below.
**Chosen:** refused with `conflict`, like any change (`decisions.md` [2026-12-18][h] (1)).
**Why:** requirement 14 has the change route answer `conflict` outside a running trajectory and exempts only a resent "done"; one rule for every change is the plainer reading. The cost: a client retrying an edit whose answer was lost, after the trajectory ended, sees "Your trajectory is not running" although the edit was stored; the training page keeps what was entered (Task 21), and the client's list of trainings shows the stored one.
**To change it later:** in `editTraining` (`apps/api/src/training/me.service.ts`), take the hold only when `applyEdit` answers a change; the test "with no trajectory, refuses an edit that changes nothing with conflict, and answers not_found, before the trajectory, …" in `trajectory-gate.int.test.ts` pins the current reading.

## 3. A locked trajectory row is proven by a private registry, not by matching its dates (2026-12-18, Task 5)

**Where it would have stopped:** a TENSION in Task 5's review: simplicity-challenger found the module-private registry of rows read with `lock` more machinery than needed and proposed matching the held dates in `updateDates`' update condition instead; plan-guardian accepted the registry as the literal form of the design's "a row `openTrajectories` returned with `lock`".
**Chosen:** keep the registry (`decisions.md` [2026-12-18][e] (1)); `updateDates`' doc comment names the alternative.
**Why:** both keep the stored "old dates" true; only the registry also makes the service judge each change on the rows it holds locked, which the race cases of Task 6 (#fm-change-end, #fm-stale-slot) rely on; it is built, tested and passed the security review.
**To change it later:** `updateDates` and `openTrajectories` in `apps/api/src/training/trajectories.data.ts` and their tests ("updateDates" refusal cases); add the two date conditions to the update and drop the `WeakMap`.

## 2. A resent "done" is looked up before the trajectory check, not caught by a rollback after the insert (2026-12-18, Task 2)

**Where it would have stopped:** the review of the correction in entry 1 was a TENSION: simplicity-challenger found it simpler to insert first and, when the insert stored a new training and no trajectory runs, throw and let the transaction roll back — no lookup before the insert at all; the plan has the lookup and the trajectory check before the insert.
**Chosen:** the plan's order, with the built `storedOfRequest` exported with a client scope as the one lookup (`decisions.md` [2026-12-18][a]).
**Why:** decision [2026-12-17][b] (6) has the running check after the stored request id is looked up; and a check before the write keeps every refused save from writing the client's record and leaning on a rollback to undo it.
**To change it later:** Task 7 has not started; insert-first is a change to `logTraining` alone (check after `insertTraining` answers `created`), with the passages the K2 entry lists.

## 1. The new request-id reader treated as a design correction and reviewed as one (2026-12-18, Task 2)

**Where it would have stopped:** plan-guardian's review of Task 2 found that Task 1's correction adding `trainingOfRequest` reads like a design decision rather than a description fix; a plan-guardian finding from its back-check of a plan correction goes to the owner.
**Chosen:** reclassify that part as a design-shaped K2 correction (`decisions.md` [2026-12-18][a]) and review it with simplicity-challenger, plan-guardian and planning-quality together, as a K2 design correction is reviewed; on their review the new reader was replaced by the built `storedOfRequest`, exported with a client scope. The new acceptance criteria in Task 7 are treated as consequences of that design change, not as a separate change of the plan's contract.
**Why:** the intent the owner approved at planning — a resent "done" answered first, whatever the trajectory, and the trajectory check before the insert — is unchanged; only where the lookup lives is new, and it follows the module's own pattern.
**To change it later:** Task 7 has not started; every passage the K2 entry names: design.md's Module decomposition (Modules, the isolation-test line), Module contracts (`training/trainings.data.ts`, `training/me.service.ts`), Data flows and #fm-replay, and tasks.md's Task 7.
