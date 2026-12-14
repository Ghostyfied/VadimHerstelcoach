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

### 2. Task 9 — two members remove each other at the same moment (2026-12-14)

**Where the workflow would have stopped.** A change to what a task must do (an acceptance
criterion, and the requirement T20 behind it) is the owner's to approve. Task 9's implementer
stopped before writing anything because two of the task's criteria contradicted each other.

**The point.** A client's team has two members, A and B. A removes B while B removes A. The server
handles one request first; say A's, so B is removed. What does B's request get?
- The plan (requirement T20) said: refused as "conflict" — you cannot remove the last active member.
- A later decision of this phase (Task 5, on the security reviewer's finding) said: a member who was
  removed a moment before their request runs is answered "not found", like anyone who is not on the
  team — and B is exactly that.
Both cannot be true for the same request.

**Chosen.** "Not found". Exactly one removal happens and one active member remains, as before; only
the answer to the losing request changes.

**Why.** By the time B's request runs, B is no longer on the team, and the server answers people
who are not on a team "not found" everywhere else — B's next page load for this client gets that
answer anyway. Answering "conflict" would tell someone who has just been removed something about
the team's state. For the practitioner at the screen the difference is small: in both cases their
removal did not happen and they are off the team.

**What it changes for the screens (Task 13).** When adding or removing a team member is answered
"not found", the team panel reloads the client's summary instead of showing a general error. The
reload then shows either the "not found" page (the practitioner is no longer on the team) or the
team as it now is (the colleague to add or remove was not found). Task 13 has a criterion for it.

**What stays "conflict".** A member who removes themself when no other active member would remain —
also when the two members of a team each remove themself at the same moment: one succeeds, the
other is refused. The owner may still remove any member, the last one included; nothing changed
there.

**To change it later.** Small on the server (swap two checks in one function and the race test's
expected answer), but it reopens the security reviewer's point from Task 5. Formal record:
`decisions.md`, entry [2026-12-14][f].

### 3. Task 9 — a second fix round for one missing test (2026-12-14)

**Where the workflow would have stopped.** A task gets one fix round; a reviewer who still has a
point above the lowest grade after it goes to the owner. After Task 9's fix round the test
reviewer had one medium point left.

**The point.** Adding a practitioner who is already on the team is refused as "conflict", also
when the database's own uniqueness rule is what catches it. The fix round had removed a test that
depended on timing (it forced a database deadlock). With it gone, no test would notice if the
server one day answered every database error on that path as "conflict" — hiding real faults
behind a harmless-looking answer.

**Chosen.** One more small fix round: a test that makes the database give a different error (a
lock wait that times out after 0.2 seconds — one fixed limit, no race between timers) and shows
the server answers it as a general error, not "conflict". Test code only; nothing in the server
changed.

**Why.** The reviewer was right and the test is cheap. The alternatives were to accept the gap or
to bring the timing-dependent test back.

**To change it later.** Nothing to undo; the test can be deleted if it ever proves unstable (it
was run five times in a row before it was committed). Formal record: `decisions.md`, entry
[2026-12-14][g].

### 4. Task 10 — the wording of one shared contract (2026-12-14)

**Where the workflow would have stopped.** A change to the feature-wide contract document
(`cross-phase.md`), which the other phases build on, is the owner's to approve.

**The point.** That document said an audit-log entry is "a union keyed by action" (a separate
shape per kind of entry). The phase's design and the code use one plain shape — the action, the
client, the practitioner concerned — because the two kinds of entry this phase writes (a member
added, a member removed) carry exactly the same fields.

**Chosen.** Correct the contract document to describe the plain shape, and say that the later
feature which adds an entry with different fields (the export and the deletion log) turns it into
a union then. No code changed.

**Why.** For two kinds with identical fields the two descriptions mean the same thing in the code;
building the more elaborate form now would add nothing. The three records now agree.

**To change it later.** A type-only change in one file when the later feature needs it. Formal
record: `decisions.md`, entry [2026-12-14][h], point (6).

### 5. Task 10 — a second fix round for one more test (2026-12-14)

**Where the workflow would have stopped.** As in entry 3: after Task 10's one fix round the test
reviewer had a medium point left.

**The point.** The owner-only team routes were tested against a practitioner who is on no team, a
client and someone not signed in. They were not tested against the most tempting case: a
practitioner who is on that client's team (and so may change the team through the member's own
routes) but is not the owner.

**Chosen.** One more test-only fix round adding that case for the three owner routes: refused,
nothing changed, no audit entry. Nothing in the server changed; the test passed at once.

**Why.** It is a boundary the product depends on — being on a team must never give the owner's
view of every client — and the test is small.

**To change it later.** Nothing to undo. Formal record: `decisions.md`, entry [2026-12-14][h].

### Smaller choices in Tasks 13 and 15's plan (2026-12-14)

Two criteria were added to tasks not yet built, following from entries 2 and 4 above and the
reviewers' reading of them, not from a new decision: when a team change is answered "not found"
(someone else changed the team a moment earlier), the team panel (Task 13) and the owner's
overview (Task 15) reload what they show instead of displaying a general error.
