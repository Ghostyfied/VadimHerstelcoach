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

### 6. Task 11 — three choices about how the practitioner screens look (2026-12-14)

**Where the workflow would have stopped.** The plan reviewer raised points on Task 11 that were
choices the plan had left open rather than faults (two graded medium, one low); choices about the
product's look are the owner's. The independent check of the rendered page against the design
concept had passed.

**The choices, and what I chose.**
1. *Long menu labels.* In the 84-pixel menu rail, "Behandelaars", "Teamoverzicht" and
   "Practitioners" do not fit on one line. They break with a hyphen at a syllable ("Behan-delaars",
   "Team-overzicht"), using invisible soft hyphens placed in the translation texts. Kept; they are
   now written in the files as a visible code (`\u00AD`) so that whoever edits the texts sees them.
   The alternative — letting the browser break the word wherever it runs out of room — gives
   uglier breaks that can differ between machines.
2. *Width of the practitioner pages.* The content column was 640 pixels wide for everyone, a width
   made for the client's phone. Practitioner pages now get a 960-pixel column (60rem); client pages
   keep the narrow one. Reason: the practitioners table and the team overview (Tasks 14 and 15)
   show several columns and buttons per row, and the practitioner side is meant for a PC. Pages
   that are a form (settings; later "create a client" and "invite a practitioner") keep the narrow
   width for everyone, so that input fields do not stretch across the screen.
3. *Opening a page that is not yours.* A client who types `/practitioners`, or a practitioner who
   is not the owner, is sent to their own start page rather than shown "page not found". The server
   refuses the data either way.

**Also the implementer's, yours to change at any time:** the menu has text only, no icons (the
concept shows icons; the plan called them incidental), at 13 pixels where the concept has 11.5; and
the Dutch words — Cliënten, Behandelaars, Teamoverzicht, and the states Uitgenodigd, Actief,
Ingetrokken, Gedeactiveerd. All are in `packages/shared/src/translations/nl.json`.

**To change it later.** Each is a line or two: the labels in the translation files, the width in
`apps/web/src/layouts/signed-in-layout.module.css`, the redirect in
`apps/web/src/session/guards.tsx`. Formal record: `decisions.md`, entry [2026-12-14][i].

### 7. Task 11 — a second fix round, and one test handed to Task 12 (2026-12-14)

**Where the workflow would have stopped.** After Task 11's fix round the test reviewer and the
plan reviewer each had a medium point left.

**The points and what I chose.**
- The browser test that checks the long menu labels stay inside the menu rail measured the wrong
  thing (the link's box, which never changes, instead of the text). Fixed in a second small round;
  the corrected test was shown to fail when the hyphenation is taken away.
- The wider practitioner column had stretched the settings page's input fields. Fixed in the same
  round (see entry 6, choice 2).
- No browser test yet reads the width of a client's page. Not fixed here: the client's own page is
  built in Task 12, whose test plan now asks for that reading.

**Why.** Both fixes were small and the reviewers were right; the third point belongs to the task
that builds the page it measures.

**To change it later.** Nothing to undo. Formal record: `decisions.md`, entry [2026-12-14][i].

### 8. Task 12 — words on the client's home screen, and one piece of shared code (2026-12-14)

**Where the workflow would have stopped.** The plan reviewer graded two wording choices on the
client's home screen medium because no record covers them; wording the client reads is the
owner's. The simplicity reviewer named a disagreement between tidying shared code now and keeping
to the task's list of files, which the workflow hands to the owner.

**Chosen.**
1. *A team member whose account is not active* is shown to the client as "Op dit moment niet
   beschikbaar" / "Currently unavailable" — not "inactief" or "gedeactiveerd". A client needs to
   know the person cannot be reached, not what happened to a colleague's account. (Practitioners
   will see the real state on their own screens.)
