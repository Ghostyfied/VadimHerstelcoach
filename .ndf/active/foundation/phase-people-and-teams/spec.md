# Spec: foundation — phase people-and-teams

The third of the feature's four phases. The whole feature's requirements,
numbered 1 to 36, are in `cross-phase.md` (Spec); this phase's own requirements
are numbered T1 to T24 and each says which of those it serves. Where the two
differ, `cross-phase.md` governs. This phase builds on the `skeleton` phase
(`phase-skeleton/spec.md` and `design.md`) and the `sign-in` phase
(`phase-sign-in/spec.md` and `design.md`). Neither had been built when this plan
was written: the skeleton was being built and sign-in was planned.

## Problem

After sign-in, the owner can get in, but nobody else can: there is no way to
invite a colleague, create a client or put a client in a treatment team, and
every signed-in person lands on one plain page. The rule that a practitioner
reaches a client only through that client's treatment team — the rule every
later feature leans on — has nothing to stand on yet, because no team exists.
And if a practitioner leaves, nothing lets the owner hand their clients to
someone else. This phase builds the people, the teams and the owner's overview,
and with them the shared access check that every later route about a client
will call.

## Requirements (P1)

**Tables and isolation** — serves requirements 24, 28 and 30.

- **T1.** The tables `team_memberships` and `audit_log` exist as `cross-phase.md` (Design, Data model) defines them: each holds `organisation_id` with the isolation policy written with the skeleton's policy helper; every reference to an account is a composite foreign key that includes `organisation_id`, a membership's client reference includes the role `client` and its practitioner reference the role `practitioner`; one open membership per client and practitioner by a partial unique index. The application role's grants on them are exactly those of `cross-phase.md` (Design, Data model, Grants to the application role): on `team_memberships` select, insert, and update of `ended_at` and `ended_by` only; on `audit_log` select and insert only. The schema checks' expected description gains both tables and passes.
- **T2.** Every data-access module of this phase has a test with two organisations proving that the second organisation's rows can be neither read nor changed (Key rule 1).
- **T3.** The application role cannot change or remove an audit-log entry, and cannot remove a team membership (Key rule 3).

**The access check** — serves requirements 22, 27 and 29.

- **T4.** The shared access check of `cross-phase.md` (Design, `authorise`) is complete: `authorise.client`, `authorise.clientAsPractitioner`, `authorise.practitioner` and `authorise.ownerChange`, with the scopes they return, beside the `authorise.owner` the `sign-in` phase built. A scope can be made only inside the access module; a data function about one client takes its client from the scope, or from a value made from one (a locked client row, or a client just created), except the owner's team change from the overview, whose team read and lock take the owner's change scope with the client's id, and the exceptions the design names. Being the owner does not satisfy `authorise.client`.
- **T5.** "An active member of a client's team" means a practitioner whose membership of that team has no end date and whose account is `active`. That rule is written once, in the access module, and every check of team membership in this phase uses it. A deactivated practitioner has no session at all (their sessions end and none is accepted), so the account clause decides how they count for others — for "one active member remains" and for the team overview's mark — never what they themself can reach.
- **T6.** Every route about one client goes through the shared access check; every owner-only route goes through the shared owner check; each caller is answered as the access matrix in `.ndf/project/testing.md` says for the route's kind in `cross-phase.md` (Design, Routes and their access-matrix kind).

**Owner changes** — serves requirement 36.

- **T7.** Every owner-only route that changes something, except the re-confirmation route the `sign-in` phase built, is refused with `second_step_required` when an authenticator code was last accepted on the session more than 15 minutes ago, or never. Reading the practitioners page and the team overview is not refused.
- **T8.** When an owner change is refused with `second_step_required`, the web app asks the owner for an authenticator code, sends it to the re-confirmation route and, when it is accepted, repeats the change. A wrong code shows the `code_not_accepted` text; a session ended by the fifth wrong answer leads to the sign-in screen.

**Practitioners** — serves requirements 8, 10, 11, 14, 18, 19 and 20.

