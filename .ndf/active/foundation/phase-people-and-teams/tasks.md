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

Read against both phases as shipped on 2026-12-13, before Task 1: the list below
is as that read left it (`decisions.md`, entries [2026-12-13][j] and
[2026-12-13][k]).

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
| T13 deactivate (as the `sign-in` phase built it) and reactivate | 5, 7, 14 |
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
| T24 the look | 11, 12, 13 |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture | Task |
|---|---|
| The look of the practitioner screens (rendered-output check) | 11 |
| The look of the client home screen (rendered-output check, token elements) | 12 |
| The primary button on a practitioner screen (rendered-output check, that element alone) | 13 |

---

## Task 1: Shared schemas and the account id in `GET /me`

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=12m
**Files affected:**
- `packages/shared/src/people.ts` and its test (new); `packages/shared/src/index.ts` (modified)
- `packages/shared/src/account.ts` and its test (modified: `id` in `meResponseSchema`)
- `apps/api/src/accounts/account.service.ts`, `account.routes.ts` and their tests (modified)
- `apps/web/test-support/fake-api.ts` and the eleven web tests that build a `/me` answer (modified): `apps/web/src/session/session-provider.test.tsx`, `session/guards.test.tsx`, `layouts/signed-in-layout.test.tsx`, and under `screens/` the tests of `home`, `settings`, `sign-in`, `second-step`, `invitation`, `setup`, `setup-link` and `password-reset/reset-password-page`

**Acceptance criteria:**
- `people.ts` holds the request and answer schemas of every route in `design.md` (Routes), each an allow-list: a request schema rejects a body with an extra field or a wrong type, and the server builds each answer from the listed fields only. The limits on a person's name and on an address stay where the `sign-in` phase built them, in the invitation service (`isStorableName`, `storedAddress`); the schemas repeat neither.
- `GET /me` answers the account's `id` beside name, role, owner mark and language; the shared schema requires it, and every web test that fakes a `/me` answer carries it.

**Test plan:**
- Unit: each schema accepts its documented shape and rejects an extra field and a wrong type; `roleLabel` only `physio`, `strength_trainer`, `technique_analyst`.
- Integration: `GET /me` for a client and a practitioner answers exactly the five fields.

---

## Task 2: The two tables, their grants and the trigger

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=17m
**Files affected:**
- `apps/api/src/db/schema.ts` (modified); `apps/api/src/db/migrations/` (new: the generated migration and a hand-written one for grants and the trigger, each with its journal entry and its snapshot under `meta/`)
- `apps/api/src/db/schema-checks.expected.ts` and `schema-checks.int.test.ts` (modified)
- `apps/api/src/db/team-tables.int.test.ts` (new)
- `apps/api/test-support/factories.ts` (modified: `makeMembership`, `makeAuditEntry`)

**Acceptance criteria:**
- `team_memberships` and `audit_log` match `design.md` (Data model): columns, the two constant role columns with default and check, the two end-date checks, the four named foreign keys of `team_memberships` and those of `audit_log`, the partial unique index `team_memberships_one_open`, and `isolationPolicy` on both.
- The application role has on `team_memberships` select, insert, and update of `ended_at` and `ended_by`; on `audit_log` select and insert; nothing else. The schema checks' expected description lists both tables, the grants and the trigger's function, listed as not `SECURITY DEFINER` — it has a list of functions and no place for a trigger — and passes.
- As the application role: updating or deleting an audit-log entry is refused; deleting a membership is refused; updating a membership that has ended is refused by the trigger, shown by three separate updates — of `ended_at`, of `ended_by`, and of both back to null; a membership naming a practitioner as its client, or a client as its practitioner, is refused by the foreign keys; a second open membership for the same pair is refused by the index.
- With two organisations, the application role bound to the first reads and changes no row of the second in either table.
- `drizzle-kit generate` after this task produces no new migration.

**Test plan:**
- Integration, against the worker database: one case per refusal above; the two-organisation cases. The no-new-migration check is the case the `sign-in` phase left in `apps/api/src/db/migrations.test.ts`, which compares the schema with the last migration's snapshot; it stays green and needs no new case.

---

