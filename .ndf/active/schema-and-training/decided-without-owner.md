# Decided without the owner — schema-and-training

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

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