- **T9.** The owner sees every practitioner of the organisation — name, role label, email address, state, and the owner mark.
- **T10.** The owner invites a practitioner with a name, email address, role label (physio, strength trainer or technique analyst) and interface language. The account is created `invited` with its invitation, and the email is sent after the transaction has committed. An address that already has an account is refused as `email_unavailable`, the same whichever organisation holds it, with one exception: a `withdrawn` practitioner of the owner's own organisation is reopened — back to `invited`, with the name, role label and language of the new invitation, and a new link.
- **T11.** The owner resends an open practitioner invitation, and corrects its address, while the account is `invited`; either makes a new link and ends the earlier one, also after it expired. An address correction to an address that has an account is refused as `email_unavailable`.
- **T12.** The owner withdraws an open practitioner invitation: the account becomes `withdrawn`, its open links end, and it cannot sign in. Only an `invited` account can be withdrawn.
- **T13.** The owner deactivates an `active` practitioner — the account becomes `deactivated` and all its sessions end in the same transaction — and reactivates a `deactivated` one back to `active`. The owner cannot deactivate themself. Deactivation leaves the practitioner's team memberships open; while deactivated they do not count as an active member (T5).
- **T14.** The owner resets another practitioner's second step with the `sign-in` phase's service: the practitioner's sessions end and their next correct password sends them a setup link. The owner cannot reset their own second step from the app; that is the owner-recovery command's (requirement 6).
- **T15.** Each response to an invitation — inviting, resending, correcting an address — says whether the email was sent (`emailSent`). When it was not, the invitation stays and the screen offers to send it again.

**Clients and treatment teams** — serves requirements 8, 10, 21, 22, 23 and 24.

- **T16.** A practitioner creates a client with a name, email address and interface language. The client account is created `invited` with its invitation, and the practitioner becomes the first member of the client's team, in one transaction; the email is sent afterwards and the response says whether it was. An address that already has an account is refused as `email_unavailable`, the same whichever organisation holds it.
- **T17.** A practitioner's client list holds the clients whose team they are an active member of, and only those — name and state. It has no filters. The owner's list follows the same rule.
- **T18.** A client summary — the client's name and state, and the members of the team with their names and role labels — answers the client's team members and the client themself, and nobody else. A member who is not active is shown as such.
- **T19.** A list of the organisation's active practitioners — id, name and role label only — answers any practitioner, for choosing whom to add to a team.
- **T20.** An active member of a client's team adds any active practitioner of the organisation to that team, and removes any member, themself included, as long as one active member remains. A removal sets the membership's end date and who ended it; nothing is deleted. Adding a practitioner who is already a member is refused as `conflict`, and so is a removal that would leave no active member. When two members try to remove each other at the same moment, exactly one removal happens and one active member remains: the member whose request comes second has by then been removed, and is answered `not_found`, as anyone who is not on the team is (`decisions.md`, entry [2026-12-14][f]).
- **T21.** An active member of a client's team resends the client's open invitation, and corrects its address, while the client is `invited`, with the same rules as T11; the response says whether the email was sent, as T15 sets out.

**The owner's team overview** — serves requirements 25, 26, 27 and 30.

- **T22.** The owner's team overview lists every client of the organisation with their name and the members of their team (name, role label, whether active), and nothing else about the client; a client whose team has no active member is marked. From it the owner adds any active practitioner, themself included, to any client's team, and removes any member, the last one included. Each change and its audit-log entry — who made it, the client, who was added or removed, when — are written in one transaction: both happen or neither. Only these two changes write to the audit log. The owner reaches a client's summary, and the client is in the owner's own client list, only while the owner is an active member of that client's team.

**Screens** — serves requirements 31, 32 and 33.

- **T23.** The web app gains, in both languages: a practitioner's client list with "create a client", which is where a practitioner lands after sign-in; a client summary with the team, adding and removing members, and resending or correcting an open invitation; for the owner, a practitioners page with every action of T9 to T15 and the team overview with its changes; and a client home screen, where a client lands, that greets the client by name, shows their team, and leads to settings (language and password) and sign-out. Practitioner screens have the top bar and a navigation rail, with two more entries for the owner. These replace the `sign-in` phase's single signed-in page. A page a role may not use is refused by the server, whatever the web app shows. Every form keeps what was typed when saving fails.
- **T24.** The practitioner screens and the client home screen follow `Herstelcoach-concept-v0.2.html` on the elements `cross-phase.md` (Design, Verification ground truth) marks as binding: text, brand colour, buttons, panel and page heading on every screen, and the top bar and the navigation rail on the practitioner screens.

## Requirements (P2 — nice-to-have)

None beyond the feature's own P2 list in `cross-phase.md`.

## Out of scope