## Task 3: The access check — scopes, active members, team reads

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=16 · runtime=35m
**Files affected:**
- `apps/api/src/access/authorise.ts` and its test (modified: the five scope classes, the four new functions, the owner's team target type)
- `apps/api/src/access/access.rules.ts`, `membership.data.ts` and their tests (new)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/test-support/sign-in.ts` (modified: `signInAs` builds a practitioner on a given client's team and one not on it)

**Acceptance criteria:**
- `authorise.client`, `authorise.clientAsPractitioner`, `authorise.practitioner` and `authorise.ownerChange` answer as `design.md` (Access) says, for: the client themself, an active member, a practitioner whose membership has ended, a practitioner never on the team, a member whose account is `deactivated` (counted as not active), the owner not on the team, the owner on the team, and a client of another organisation. Being the owner satisfies no client check.
- A client id that is not a UUID in its canonical lower-case form — `abc`, an empty text, an upper-case spelling of a real id — is answered `NotFoundError` by `authorise.client` and `authorise.clientAsPractitioner` with no query made, for every caller: to a client it is another's record, which kinds A and B of the access matrix answer "not found" (`.ndf/project/testing.md`, Access matrix). The check is one shared function, `isAccountId` of `access/access.rules.ts`, which `accounts` and `people` may import, and the later tasks use it for every id from a path or a body (`design.md`, Answers for refused actions).
- `isFresh` is true at exactly 15 minutes after `secondStepAt` and false one millisecond later, false when `secondStepAt` is null, and false when it is later than now (added with task 4's review).
- `membership.data.ts` is the only file that writes the conditions "open membership" and "active member"; `clientsOf`, `teamOf` and `allTeams` answer as the design says, with each member's active flag; with two organisations none reads the second organisation's rows.
- Every scope class requires a value `authorise.ts` keeps to itself. `PractitionerScope` carries the actor's organisation, as `OwnerScope` and `OwnerChangeScope` do, so that a service inviting under it can name the organisation. The source rules fail on a scope made outside `access`, on a cast to a scope class, on `isActiveMember` imported anywhere but `access/authorise.ts`, and on a database library imported as a value where no pool may be made: `pg` outside `apps/api/src/db`, and `drizzle-orm/node-postgres` outside `apps/api/src/db` and `apps/api/src/cli`. Every form of import or re-export counts as a value import except a statement that begins `import type`, which `server.ts` and `accounts/host.service.ts` have; test files are left out.

**Test plan:**
- Unit: `isFresh` at the boundary; `isAccountId` for a canonical id and for `abc`, an empty text, an upper-case spelling, braces and a missing hyphen; the scope-construction and cast rules against fixture files that break them; the database-library rule against a value import of `pg` and one of `drizzle-orm/node-postgres` in another module (each fails), an `import type` (passes) and a test file (passes) — the existing case "reports nothing for another module taken as a whole" of `source-rules.test.ts` holds a namespace import of `pg` in `http/routes.ts` and changes with the rule.
- Integration: the callers above against each `authorise` function; the three reads, with ended and deactivated members, and with two organisations.

---

## Task 4: The owner route methods

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=23m
**Files affected:**
- `apps/api/src/http/routes.ts`, `create-app.ts` and their tests (modified: `ownerRead`, `ownerChange`; the registry's `owner` mark, which `createApp` adds where it makes the list of registered routes)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/src/http/owner-routes.int.test.ts` (new: the stale-code test over the registry)

**Acceptance criteria:**
- `ownerRead` registers a GET for a full session, calls `authorise.owner` before the handler and passes it the actor and the `OwnerScope`; registering it for another method throws. `ownerChange` refuses GET at registration, calls `authorise.ownerChange(actor, deps.clock)` before the handler and passes it the actor and the `OwnerChangeScope`. Both mark the route in the registry.
- A second-step session, a setup session, no session, a client and a practitioner who is not the owner are answered as the access matrix's kind D says, before the handler runs.
- The stale-code test reads every `ownerChange` route from the app's registry and calls each with an owner session whose last code is 15 minutes and one millisecond old, and with one that never entered a code: each answers `second_step_required` and its handler did not run. In this task it runs on a fixture app; it carries a guard that fails it when the server's registry holds no `ownerChange` route, so that it cannot pass empty once routes exist, and task 7, which mounts the first such routes, turns that guard on.
- The source rules fail on `authorise.owner` or `authorise.ownerChange` named outside `access/`, `http/routes.ts` and `accounts/account.routes.ts`.

**Test plan:**
- Unit and integration: a fixture app with one route of each method, called by each caller; the registration refusals; the source-rule fixtures. Until task 7 mounts real owner routes, the stale-code test runs on the fixture app and its "no routes" guard is off; task 7 turns it on (recorded there).

---

## Task 5: Account states — the practitioner check, withdrawal, reactivation, the client lock

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=33m
**Files affected:**
- `apps/api/src/accounts/account-states.service.ts` and its test (new)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `practitionerById`, `listPractitioners`, `listActivePractitioners`, `changeState`, `lockClient` with `LockedClient`)
- `apps/api/src/access/membership.data.ts` or `authorise.ts`, and its test (modified: the check of a team target exported for `lockClient`)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- `requirePractitioner` gives the practitioner's fields for a practitioner of the organisation, and `NotFoundError` for a client's id, an unknown id, an id of another organisation, and — by task 3's shared check, with no query made — a text that is not a canonical lower-case UUID.
- `withdraw` moves `invited` to `withdrawn` and ends the open invitation links; `reactivate` moves `deactivated` to `active` and, in the same transaction, ends the account's open password-reset and setup links with the built `endOpenPasswordResets` and `endOpenSecondStepLinks`, so a link sent before the deactivation is answered as a link that no longer works; `deactivateAccount(ctx, accountId, clock)` moves `active` to `deactivated` and ends every session in the same transaction — as the `sign-in` phase built it in `sessions.service.ts`, where its tests already show it; this task changes nothing there. Each refuses any other starting state with `ConflictError` and changes nothing; a withdrawn account cannot sign in.
- `lockClient` takes a `ClientTeamScope` or the owner's team target, locks the client's row (`select … for update`) and returns a `LockedClient` holding the client's id, the acting account's id and the organisation's id read from the locked row; it throws `NotFoundError` for an id that is not a client of the organisation, a text that is not a canonical lower-case UUID included. `LockedClient` is made only in `accounts.data.ts`, and the source rules fail on a cast to it, on making it elsewhere, and on `lockClient` imported anywhere but `people/teams.service.ts` and the tests.
- `lockClient`, `listPractitioners` and `listActivePractitioners` each refuse, with a plain error and before any query, a value that is not the real scope or team target they take — a copy or a cast included — as the team reads of task 3 do (`design.md`, Access, "A data function checks what it is handed"). The check of a team target is the one `teamOf` uses, exported from `access` for `lockClient`, and it says which kind of target it was handed: `lockClient` refuses a real `ClientScope` too, since it takes only a `ClientTeamScope` or the owner's team target. `LockedClient` has a check of its own, as the scope classes have.
- The account functions that take a bare account id are imported outside `accounts/` only where a check stands in front of them, and the source rules fail on any other import (test files left out): `deactivateAccount`, `resetActiveSecondStep`, `withdraw` and `reactivate` only by `people/practitioners.service.ts` (the unguarded `resetSecondStep` by no file outside `accounts/`; Task 7 added the guarded function, decisions entry [2026-12-14][d]); `issueNewInvitation` only by `people/practitioners.service.ts` and `people/clients.service.ts`; `changeState` and `reopenPractitioner` by no file outside `accounts/`.
- `listPractitioners` takes an `OwnerScope`, `listActivePractitioners` a `PractitionerScope`; each answers only its listed fields. With two organisations no function here reads or changes the second organisation's rows.

