# Tasks: foundation — phase people-and-teams

Fifteen tasks, in the order they are built. Requirements T1 to T24 are in this
folder's `spec.md`; contracts are in `design.md` and are not restated here beyond
what a criterion needs. This phase starts when the `skeleton` and `sign-in`
phases have shipped (`design.md`, **Depends on:**); every task assumes their
commands, test databases, sign-in helpers and browser tests work as their plans
say.

Pre-Tasks checkpoint, 2026-12-08: the skeleton's branch held only its
phase-start commit and the `sign-in` phase had no branch, so there was no built
code to check this list against. The first task opens with the pre-dispatch
checks of `/implement`, which read both phases as they shipped.

## Backward-traceability tables (M+ only)

**Coverage map: spec P1 requirements → tasks**

| Requirement | Task(s) |
|---|---|
| T1 tables and grants | 2 |
| T2 two-organisation tests per data module | 2, 3, 5, 6, 8, 10 |
| T3 audit entries and memberships kept | 2 |
| T4 the access check complete | 3 |
| T5 active member | 3, 9 |
| T6 routes through the shared checks, per the matrix | 4, 7, 8, 9, 10 |
| T7 fresh code for owner changes | 4, 7, 10 |
| T8 re-confirmation in the web app | 14 |
| T9 practitioners list | 7, 14 |
| T10 invite, reopen a withdrawn practitioner | 6, 7, 14 |
| T11 resend and correct a practitioner's invitation | 6, 7, 14 |
| T12 withdraw | 5, 7, 14 |
| T13 deactivate and reactivate | 5, 7, 14 |
| T14 reset another practitioner's second step | 7, 14 |
| T15 `emailSent` | 7, 8, 13, 14 |
| T16 create a client | 6, 8, 13 |
| T17 client list | 8, 11 |
| T18 client summary | 8, 12, 13 |
| T19 active practitioners | 8, 13 |
| T20 add and remove team members | 9, 13 |
| T21 a client's invitation by a member | 8, 13 |
| T22 team overview and the audit log | 10, 15 |
| T23 screens | 11, 12, 13, 14, 15 |
| T24 the look | 11, 12 |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The look of the practitioner screens (rendered-output check) | 11 |
| The look of the client home screen (rendered-output check, token elements) | 12 |

---

## Task 1: Shared schemas and the account id in `GET /me`

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `packages/shared/src/people.ts` and its test (new); `packages/shared/src/index.ts` (modified)
- `packages/shared/src/account.ts` and its test (modified: `id` in `meResponseSchema`)
- `apps/api/src/accounts/account.service.ts`, `account.routes.ts` and their tests (modified)
- `apps/web/src/session/` tests and fixtures that build a `/me` answer (modified)

**Acceptance criteria:**
- `people.ts` holds the request and answer schemas of every route in `design.md` (Routes), each an allow-list: a request schema rejects a body with an extra field or a wrong type, and the server builds each answer from the listed fields only.
- `GET /me` answers the account's `id` beside name, role, owner mark and language; the shared schema requires it, and every web test that fakes a `/me` answer carries it.

**Test plan:**
- Unit: each schema accepts its documented shape and rejects an extra field and a wrong type; `role_label` only `physio`, `strength_trainer`, `technique_analyst`.
- Integration: `GET /me` for a client and a practitioner answers exactly the five fields.

---

