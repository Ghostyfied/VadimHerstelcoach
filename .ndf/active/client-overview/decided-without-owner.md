# Decided without the owner — client-overview

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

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