**Test plan:**
- Integration: each function this task builds with each starting state; a reset link and a setup link made before a deactivation, refused after the reactivation; the four not-found ids; the lock held by one transaction making a second wait (shown with two connections); the two-organisation cases; the source-rule fixtures.

---

## Task 6: Invitations — inviting, reopening, resending

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=41m
**Files affected:**
- `apps/api/src/accounts/invitations.service.ts` and its test (modified: `inviteAccount`, `NewClient`; `issueNewInvitation` returns `{ token, recipient }` — its `ConflictError`, `EmailUnavailableError` and `NotFoundError` are built already)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `reopenPractitioner`, by address in one statement — the read `accountByEmail` first planned is not built — and `recipientOf`)
- `apps/api/src/accounts/host.service.ts` and its test (modified: reads the new return of `issueNewInvitation`)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- `inviteAccount` takes an organisation context only, never the host context, and the scope its caller invites under — a real `OwnerChangeScope` for a practitioner, a real `PractitionerScope` for a client, anything else refused before any statement — and creates an `invited` account with its first link for a new address, and returns the account id, the token and the recipient; for a client it also returns a `NewClient` holding the new client's id and the organisation's id, made only in `invitations.service.ts` (the source rules fail on a cast to it or on making it elsewhere).
- `NewClient` has a check of its own, as the scope classes have, for the data function that takes one (`design.md`, Access, "A data function checks what it is handed").
- Inviting the address of a `withdrawn` practitioner of the caller's organisation, as a practitioner, reopens it: `invited`, with the new name, role label and language, a new link, the earlier links ended. Any other existing address — in the caller's organisation or another, a client's or an active practitioner's — throws `EmailUnavailableError`, and the two cases' answers cannot be told apart — after either, the transaction is failed. A withdrawn practitioner's row that holds the owner mark, a password or a second-step secret is not reopened. A client is never reopened.
- `issueNewInvitation` returns the new token and the recipient (after any correction), and — both as the `sign-in` phase built them — on an account that is not `invited` throws `ConflictError` and changes nothing; a corrected address that has an account, in the caller's organisation or another, throws `EmailUnavailableError` and changes nothing, the two cases alike. The owner-recovery command still works as the `sign-in` phase's tests say.

**Test plan:**
- Integration: a new practitioner and a new client; a withdrawn practitioner reopened, with the earlier link no longer accepted; each refused address, with the same error in both organisations; `issueNewInvitation` on `invited`, `active` and `withdrawn`, and with a corrected address held in each organisation; the host command's tests run unchanged apart from the return shape.

---