## Task 2: The two tables, their grants and the trigger

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/schema.ts` (modified); `apps/api/src/db/migrations/` (new: the generated migration and a hand-written one for grants and the trigger)
- `apps/api/src/db/schema-checks.expected.ts` and the schema-checks test (modified)
- `apps/api/src/db/team-tables.test.ts` (new)
- `apps/api/test-support/factories.ts` (modified: `makeMembership`, `makeAuditEntry`)

**Acceptance criteria:**
- `team_memberships` and `audit_log` match `design.md` (Data model): columns, the two constant role columns with default and check, the two end-date checks, the four named foreign keys of `team_memberships` and those of `audit_log`, the partial unique index `team_memberships_one_open`, and `isolationPolicy` on both.
- The application role has on `team_memberships` select, insert, and update of `ended_at` and `ended_by`; on `audit_log` select and insert; nothing else. The schema checks' expected description lists both tables, the grants and the trigger, and passes.
- As the application role: updating or deleting an audit-log entry is refused; deleting a membership is refused; updating a membership that has ended is refused by the trigger; a membership naming a practitioner as its client, or a client as its practitioner, is refused by the foreign keys; a second open membership for the same pair is refused by the index.
- With two organisations, the application role bound to the first reads and changes no row of the second in either table.
- `drizzle-kit generate` after this task produces no new migration.

**Test plan:**
- Integration, against the worker database: one case per refusal above; the two-organisation cases; the no-new-migration check, as the `sign-in` phase's test does it.

---

## Task 3: The access check — scopes, active members, team reads

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/access/authorise.ts` and its test (modified: the five scope classes, the four new functions, the owner's team target type)
- `apps/api/src/access/access.rules.ts`, `membership.data.ts` and their tests (new)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/test-support/sign-in.ts` (modified: `signInAs` builds a practitioner on a given client's team and one not on it)

**Acceptance criteria:**
- `authorise.client`, `authorise.clientAsPractitioner`, `authorise.practitioner` and `authorise.ownerChange` answer as `design.md` (Access) says, for: the client themself, an active member, a practitioner whose membership has ended, a practitioner never on the team, a member whose account is `deactivated` (counted as not active), the owner not on the team, the owner on the team, and a client of another organisation. Being the owner satisfies no client check.
- `isFresh` is true at exactly 15 minutes after `secondStepAt` and false one millisecond later, and false when `secondStepAt` is null.
- `membership.data.ts` is the only file that writes the conditions "open membership" and "active member"; `clientsOf`, `teamOf` and `allTeams` answer as the design says, with each member's active flag; with two organisations none reads the second organisation's rows.
- Every scope class requires a value `authorise.ts` keeps to itself. The source rules fail on a scope made outside `access`, on a cast to a scope class, and on `isActiveMember` imported anywhere but `access/authorise.ts`.

**Test plan:**
- Unit: `isFresh` at the boundary; the scope-construction and cast rules against fixture files that break them.
- Integration: the callers above against each `authorise` function; the three reads, with ended and deactivated members, and with two organisations.

---

## Task 4: The owner route methods

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/http/routes.ts` and its test (modified: `ownerRead`, `ownerChange`, the registry's `owner` mark)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/src/http/owner-routes.test.ts` (new: the stale-code test over the registry)

**Acceptance criteria:**
- `ownerRead` registers a GET for a full session, calls `authorise.owner` before the handler and passes it the actor and the `OwnerScope`; registering it for another method throws. `ownerChange` refuses GET at registration, calls `authorise.ownerChange(actor, deps.clock)` before the handler and passes it the actor and the `OwnerChangeScope`. Both mark the route in the registry.
- A second-step session, a setup session, no session, a client and a practitioner who is not the owner are answered as the access matrix's kind D says, before the handler runs.
- The stale-code test reads every `ownerChange` route from the app's registry and calls each with an owner session whose last code is 15 minutes and one millisecond old, and with one that never entered a code: each answers `second_step_required` and its handler did not run. It fails when the registry holds no `ownerChange` route outside this test's fixture, so it cannot pass empty once routes exist.
- The source rules fail on `authorise.owner` or `authorise.ownerChange` named outside `access/`, `http/routes.ts` and `accounts/account.routes.ts`.

**Test plan:**
- Unit and integration: a fixture app with one route of each method, called by each caller; the registration refusals; the source-rule fixtures. Until task 7 mounts real owner routes, the stale-code test runs on the fixture app and its "no routes" guard is off; task 7 turns it on (recorded there).

---

## Task 5: Account states — the practitioner check, withdrawal, deactivation, reactivation

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/account-states.service.ts` and its test (new)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `practitionerById`, `listPractitioners`, `listActivePractitioners`, `changeState`, `lockClient` with `LockedClient`)
- `apps/api/src/accounts/sessions.service.ts` and its test (modified: `deactivateAccount` conditional on `active`)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- `requirePractitioner` gives the practitioner's fields for a practitioner of the organisation, and `NotFoundError` for a client's id, an unknown id and an id of another organisation.
- `withdraw` moves `invited` to `withdrawn` and ends the open invitation links; `reactivate` moves `deactivated` to `active`; `deactivateAccount` moves `active` to `deactivated` and ends every session in the same transaction. Each refuses any other starting state with `ConflictError` and changes nothing; a withdrawn account cannot sign in.
- `lockClient` takes a `ClientTeamScope` or the owner's team target, locks the client's row (`select … for update`) and returns a `LockedClient` holding the client's id and the acting account's id; it throws `NotFoundError` for an id that is not a client of the organisation. `LockedClient` is made only in `accounts.data.ts`, and the source rules fail on a cast to it, on making it elsewhere, and on `lockClient` imported anywhere but `people/teams.service.ts` and the tests.
- `listPractitioners` takes an `OwnerScope`, `listActivePractitioners` a `PractitionerScope`; each answers only its listed fields. With two organisations no function here reads or changes the second organisation's rows.

**Test plan:**
- Integration: each function with each starting state; the three not-found ids; the lock held by one transaction making a second wait (shown with two connections); the two-organisation cases; the source-rule fixtures.

---

## Task 6: Invitations — inviting, reopening, resending

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/accounts/invitations.service.ts` and its test (modified: `inviteAccount`, `NewClient`; `issueNewInvitation` returns `{ token, recipient }` and throws `ConflictError`)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `accountByEmail`, `reopenPractitioner`)
- `apps/api/src/accounts/host.service.ts` and its test (modified: reads the new return of `issueNewInvitation`)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- `inviteAccount` creates an `invited` account with its first link for a new address, and returns the account id, the token and the recipient; for a client it also returns a `NewClient` holding the new client's id, made only in `invitations.service.ts` (the source rules fail on a cast to it or on making it elsewhere).
- Inviting the address of a `withdrawn` practitioner of the caller's organisation, as a practitioner, reopens it: `invited`, with the new name, role label and language, a new link, the earlier links ended. Any other existing address — in the caller's organisation or another, a client's or an active practitioner's — throws `EmailUnavailableError`, and the two cases' answers cannot be told apart. A client is never reopened.
- `issueNewInvitation` returns the new token and the recipient (after any correction), and on an account that is not `invited` throws `ConflictError` and changes nothing; a corrected address that has an account, in the caller's organisation or another, throws `EmailUnavailableError` and changes nothing, the two cases alike. The owner-recovery command still works as the `sign-in` phase's tests say.

**Test plan:**
- Integration: a new practitioner and a new client; a withdrawn practitioner reopened, with the earlier link no longer accepted; each refused address, with the same error in both organisations; `issueNewInvitation` on `invited`, `active` and `withdrawn`, and with a corrected address held in each organisation; the host command's tests run unchanged apart from the return shape.

---

## Task 7: The practitioners routes

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/people/practitioners.service.ts`, `practitioners.routes.ts` and their tests (new)
- `apps/api/src/app.ts` (modified: the route set mounted)
- `apps/api/src/http/owner-routes.test.ts` (modified: the "no routes" guard turned on)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- The seven routes of `design.md` (Routes) under `/practitioners` answer as that table says, registered with `ownerRead` or `ownerChange`; the source rules fail on any other registration in `practitioners.routes.ts`.
- Each route is called by every caller of the access matrix's kind D and answers as the matrix says, with nothing changed on a refusal; each `ownerChange` route answers `second_step_required` with a stale code (the registry test), and `GET /practitioners` answers with a stale code.
- Each `/practitioners/:id/…` route answers `not_found`, with nothing changed, for a client's id, an unknown id and an id of another organisation; and `conflict` for the owner's own id and for a target in a state the action does not allow (`design.md`, Answers for refused actions).
- Correcting an address to one that has an account, in the owner's organisation or another, is `email_unavailable` with nothing changed, the two answers alike.
- Inviting, resending and correcting send the email after the transaction has committed and answer `emailSent`; with the email fake failing they answer `emailSent: false` and the invitation is stored. Deactivation ends every session of the practitioner at once; a reset second step leaves them with no session, and their next correct password sends a setup link.

**Test plan:**
- Integration through `createApp`: the kind-D callers for each route; the not-found ids; each conflict case; the email fake succeeding and failing; deactivation followed by the practitioner's next request answered `not_signed_in`; reset followed by sign-in reaching the setup-link answer.

---

## Task 8: Clients — the list, creation, the summary, the client's invitation

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/people/clients.service.ts`, `clients.routes.ts` and their tests (new)
- `apps/api/src/people/team-members.data.ts` and its test (new: `addFirstMember`)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `clientSummaryFields`)
- `apps/api/src/app.ts` (modified)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `team-members.data` imported only by the two `people` services)

