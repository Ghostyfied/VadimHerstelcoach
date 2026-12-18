# Spec: chat

## Problem
A client and their treatment team have no way to talk inside the app, so questions about a training, pain or the plan go through WhatsApp or the phone, outside the record and outside the team's view — principle 5 of `.ndf/project/project.md` asks for one safe, structured channel instead. Practitioners cannot see from the client list that a client has asked something, cannot nudge a client who has stopped logging, and clients cannot see when their practitioners are usually around. Version one's scope asks for one chat per client shared with the whole treatment team, an inactivity reminder message that marks the client "reminded", and online hours per practitioner shown to clients as information only (`docs/01-product-definition.md`, section 4; S7, S8, S16).

## Requirements (P1)

**The conversation**
1. Each client has one conversation, shared by the client and every active member of their treatment team. A member reads the whole conversation, including messages written before they joined the team; a member whose membership has ended no longer reaches it (S7). The owner reaches a client's conversation only as a member of that client's team (Key rule 2).
2. The client and each active team member can send a message: text of 1 to 2000 characters that is not only white space, stored as written, line breaks kept, with no formatting. A message stores its author, the author's role at the moment of sending (the client, or the practitioner's role label), and when it was sent. Every message is shown with its author's name, that role and its time (S7).
3. A sent message is final: nothing changes or deletes it, and its row has no update or delete grant (`decisions.md` [2026-12-18][a] (5); Key rule 3).
4. The client can send whatever the state of their trajectory — planned, running, ended or none (decision 18). The team can send to a client whose account is invited or active; for a withdrawn or deactivated client the conversation stays readable to the team and sending a new message is `conflict`, nothing stored (a repeated id is answered by requirement 5 first).
5. A send — a message or a reminder — carries an id chosen by the screen, and that id is looked up before any other check. When the client's conversation already holds a message with that id from the same author, of the same kind (message or reminder) and with the same text, the send stores nothing and answers that message as stored, whatever has changed since — the client's account state, the trajectory, whether the client is reminded — so a repeated send after a lost answer never doubles a message and never turns into a refusal. The same id with another text, another kind or another author is `conflict`, nothing stored. Only a send with a new id goes on to the checks of requirements 2, 4 and 12.
6. A conversation is answered whole, oldest first, when it is opened (`decisions.md` [2026-12-18][a] (6)). While it is open and the page is visible, the screen asks for messages newer than the newest it holds about every 15 seconds and adds them, without the person doing anything; the sender's own message appears as soon as it is stored.

**For the team**
7. A message from the client is an open item for the client's treatment team when it was sent after the client's handled time, or when the client has no handled time, through `client-overview`'s mechanism (`client-overview` spec, requirement 1; `.ndf/project/conventions.md`, Open items and "handled"). A message from a team member is never an open item. Marking the client handled clears it with the other open items the member's screen showed. Like every open item, it is worked out only for a client whose account is active.
8. An open message shows its sender's name, when it was sent, and its first 100 characters; it links to the client's conversation. The client list's count of open items counts it.
9. The client's activity feed gains each message from the client (when, and its first 100 characters) and each reminder (who sent it, when).

**The reminder**
10. While the "nothing logged" signal is on for a client (`client-overview` spec, requirement 5) and the client is not reminded (requirement 11), a team member sees "Send reminder" in the client's conversation and beside the signal on the client's page. It puts the reminder text into the message box: a text from the translation files in the client's chosen language, addressing the client by name; the member can change it, then sends it as a reminder (`decisions.md` [2026-12-18][a] (3)). The client sees it as an ordinary message from that member.
11. A client is **reminded** while a reminder has been sent to them after their newest logged training, or, when they have logged none, at any time. Being reminded is worked out from the stored messages and trainings whenever it is read, never stored as a flag. The client list's row and the client's page show "Reminded by <name> on <date>" while it holds, and the conversation shows "Reminder sent" in place of the button. It ends when the client logs a training (`decisions.md` [2026-12-18][a] (4)).
12. Sending a reminder with a new id while the "nothing logged" signal is off, or while the client is already reminded, is `conflict`, and nothing is stored. At most one reminder is stored for a client between two of their logged trainings (or before their first), also when two team members send one at the same moment: one is stored and the other is `conflict`.

**For the client**
13. The client's screens gain a tab bar with two tabs, Today and Chat; the today screen still reaches today's workout in at most two taps from opening the app (S18, criterion 3). The Chat tab shows a mark while a team member has sent a message after the time the client last had the conversation open; opening the conversation clears the mark, for that client only (S16).
14. The client's conversation shows, above the messages, the online hours of each active member of their team: name, role label, and the times of each weekday, with "online now" beside a member when the present moment, in the organisation's time zone, falls within one of their times. It shows no expected reply time and sends no automatic reply (decision 17).