## Task 7: The practitioners routes

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=38m
**Files affected:**
- `apps/api/src/people/practitioners.service.ts`, `practitioners.routes.ts` and their tests (new)
- `apps/api/src/app.ts` (modified: the route set mounted); `apps/api/src/app.int.test.ts` (modified: its list of registered routes)
- `apps/api/src/http/owner-routes.int.test.ts` (modified: the "no routes" guard turned on)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/src/accounts/invitation-email.ts` and its test (new: `sendInvitationEmail`, the one sender of the invitation email); `apps/api/src/accounts/account-states.service.ts` and its test (modified: `resetActiveSecondStep`); `apps/api/src/accounts/host.service.ts` (modified: sends through `sendInvitationEmail`); `apps/api/src/accounts/invitations.service.ts` (modified: the type `NewInvitation`) — added by the task's fix round, decisions entry [2026-12-14][d]

**Acceptance criteria:**
- The seven routes of `design.md` (Routes) under `/practitioners` answer as that table says, registered with `ownerRead` or `ownerChange`; the source rules fail on any other registration in `practitioners.routes.ts`.
- Each route is called by every caller of the access matrix's kind D and answers as the matrix says, with nothing changed on a refusal; each `ownerChange` route answers `second_step_required` with a stale code (the registry test), and `GET /practitioners` answers with a stale code and changes no row, shown by the organisation's rows compared before and after.
- Each `/practitioners/:id/…` route, called by the owner, answers `not_found`, with nothing changed, for a client's id, an unknown id, an id of another organisation and a malformed id (`abc`, and the owner's own id in upper case, which must not pass as someone else's); and `conflict` for the owner's own id and for a target in a state the action does not allow (`design.md`, Answers for refused actions).
- Correcting an address to one that has an account, in the owner's organisation or another, is `email_unavailable` with nothing changed, the two answers alike.
- Inviting, resending and correcting send the email after the transaction has committed and answer `emailSent`; with the email fake failing they answer `emailSent: false` and the invitation is stored. Deactivation ends every session of the practitioner at once; a reset second step leaves them with no session, and their next correct password sends a setup link.

**Test plan:**
- Integration through the server's app, `buildApp` of `app.ts`, as the `sign-in` phase's route tests do: the kind-D callers for each route; the not-found ids; each conflict case; the email fake succeeding and failing, with the invitation email naming the lifetime of the link it carries; a name the invitation service refuses, answered `invalid_input` with nothing stored; deactivation followed by the practitioner's next request answered `not_signed_in`; reset followed by sign-in reaching the setup-link answer.

---

## Task 8: Clients — the list, creation, the summary, the client's invitation

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=27m
**Files affected:**
- `apps/api/src/people/clients.service.ts`, `clients.routes.ts` and their tests (new)
- `apps/api/src/people/team-members.data.ts` and its test (new: `addFirstMember`)
- `apps/api/src/accounts/accounts.data.ts` and its test (modified: `clientSummaryFields`)
- `apps/api/src/app.ts` (modified); `apps/api/src/app.int.test.ts` (modified: its list of registered routes)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `team-members.data` imported only by the two `people` services)
- `apps/api/test-support/route-tests.ts` (new: the set-up the route tests of `people` share — the app with a recording mailer, the before-and-after comparison of both organisations, the refusal check); `apps/api/src/people/practitioners.routes.int.test.ts` (modified: uses it) — added by the task's fix round, decisions entry [2026-12-14][e]

**Acceptance criteria:**
- `GET /clients`, `POST /clients`, `GET /clients/:clientId`, `POST /clients/:clientId/invitation` and `GET /active-practitioners` answer as `design.md` (Routes) says, each called by every caller of its kind in the access matrix (C, C, A, B, C), with nothing changed on a refusal.
- Creating a client makes an `invited` client with its invitation and the creator as the only member in one transaction; an address with an account in either organisation is `email_unavailable`, the two cases alike; the email is sent afterwards, by the one `sendInvitationEmail` of `accounts/invitation-email.ts`, and the answer says `emailSent`, `false` with the fake failing and the client still stored.
- The client list holds exactly the clients on whose team the caller is an active member — for a practitioner and for the owner — each with only `id`, `name` and `state`. The summary holds only `name`, `state` and `team`, each team entry only `id` (the practitioner's account id), `name`, `roleLabel` and `active`, the same for a member and for the client; a practitioner whose membership has ended, the owner not on the team and a practitioner of another organisation are answered `not_found`.
- A member resends and corrects an `invited` client's invitation, the earlier link ended, `emailSent` in the answer; on a client who is not `invited` it is `conflict`; a corrected address that has an account, in either organisation, is `email_unavailable` with nothing changed, the two answers alike; nobody else may. A member removed or deactivated between the access check and the moment the client's row is held is answered `not_found`, with nothing changed and nothing sent (added with the fix round, decisions entry [2026-12-14][e], point (5)). A refused body is `invalid_input` only for a caller the access check allows (the same entry, point (2)).
- `GET /active-practitioners` holds id, name and role label of the organisation's `active` practitioners only.
- `addFirstMember` and `clientSummaryFields` each refuse, with a plain error and before any query, a value that is not the real `NewClient`, `PractitionerScope` or `ClientScope` they take — a copy or a cast included, and a `NewClient` kept from another transaction (`isNewClient(value, ctx)`). The first member is the practitioner of the `PractitionerScope`, never read from the `NewClient`.
- With two organisations, `team-members.data` and the reads used here neither read nor change the second organisation's rows.

**Test plan:**
- Integration through the server's app, `buildApp` of `app.ts`, as the `sign-in` phase's route tests do: the matrix callers for each route; the created client's row, link and membership in one transaction (a failure after the account insert leaves none); the two address refusals; the email fake failing, and the client's invitation email naming the lifetime of the link it carries; a name the invitation service refuses, answered `invalid_input` with nothing stored; ended and deactivated members; the two-organisation cases.

---

## Task 9: A member's team changes

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=14 · runtime=40m
**Files affected:**
- `apps/api/src/people/teams.rules.ts`, `teams.service.ts` and their tests (new)
- `apps/api/src/people/team-members.data.ts` and its test (modified: `addMember`, `endMember`)
- `apps/api/src/people/clients.routes.ts` and its test (modified: the two team-member routes, the adding route's body read with the file's `bodyOf`, so that its refusal comes after the access check); `apps/api/src/app.int.test.ts` (modified: its list of registered routes)
- `apps/api/test-support/route-tests.ts` (modified: its `call` sends a `DELETE` as well)
- `apps/api/src/db/unique-violation.ts` and its test (new: `isUniqueViolation`); `apps/api/src/accounts/invitations.service.ts` (modified: uses it); `apps/api/test-support/databases.ts` (modified: `refusedInAFailedTransaction` takes a prepare step) — added by the task's fix round, decisions entry [2026-12-14][g]
- `addMember` and `endMember` are reached only through `teams.service.ts` (source rule 24, built by Task 8, lets only the two `people` services import `team-members.data.ts`): `clients.routes.ts` calls the services, never the data file.

**Acceptance criteria:**
- `canRemove` answers `ok`, `not_member` and `last_active` for: removing one of two active members, removing a non-member, removing the only active member, and removing the active member when the other member is deactivated.
- `POST /clients/:clientId/team-members` and `DELETE /clients/:clientId/team-members/:practitionerId` answer as `design.md` says, each called by every caller of the access matrix's kind B, with nothing changed on a refusal; a client who sends a client id that is not a canonical lower-case UUID is answered `not_found`, as for another's record.
- Adding: an active practitioner of the organisation is added; a client's id, an unknown id, one of another organisation or one that is not a canonical lower-case UUID — in the path or in the body, when adding and when removing — is `not_found`; an account that is not `active`, or one already a member, is `conflict`. The time of a change is read from the clock once, after the client's lock is held, so that two changes of one team are stamped in the order they are made. Removing: the membership keeps its row with `ended_at` and `ended_by` set; a non-member is `not_found`; the removal that would leave no active member is `conflict`; after removal the practitioner is answered `not_found` on that client.
- `addMember` and `endMember` each refuse, with a plain error and before any query, a value that is not a real `LockedClient` of their own transaction (`isLockedClient(value, ctx)`) — a copy, a cast, or one kept from another transaction.
- On a member's path the acting practitioner must still be an active member in the team read under the lock; a member removed or deactivated between the access check and the lock is answered `not_found`, with nothing written. This second look comes before the rule on the last active member is applied, so on a member's path that rule's `conflict` is reached by a member removing themself — shown through the route with the team's only other member deactivated.
- Two members removing each other at the same moment: exactly one removal happens and one active member remains; the other request is `not_found`, with nothing written, because the member who sent it has by then been removed (the criterion above; `decisions.md`, entry [2026-12-14][f]). The two members of a team each removing themself at the same moment: exactly one removal happens, the other is `conflict`, and one active member remains. Two requests adding the same practitioner at once: one adds, the other is `conflict`.

**Test plan:**
- Unit: `canRemove`'s cases.
- Integration through the server's app, `buildApp` of `app.ts`, as the `sign-in` phase's route tests do: the matrix callers; each refusal; the two races run on two connections at once, as the research probe did.

---

## Task 10: The team overview and the audit log

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=31m
**Files affected:**
- `apps/api/src/audit/audit.data.ts` and its test (new)
- `apps/api/src/people/teams.service.ts` and its test (modified: `ownerAddMember`, `ownerRemoveMember`, `overview`; the checks the member's and the owner's path share are taken out of the member's functions and shared, not copied — the owner's path has no second look and does not refuse the last active member; `decisions.md`, entry [2026-12-14][g])
- `apps/api/src/people/team-overview.routes.ts` and its test (new); `apps/api/src/app.ts` (modified); `apps/api/src/app.int.test.ts` (modified: its list of registered routes)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified: `appendAuditEntry` imported only by `teams.service.ts`; the `audit_log` table of `db/schema.ts` named only by `audit/audit.data.ts` — as built, its identifier and its SQL name alike, with `db/schema.ts`, `db/migrations/`, `db/schema-checks.expected.ts` and test files left out, decisions entry [2026-12-14][h], point (4); `team-overview.routes.ts` registers only with the owner methods, by joining the rule's list of owner route files)
- `apps/api/test-support/route-tests.ts` (modified: `expectNoAuditEntryAfterEachTest`; the callers who are not the owner, shared by the owner routes' tests); `apps/api/src/people/clients.routes.int.test.ts`, `practitioners.routes.int.test.ts` (modified: each calls `expectNoAuditEntryAfterEachTest`, for the criterion on no other route writing an entry); `apps/api/test-support/databases.ts` (modified: `whileAChangeIsUncommitted` moved there from the clients route tests, now that two files use it) — as built, decisions entry [2026-12-14][h]

**Acceptance criteria:**
- `GET /team-overview` holds, for every client of the organisation, only `id` (the client's account id), `name`, `team` — each entry only `id` (the practitioner's account id), `name`, `roleLabel` and `active` — and `noActiveMember`, which is set exactly for clients with no active member — also when every member is deactivated.
- The owner adds any active practitioner, themself included, to any client's team, and removes any member, the last included. Each change writes exactly one audit-log entry with the owner as actor, the client, the subject and the injected clock's time — the one value the membership's own write took, read after the client's lock is held — in the same transaction; a refused change writes none. With the application role's insert on `audit_log` taken away for one test, the change is undone too; the right is given back in a `finally`.
- `GET /team-overview` changes no row, shown by the organisation's rows compared before and after.
- The owner routes answer as the access matrix's kind D says, with nothing changed on a refusal — a caller who is not the owner is `not_allowed` whatever id they send, a malformed one included — and the two changes answer `second_step_required` with a stale code; a client's id that is unknown, of another organisation, not a canonical lower-case UUID, or a practitioner's id is `not_found`, and so is a practitioner id in the body or the path that is not a canonical lower-case UUID.
- After adding themself, the owner reaches the client's summary and sees the client in their own list; before, both answer `not_found` and the client is absent.
- `appendAuditEntry` refuses, with a plain error and before any query, a value that is not a real `OwnerChangeScope` — a copy or a cast included.
- No other route of this phase writes to the audit log (the source rule, and the entry count after a run of every other route's test).
- With two organisations, `audit.data.ts` neither reads nor changes the second organisation's rows.

**Test plan:**
- Integration through the server's app, `buildApp` of `app.ts`, as the `sign-in` phase's route tests do: the overview's fields and mark; each change and its entry; a refused change with no entry; the revoked-grant case on a connection already open; the matrix callers; the summary before and after the owner adds themself.

---

## Task 11: The practitioner layout, the rail, and the client list

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=10 · runtime=34m
**Files affected:**
- `apps/web/src/layouts/signed-in-layout.tsx`, `session/guards.tsx`, `router.tsx` and their tests (modified)
- `apps/web/src/ui/navigation-rail.tsx` and its test (new)
- `apps/web/src/screens/clients/client-list-page.tsx` and its test (new)
- `apps/web/src/screens/home/`, `screens/second-step/` and `screens/setup/` tests (modified: a practitioner no longer lands on the `sign-in` phase's page)
- `apps/web/test-support/fake-api.ts` (modified: the answer of `GET /clients`); `apps/web/src/styles/tokens.css`, `styles/style-sheets.test.ts` (modified: the rail's width as a token); `layouts/signed-in-layout.module.css` (modified)
- `e2e/protected-addresses.json` (modified: the four new addresses)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/sign-in.spec.ts`, `e2e/invitation.spec.ts`, `e2e/setup-link.spec.ts`, `e2e/language.spec.ts`, `e2e/first-run.spec.ts` (modified: a practitioner ends on the client list), `e2e/look.spec.ts` (modified)
- `README.md` (modified: "Make the practice and its owner", the step that says what the owner sees once signed in)