**Acceptance criteria:**
- `GET /clients`, `POST /clients`, `GET /clients/:clientId`, `POST /clients/:clientId/invitation` and `GET /active-practitioners` answer as `design.md` (Routes) says, each called by every caller of its kind in the access matrix (C, C, A, B, C), with nothing changed on a refusal.
- Creating a client makes an `invited` client with its invitation and the creator as the only member in one transaction; an address with an account in either organisation is `email_unavailable`, the two cases alike; the email is sent afterwards and the answer says `emailSent`, `false` with the fake failing and the client still stored.
- The client list holds exactly the clients on whose team the caller is an active member — for a practitioner and for the owner — each with only `id`, `name` and `state`. The summary holds only `name`, `state` and `team`, each team entry only `id` (the practitioner's account id), `name`, `roleLabel` and `active`, the same for a member and for the client; a practitioner whose membership has ended, the owner not on the team and a practitioner of another organisation are answered `not_found`.
- A member resends and corrects an `invited` client's invitation, the earlier link ended, `emailSent` in the answer; on a client who is not `invited` it is `conflict`; a corrected address that has an account, in either organisation, is `email_unavailable` with nothing changed, the two answers alike; nobody else may.
- `GET /active-practitioners` holds id, name and role label of the organisation's `active` practitioners only.
- With two organisations, `team-members.data` and the reads used here neither read nor change the second organisation's rows.

**Test plan:**
- Integration through `createApp`: the matrix callers for each route; the created client's row, link and membership in one transaction (a failure after the account insert leaves none); the two address refusals; the email fake failing; ended and deactivated members; the two-organisation cases.

---

## Task 9: A member's team changes

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/people/teams.rules.ts`, `teams.service.ts` and their tests (new)
- `apps/api/src/people/team-members.data.ts` and its test (modified: `addMember`, `endMember`)
- `apps/api/src/people/clients.routes.ts` and its test (modified: the two team-member routes)

**Acceptance criteria:**
- `canRemove` answers `ok`, `not_member` and `last_active` for: removing one of two active members, removing a non-member, removing the only active member, and removing the active member when the other member is deactivated.
- `POST /clients/:clientId/team-members` and `DELETE /clients/:clientId/team-members/:practitionerId` answer as `design.md` says, each called by every caller of the access matrix's kind B, with nothing changed on a refusal.
- Adding: an active practitioner of the organisation is added; a client's id, an unknown id or one of another organisation is `not_found`; an account that is not `active`, or one already a member, is `conflict`. Removing: the membership keeps its row with `ended_at` and `ended_by` set; a non-member is `not_found`; the removal that would leave no active member is `conflict`; after removal the practitioner is answered `not_found` on that client.
- Two members removing each other at the same moment: exactly one removal happens, the other is `conflict`. Two requests adding the same practitioner at once: one adds, the other is `conflict`.

**Test plan:**
- Unit: `canRemove`'s cases.
- Integration through `createApp`: the matrix callers; each refusal; the two races run on two connections at once, as the research probe did.

---

## Task 10: The team overview and the audit log

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/audit/audit.data.ts` and its test (new)
- `apps/api/src/people/teams.service.ts` and its test (modified: `ownerAddMember`, `ownerRemoveMember`, `overview`)
- `apps/api/src/people/team-overview.routes.ts` and its test (new); `apps/api/src/app.ts` (modified)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `appendAuditEntry` imported only by `teams.service.ts`; `team-overview.routes.ts` registers only with the owner methods)