**Online hours**
15. Each practitioner, the owner included, sets their own online hours on their own settings page: for each weekday, none, one or several from–to times, in hours and minutes of the organisation's time zone (`decisions.md` [2026-12-18][a] (2)). A time's start is before its end, within one day; the times of one weekday do not overlap; at most 6 times per weekday. Saving replaces the practitioner's whole week; an invalid week is `invalid_input` and nothing changes. Only the practitioner changes their own hours.
16. The team's conversation of a client shows the same online hours of the team as the client sees (requirement 14).

**Access, isolation and the record**
17. Every route of this feature answers the callers its kind lists in `.ndf/project/testing.md`'s access matrix: reading a client's conversation and sending to it are kind A; sending a reminder is kind B; marking the conversation seen is the client's own action (kind E, as `schema-and-training` adds it); reading and saving one's own online hours is kind C (a practitioner's own settings). A refused call changes nothing. Who reaches each route is decided by the shared access functions in `apps/api/src/access/` (Key rule 2).
18. A response to the client is built from an allow-list of fields; it holds no internal note or internal report, and does not say which of the team's messages were reminders.
19. Every table this feature adds stores `organisation_id`, carries the organisation policy, and is reached only through the organisation's database context; each data module has a test showing a second organisation's rows, and a second client's of the same organisation, can be neither read nor changed (Key rule 1). The messages table joins the honest-record scan's list of client-record tables (`.ndf/project/testing.md`, Other required tests).
20. Application logs and error answers never contain a message's text (Key rule 5); no email is sent for a message.
21. Every text the screens show, the reminder text included, comes from the Dutch and English translation files; a message's text is stored once, with no translation field (Key rule 6). The client's screens are designed for a phone and laid out wider on a PC; the practitioner's screens are designed for a PC and usable on a phone (`.ndf/project/conventions.md`, Interface).

## Requirements (P2 — nice-to-have)
None.

## Out of scope
- Quick replies (`decisions.md` [2026-12-18][a] (1); `.ndf/project/project.md`, Out of scope).
- Changing or deleting a sent message.
- Pictures, files or videos in a message; execution videos are `execution-videos`.
- Read receipts, a per-practitioner unread state, typing indicators, and searching a conversation.
- Push notifications, notification emails, an automatic reply outside online hours, and an expected reply time.
- The newest team message on the client's today screen, and messages in the today screen's list of what changed; the Chat tab's mark is how a client learns of a message.
- A reminder sent by a scheduled job: a reminder is always sent by a team member.
- Paging through a long conversation (`decisions.md` [2026-12-18][a] (6)).
- Internal notes between practitioners: `reports-and-record`.

## Success criteria
- A client and two members of their team see the same conversation with each message's author, role and time; a member added to the team later sees the earlier messages; a member whose membership ended, a practitioner not on the team and the owner not on the team are answered `not_found` (requirements 1, 2, 17).
- A message of 2000 characters is stored; one of 2001 characters, an empty one and one of only spaces are `invalid_input`; line breaks come back as sent (requirement 2).
- The data-access layer holds no update or delete of messages and the database grants none; the honest-record scan lists the messages table (requirements 3, 19).
- A client whose trajectory has ended sends a message and it is stored; the team's send to a withdrawn client is `conflict` and the conversation stays readable (requirement 4).
- Sending the same id twice stores one message and answers it both times; a reminder whose answer was lost, sent again with the same id after the client became reminded, answers the stored reminder; a message repeated after the client was withdrawn answers the stored message; the same id with another text, another kind or from another author is `conflict` (requirements 4, 5, 12).
- A browser test: the client sends a message; a team member's open conversation shows it within 20 seconds without reloading (requirement 6).
- A client's message sent after the handled time is an open item with sender, time and its first 100 characters, counted on the client list; a team member's message is not; "Handled" clears it; for an invited client it is not an open item (requirements 7, 8).
- The feed lists the client's message and a reminder with who and when (requirement 9).
- With "nothing logged" on, "Send reminder" fills the message box with the client's-language text and name; after sending, the row and page show "Reminded by <name> on <date>" and the button reads "Reminder sent"; after the client logs a training, the mark is gone; a second reminder with a new id before that, or one while the signal is off, is `conflict` with nothing stored; two reminders sent at the same moment store one and the other is `conflict`; the client's answer does not mark it as a reminder (requirements 10–12, 18).
- The client's tab bar shows Today and Chat; a team message puts a mark on Chat; opening the conversation clears it for the client only; today's workout is reached in at most two taps (requirement 13).
- A practitioner saves Monday 09:00–10:00 and 17:00–18:00; the client's conversation shows both, and "online now" at 09:30 on a Monday in the organisation's time zone and not at 10:30; overlapping times, an end not after the start, and a seventh time on a day are `invalid_input` with nothing changed (requirements 14–16).
- Each route answers its access-matrix callers, and a refused call changes nothing (requirement 17).
- Each data module's isolation test refuses a second organisation's and a second client's rows (requirement 19).
- Captured logs of sending, reading and refusing hold no message text (requirement 20).
- Every new screen text has a Dutch and an English entry, and the reminder text is the client's language (requirement 21).

**Verification:** automated test — the browser test of the client's and the team's conversation (requirements 6, 10–13), run by `pnpm e2e` as `.ndf/project/testing.md` sets.

## Open questions (linked from open-questions.md)
None yet.

## Assumptions (M+ only)
- **The practice is small and conversations are modest** (the owner confirmed, `decisions.md` [2026-12-18][a] (6)): about 10 clients, so a conversation is loaded whole and the open screen asks for newer messages every 15 seconds. If the practice grew to hundreds of clients or conversations of thousands of messages, the plan would need paging and another way of refreshing.
- **`schema-and-training` and `client-overview` are built first, as planned.** This feature relies on their planned contracts — `authorise.clientSelf` and kind E, the client's today screen, logged trainings and their logged time, open items as a union by kind with the provider shape `{ kind, id, itemTime, morePain? }`, the handled time, the "nothing logged" signal, the client list's rows, the client's page and the feed. Each is re-checked against the built code before `/implement` starts.
- The reminder text addresses the client by the name stored on their account, as the client's greeting does today.

## Research findings (when Research ran)
Taken against `main` at `e27cc46` and the sister plans as pushed (`origin/feature/schema-and-training` at `4478d2e`, `origin/feature/client-overview` at `226b805`), 2026-12-18.
- **The team with names and role labels is already readable.** `apps/api/src/access/membership.data.ts#teamOf(ctx, target: ClientScope | ClientTeamScope | OwnerTeamTarget)` answers the open members of a client's team, by name, each `{ membershipId, practitionerId, name, roleLabel, active }` (read of the source). Any module may import `access` (`apps/api/test-support/source-rules.ts`, `directions`).
- **A client already reaches their own client routes through kind A.** `authorise.client` answers a `ClientScope` with viewer `team` or `self`; `GET /clients/:clientId` serves the client their own record this way (`apps/api/src/people/clients.routes.ts`, read of the source).
- **Kind E is added to `.ndf/project/testing.md` by `schema-and-training`, at build time.** Its design names that write (Description: "a task of this feature also writes `.ndf/project/testing.md` (access matrix: kind E …)"), and its tasks add the kind E callers to `apps/api/test-support/route-tests.ts`; today's `testing.md` holds kinds A to D only (read of both).
- **A client's row lock is the team service's alone.** `apps/api/test-support/source-rules.ts#mayNameLockClient` lists only `accounts/accounts.data.ts` and `people/teams.service.ts` (rule 21).
- **Drizzle 0.45.4 offers a partial unique index with expressions, and `nulls not distinct` only on a unique constraint.** The installed `pg-core/indexes.d.ts` has `on(…columns | SQL)` and `where(condition)`; `nullsNotDistinct()` is in `pg-core/unique-constraint.d.ts` only. `pg-core/columns/time` exists. The local server is PostgreSQL 16.15 (`psql --version`).
- **Text limits have a precedent.** `packages/shared/src/library.ts#storableText(maxLength)` (file-local) is `z.string().max(maxLength)` refusing ill-formed text and the null character; exercise instructions are 1 to 2000 with line breaks kept (`library.test.ts`), and the database checks `char_length(...) between 1 and 2000` (`apps/api/src/db/schema.ts`, `exercises`). Zod counts UTF-16 code units and `char_length` counts code points: a probe printed `'abc😀'.length` as 5 and its code points as 4, so the shared schema's limit is the stricter one.
- **The organisation's weekday and time of day come from `Intl`.** A probe of `Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })` gave Mon 09:30 for `2026-12-21T08:30:00.000Z`, Mon 00:30 for `2026-12-20T23:30:00.000Z`, and Sun 01:59 then Sun 03:00 across the spring clock change (`2026-03-29T00:59Z`, `01:00Z`). The probe ran on Node v22.23.5 in this container, not the project's Node 24; `Intl` is the same API there, to be confirmed by the tests at build.
- **A repeated check already exists in the web app.** `apps/web/src/screens/library/exercise-page.tsx#ExercisePage` asks again 5 seconds after each check ends (`preparingCheckMs`), with `useLoaded`'s `load({ quiet: true })` and a `setTimeout` chain cleaned up on unmount. `useLoaded` replaces the whole value on each answer and keeps only the latest request's answer (`apps/web/src/session/use-loaded.ts`). Nothing reads `document.visibilityState` today.
- **The client has no navigation.** `StartPage` (`apps/web/src/session/guards.tsx`) renders `ClientHomePage` for a client; `RequireRole` knows only the audiences `practitioner` and `owner`; `SignedInLayout` draws the `NavigationRail` for practitioners only. `SettingsPage` does not read the role.
- **Bodies are limited to 100 kilobytes** (`apps/api/src/http/create-app.ts`, `maxBodyBytes`), answered `invalid_input` above it; one route parses a query with a shared strict schema (`apps/api/src/library/exercises.routes.ts#listQuery`).
- **Tests.** The server's time is a `TestClock` with `advance(ms)` (`apps/api/test-support/clock.ts`); two requests at once are tested with `Promise.allSettled` (`apps/api/src/accounts/invitations.service.int.test.ts`). The browser tests seed through the database factories, switch users by signing out and in on one page, and use no second browser context and no `page.clock` (`e2e/fixtures.ts`, `e2e/clients.spec.ts`).

## Impact analysis (brownfield only)
Files and modules affected, from a search of the built code on `main` (`e27cc46`) for the symbols named, and of the two sister plans for the planned ones:
- **Server, new:** a `chat` module under `apps/api/src/` (routes, services, data, rules); the database schema `apps/api/src/db/schema.ts` and two migrations after those the sister features add; the grants list `apps/api/src/db/schema-checks.expected.ts` and the catalogue `apps/api/test-support/schema-catalogue.ts`.
- **Server, modified:** `apps/api/src/app.ts` (`appRouteSets` gains the chat routes); `apps/api/test-support/source-rules.ts` (`directions` gains `chat`, with its row in `app.ts` and `server.ts`) and `apps/api/src/source-rules.test.ts`; `apps/api/src/http/session-kinds.int.test.ts` and `apps/api/src/http/owner-routes.int.test.ts`, which walk every registered route; the planned `overview` module of `client-overview` (open items, signals and feed gain messages and the reminder).
- **Shared:** `packages/shared/src/` gains the chat contracts; `packages/shared/src/translations/en.json` and `nl.json` gain the chat, reminder, online-hours and tab texts.
- **Web, modified:** `apps/web/src/router.tsx` and `apps/web/src/router.test.tsx` (the client's chat address and the team's); `apps/web/src/screens/client-home/client-home-page.tsx` and `apps/web/src/session/guards.tsx` (the client's tab bar around the today screen); `apps/web/src/screens/settings/settings-page.tsx` (online hours, practitioners only); the planned client page and client list of `client-overview`.
- **Browser tests:** `e2e/settings.spec.ts`, `e2e/protected-addresses.json`, and a new chat spec.
- **Existing tests covering the affected code:** the route-walking tests above, the router test, the settings browser test, and the source-rules and schema-checks tests. The client's today screen and the client page are covered by the sister features' planned tests, not yet built.
- **Gaps:** none in built code; the planned surfaces are re-checked when built (Assumptions).
- **Names searched:** `authorise.client`, `apps/api/src/access/authorise.ts`, `appRouteSets`, `apps/api/src/app.ts`, `directions`, `apps/api/test-support/source-rules.ts`, `expectedSchema`, `apps/api/src/db/schema-checks.expected.ts`, `apps/api/src/db/schema.ts`, `SettingsPage`, `apps/web/src/screens/settings/settings-page.tsx`, `ClientHomePage`, `apps/web/src/screens/client-home/client-home-page.tsx`, `apps/web/src/router.tsx`, `e2e/protected-addresses.json`. The feature's records (`decisions.md`, `open-questions.md`) hold no entry naming them: None.

## Brownfield notes (only when modifying an existing system)
- A route about one client calls `authorise.client` (kind A) or `authorise.clientAsPractitioner` (kind B) inside `db.inOrganisation`, as `apps/api/src/people/clients.routes.ts` does; the owner gets no way in through ownership (`reachOf`).
- Grants are hand-written SQL in a grants migration after the table migration, and every grant is listed in `apps/api/src/db/schema-checks.expected.ts`.
- `accounts.role_label` (`physio`, `strength_trainer`, `technique_analyst`) is shown through `roleLabels.*` translations; a practitioner's display name is `accounts.name`.
- Logs are written through `apps/api/src/log.ts`; errors are logged by class and code only, never their message.
- Open items join `client-overview`'s mechanism and do not invent their own unread state (`.ndf/project/conventions.md`, Open items and "handled"); a module that makes open items answers the provider shape and does not import `overview` (`client-overview` `decisions.md` [2026-12-17][b] (7)).
- Time comes from the injected `Clock` (`apps/api/src/clock.ts`); days and times of day are those of the organisation's time zone.