**Acceptance criteria:**
- `/` sends a practitioner to `/clients`; a guard shows `/clients` and `/clients/:clientId` only to practitioners, and `/practitioners` and `/team-overview` only to the owner. A client still sees the `sign-in` phase's page until task 12; `/clients/:clientId`, `/practitioners` and `/team-overview` show the not-found page inside the signed-in layout until tasks 13, 14 and 15 put their pages there.
- `SignedInLayout` shows the top bar with name, settings and sign-out for everyone, and for a practitioner the rail with "clients", and for the owner also "practitioners" and "team overview"; at 390 pixels wide the rail is a bar across the top of the content.
- The client list shows each client's name and state from `GET /clients`, links each to its summary, and shows an empty state; every text comes from the translation files in both languages. The README's walk-through of the owner's first sign-in says the owner lands on the client list, in the words the page shows.
- The client list and the layout follow the concept on the binding elements of `cross-phase.md` (Design, Verification ground truth) that these screens hold at this task: text, the secondary button (sign-out in the top bar), the panel, the page heading, the top bar and the rail. They hold no primary button yet; its brand colour is read in task 13, which adds "create a client".
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 and 390 pixels wide; incidental: the rail's entries, icons and order.

**Test plan:**
- Component: the guard's choices per role; the rail's entries per role; the list's rows and empty state, answered by `fakeApi`, each answer parsed with its shared schema.
- Browser: the `sign-in` phase's specs that ended on the signed-in page end on the client list for a practitioner; `look.spec.ts` reads the binding elements at both widths. The compatibility step — clients keeping the old page — is removed by task 12.