- Deactivating or archiving a client, and withdrawing a client's invitation (`cross-phase.md`, P2): no requirement of the feature asks for either.
- A screen for the audit log, and any entry in it other than the owner's two team changes (`reports-and-record`).
- Filters, signals, "handled" and trajectories on the client list; training on the client home screen (later features).
- Transferring the owner mark, changing one's own name, and changing one's email address after the invitation is accepted (`cross-phase.md`, P2).
- The containers, the local mail viewer and the container check (`hosting`).

## Success criteria

- **T1–T3.** The schema checks pass with the extended description. For each data-access module of this phase, a test with two organisations shows the second organisation's rows neither read nor changed. A test as the application role shows that updating or deleting an audit-log entry and deleting a team membership are refused.
- **T4–T6.** For every route of this phase, tests call it with each caller the access matrix lists for its kind and assert the answer and, on a refusal, that nothing changed: kind A for the client summary; kind B for changing a team as a member and resending or correcting a client's invitation; kind C for the client list, creating a client and the list of active practitioners; kind D for every practitioners-page route and the team overview with its changes. Every route that is not public refuses a second-step and a setup session. A test over the source fails on a scope made outside the access module or obtained by a type cast. A practitioner whose membership has ended is answered "not found" on the client summary; a deactivated practitioner's request is answered "not signed in", and while deactivated they are not counted as an active member: a member's removal of themself while the team's only other member is deactivated is refused as `conflict`, and a client left with no active member is marked in the team overview.
- **T7, T8.** Each owner-only route that changes something, called with a session whose last code is older than 15 minutes or was never entered, answers `second_step_required` and changes nothing, and goes through after a re-confirmation; the two reading routes answer with a stale session. A browser test: the owner with a stale code deactivates a practitioner, is asked for a code, gives one generated from their known secret, and the deactivation is made.
- **T9–T15.** Tests show each practitioner action for the owner: invite; an address with an account refused the same way for an account in the owner's organisation and in another, with nothing in the response telling which; a withdrawn practitioner reopened by a new invitation with the new name, role label and language; resend and correction ending the earlier link, also after expiry, and refused once the account is not `invited`; withdrawal stopping sign-in; deactivation ending every session at once and stopping sign-in, reactivation restoring it, and the owner unable to deactivate themself; a reset second step leaving the practitioner with no session and their next correct password sending a setup link; the owner's own reset refused; `emailSent: false` when the email fake fails, with the invitation still stored.
- **T16–T21.** Tests show: a created client invited, with the creator as the only member, and `email_unavailable` for an address with an account in either organisation; the client list holding exactly the clients on whose team the practitioner is an active member; the summary's response holding only the listed fields, for a member and for the client; adding an active practitioner and refusing an inactive one and an existing member; a removal kept as a row with its end date and who ended it, after which the removed practitioner is answered "not found" on that client; the last active member's removal refused, also when the two members of a team each remove themself at the same moment; and when two members remove each other at the same moment, one removal happening, one active member remaining and the second request answered `not_found`; a client's invitation resent and corrected by a member and by nobody else, and `emailSent: false` when the email fake fails on creating a client or resending its invitation.
- **T22.** Tests show: the overview's response holding only client names, team members and the mark, and the mark set exactly for clients with no active member; each owner change writing exactly one audit-log entry with the actor, the client, the subject and the time; a change that fails writing no entry, and an entry that cannot be written undoing the change; the owner answered "not found" on the summary of a client whose team they are not on, and, after adding themself, the summary answering and the client in their list; no other route of this phase writing to the audit log.
- **T23, T24.** Browser tests at phone and desktop width: a practitioner lands on their client list, creates a client, adds a colleague to the team and removes them; the client accepts the invitation from the email fake and lands on the client home screen showing their team; the owner lands on the client list, opens the practitioners page and invites a practitioner, and opens the team overview and adds themself to a client's team; the owner's two pages are refused by the server for another practitioner; each screen in both languages with no text equal to a translation key; every form, given a failing save, keeping what was typed. The rendered-output check compares the client list and the client home screen with the concept on the binding elements of T24.

**Verification:** none — every criterion above is covered by the suite or the browser tests, which run the real server, database and browser; the look is checked by the per-task rendered-output check on the task that builds the practitioner layout, as in the `sign-in` phase; the containers are checked in the `hosting` phase's container check (`cross-phase.md`, Spec, Verification).

