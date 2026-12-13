# Design: foundation — phase people-and-teams

**Depends on:** phase-skeleton, phase-sign-in

How the `people-and-teams` phase builds requirements T1 to T24 of its
`spec.md`. It builds against the feature's contract in `cross-phase.md`
(Design): `authorise`, Owner actions, Team changes, Audit log, Emails, Error
envelope, Routes and their access-matrix kind, Web app, Data model and
Verification ground truth. Where this file and `cross-phase.md` differ,
`cross-phase.md` governs. This phase changes it in these places, in the same
change as this design: the columns, checks and trigger of `team_memberships`
(Data model, References); in `authorise`, what may carry a client's id into a data
function and its named exceptions, that owner-only services (not data functions)
take the `OwnerChangeScope`, and how a scope is made unforgeable; and the scope the
owner's team-change routes and the audit log take, `OwnerChangeScope` (Audit log,
Routes).

It consumes these contracts of the earlier phases (`phase-skeleton/design.md` and
`phase-sign-in/design.md`, Components and interfaces) and changes the ones marked
*changed*; the task that makes each change says so:
- `inOrganisation`, `OrganisationRef`, `isolationPolicy`, the error classes and `statusOf` — used as they are; no error code is added.
- `defineRoutes` and `createApp` — *changed*: two more methods, `ownerRead` and `ownerChange` (below); the registry records which routes are owner-only. As built, `defineRoutes` (`http/routes.ts`) records a route with its kind, and `createApp` (`http/create-app.ts`) puts each route behind its gate in `gated()` and makes the list of registered routes, so both files change; the server's own app is `buildApp` of `app.ts`, which hands `createApp` the route sets of `appRouteSets`.
- `Actor`, `actorFromSession`, `authorise.owner` and `OwnerScope` (the owner's account and organisation) — used as they are; `authorise` gains four functions and the scope classes they return, in the same file. As built (`decisions.md`, entry [2026-12-11][n], point (3)) the `Actor` is `{ organisation, account: { id, role, isOwner, name, language }, session: { id, secondStepAt } }`, and `OwnerScope` is `{ organisation, account: { id } }`, a class whose constructor refuses every caller but `authorise`, with a `#` private field and `isOwnerScope` to tell a real one from a copy.
- `invitations.service` — *changed*: a new `inviteAccount` is what routes call to invite, and adds reopening a withdrawn practitioner, which the `sign-in` design leaves to this phase; `issueNewInvitation` returns the recipient beside the token. Its refusals are built already and stay: `ConflictError` for an account that is not `invited`, `EmailUnavailableError` for a corrected address that has an account, `NotFoundError` for an account the context cannot read. `createInvitedAccount(ctx, organisation, input, clock)` takes the organisation as a source, `{ organisation }`, beside the context.
- `sessions.service.deactivateAccount(ctx, accountId, clock)` — used as it is: the `sign-in` phase built it locking the account's row first, answering `NotFoundError` for an id the organisation does not have and `ConflictError` for the owner and for every state but `active`, and ending the account's open sessions in the same transaction (`decisions.md`, entry [2026-12-11][m], point (5)).
- `second-step.service.resetSecondStep(ctx, accountId, clock)` — used as it is.
- `accounts.data.ts` — *changed*: the reads and writes below.
- `GET /me` and `meResponseSchema` — *changed*: the answer gains the account's `id`, so the client home screen can ask for its own summary.
- `source-rules.ts` — *changed*: the rules below.
- `schema.ts`, `schema-checks.expected.ts`, `factories.ts`, `signInAs` — extended.
- Web: `SignedInLayout`, `guards.tsx`, `router.tsx` — *changed*: the navigation rail and each role's start page; `screens/home/` is removed. `apiRequest`, `useSubmit`, `ErrorNotice` with `Notice`, the `ui/` components and the session provider are used as they are; the component tests' `fakeApi` (`apps/web/test-support/fake-api.ts`) gains an answer for each new route.
- Browser tests: the `sign-in` phase's tests that end on the signed-in page end on the role's start page; `look.spec.ts` gains the practitioner screens and the client home screen.

## Approach options considered (M+ only)

**Where the owner check is made.**
*Chosen: two route-helper methods, `ownerRead` (GET only) and `ownerChange` (never GET),* that call `authorise.owner` or `authorise.ownerChange` before the handler and pass it the actor and the scope. The registry then knows every owner-only route, and the test of T7 reads the list from it rather than from a list someone must keep up to date.
*Rejected: each handler calling the check itself.* A new owner route without it would be found only by review, and the stale-code test would need a hand-kept list of routes.

**Where an owner action on a practitioner checks its target.**
*Chosen: every one of them starts with `accounts.requirePractitioner`,* which finds the id as a practitioner of the caller's organisation or throws `NotFoundError`, and every change of state is made only from the state it expects: one conditional update for a withdrawal and a reactivation, and for a deactivation the check the `sign-in` phase built under the account's row lock. A client's id can then never reach `deactivateAccount`, `issueNewInvitation` or `resetSecondStep` from a practitioner route.
*Rejected: relying on the state checks of the `sign-in` services.* They are written for either role, so a client's id would pass them.

**How the owner's team change names its client.**
*Chosen: the owner's team target is the `OwnerChangeScope` together with the client's id,* `{ owner, clientId }`. It goes only to the team read (`teamOf`) and the lock (`lockClient`); the lock checks that the id is a client of the organisation and returns a `LockedClient`, which is what the writes take, for the owner and the member alike. The overview is the one path to a client without team membership (Key rule 2), so its client id cannot come from a membership scope; the exception is visible in the types of the two functions that take it.
*Rejected: a further scope class for "a client the owner may change the team of".* It would hold an id that nothing else checks, for the two owner functions that use it.

**Proving that a failed audit entry undoes the change.**
*Chosen: the test takes away the application role's right to insert into `audit_log` through the owner connection, calls the owner's change on a connection already open, and gives the right back in a `finally`.* The failure is a real database refusal inside the real transaction.
*Rejected: a way to make `appendAuditEntry` fail that the server carries only for tests.*

## Approach

`people` is the new module: practitioners (owner), clients and their teams
(practitioners and owner), each as routes → services → data, with the team rule as
a pure function. It changes account states only through `accounts`, and writes
`team_memberships` and the audit log itself. The access module gains the four
remaining checks and every read of who is on a team, so the rule of an active
member is written once. The route helper gains the two owner methods. The web app
replaces the single signed-in page with each role's start page, adds the
practitioner screens and the navigation rail, and wraps every owner change in one
step that asks for a fresh code when the server answers `second_step_required`.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `apps/api/src/db/` — `schema.ts` (modified): `team_memberships`, `audit_log`; `migrations/` (new files): the generated one and a hand-written one for the grants and the trigger; `schema-checks.expected.ts` (modified).
  - `apps/api/src/access/` — `authorise.ts` (modified: the four functions and the scope classes); `access.rules.ts` (new); `membership.data.ts` (new).
  - `apps/api/src/http/routes.ts` and `create-app.ts` (modified) — `ownerRead`, `ownerChange`, and the registry's owner mark.
  - `apps/api/src/accounts/` — `accounts.data.ts`, `invitations.service.ts` (modified); `host.service.ts` (modified: reads `issueNewInvitation`'s new return); `sessions.service.ts` (used as built); `account.routes.ts`, `account.service.ts` (modified: `id` in the `GET /me` answer); `account-states.service.ts` (new): `requirePractitioner`, withdraw, reactivate.
  - `apps/api/src/audit/` (new) — `audit.data.ts`.
  - `apps/api/src/people/` (new) — `practitioners.routes.ts`, `practitioners.service.ts`; `clients.routes.ts`, `clients.service.ts`; `team-overview.routes.ts`; `teams.service.ts`, `teams.rules.ts`; `team-members.data.ts`.
  - `apps/api/src/app.ts` (modified) — the three route sets mounted, in `appRouteSets`; `app.int.test.ts` (modified), whose registry test lists every registered route.
  - `apps/api/test-support/` (modified) — `makeMembership`, `makeAuditEntry`; `signInAs` gains a practitioner on a given client's team; `source-rules.ts`.
  - `packages/shared/src/` — `people.ts` (new); `account.ts` (modified: `id` in the `/me` answer); the translation files.
  - `apps/web/src/` — `layouts/signed-in-layout.tsx`, `session/guards.tsx`, `router.tsx` (modified); `owner/use-owner-change.ts`, `owner/reconfirm-dialog.tsx` (new); `screens/clients/` (client list, create-client form, client summary with the team panel), `screens/practitioners/`, `screens/team-overview/`, `screens/client-home/` (new); `screens/home/` (deleted); `ui/navigation-rail.tsx` and `ui/email-not-sent.tsx` (new).
  - `e2e/` — `clients.spec.ts`, `practitioners.spec.ts`, `team-overview.spec.ts`, `client-home.spec.ts` (new); the `sign-in` phase's specs (`first-run.spec.ts`, `settings.spec.ts` and `password-reset.spec.ts` among them), `look.spec.ts` and `protected-addresses.json` (modified).
- **Abstraction layers:** routes → services (rules in `teams.rules.ts` and `access.rules.ts`) → data access, as conventions require. `audit` is infrastructure that `people` calls.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - A member's team change: route → `inOrganisation(actor)` → `authorise.clientAsPractitioner` → `teams.service` → `lockClient(scope)` → `membership.data.teamOf` → `teams.rules.canRemove` (removal) or `requirePractitioner` and the state (addition) → `team-members.data`.
  - An owner's team change: `ownerChange` → `authorise.ownerChange` → route → `inOrganisation(actor)` → `teams.service` → `lockClient({ owner, clientId })` → the same reads and checks → `team-members.data` → `appendAuditEntry` in the same transaction.
  - An invitation: route → `inOrganisation` → service → returns the token and the recipient → the route sends after the transaction and answers `{ emailSent }`.

## Proportionality (every design)

- **Surface area shipped:** about 75 files: some 30 in `apps/api` (2 tables, 17 routes, 5 services) with their tests, 25 in `apps/web` (5 screens, the rail, the owner-change step) with their tests, 2 in `packages/shared`, 4 new browser-test files.
- **Failure mode prevented:** a practitioner reaching a client whose team they are not on; the owner reaching a client by being the owner, or through a practitioner route given a client's id; a team left with nobody who can open the client's record because two colleagues removed each other; a membership's history rewritten; an owner change made from a stolen or unattended owner session; and an owner's team change with no trace in the audit log.
- **Cost-vs-value justification:** every route here is one the owner asked for (requirements 19 to 27), and the access check it completes is what every later feature about a client calls. The additions beyond a plain build are small: the two route-helper methods make the stale-code test read every owner route from the registry; `requirePractitioner` is one read in front of each owner action; the row lock is one statement against the failure the research probe showed without it; the trigger is a few lines against a rewritten history.

## Description (every design)

- `architecture/access.md` (declared in `cross-phase.md`) — the four further checks, the scopes, "active member", `ownerRead` and `ownerChange`, the owner's team target.
- `architecture/accounts.md` (declared in `cross-phase.md`) — withdrawal, reactivation, reopening a withdrawn practitioner, and `requirePractitioner`.
- `architecture/people.md` (new) — practitioners, clients, treatment teams, the team overview, the team rule and its lock.
- `architecture/data-isolation.md` (declared by the skeleton) — the two tables, their grants, the trigger, the role columns of the membership references.
- `architecture.md` (the map) — the People entry links its page; the Audit entry stays in the map.

The close writes them from the shipped code.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Access (`apps/api/src/access`).**
- `authorise.ts` holds the five scope classes beside the functions that make them: `ClientScope { clientId, viewer: 'team' | 'self' }`, `ClientTeamScope { clientId, practitionerId }`, `PractitionerScope { organisation, practitionerId }`, and `OwnerScope` and `OwnerChangeScope`, each with the owner's account id and organisation, as the `sign-in` phase built `OwnerScope`. The scopes a service invites or audits under — `PractitionerScope` and `OwnerChangeScope` — carry the organisation, as `OwnerScope` already does, because the organisation context holds no id a service can read and every insert names its organisation; the two client scopes do not need it — a write about a client takes the organisation's id from the `LockedClient` or the `NewClient` (below). Each constructor requires a value the file keeps to itself and does not export, so no other file can make a scope. `OwnerScope` as built also has a `#` private field and the check `isOwnerScope`, because a private constructor alone lets the compiler accept an object written out with the same fields; each scope class of this phase is guarded the same way, with a check of its own (`decisions.md`, entry [2026-12-11][n], point (3), and the bullet "From `[foundation/sign-in][task-11]`" of the open question on what the plans do not yet account for).
- `access.rules.ts` — `isFresh(secondStepAt, now)`: true when an authenticator code was accepted on the session no more than 15 minutes before `now`. `isAccountId(text)`: true for a UUID in its canonical lower-case form — the one shared check of "Answers for refused actions"; `accounts` and `people` may import it, as they may import `access`.
- `membership.data.ts` — every read of who is on a team, and the one place the conditions "open membership" (`ended_at is null`) and "active member" (open, and the practitioner's account `active`) are written: `isActiveMember(ctx, practitionerId, clientId)`, used only by `authorise`; `clientsOf(ctx, scope: PractitionerScope)` → the id, name and state of each client the practitioner is an active member of; `teamOf(ctx, target)` → the open members, each with membership id, practitioner id, name, role label and whether active, `target` being a `ClientScope`, a `ClientTeamScope` or the owner's team target; `allTeams(ctx, scope: OwnerScope)` → every client's id, name and open members in the same form, and whether any is active.
- `authorise.client(ctx, actor, clientId)` → `ClientScope`: `self` when the actor is that client; `team` when the actor is a practitioner and an active member; otherwise `NotFoundError` — for a text that `isAccountId` refuses, before any query. `authorise.clientAsPractitioner(ctx, actor, clientId)` → `ClientTeamScope`: the same check; the client themself gets `NotAllowedError`; any other client `NotFoundError`. `authorise.practitioner(actor)` → `PractitionerScope`, a client `NotAllowedError`. `authorise.ownerChange(actor, clock)` → `OwnerChangeScope`: `authorise.owner`'s check, then `SecondStepRequiredError` unless `isFresh(actor.session.secondStepAt, clock.now())` — the time is on the actor's session, which the gate reads from the session's row on every request. Being the owner satisfies none of the client checks.
- **A data function checks what it is handed.** Every data function of this phase that takes a scope, the owner's team target, a `LockedClient` or a `NewClient` checks it with that class's own check before it does anything else, and refuses a value that fails — a copy, a cast — with a plain error that holds no data. The compiler and the source rules already refuse such a value where they can see it; this is the guard that still stands where they cannot. The check of a team target (a `ClientScope`, a `ClientTeamScope` or the owner's team target) is one function of `access`, shared by `teamOf` and `lockClient`; it says which of the three it was handed, and `lockClient` refuses a `ClientScope`, which may read a team and never change one. `membership.data.ts` and `authorise.ts` therefore import each other, each using the other only inside functions (the owner's ruling, `decisions.md`, entry [2026-12-13][o]).
- **The owner's team target** is `{ owner: OwnerChangeScope, clientId }`: the one place a client's id travels beside a scope rather than in it (`cross-phase.md`, `authorise`). It is accepted only by `teamOf` and `lockClient`.
- **What may carry a client's id into a data function**: a scope; the owner's team target; a `LockedClient`, which `lockClient` makes from a `ClientTeamScope` or the owner's team target and which holds the client's id, the acting account's id (the practitioner's or the owner's) and the organisation's id as the locked row gives it; and a `NewClient`, which `inviteAccount` makes for the client it has just created and which holds that client's id and the organisation's id. `LockedClient` and `NewClient` are classes made unforgeable as the scopes are, each by a value its own file keeps to itself (`accounts.data.ts`, `invitations.service.ts`). Named exceptions, which take a plain account id: `isActiveMember`, which is the check itself and is called only by `authorise.ts`; and the account services that serve either role — `issueNewInvitation`, `deactivateAccount`, `resetSecondStep`, `withdraw`, `reactivate`, and the data writes `changeState` and `reopenPractitioner` — whose id comes only from a scope (`scope.clientId`) or from `requirePractitioner`'s result.

**Route helper (`apps/api/src/http/routes.ts`).** `ownerRead(path, handler(c, deps, actor, ownerScope))` registers a GET for a full session and calls `authorise.owner` before the handler; `ownerChange(method, path, handler(c, deps, actor, ownerChangeScope))` refuses GET at registration and calls `authorise.ownerChange(actor, deps.clock)` before the handler. The handler opens `inOrganisation(actor)` as every route does. Both record `owner: 'read' | 'change'` in the registry. As built, a route of a full session is handed `SignedInDependencies` — the database, the clock, the mailer, the queue, the settings and the log — and the list of registered routes, `{ method, path, kind }` for each, is made in `createApp`, which is where the mark is added.

**Accounts (`apps/api/src/accounts`).**
- `invitations.service.inviteAccount(ctx, organisation, { role, name, email, roleLabel?, language }, clock)` — `ctx` being an organisation context only, never the host context, under which the source alone would decide the organisation; `organisation` being the `OrganisationSource` the built `createInvitedAccount` takes, for which the calling service passes its scope — → `{ accountId, token, recipient }`, and for a client also a `NewClient` value that only this function returns: first reads, within the organisation, an account with that address; a `withdrawn` practitioner, invited again as a practitioner, is reopened — `invited`, with the new name, role label and language — and given a new link with the earlier ones ended; any other account found is `EmailUnavailableError`; otherwise `createInvitedAccount`, whose unique violation is `EmailUnavailableError`. Clients are never reopened. `issueNewInvitation(ctx, accountId, { correctedEmail? }, clock)` returns `{ token, recipient }`, the recipient being what this phase adds; on an account that is not `invited` it throws `ConflictError`; a corrected address that has an account, in the organisation or another, is `EmailUnavailableError`, as at creation — both refusals as the `sign-in` phase built them.
- `account-states.service.ts`: `requirePractitioner(ctx, id)` → the practitioner's id, name, email address, language, state and owner mark, or `NotFoundError` for a client's id, an unknown id, an id of another organisation or a text that `isAccountId` refuses; `withdraw(ctx, id, clock)` — `invited` to `withdrawn`, open invitation links ended at the clock's time, with the `endOpenInvitations(ctx, accountId, at)` the `sign-in` phase built; `reactivate(ctx, id, clock)` — `deactivated` to `active`, and the account's open password-reset and setup links ended at the clock's time with the built `endOpenPasswordResets` and `endOpenSecondStepLinks`, in the same transaction. Each change is one conditional update on the expected state; a target in another state is `ConflictError`.
- `sessions.service.deactivateAccount(ctx, accountId, clock)`, as the `sign-in` phase built it — `active` to `deactivated` with the account's row locked first (`ConflictError` for the owner and for any other state, `NotFoundError` for an id the organisation does not have), and all sessions ended, in the same transaction.
- `accounts.data.ts` gains: reads `listPractitioners(ctx, scope: OwnerScope)` (id, name, role label, email address, state, owner mark), `listActivePractitioners(ctx, scope: PractitionerScope)` (id, name, role label), `practitionerById(ctx, id)`, `accountByEmail(ctx, email)` (within the organisation, by row-level security), `clientSummaryFields(ctx, scope: ClientScope)` (name, state); writes `reopenPractitioner(ctx, id, { name, roleLabel, language })` (conditional on `withdrawn`), `changeState(ctx, id, from, to)` (conditional on `from`, returning); and `lockClient(ctx, target: ClientTeamScope | owner's team target)` → a `LockedClient` value only it returns, after `select … for update` on the client's row (`NotFoundError` when the id is not a client of the organisation, a text that `isAccountId` refuses included).

**Audit (`apps/api/src/audit/audit.data.ts`).** `appendAuditEntry(scope: OwnerChangeScope, ctx, entry, now)`, `entry` being `{ action: 'team_member_added' | 'team_member_removed', clientId, subjectId }`; inserts one row with the actor and the organisation from the scope; `created_at` is `now`, the injected clock's time that `teams.service` passes, as every other time the server stores — the column has no default, so the source rule on the database's clock holds here with no exception (`decisions.md`, entry [2026-12-11][c], which left the choice to this phase). No rule reads the column.

**People (`apps/api/src/people`).**
- `teams.rules.canRemove(team, practitionerId)` → `ok | not_member | last_active`: `team` is `teamOf`'s list; `last_active` when the removal would leave no active member.
- `team-members.data.ts` — `addMember(ctx, locked: LockedClient, practitionerId, now)`, with `added_by` the acting account the locked client holds; `endMember(ctx, locked, membershipId, now)` — `ended_at` and `ended_by` (the acting account) set on that membership of the locked client by one update `returning`; `addFirstMember(ctx, newClient: NewClient, scope: PractitionerScope, now)`, for the client just created. No function here takes a bare client id.
- `practitioners.service` (owner): `list(ctx, scope: OwnerScope)`; `invite(ctx, scope: OwnerChangeScope, input, clock)` → `inviteAccount` with role `practitioner`; and, each starting with `requirePractitioner` and refusing the owner's own id with `ConflictError`: `resendInvitation(…, id, { correctedEmail? })` → `issueNewInvitation`; `withdraw`; `deactivate` → `deactivateAccount`; `reactivate`; `resetSecondStep` — refuses an account that is not `active` (`ConflictError`), then `resetSecondStep`.
- `clients.service`: `list(ctx, scope: PractitionerScope)` → `clientsOf`; `create(ctx, scope: PractitionerScope, input, clock)` → `inviteAccount` with role `client` and `addFirstMember`, in the caller's one transaction; `summary(ctx, scope: ClientScope)` → `clientSummaryFields` and `teamOf`; `resendInvitation(ctx, scope: ClientTeamScope, { correctedEmail? })` → `issueNewInvitation`; `activePractitioners(ctx, scope: PractitionerScope)`.
- `teams.service`: for a member, `addMember(ctx, scope: ClientTeamScope, practitionerId, clock)` and `removeMember(…)`; for the owner, `ownerAddMember(ctx, scope: OwnerChangeScope, clientId, practitionerId, clock)` and `ownerRemoveMember(…)`, which make the owner's team target and append the audit entry, with the locked client's id, after the write returned its row; and `overview(ctx, scope: OwnerScope)` → `allTeams`. Each change reads the clock once, after the lock is held, and writes that one time on the membership and, for the owner, on the audit entry, so that two changes of one team are stamped in the order they are made. An addition: lock; `requirePractitioner` (`not_found`); not `active` or already in `teamOf` → `conflict`; write; a unique violation on `team_memberships_one_open` → `conflict`. A removal: lock; `teamOf`; `canRemove` — `not_member` → `not_found`, `last_active` → `conflict` on the member's path only; write.

**Answers for refused actions.** One rule, used by every route of this phase: an id that is not, within the caller's organisation, the kind the route is about — a client's id on a practitioner route, a practitioner's id on a client route, a client's id given as a practitioner to add, an unknown id, an id of another organisation, or a practitioner who is not a member when removing one — is `not_found`. A text that is not an id at all is such an id too. The shared schemas take ids as plain text, so one shared check — is this a UUID in its canonical lower-case form — is made on every id from a path or a body before any query and before any comparison of ids in code, and a text that fails it is `not_found`: a malformed id never reaches a `uuid` column, whose refusal no code turns into `not_found`, and no other spelling of an account's id (upper case, braces) passes a comparison in code that the database would then match — the owner's own id, for one. Where the check falls: on a route about one client it is the first thing `authorise.client` and `authorise.clientAsPractitioner` do, for every caller — to a client, a text that is not an id is another's record, which kinds A and B of the access matrix answer `not_found`; on an owner route the route helper has refused a caller who is not the owner before the handler reads any id, so that caller is `not_allowed` whatever the id; any other id from a path or a body — the practitioner to add or remove — is checked by the service that takes it, which runs after the access check. An action the target's state or the team does not allow — resending, correcting or withdrawing an invitation that is not open, deactivating an account that is not `active`, reactivating one that is not `deactivated`, resetting the second step of an account that is not `active`, the owner acting on their own account, adding a member who is already one or whose account is not `active`, removing the last active member — is `conflict`. An address that has an account is `email_unavailable`. The screens offer only the actions the shown state allows, so a `conflict` means the state changed after the page was loaded: the screen that sent the request shows that action's own text from the translation files and reloads what it shows.

**Invitations and email.** Every route that makes an invitation link — inviting a practitioner, creating a client, resending or correcting either kind — sends the email after `inOrganisation` has returned, awaits the send, and answers `{ emailSent }` with the created resource's id where there is one. A failed send leaves the invitation stored. The link is `linkTo(PUBLIC_BASE_URL, 'invitation', token)`.

**Routes** (under `/api`; every route is for a full session; kinds as in `cross-phase.md`, Routes and their access-matrix kind):

| Route | Kind | Answer |
|---|---|---|
| `GET /clients` | C | `{ clients: [{ id, name, state }] }` |
| `POST /clients` `{ name, email, language }` | C | 201 `{ id, emailSent }` |
| `GET /clients/:clientId` | A | `{ name, state, team: [{ id, name, roleLabel, active }] }` |
| `POST /clients/:clientId/invitation` `{ correctedEmail? }` | B | `{ emailSent }` |
| `POST /clients/:clientId/team-members` `{ practitionerId }` | B | 204 |
| `DELETE /clients/:clientId/team-members/:practitionerId` | B | 204 |
| `GET /active-practitioners` | C | `{ practitioners: [{ id, name, roleLabel }] }` |
| `GET /practitioners` | D, `ownerRead` | `{ practitioners: [{ id, name, roleLabel, email, state, isOwner }] }` |
| `POST /practitioners` `{ name, email, roleLabel, language }` | D, `ownerChange` | 201 `{ id, emailSent }` |
| `POST /practitioners/:id/invitation` `{ correctedEmail? }` | D, `ownerChange` | `{ emailSent }` |
| `POST /practitioners/:id/withdraw` | D, `ownerChange` | 204 |
| `POST /practitioners/:id/deactivate` | D, `ownerChange` | 204 |
| `POST /practitioners/:id/reactivate` | D, `ownerChange` | 204 |
| `POST /practitioners/:id/second-step/reset` | D, `ownerChange` | 204 |
| `GET /team-overview` | D, `ownerRead` | `{ clients: [{ id, name, team: [{ id, name, roleLabel, active }], noActiveMember }] }` |
| `POST /team-overview/:clientId/members` `{ practitionerId }` | D, `ownerChange` | 204 |
| `DELETE /team-overview/:clientId/members/:practitionerId` | D, `ownerChange` | 204 |

Every body and answer is a schema in `packages/shared/src/people.ts`, built from an allow-list of fields; in a client entry `id` is the client's account id, and in a team entry the practitioner's account id (the one the removal routes take), never the membership's; a name is the account's name as stored. The client summary's answer is the same for the team and for the client (it holds no internal note or report, because none exists yet).

**Source rules** (`test-support/source-rules.ts`), each failing the suite on a violation:
- `authorise.owner` and `authorise.ownerChange` are named only in `access/`, `http/routes.ts` and the re-confirmation route's file (`accounts/account.routes.ts`, which keeps its own `authorise.owner` as the `sign-in` phase built it).
- `people/practitioners.routes.ts` and `people/team-overview.routes.ts` register routes only with `ownerRead` and `ownerChange`.
- `appendAuditEntry` and `lockClient` are imported only by `people/teams.service.ts`; `team-members.data` only by `people/teams.service.ts` and `people/clients.service.ts`; `isActiveMember` only by `access/authorise.ts`.
- A database library is imported as a value only where a pool may be made: `pg` only under `apps/api/src/db`, and `drizzle-orm/node-postgres`, whose `drizzle` can make a pool from an address, only under `apps/api/src/db` and `apps/api/src/cli` (the migration command has it). Every form of import or re-export is a value import except a statement that begins `import type`; test files are left out. This answers the open question "Nothing stops a module outside `db` from making a database pool of its own", which was left for the next phase that adds a module, for those two libraries; a pool made through another package would still pass.
- The account functions that take a bare account id are imported outside `accounts/` only by the service that puts a check in front of them: `deactivateAccount`, `resetSecondStep`, `withdraw` and `reactivate` only by `people/practitioners.service.ts`, `issueNewInvitation` only by `people/practitioners.service.ts` and `people/clients.service.ts`, and `changeState` and `reopenPractitioner` by no file outside `accounts/`. The `audit_log` table of `db/schema.ts` is named only by `audit/audit.data.ts`.
- The two rules `cross-phase.md` names for scopes — no cast to a scope class, no scope made outside `access` — are built in this phase: the `sign-in` phase built `OwnerScope` with its run-time guards and no source rule for it (the rules as built end at rule 15). They cover `OwnerScope` and the four new scope classes, and extend to `LockedClient` and `NewClient`: no cast to either, and neither made outside its own file. Like the built rule on `as Actor`, they leave test files out: the re-confirmation route's test casts an object to `OwnerScope` to show that it is refused.

**Web app.**
- `/` sends a practitioner to `/clients` and shows a client the client home screen. Practitioner addresses: `/clients`, `/clients/:clientId`; the owner's also `/practitioners` and `/team-overview`. A guard shows a page only to the role it is for; the server refuses regardless.
- `SignedInLayout`: the top bar (name, settings, sign-out) for everyone; for a practitioner also the navigation rail (clients; for the owner, practitioners and team overview), which at phone width becomes a bar across the top of the content.
- `useOwnerChange(action)` runs an owner change; on `second_step_required` it opens `ReconfirmDialog`, which posts the code to `POST /me/reconfirm` and, when that succeeds, runs the change once more. `code_not_accepted` shows its text in the dialog; `not_signed_in` hands over to the session provider, whose guard shows sign-in.
- `EmailNotSent` shows, after an answer with `emailSent: false`, that the email was not sent and a button that resends it.
- Client home: greets the client by name, shows their team from `GET /clients/:id` with the id from `/me`; settings and sign-out are the top bar's, as for every role.
- Every form keeps what was typed when saving fails; every text comes from the translation files.

**Test support.** `makeMembership(client, practitioner, { endedAt? })`, `makeAuditEntry`; `signInAs` gains a practitioner on a given client's team and a practitioner not on it, so each test can build the access matrix's callers. Every `/practitioners/:id/…` route and both owner team-change routes are tested with a client's id, an unknown id, an id of another organisation and a text that is not a canonical lower-case UUID, each answered `not_found` with nothing changed.

## Data model

The two tables of `cross-phase.md` (Design, Data model), with what the research
probe showed a role-carrying reference needs:

- `team_memberships` — `organisation_id`, `id`, `client_account_id`, `client_role` (`text not null default 'client'`, checked to equal `'client'`), `practitioner_account_id`, `practitioner_role` (`text not null default 'practitioner'`, checked to equal `'practitioner'`), `started_at`, `ended_at`, `added_by`, `ended_by`. Checks: `ended_at` and `ended_by` are both null or both set, and `ended_at` is not before `started_at`. Foreign keys, each named in the schema so that no name is cut at 63 characters (spec, Research findings): `team_memberships_client_fk` on (`organisation_id`, `client_account_id`, `client_role`) and `team_memberships_practitioner_fk` on (`organisation_id`, `practitioner_account_id`, `practitioner_role`), both to `accounts` (`organisation_id`, `id`, `role`); `team_memberships_added_by_fk` and `team_memberships_ended_by_fk` on (`organisation_id`, `added_by` / `ended_by`) to `accounts` (`organisation_id`, `id`). The partial unique index `team_memberships_one_open` on (`client_account_id`, `practitioner_account_id`) where `ended_at is null`. A trigger, in the hand-written migration, refuses any update of a membership that has already ended, so an end is written once and never moved or undone.
- `audit_log` — `organisation_id`, `id`, `action` (text), `actor_account_id`, `client_account_id` (nullable), `subject_account_id` (nullable), `created_at` (not null, no default: the server writes it from its clock). Foreign keys on (`organisation_id`, each account column) to `accounts` (`organisation_id`, `id`), named as above.
- Both carry `isolationPolicy('isolation', organisation_id)`. Grants, in the hand-written migration: on `team_memberships` select, insert, and update of `ended_at` and `ended_by`; on `audit_log` select and insert; nothing else. The schema checks' expected description gains both, with these grants, and the trigger's function: as built, `ExpectedSchema` lists exceptions, table grants, column grants and functions and has no place for a trigger, and the checks report every function in `public` that is not on the list. A test as the application role shows an ended membership cannot be changed, which is what shows the trigger is there. The case the `sign-in` phase left in `migrations.test.ts` compares the schema with the last migration's snapshot and expects nothing new, so each new migration, the hand-written one too, comes with its journal entry and its snapshot, as every migration so far does.

## External-system contracts (only when integrating new external systems)

None: this phase adds no external system and no dependency.

## Failure modes

- **Two members remove each other at once.** Both lock the client's row first; the second reads after the first has committed and is refused (spec, Research findings). A test runs the two at once.
- **Two requests add the same practitioner at once.** The lock serialises them; the partial unique index refuses the second if anything else gets past it, and its violation is `conflict`.
- **A practitioner is deactivated while on teams.** Their memberships stay open; they stop counting as active; a client left with no active member is marked in the overview, and the owner adds someone. Deactivation does not take the client's lock, so a member's own removal at the same moment can also leave a team with no active member; the overview's mark covers that case too. A deactivation ends the account's sessions and, as the `sign-in` phase built it, leaves its open password-reset and setup links, which that phase refuses while the account is not `active`. A reactivation ends them: a link sent before the deactivation would otherwise work again within its hour, and a setup link gives a session without asking for the password — whoever holds the old email could take the account the moment the owner lets it back in. After a reactivation the practitioner signs in, or asks for a new link.
- **A route about a client forgets its scope.** A data function about one client takes its client's id from a scope, the owner's team target, a `LockedClient` or a `NewClient`, never as a separate argument; the named exceptions under Access take an account id only from a scope or from `requirePractitioner`. The types hold the scopes and the unforgeable values; the source rules hold who may make them and who may call `isActiveMember` and `lockClient`; the tests of every route with a client's id, an unknown id, an id of another organisation and a text that is not a canonical lower-case UUID hold the exceptions.
- **A practitioner route is given a client's id.** `requirePractitioner` answers `not_found` before any service of the `sign-in` phase is called.
- **An owner route is registered without the owner check.** The owner's route files may register only with `ownerRead` or `ownerChange`; the source rule keeps the two check names out of handlers; the stale-code test reads every `ownerChange` route from the registry.
- **A stolen owner session.** Reads only; every change needs a fresh code, and five wrong codes end the session.
- **The audit entry cannot be written.** It is in the change's transaction; the change rolls back.
- **The invitation email fails.** The invitation stays; the answer says `emailSent: false`; the screen offers to send it again.
- **An address belongs to another organisation.** `email_unavailable`, the same answer as for one in the caller's own organisation that is not a withdrawn practitioner.

## Verification ground truth

**The look of the practitioner screens and the client home screen (requirement 33).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at 1280 and 390 pixels wide when the check runs. Binding: the elements of `cross-phase.md` (Design, Verification ground truth), whose readings this phase does not restate — on every screen the text, the secondary button, the panel and the page heading, the brand colour on the top bar, and the brand token on the primary button where the screen has one — the client list gets its first with "create a client", and the client home screen has none; on the practitioner screens also the top bar's height (60px at 1280 wide) and the navigation rail (white, 84px wide on the left at 1280 wide; a horizontal bar across the top of the content at 390 wide). Incidental: the rail's entries, their icons and their order, and everything else of the layout — the concept's screens are not these screens. The check is a per-task one: on the task that builds the practitioner layout and extends `look.spec.ts`; on the task that adds "create a client", for the primary button alone; and on the task that builds the client home screen, on the token elements it holds. The spec's close-level line stays `none`.

## Open questions (linked from open-questions.md)

None of this phase's own.