---

## Task 12: The client home screen

**Status:** COMPLETE
**Class:** C2
**Reviewers (declared):** tqg, pg
**Cost:** class=C2 · reviewers=tqg,pg,sc · promotions=1 · waivers=0 · dispatches=6 · runtime=19m
**Files affected:**
- `apps/web/src/screens/client-home/client-home-page.tsx` and its test (new)
- `apps/web/src/screens/home/` (deleted); `apps/web/src/router.tsx`, `session/guards.tsx` (modified)
- `apps/web/test-support/fake-api.ts` (modified: the answer of `GET /clients/:clientId`); `screens/sign-in/` and `screens/invitation/` tests (modified: a client's start page asks for the summary)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/client-home.spec.ts` (new); `e2e/sign-in.spec.ts`, `e2e/invitation.spec.ts`, `e2e/settings.spec.ts`, `e2e/password-reset.spec.ts` (modified: a client ends on the client home screen); `e2e/look.spec.ts` (modified)

**Acceptance criteria:**
- `/` shows a client the client home screen: a greeting with their name, their team (name and role label, an inactive member shown as such) from `GET /clients/:id` with the id from `/me`; the links to settings and sign-out are the top bar's, which `SignedInLayout` shows every role. `screens/home/` no longer exists and nothing imports it.
- A client accepts an invitation from the email fake and lands on the client home screen, at phone and desktop width, in both languages, with no text equal to a translation key.
- The client home screen follows the concept on the token elements it holds: text, the brand colour on the top bar, the secondary button (sign-out in the top bar), the panel and the page heading. It has no primary button.
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 and 390 pixels wide; incidental: the layout.

**Test plan:**
- Component: the greeting, the team list with an inactive member, the error notice when the summary fails.
- Browser: `client-home.spec.ts` (invitation, landing, sign-out); the `sign-in` phase's client paths; `look.spec.ts` on the token elements, and on the client's column: a client's `main` keeps the narrow column — 640 pixels wide and centred at 1280, the full width at 390, with no rail — where a practitioner's is wide (`decisions.md`, entry [2026-12-14][i], point (7); test-quality-gate asked for this read at Task 11's close).

---

## Task 13: The client summary, creating a client, the team panel

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=11 · runtime=42m
**Files affected:**
- `apps/web/src/screens/clients/client-summary-page.tsx`, `create-client-form.tsx`, `team-panel.tsx` and their tests (new)
- `apps/web/src/ui/email-not-sent.tsx` and its test (new)
- As built, beyond this list (`decisions.md`, entry [2026-12-14][k]): `apps/web/src/session/use-change.ts` and its test (new: a change's `conflict` and `not_found`); `apps/web/src/ui/load-failed.tsx` and its test, `ui/separated-list.module.css`, `ui/form.module.css` (new: what the list pages and forms share), `styles/tokens.css` and `styles/style-sheets.test.ts` (the token `--width-form`); the sheets beside the three new components and `ui/email-not-sent.module.css`; `screens/settings/settings-page.tsx` and its sheet (the shared form classes); `session/guards.test.tsx`; `e2e/fixtures.ts` (`makePractice`, `createClient`) and `e2e/client-home.spec.ts` (creates its client through the screen)
- `apps/web/src/session/use-loaded.ts` and its test (new: the one hook for a page that loads its data as it opens — it asks once, asks for the session again on `not_signed_in`, and gives `loading`, the loaded value or the failure's code, with a way to load again); `apps/web/src/screens/clients/client-list-page.tsx` and `screens/client-home/client-home-page.tsx` (modified: they load through it, their tests unchanged in what they show) — the task's first step, `decisions.md`, entry [2026-12-14][j], point (5)
- `apps/web/src/screens/clients/client-list-page.tsx` (modified: "create a client"); `apps/web/src/router.tsx` (modified: the summary in place of task 11's placeholder); `apps/web/test-support/fake-api.ts` (modified)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/clients.spec.ts` (new); `e2e/look.spec.ts` (modified: the primary button on the client list)

**Acceptance criteria:**
- "Create a client" on the client list is a primary button that follows the concept on the brand colour, which `look.spec.ts` also reads at both widths as it reads the sign-in screen's.
  - Verification: rendered-output check — the recipe of that name in `.ndf/project/testing.md`, against `Herstelcoach-concept-v0.2.html` re-opened in Chromium at 1280 and 390 pixels wide; binding: the primary button's brand colour alone — the element task 11's check could not read, because the client list had no primary button then.
- The client list, the client home page and the client summary load through the one hook `useLoaded` of `session/use-loaded.ts`, built as this task's first step; the two existing pages show and ask exactly what they did before, and the summary's reload after a team change is the hook's (`decisions.md`, entry [2026-12-14][j], point (5)).
- A practitioner who is not, or is no longer, on a client's team and opens that client's summary is shown the `not_found` text and no summary.
- From the client list a practitioner creates a client (name, email address, language); on success they see the new client's summary; `email_unavailable` shows its text and keeps what was typed, also when correcting an invitation's address.
- The summary shows the client's name and state and the team; the team panel adds an active practitioner chosen from `GET /active-practitioners` that is not already a member, and removes a member; removing the last active member is not offered.
- For an `invited` client the summary offers "send the invitation again" and "correct the address"; an answer with `emailSent: false` shows `EmailNotSent`, which sends it again.
- A `conflict` answer shows the action's own text and reloads the summary; a `not_found` answer to adding or removing a team member reloads the summary and is not shown as `ErrorNotice` — the reload shows the `not_found` text and no summary when the practitioner no longer reaches the client, and the team as it now is when the practitioner to add or remove was not found (`decisions.md`, entry [2026-12-14][f]); every other error shows `ErrorNotice`. As built, a `not_found` answer to sending or correcting the invitation reloads the summary too, so that a practitioner who no longer reaches the client is not left looking at the client's data beside an error; and a practitioner who leaves a team themself is asked first and taken to the client list afterwards (`decisions.md`, entry [2026-12-14][k], points (4) and (5)). Every form keeps what was typed when saving fails; every text comes from the translation files in both languages.

**Test plan:**
- Component: each form's success and failure paths, answered by `fakeApi`, each answer parsed with its shared schema; `EmailNotSent`'s resend; the panel's choices. The hook's own test (`use-loaded.test.tsx`): it asks once, also where React runs an effect twice; it asks for the session again on `not_signed_in`; it gives the failure's code; it loads again on request. The client list's and the client home page's tests pass with no change to what they assert.
- Browser (`clients.spec.ts`, phone and desktop width): a practitioner creates a client, adds a colleague to the team and removes them, and the removed colleague then opens the client's summary and is refused — critical path 5 of `.ndf/project/testing.md` (Suite execution); `look.spec.ts` reads the primary button; a failing save keeps the form's text; both languages with no text equal to a key.

---

## Task 14: The owner-change step and the practitioners page

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=12 · runtime=55m
**Files affected:**
- `apps/web/src/owner/use-owner-change.ts`, `owner/reconfirm-dialog.tsx` and their tests (new)
- `apps/web/src/screens/practitioners/` and its tests (new; the page loads, and loads again after a change, through `useLoaded` of `session/use-loaded.ts` — `decisions.md`, entry [2026-12-14][j], point (5); a change's `conflict` and `not_found` go through `useChange` of `session/use-change.ts`, which `useOwnerChange` composes and does not copy; a failed load is `ui/load-failed.tsx`, the list `ui/separated-list.module.css`, a form `ui/form.module.css` at `--width-form` — entry [2026-12-14][k]); `apps/web/src/router.tsx` (modified: the page in place of task 11's placeholder); `apps/web/test-support/fake-api.ts` (modified)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/practitioners.spec.ts` (new)
- As built, beyond this list (`decisions.md`, entry [2026-12-14][l]): `screens/practitioners/invite-practitioner-form.tsx` and the sheets beside the new components; `apps/web/src/ui/ask-first.tsx` and its test, `ui/person-row.module.css`, `ui/form.module.css` (the class `narrow`), `ui/text-field.tsx` and its test (an optional numeric keyboard); `screens/clients/team-panel.tsx`, `client-summary-page.tsx`, `create-client-form.tsx`, `screens/settings/settings-page.tsx`, `screens/setup/setup-page.tsx` and their sheets (the shared pieces, the numeric keyboard); `apps/web/src/test-setup.ts`; `session/guards.test.tsx`; `apps/web/src/api/api-client.ts` and its test (a time limit on every request), `apps/web/test-support/fake-api.ts`; `e2e/look.spec.ts`; `README.md` ("Recover the owner's access", its second bullet)

**Acceptance criteria:**
- `useOwnerChange` runs a change; on `second_step_required` it opens `ReconfirmDialog`, posts the code to `POST /me/reconfirm`, and on success runs the change once more; `code_not_accepted` shows its text in the dialog; `not_signed_in` (the fifth wrong answer) hands over to the session provider, which shows sign-in.
- The practitioners page lists every practitioner with name, role label, email address, state and owner mark, and offers, through `useOwnerChange`, invite, resend, correct the address, withdraw, deactivate, reactivate and reset the second step — each only where the shown state allows it, and none on the owner's own row.
- `emailSent: false` shows `EmailNotSent`; `email_unavailable`, on inviting or correcting an address, shows its text and keeps what was typed; a `conflict` answer shows the action's own text and reloads, and a `not_found` answer reloads with no notice, both through `useChange` — also when they answer the change's second sending, after the code was given: `useOwnerChange` wraps the request it hands to `useChange`'s `run`, so the code step happens inside that one request (`design.md`, Web app, the `useOwnerChange` bullet); a dialog closed without a code changes nothing and shows no error; every form keeps what was typed when saving fails; every text comes from the translation files in both languages.
- A practitioner who is not the owner opening `/practitioners` sees no page — the guard sends them to their start page, the client list, and the page asks the server nothing — and the server refuses the request as `not_allowed` when it is made directly (`decisions.md`, entry [2026-12-14][i], point (5)). The page's heading has a key of its own, not the rail's, which carries soft hyphens; its forms keep the narrow column (the same entry, point (7)).

**Test plan:**
- Component: the dialog's three outcomes; the hook's retry-once; a `conflict` and a `not_found` on the second sending handled as on the first; the dialog closed without a code; the page's actions per state.
- Browser (`practitioners.spec.ts`, phone and desktop width): the owner, with a code older than 15 minutes, deactivates a practitioner, is asked for a code, gives one generated from the known secret, and the deactivation is made; the owner invites a practitioner and the invitation reaches the email fake; another practitioner who opens the page ends on the client list, and their direct request to the route is refused by the server.

---

## Task 15: The team overview screen

**Status:** COMPLETE
**Class:** C2
**Reviewers (declared):** tqg, pg
**Cost:** class=C2 · reviewers=tqg,pg,sc · promotions=1 · waivers=0 · dispatches=8 · runtime=31m
**Files affected:**
- `apps/web/src/screens/team-overview/` and its tests (new; the page loads, and loads again after a change, through `useLoaded` of `session/use-loaded.ts` — `decisions.md`, entry [2026-12-14][j], point (5); a change's `conflict` and `not_found` go through `useOwnerChange`, which holds `useChange` of `session/use-change.ts` — the page calls `useOwnerChange` alone; the shared pieces `ui/load-failed.tsx`, `ui/separated-list.module.css`, `ui/person-row.module.css` and `ui/form.module.css` — entry [2026-12-14][k]; one `useOwnerChange` for the page, with its `dialog` placed once; the owner's removal of a member asks nothing, as a member's removal of a colleague does not — `design.md`, Web app, "When a screen asks first"); `apps/web/src/router.tsx` (modified: the page in place of task 11's placeholder); `apps/web/test-support/fake-api.ts` (modified)
- `packages/shared/src/translations/nl.json`, `en.json` (modified)
- `e2e/team-overview.spec.ts` (new)
- As built, beyond this list (`decisions.md`, entry [2026-12-14][m]): `apps/web/src/screens/team/add-member-form.tsx` and its sheet, `screens/team/team-member-row.tsx` (new: shared with the client summary's team panel); `screens/clients/team-panel.tsx`, its sheet and test, `client-summary-page.test.tsx` (the panel uses the shared pieces; key names); `session/guards.test.tsx`; `apps/web/test-support/` (`give-code.ts`: one helper that gives the code to the dialog, used by four test files); `e2e/look.spec.ts`, `e2e/clients.spec.ts`. Of this task's third criterion: only an addition's `conflict` has a text of its own (the add form's); the server never answers `conflict` to the owner's removal, so the page holds no text for one

**Acceptance criteria:**
- The team overview lists every client with their name and team (name, role label, whether active) and marks a client with no active member; through `useOwnerChange` the owner adds any active practitioner, themself included, and removes any member.
- After the owner adds themself, the client appears in the owner's client list and its summary opens.
- A `conflict` answer shows the action's own text and reloads; a `not_found` answer to adding or removing a member — a colleague removed that member a moment before, or the practitioner was not found — reloads the overview and is not shown as `ErrorNotice` (`decisions.md`, entry [2026-12-14][h]); every text comes from the translation files in both languages; a practitioner who is not the owner opening `/team-overview` sees no page — the guard sends them to the client list — and the server refuses the request when it is made directly; the page's heading has a key of its own, not the rail's. The practitioners the owner may add come from `GET /active-practitioners`; both changes answer 204.

**Test plan:**
- Component: rows, the mark, the add and remove choices, answered by `fakeApi`, each answer parsed with its shared schema.
- Browser (`team-overview.spec.ts`, phone and desktop width): the owner opens the overview, adds themself to a client's team and opens that client from the client list; another practitioner who opens the page ends on the client list, and their direct request to the route is refused; both languages with no text equal to a key.