2. *The three role names in Dutch:* Fysiotherapeut (the concept's word), Krachttrainer,
   Techniekanalist. English: Physiotherapist, Strength trainer, Technique analyst.
3. *Other words on the screen:* "Je behandelteam", "Er zit nog niemand in je behandelteam.",
   "Je behandelteam wordt geladen…", "Opnieuw proberen".
4. *Shared code:* the code with which a page fetches its data when it opens is now identical in
   two pages, and three more pages need it. It becomes one shared piece as the first step of
   Task 13 (both reviewers recommended that moment), not inside Task 12.

**To change it later.** The words are in `packages/shared/src/translations/nl.json` and `en.json`
(keys `home.*` and `roleLabels.*`); changing one is a one-line edit. Formal record:
`decisions.md`, entry [2026-12-14][j].

### 9. Task 13 — how the client's summary page behaves (2026-12-14)

**Where the workflow would have stopped.** The plan reviewer and the simplicity reviewer raised
medium points on Task 13 that were choices, and disagreed on one (where a shared helper lives);
and looking at the rendered pages I changed several things about how they look and behave. Choices
about how the product behaves for a practitioner are the owner's.

**Chosen.**
1. *Leaving a team yourself asks first.* "Het team verlaten" on your own row shows: "Als je het
   team verlaat, kun je deze cliënt niet meer openen. Een collega in het team of de eigenaar kan je
   weer toevoegen." with "Ja, het team verlaten" and "In het team blijven". After leaving you land
   on your client list. Removing a colleague stays one press — you can add them again at once.
2. *"Not found" after any action on the page reloads the page* instead of showing an error beside
   the client's details: if you were removed from the team while the page was open, you see "not
   found" and nothing of the client. (The plan said this for team changes; it now also holds for
   sending or correcting the invitation.)