**Acceptance criteria:**
- `GET /team-overview` holds, for every client of the organisation, only `id` (the client's account id), `name`, `team` — each entry only `id` (the practitioner's account id), `name`, `roleLabel` and `active` — and `noActiveMember`, which is set exactly for clients with no active member — also when every member is deactivated.
- The owner adds any active practitioner, themself included, to any client's team, and removes any member, the last included. Each change writes exactly one audit-log entry with the owner as actor, the client, the subject and a time from the database, in the same transaction; a refused change writes none. With the application role's insert on `audit_log` taken away for one test, the change is undone too; the right is given back in a `finally`.
- The owner routes answer as the access matrix's kind D says, with nothing changed on a refusal, and the two changes answer `second_step_required` with a stale code; a client's id that is unknown, of another organisation, or a practitioner's id is `not_found`.
- After adding themself, the owner reaches the client's summary and sees the client in their own list; before, both answer `not_found` and the client is absent.
- No other route of this phase writes to the audit log (the source rule, and the entry count after a run of every other route's test).
- With two organisations, `audit.data.ts` neither reads nor changes the second organisation's rows.

**Test plan:**
- Integration through `createApp`: the overview's fields and mark; each change and its entry; a refused change with no entry; the revoked-grant case on a connection already open; the matrix callers; the summary before and after the owner adds themself.

---

## Task 11: The practitioner layout, the rail, and the client list

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/layouts/signed-in-layout.tsx`, `session/guards.tsx`, `router.tsx` and their tests (modified)
- `apps/web/src/ui/navigation-rail.tsx` and its test (new)
- `apps/web/src/screens/clients/client-list-page.tsx` and its test (new)
- `apps/web/src/screens/home/` tests (modified: a practitioner no longer lands there)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/sign-in.spec.ts`, `e2e/invitation.spec.ts`, `e2e/setup-link.spec.ts`, `e2e/language.spec.ts` (modified: a practitioner ends on the client list), `e2e/look.spec.ts` (modified)

**Acceptance criteria:**
- `/` sends a practitioner to `/clients`; a guard shows `/clients` and `/clients/:clientId` only to practitioners, and `/practitioners` and `/team-overview` only to the owner. A client still sees the `sign-in` phase's page until task 12.
- `SignedInLayout` shows the top bar with name, settings and sign-out for everyone, and for a practitioner the rail with "clients", and for the owner also "practitioners" and "team overview"; at 390 pixels wide the rail is a bar across the top of the content.
- The client list shows each client's name and state from `GET /clients`, links each to its summary, and shows an empty state; every text comes from the translation files in both languages.
- The client list and the layout follow the concept on the binding elements of `cross-phase.md` (Design, Verification ground truth): text, brand colour on the primary button, the secondary button, the panel, the page heading, the top bar and the rail.
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 and 390 pixels wide; incidental: the rail's entries, icons and order.

**Test plan:**
- Component: the guard's choices per role; the rail's entries per role; the list's rows and empty state, with `apiRequest` faked from the shared schema.
- Browser: the `sign-in` phase's specs that ended on the signed-in page end on the client list for a practitioner; `look.spec.ts` reads the binding elements at both widths. The compatibility step — clients keeping the old page — is removed by task 12.

---

## Task 12: The client home screen

**Status:** NOT STARTED
**Class:** C2
**Reviewers (declared):** tqg, pg
**Files affected:**
- `apps/web/src/screens/client-home/client-home-page.tsx` and its test (new)
- `apps/web/src/screens/home/` (deleted); `apps/web/src/router.tsx`, `session/guards.tsx` (modified)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/client-home.spec.ts` (new); `e2e/sign-in.spec.ts`, `e2e/invitation.spec.ts` (modified: a client ends on the client home screen); `e2e/look.spec.ts` (modified)

**Acceptance criteria:**
- `/` shows a client the client home screen: a greeting with their name, their team (name and role label, an inactive member shown as such) from `GET /clients/:id` with the id from `/me`, and links to settings and sign-out. `screens/home/` no longer exists and nothing imports it.
- A client accepts an invitation from the email fake and lands on the client home screen, at phone and desktop width, in both languages, with no text equal to a translation key.
- The client home screen follows the concept on the token elements: text, brand colour on the primary button, the secondary button, the panel and the page heading.
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 and 390 pixels wide; incidental: the layout.

**Test plan:**
- Component: the greeting, the team list with an inactive member, the error notice when the summary fails.
- Browser: `client-home.spec.ts` (invitation, landing, sign-out); the `sign-in` phase's client paths; `look.spec.ts` on the token elements.

---

## Task 13: The client summary, creating a client, the team panel

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/clients/client-summary-page.tsx`, `create-client-form.tsx`, `team-panel.tsx` and their tests (new)
- `apps/web/src/ui/email-not-sent.tsx` and its test (new)
- `apps/web/src/screens/clients/client-list-page.tsx` (modified: "create a client")
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/clients.spec.ts` (new)

**Acceptance criteria:**
- From the client list a practitioner creates a client (name, email address, language); on success they see the new client's summary; `email_unavailable` shows its text and keeps what was typed, also when correcting an invitation's address.
- The summary shows the client's name and state and the team; the team panel adds an active practitioner chosen from `GET /active-practitioners` that is not already a member, and removes a member; removing the last active member is not offered.
- For an `invited` client the summary offers "send the invitation again" and "correct the address"; an answer with `emailSent: false` shows `EmailNotSent`, which sends it again.
- A `conflict` answer shows the sending action's own text and reloads the summary; every other error shows `ErrorNotice`. Every form keeps what was typed when saving fails; every text comes from the translation files in both languages.

**Test plan:**
- Component: each form's success and failure paths, with `apiRequest` faked from the shared schemas; `EmailNotSent`'s resend; the panel's choices.
- Browser (`clients.spec.ts`, phone and desktop width): a practitioner creates a client, adds a colleague to the team and removes them; a failing save keeps the form's text; both languages with no text equal to a key.

---

## Task 14: The owner-change step and the practitioners page

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/web/src/owner/use-owner-change.ts`, `owner/reconfirm-dialog.tsx` and their tests (new)
- `apps/web/src/screens/practitioners/` and its tests (new)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/practitioners.spec.ts` (new)

**Acceptance criteria:**
- `useOwnerChange` runs a change; on `second_step_required` it opens `ReconfirmDialog`, posts the code to `POST /me/reconfirm`, and on success runs the change once more; `code_not_accepted` shows its text in the dialog; `not_signed_in` (the fifth wrong answer) hands over to the session provider, which shows sign-in.
- The practitioners page lists every practitioner with name, role label, email address, state and owner mark, and offers, through `useOwnerChange`, invite, resend, correct the address, withdraw, deactivate, reactivate and reset the second step — each only where the shown state allows it, and none on the owner's own row.
- `emailSent: false` shows `EmailNotSent`; `email_unavailable`, on inviting or correcting an address, shows its text and keeps what was typed; a `conflict` answer shows the action's own text and reloads; every form keeps what was typed when saving fails; every text comes from the translation files in both languages.
- A practitioner who is not the owner opening `/practitioners` sees no page, and the server refuses the request as `not_allowed`.

**Test plan:**
- Component: the dialog's three outcomes; the hook's retry-once; the page's actions per state.
- Browser (`practitioners.spec.ts`, phone and desktop width): the owner, with a code older than 15 minutes, deactivates a practitioner, is asked for a code, gives one generated from the known secret, and the deactivation is made; the owner invites a practitioner and the invitation reaches the email fake; another practitioner's request for the page is refused by the server.

---

## Task 15: The team overview screen

**Status:** NOT STARTED
**Class:** C2
**Reviewers (declared):** tqg, pg
**Files affected:**
- `apps/web/src/screens/team-overview/` and its tests (new)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/team-overview.spec.ts` (new)

**Acceptance criteria:**
- The team overview lists every client with their name and team (name, role label, whether active) and marks a client with no active member; through `useOwnerChange` the owner adds any active practitioner, themself included, and removes any member.
- After the owner adds themself, the client appears in the owner's client list and its summary opens.
- A `conflict` answer shows the action's own text and reloads; every text comes from the translation files in both languages; a practitioner who is not the owner opening `/team-overview` sees no page, and the server refuses the request.

**Test plan:**
- Component: rows, the mark, the add and remove choices, with `apiRequest` faked from the shared schema.
- Browser (`team-overview.spec.ts`, phone and desktop width): the owner opens the overview, adds themself to a client's team and opens that client from the client list; another practitioner is refused; both languages with no text equal to a key.
