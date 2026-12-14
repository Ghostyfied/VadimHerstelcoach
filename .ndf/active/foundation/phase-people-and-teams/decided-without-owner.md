# Decisions made without the owner — phase `people-and-teams`

On 2026-12-14, during Task 8, the owner (ghosty) said: keep working until this phase is done; where
the workflow would stop because a decision about the execution or the plan is the owner's, make it
yourself and write it down in a note file. This is that file. It is for the owner to read after the
phase: each entry says where the workflow would have stopped, what was chosen, why, and what
changing it afterwards would take. The formal record of each decision is its entry in
`.ndf/active/foundation/decisions.md`, named here by its handle.

Not covered by that instruction, and still the owner's alone: pushing to the remote, and anything
that cannot be undone outside this repository.

Decisions the owner made themselves earlier in this phase (not repeated here): Task 3, keep the
run-time scope checks (`decisions.md`, entry [2026-12-13][o]); Task 5, accept the import rule's gap
(entry [2026-12-14][a]).

## Entries

Newest last.

### 1. Task 8 — how a resend looks the member up again (2026-12-14)

**Where the workflow would have stopped.** A reviewer may flag once more after a task's one fix
round only at the lowest grade; above that the question goes to the owner. After Task 8's fix round
the simplicity reviewer raised a new medium point about the fix itself.

**The point.** When a practitioner resends a client's invitation, the server now checks a second
time, once it holds the client's record, that the practitioner is still an active member of the
client's team (the security reviewer asked for this: someone removed from the team in the same
instant could otherwise still send a link). The fix reads the client's team and looks for the
practitioner in it. The simplicity reviewer wanted the server to ask the access check's own
"is this practitioner an active member" function instead — one query, one definition.

**Chosen.** Keep the team read.

**Why.** The plan reserves that membership function to the access check: a source rule built in
Task 3 fails the build when any other file names it, so that no route or service can write its own
team check. Using it here means opening that rule. Task 9 is planned to do its own second look the
same way — from the team read while the client's record is held — so the two places stay alike. The
plan reviewer and the security reviewer both passed the fix as it is. The cost is one read that
fetches a few more columns than it needs, on a rare action.

**To change it later.** Small: allow `people/clients.service.ts` (and Task 9's service) in the
rule's list and replace the five lines. Formal record: `decisions.md`, entry [2026-12-14][e],
Alternatives considered.