## Open questions (linked from open-questions.md)

None of this phase's own.

## Assumptions (M+ only)

Load-bearing for this phase.

- **The skeleton and sign-in ship as planned** — `inOrganisation`, the route helper with its session kinds and the `deps` object, the error set with its thirteen codes, the source rules, the test support with `signInAs` and `testClock`, `authorise.owner` and the `Actor`, the invitation, session and second-step services, the re-confirmation route, and the web shell with its session provider and guards. This plan is written against their plans; before the task list is finished it is checked against what has been built (the pre-Tasks checkpoint).
- **Lists stay small** — at most 3 practitioners and about 10 clients, so no list needs paging or search (`cross-phase.md`, Assumptions).
- **Locking the client's account row serialises every change to that client's team**, so the "one active member remains" check cannot be passed by two requests at once.

Decisions from Clarify, all the planner's, put to the owner before the run and standing without objection:

- Deactivation leaves memberships open; a deactivated practitioner stops counting as an active member, and reactivation restores them (T5, T13).
- Reopening a withdrawn practitioner takes the name, role label and language of the new invitation (T10).
- The owner cannot deactivate themself or reset their own second step in the app (T13, T14).
- This phase does not deactivate or archive clients (Out of scope).

## Research findings (when Research ran)

Taken on 2026-12-08 with PostgreSQL 16.15, Node.js 22.23.5 running drizzle-kit,
drizzle-orm 0.45.4, drizzle-kit 0.31.11 and pg 8.23.1, in throwaway databases
and a scratch directory outside the repository, dropped and removed afterwards.
The roles were stand-ins without superuser rights; the application role had the
isolation policy, select and insert on every table, update on two account
columns and on `ended_at` and `ended_by` of the memberships, and nothing else.
The feature's findings in `cross-phase.md` (Spec, Research findings) on
isolation and on drizzle-kit hold here; nothing below corrects them.

**Tying a membership to the two roles.**
- A membership row that names a practitioner as its client was refused by the composite foreign key on (`organisation_id`, `client_account_id`, `client_role`) referencing `accounts` (`organisation_id`, `id`, `role`). The constant column was `client_role text not null default 'client'` with a check that it equals `'client'`; a row that set it to `'practitioner'` was refused by that check. A generated column (`generated always as ('practitioner') stored`) in the same place also worked as a referencing column. (Probe.)
- drizzle-kit 0.31.11 `generate`, from a Drizzle schema with `foreignKey({ columns, foreignColumns })` over three columns, `check(…)`, `uniqueIndex(…).on(…).where(sql\`… is null\`)` and `pgPolicy`, emitted both composite foreign keys, both checks, the partial unique index and the policy. (Probe.)
- Its default names for those two foreign keys are 99 and 113 characters; PostgreSQL cut each to 63 characters with a notice when the migration ran, leaving `team_memberships_organisation_id_client_account_id_client_role_` and `team_memberships_organisation_id_practitioner_account_id_practi`. (Probe.)

**Two members removing each other at once.** Two sessions of the application role, each removing the other's membership of one client with one conditional update — the membership ends only when, apart from the one being removed, at least one open membership with an `active` practitioner remains — the second starting 0.3 seconds after the first, each holding its transaction open for a further second (read committed, the default level):
- With `select … for update` on the client's account row first in each transaction, the first removal went through; the second waited for the lock and then removed nothing, leaving one open membership. (The probe had no acting member, so it saw the rule itself refuse; as built, the second request is refused earlier, as `not_found`: `decisions.md`, entry [2026-12-14][f].)
- Without that lock, both removals went through and no open membership remained. (Probe.)
- `select … for update` on `accounts` worked for the application role, which held update rights on two of its columns only. (Probe.)

**What the application role cannot do.** With the grants above, updating an audit-log row, deleting one, and deleting a membership were each refused with "permission denied". (Probe.)

**Not verified.** The web app's repeat of an owner change after re-confirmation: nothing in it depends on a library behaviour that reading cannot settle.

## Impact analysis (brownfield only)

No application code existed on this branch when this plan was written: the skeleton was being built and sign-in was planned, so the files below were those their plans create. Both phases have shipped since, and the plan was read against their code before this phase's first task (`tasks.md`, the note above its tables).