3. *The message after an action on the invitation* ("De cliënt is aangemaakt en de uitnodiging is
   verstuurd." and the like) stands at the top of the invitation box, not below the form.
4. *Buttons.* "Cliënt aanmaken", the create form's own "Cliënt aanmaken en uitnodiging sturen"
   and "Aan het team toevoegen" are coloured main buttons; the other buttons on these pages are
   plain.
5. *Choosing a colleague to add* is a list of radio buttons (the app has no drop-down list yet);
   nothing is chosen at first.
6. *Creating a client* starts the language choice on your own language; you see it and can change
   it before sending.
7. *Words:* "Jij" beside your own row; "Account niet actief" for a colleague whose account is
   deactivated (the client sees "Op dit moment niet beschikbaar" instead, entry 8).
8. *Shared code:* the helper for "this changed meanwhile → show the action's own message and
   reload" lives in the shared session folder now, because the owner's two pages need it next.

**To change it later.** Each is small: the question before leaving is one block in
`apps/web/src/screens/clients/team-panel.tsx`; the words are in the translation files (keys
`teamPanel.*` for the question before leaving, `teamMember.*` and `addMember.*` for the member
rows and the add form since Task 15, `clientSummary.*`, `createClient.*`). Formal record: `decisions.md`, entry
[2026-12-14][k].

### 10. Task 14 — the owner's practitioners page and the code dialog (2026-12-14)

**Where the workflow would have stopped.** The plan reviewer graded the "ask first" rule medium
because no record covered it, and two reviewers each had a medium point on how the code dialog and
the page were built; how the owner's own screens behave is the owner's to decide.

**Chosen.**
1. *When the app asks "are you sure?".* Only before something that hits another person at once or
   that you cannot undo yourself: deactivating a practitioner (they are signed out everywhere),
   resetting their second step (they must set it up again), and leaving a team yourself. Not
   before withdrawing an invitation (you can invite the address again), reactivating, sending an
   invitation again, or removing a colleague from a team.
2. *The code dialog* ("Bevestig met je code") asks for the six digits first and explains below the
   buttons: a code you just used is not accepted; every wrong code counts and at the fifth you are
   signed out; a recovery code does not work here. It cannot be closed during the second or so in
   which a code is being checked. On a phone the numeric keypad opens.
3. *A withdrawn practitioner's row* has no button; a line says "Nodig dit adres opnieuw uit om
   deze behandelaar terug te halen."
4. *Inviting a practitioner:* no role is chosen at first (you must pick one); the language starts
   on your own.
5. *README:* the owner-recovery command is now described as being for an owner who can no longer
   give a code from the authenticator app, whether or not recovery codes are left — which is what
   the command already did.
6. *A time limit on every request.* If the server does not answer within 60 seconds, the app now
   says it could not reach the server instead of waiting for ever (this came up because a code
   dialog that cannot be closed mid-check would otherwise hang with the server). Sixty seconds,
   because sending an invitation email may itself take up to thirty.
7. *Words, yours to change:* the questions call the practitioner "Diegene" ("Diegene wordt meteen
   overal uitgelogd…"); you may prefer the person's name or "deze behandelaar". Also
   "Behandelaar uitnodigen", "Uitnodiging intrekken", "Deactiveren", "Weer activeren", "Tweede
   stap resetten". All are in `packages/shared/src/translations/nl.json` under `practitioners.*`,
   `invitePractitioner.*` and `reconfirm.*`.

**To change it later.** Which actions ask first is one list in
`apps/web/src/screens/practitioners/practitioners-page.tsx` (the owner's page) and one block in
`apps/web/src/screens/clients/team-panel.tsx` (leaving a team); the words are in the translation
files. Formal record: `decisions.md`, entry [2026-12-14][l].

### 11. Task 15 — the owner's team overview (2026-12-14)

**Where the workflow would have stopped.** The simplicity reviewer graded part of the page's
"needs attention" mark medium and asked for it to be removed; and the plan left several things
about how the page looks open. How the owner's own page looks is the owner's.

**Chosen.**
1. *The mark on a client nobody can open.* A client with no active team member shows the words
   "Geen actief teamlid" in an outlined label beside their name, AND a coloured bar down the side
   of their block. The reviewer found the bar a duplicate of the words. Kept: in a long list the
   bar is what you spot while scrolling. On its second look the reviewer accepted the bar and
   suggested one refinement, not done: draw it on the outer edge of the block, so the text of
   marked and unmarked clients lines up (now a marked client's text is indented by the bar and a gap beside it).
2. *Its colour.* Both are in the app's own teal — the same colour as the selected menu entry —
   because the design has no warning colour yet. If you want marked clients in an orange or red,
   that is one new colour in the design tokens; say which.
3. *Two lines at the top.* First one line saying what the page is: every client with their team,
   and that only an active member of a client's team can open that client. Below it a count,
   "Cliënten zonder actief teamlid: 2", or "Elke cliënt heeft een actief teamlid." Neither was
   asked for by the plan; kept so the owner sees at once whether anything needs doing.
4. *Where messages appear:* "… is aan het team toegevoegd." / "… is uit het team gehaald." stand
   at the top of that client's own block, not at the top of the page.
5. *Removing a member here asks nothing,* also the last one (you can add someone again; the
   client is then marked).
6. *Order:* clients are listed by name, as the server gives them; marked clients are not moved to
   the top.

**To change it later.** The mark's look is a few lines in
`apps/web/src/screens/team-overview/team-overview-page.module.css`; a warning colour is one token
in `apps/web/src/styles/tokens.css` plus its line in the tokens test; the words are under
`teamOverview.*` in the translation files. Formal record: `decisions.md`, entry [2026-12-14][m].

### 12. The phase's close — how it reaches the integration branch, and two leftovers (2026-12-14)

**Where the workflow would have stopped.** At a phase's close the workflow asks the owner how the
phase branch is merged into `feature/foundation/integration`: one squashed commit, a fast-forward
of all its commits, or a merge commit.

**Chosen.**
1. *Squash* — one commit on the integration branch, as you chose for `skeleton` and for `sign-in`.
   The phase's single commits stay on the phase branch
   `feature/foundation/phase-people-and-teams`, which is kept. Nothing was pushed: the squash
   commit and the tag `feature-foundation-phase-people-and-teams-complete` exist locally only,
   and the three push commands are in the closing message of the session.
2. *The long open entry on what the earlier plans had not accounted for* (`open-questions.md`,
   "What the plans of `sign-in` and `people-and-teams` do not yet account for in the built
   skeleton") stays open, with a line added that this phase's part is read and done. It is not
   moved to the resolved file because one of its bullets still speaks to `hosting` (the README).
3. *The parked note on hardening the audit-log table* is cut down to what is left: a check on the
   `action` column belongs to the feature that adds a second kind of action, and a stricter
   reference for the client column is worth doing when a second piece of code writes to the
   table. The third idea, forbidding the app to set the time itself, is dropped: the column has
   no default, so every insert must give the time anyway. Nothing was built for any of the three.

**To change it later.** 1: before you push, the squash can be redone as another kind of merge — the
phase branch holds everything; after the push it is history. 2 and 3: wording in
`.ndf/active/foundation/open-questions.md` only. Formal record: `decisions.md`, entry [2026-12-14][n].

### Smaller choices in Tasks 13 and 15's plan (2026-12-14)

Written while those two tasks were still to be built; both are built now, as described here.

Two criteria were added to tasks not yet built, following from entries 2 and 4 above and the
reviewers' reading of them, not from a new decision: when a team change is answered "not found"
(someone else changed the team a moment earlier), the team panel (Task 13) and the owner's
overview (Task 15) reload what they show instead of displaying a general error.
