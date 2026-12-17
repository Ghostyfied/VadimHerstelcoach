# Decided without the owner — schema-and-training

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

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