This phase changes these files of the two plans:
- `apps/api/src/db/schema.ts` and `apps/api/src/db/migrations/` — the two tables, their policies and grants.
- `apps/api/src/db/schema-checks.expected.ts` — the extended expected description.
- `apps/api/src/access/authorise.ts` — the four further checks and their scopes; `apps/api/src/access/membership.data.ts` (new).
- `apps/api/src/accounts/invitations.service.ts` — a new `inviteAccount`, used for both roles, adds reopening a withdrawn practitioner (the `sign-in` design leaves this to this phase) and otherwise makes the account through the insert `createInvitedAccount` also uses; `issueNewInvitation` returns the recipient beside the token — its refusal of an account that is not `invited` as `conflict` is built already; `apps/api/src/accounts/host.service.ts` reads the new return.
- `apps/api/src/accounts/sessions.service.ts` (`deactivateAccount`, which the `sign-in` phase built to refuse every state but `active`, and the owner) and `apps/api/src/accounts/second-step.service.ts` (`resetSecondStep`) — not changed; the new routes reach `deactivateAccount` directly and `resetSecondStep` only through `resetActiveSecondStep`, which checks under the account's row lock that the account is active. That function, the reactivation and withdrawal services, the check that an id is a practitioner of the organisation, and the one sender of the invitation email (`invitation-email.ts`) join the accounts module.
- `apps/api/src/accounts/accounts.data.ts` — the practitioner list, state changes, the client account lock.
- `apps/api/src/app.ts` — the new routes mounted; `apps/api/src/app.int.test.ts` lists every registered route and changes with each mount.
- `apps/api/src/http/routes.ts` — `defineRoutes` gains `ownerRead` and `ownerChange`; `apps/api/src/http/create-app.ts`, which makes the list of registered routes, records the owner mark.
- `apps/api/src/accounts/account.routes.ts`, `account.service.ts` and `packages/shared/src/account.ts` — the `GET /me` answer gains the account's `id`.
- `apps/web/src/api/api-client.ts` — used as it is; the owner-change step and the screens call it.
- `apps/api/test-support/factories.ts`, `source-rules.ts`, the sign-in helpers and `route-tests.ts` (new) — factories for memberships and audit entries; the scope rules; helpers for each caller of kinds A to D; the set-up the route tests of `people` share.
- `packages/shared/src/` — the people and team schemas, and the translation files `nl.json` and `en.json`.
- `apps/web/src/router.tsx`, `session/guards.tsx`, `layouts/signed-in-layout.tsx`, `screens/home/`, `styles/tokens.css` — the signed-in page is replaced by each role's start page; the layout gains the navigation rail, whose width is a token, as a form's width is; `screens/settings/` takes the forms' shared classes; `e2e/fixtures.ts` gains the people of one practice and "create a client".
- `e2e/` — the `sign-in` phase's browser tests that end on the signed-in page end on the role's start page; `look.spec.ts` gains the practitioner screens and the client home screen.

New modules: `apps/api/src/people/` and `apps/api/src/audit/`. No existing test covers any of it.

`Names searched:` `schema.ts`, `schema-checks.expected.ts`, `authorise.ts`, `authorise`, `Actor`, `OwnerScope`, `membership.data.ts`, `invitations.service.ts`, `issueNewInvitation`, `createInvitedAccount`, `sessions.service.ts`, `deactivateAccount`, `endAllSessions`, `second-step.service.ts`, `resetSecondStep`, `reconfirm`, `accounts.data.ts`, `app.ts`, `routes.ts`, `defineRoutes`, `factories.ts`, `source-rules.ts`, `signInAs`, `fixtures.ts`, `nl.json`, `en.json`, `api-client.ts`, `session-provider.tsx`, `router.tsx`, `guards.tsx`, `signed-in-layout.tsx`, `look.spec.ts`, `team_memberships`, `audit_log`, `appendAuditEntry`, `emailSent`.
- `decisions.md`, "[2026-12-07] — Sign-in phase: what acts on someone else's account waits for people and teams" — names `authorise.ownerChange` and the routes and screens moved here. Keeps to it: T7 and T9 to T16 are those routes and screens, built on the services that phase built.

Entries tagged for this phase that name none of these: "[2026-12-07][a]" — the re-confirmation screen shows `code_not_accepted` (T8 keeps to it); "[2026-12-07][b]" — a reset second step is set up again through an emailed link (T14 keeps to it); "[2026-12-07][c]" — nothing this phase changes.

Not about this code: none.
