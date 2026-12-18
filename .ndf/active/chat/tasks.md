# Tasks: chat

Built after `schema-and-training` and `client-overview` are built and merged into `main` (spec, Assumptions): tasks 6, 7, 8, 10 and 11 use their contracts (`authorise.clientSelf` and `ClientSelfScope`, `organisationTimeZone`, `trainingTallyOf`, the `overview` module and `packages/shared/src/overview.ts`, the client's today screen, client page and client list). The first task re-checks each of them against the built code before it starts; a contract that differs is a plan correction, not something to work around.

## Backward-traceability tables (M+ only)
**Coverage map: spec P1 requirements → tasks**
| Requirement | Task(s) |
|---|---|
| 1 — one conversation, the team's members, the owner only as a member | 5, 6 |
| 2 — text of 1 to 2000 code points, author, role, time | 1, 2, 6, 9 |
| 3 — final once sent | 2, 5 |
| 4 — who may send, the client's state, the send cap | 6, 8 |
| 5 — the request id, looked up first | 5, 6, 8 |
| 6 — answered whole, asked again every 15 seconds while visible | 6, 9, 13 |
| 7 — a client's message is an open item | 7 |
| 8 — the open item's preview and count | 3, 7 |
| 9 — the feed | 7, 8 |
| 10 — "Send reminder" fills the box | 8, 11 |
| 11 — reminded, worked out on read | 8, 11 |
| 12 — one reminder per round, also at once | 2, 8 |
| 13 — the tab bar and the Chat mark | 5, 6, 10 |
| 14 — the team's online hours and "online now" in the client's conversation | 3, 4, 6, 9 |
| 15 — setting one's own online hours | 1, 4, 12 |
| 16 — the team sees the same hours | 6, 11 |
| 17 — every route's callers | 4, 6, 8 |
| 18 — the client's allow-listed answer, no reminder flag | 3, 6 |
| 19 — isolation and the honest-record scan | 2, 4, 5 |
| 20 — no message text in logs or error answers | 6, 8 |
| 21 — translations and screen layout | 9, 10, 11, 12 |

**Design-stage verification map: V-fixtures → tasks**
| V-fixture | Task |
|---|---|
| None — the design declares no V-fixtures | — |

**Design-component → tasks**
| Component | Task(s) |
|---|---|
| `packages/shared/src/chat.ts` | 1 |
| `chat_messages`, `chat_reads`, `online_hours`, grants, migrations | 2 |
| `chat/chat.rules.ts` | 3 |
| `chat/online-hours.data.ts`, `online-hours.service.ts`, `online-hours.routes.ts` | 4 |
| `chat/messages.data.ts`, `chat/chat-reads.data.ts`, `accounts.data.ts#clientChatFactsOf` | 5, 7, 8 |
| `chat/chat.service.ts`, `chat/chat.routes.ts` | 6 |
| `overview` open items and feed, `trainingTallyOf.newestTrainingId` | 7 |
| `overview/reminders.service.ts`, `reminders.routes.ts`, reminded state | 8 |
| `usePolling`, `Conversation`, `TeamHours` | 9 |
| `ClientTabBar`, the client's chat page, `Audience` `client` | 10 |
| The team's chat page, the client page and client list | 11 |
| `OnlineHoursForm` | 12 |
| `e2e/chat.spec.ts`, `e2e/fixtures.ts`, testing.md, conventions.md | 13 |

---

## Task 1: Shared chat contracts

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `packages/shared/src/chat.ts` (new)
- `packages/shared/src/chat.test.ts` (new)
- `packages/shared/src/index.ts` (modified — exports the chat contracts)

**Acceptance criteria:**
- Before any code: each planned contract this feature uses — `authorise.clientSelf` and `ClientSelfScope`, `organisationTimeZone`, `trainingTallyOf`, the `overview` provider shape and `ClientOverview`, the client's today screen, client page and client list — is found in the built code with the shape `design.md` names; a difference stops the run for a plan correction.
- `messageTextSchema` accepts 1 to 2000 code points (2000 letters; 1999 letters and an emoji, 2001 UTF-16 units), refuses 2001, the empty text, white space only and a null character, and keeps line breaks as written.
- `sendMessageRequestSchema` and `reminderRequestSchema` are strict objects of `requestId` (`z.uuid()`) and `text`; an extra key is refused.
- `OnlineWeek` accepts a week with no times, Monday 09:00–10:00 and 17:00–18:00, a time ending at 24:00 and two times where one ends as the next starts; it refuses overlapping times, an end not after its start, a seventh time on a day, a time outside `HH:MM`, a missing or extra weekday key, and times out of order.
- `ClientChatView` has no key that says a message was a reminder; `TeamChatView` has `reminder` per message and the client's `name` and `language`; `chatReadRequestSchema` accepts `YYYY-MM-DDTHH:mm:ss.SSSZ` only.

**Test plan:**
- Unit tests in `chat.test.ts` for each schema's accepted and refused cases above, with request ids from `crypto.randomUUID()` (`open-questions.md`, parked design notes).

---

## Task 2: The chat tables, their grants and the honest-record scan

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/schema.ts` (modified)
- `apps/api/src/db/migrations/` (new — two migrations numbered after `client-overview`'s: the generated tables, then the hand-written grants, with their journal entries)
- `apps/api/src/db/schema-checks.expected.ts` (modified)
- `apps/api/test-support/schema-catalogue.ts` (modified)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified — the honest-record scan's list gains `chat_messages`)
- `apps/api/test-support/factories.ts` (modified — a chat message and an online-hours week)

**Acceptance criteria:**
- `chat_messages`, `chat_reads` and `online_hours` exist as `design.md`'s Data model lays them out, each with `organisation_id`, `isolationPolicy` and row-level security, and the composite references to `accounts`.
- The database refuses: a text of 2001 characters or of none; an `author_role` outside the four; a client author with a team role or a team author with the role `client`; a reminder without a round or a message with one; a reminder from the client; a second row with the same (organisation, client, request id); a second reminder with the same (organisation, client, round).
- The grants are `SELECT`, `INSERT` on `chat_messages`; `SELECT`, `INSERT`, `UPDATE (read_up_to)` on `chat_reads`; `SELECT`, `INSERT`, `UPDATE (week, changed_at)` on `online_hours`; no `DELETE` anywhere; the schema checks pass with the new expected schema.
- The honest-record scan lists `chat_messages`, and its list of allowed removals is unchanged.

**Test plan:**
- The existing schema-checks and source-rules tests, extended; an integration test that inserts the refused rows above as the application role and sees each refused, and that a second organisation's rows are invisible.

---

## Task 3: The chat rules

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/api/src/chat/chat.rules.ts` (new)
- `apps/api/src/chat/chat.rules.test.ts` (new)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified — the directions table gains `chat`, which may import `db`, `access`, `http` and `accounts`, and neither `overview` nor `training`; the `app.ts` and `server.ts` rows name it; rule 9 gains `chat/`)

**Acceptance criteria:**
- `isOnlineNow` with Monday 09:00–10:00 in `Europe/Amsterdam`: true at 09:00 and 09:59, false at 08:59 and 10:00, on a Monday in winter and in summer time; a time ending at 24:00 holds at 23:59; it reads the weekday, hour and minute through `Intl.DateTimeFormat#formatToParts` with a fixed locale and `hourCycle: 'h23'`.
- `previewOf` gives the first 100 code points and adds "…" only when it cut; an emoji at the cut is never split.
- `sameSend` holds only when author, kind and text are all equal.
- `chatViewFor` answers the client the allow-listed `ClientChatView` (no reminder flag, no author ids) and the team `TeamChatView`.

**Test plan:**
- Unit tests for each rule, times handed in; the source-rules test for the new directions row and rule 9.

---

## Task 4: Online hours, stored and served

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/chat/online-hours.data.ts`, `online-hours.service.ts`, `online-hours.routes.ts` (new) and their tests (`online-hours.data.int.test.ts`, `online-hours.routes.int.test.ts`)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified — the route set and the pinned route list)
- `apps/api/src/http/session-kinds.int.test.ts`, `apps/api/src/http/owner-routes.int.test.ts` (modified)
- `apps/api/test-support/source-rules.ts` (modified — only `online-hours.data.ts` writes `online_hours`)

**Acceptance criteria:**
- `GET /online-hours/mine` answers the practitioner's stored week, or a week with no times; `PUT /online-hours/mine` with a valid week replaces the whole week and answers it; an invalid week is `invalid_input` and the stored week is unchanged.
- Both routes are kind C: a practitioner and the owner reach their own hours; a client and a signed-out caller are refused; no route changes another practitioner's hours.
- `weeksOf(ctx, scope: ClientScope)` takes the team from `teamOf` itself and answers each active member by name with name, role label and week (no times for one who stored none); it never takes a list of ids.
- Each data function's isolation test shows a second organisation's rows can be neither read nor changed.

**Test plan:**
- Integration tests against PostgreSQL for the data functions and routes; the route-walking tests list the two routes.

---

## Task 5: Messages, the read time and the client's chat facts

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/chat/messages.data.ts`, `apps/api/src/chat/chat-reads.data.ts` (new) and their isolation tests (`messages.data.int.test.ts`, `chat-reads.data.int.test.ts`)
- `apps/api/src/accounts/accounts.data.ts` and `accounts.data.int.test.ts` (modified — `clientChatFactsOf`)
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts` (modified — `mayImportOfAccountsData` gains `clientChatFactsOf`; only `messages.data.ts` writes `chat_messages` and only `chat-reads.data.ts` writes `chat_reads`; `insertMessage` is imported by `chat/chat.service.ts` alone)

**Acceptance criteria:**
- `conversationOf` answers every message oldest first by `sent_at`, then `id`, with author id and current name, role at sending, kind, text and `sent_at`; `messageByRequestId`, `messagesSentSince` and `newestTeamMessageAt` answer as `design.md` states.
- `insertMessage` throws before any statement when the row does not fit the scope (a client pass with another author or a team role; a team pass with the client as author or the role `client`; a reminder pass with another practitioner; a round on a message or none on a reminder); a new row is `{ created: true }`; a row whose request id is taken answers `{ created: false }` when `sameSend` holds and `ConflictError` otherwise; a reminder refused by the round's index is `ConflictError`.
- `readTimeOf` is `null` before the first read; `markRead` stores the later of the stored time and `upTo` in one statement, so an earlier `upTo` never moves it back.
- `clientChatFactsOf` accepts a `ClientScope` or a `ClientTeamScope`, refuses anything else, answers `{ language, state }`, and `null` when no client is found; `clientSummaryFields` and the client summary are unchanged.
- Each data module's isolation test shows a second organisation's rows and a second client's of the same organisation can be neither read nor changed; the data layer holds no update or delete of `chat_messages`.

**Test plan:**
- Integration tests against PostgreSQL, including two simultaneous inserts of one request id (one created, the other answered) on two connections.

---

## Task 6: The conversation, sending, the Chat mark and the read time

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/chat/chat.service.ts`, `apps/api/src/chat/chat.routes.ts` (new) and their tests (`chat.service.int.test.ts`, `chat.routes.int.test.ts`)
- `apps/api/src/app.ts` and `apps/api/src/app.int.test.ts` (modified)
- `apps/api/src/http/session-kinds.int.test.ts`, `apps/api/src/http/owner-routes.int.test.ts` (modified)

**Acceptance criteria:**
- `GET /clients/:clientId/chat` (kind A): the client and two members see the same conversation; a member added later sees earlier messages; a member whose membership ended, a practitioner not on the team and the owner not on the team are `not_found`; the client's answer has no reminder flag; the team's has the client's name and language and each message's reminder flag; `team` lists each active member's hours with `onlineNow` worked out in the organisation's time zone at the injected clock.
- `POST /clients/:clientId/chat/messages` (kind A): 201 with the message; the same id and text again is 200 with the same message and nothing stored; the same id with another text, or from another author, is `conflict`; a client whose trajectory has ended may send; a team send to a withdrawn or deactivated client is `conflict` with nothing stored, and the conversation stays readable; an author's 31st message within 10 minutes is `too_many_attempts` with nothing stored, the 30th is stored, and a repeated id is still answered at that point; a team member removed between the access check and the store is `not_found`.
- `storeTeamMessage` runs its checks in `design.md`'s order — request id, the reminder's precondition, the count, the client's state, the author's role, then the clock and the insert — and takes the author only from `actor`.
- `GET /me/chat/mark` and `POST /me/chat/read` (kind E): a team message after the read time, or any team message with no read time, gives `newMessages: true`; storing a read time at or after it gives `false` for the client and changes nothing for the team; an `upTo` after now is stored as now; an earlier `upTo` does not move the read time back; a practitioner is refused.
- Captured logs while messages are sent, refused (form, conflict, the cap) and failed by a forced database error hold no message text, and no error answer echoes it.

**Test plan:**
- Integration tests with `TestClock`; the route-walking tests list the four routes; a log-capture test as above.

---

## Task 7: Messages as open items and in the feed

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/chat/messages.data.ts` and its test (modified — `openMessagesOf`, `chatEventsOf`)
- `apps/api/src/overview/overview.service.ts`, `apps/api/src/overview/overview.rules.ts` and their tests (modified)
- `packages/shared/src/overview.ts` (modified — `OpenItem` gains the `message` kind; the feed's items gain `message`)
- `apps/web/src/screens/client-overview/` and `apps/web/src/screens/clients/client-list-page.tsx` with their tests and faked answers (modified — the open-items panel and the feed show a `message`; every faked overview answer parses with the new shape)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `apps/api/test-support/source-rules.ts` (modified — `overview` may import `chat`)

**Acceptance criteria:**
- A client's message sent strictly after the handled time (or with none) is an open item `{ kind: 'message', id, itemTime, author, preview }` with its first 100 characters, counted in the client list's count; a team member's message is not; "Handled" with the item on screen clears it; for an invited client none is worked out.
- The feed lists each message from the client with its time and preview.
- On the client's page, an open message shows its sender's name, its time and its preview and links to `/clients/:clientId/chat`; the feed shows a message's time and preview; the client list's count includes open messages.
- Every existing test and faked answer of the overview — server and web — is brought to the new shape in this task, and the full suite is green at its close.
- `overview` asks for one client at a time with that client's `ClientTeamScope`; no reader takes a list of clients.

**Test plan:**
- Integration tests in `overview`'s existing open-items and feed tests, extended with messages; component tests of the open-items panel and the feed with a `message` item.

---

## Task 8: The reminder and "reminded"

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/overview/reminders.service.ts`, `apps/api/src/overview/reminders.routes.ts` (new) and their tests
- `apps/api/src/overview/overview.rules.ts`, `apps/api/src/overview/overview.service.ts` (modified — `reminderRoundOf`, `remindedOf`, `ClientOverview.reminder`, `ClientRowOverview.reminded`, reminders in the feed)
- `apps/api/src/chat/messages.data.ts` (modified — `newestReminderOf`)
- `apps/api/src/training/trainings.data.ts` and its test (modified — `trainingTallyOf` gains `newestTrainingId`)
- `packages/shared/src/overview.ts` (modified — `ClientOverview.reminder`, `ClientRowOverview.reminded`, the feed's `reminder` item)
- `apps/web/src/screens/client-overview/` and `apps/web/src/screens/clients/client-list-page.tsx` with their tests and faked answers (modified — the feed shows a reminder with who and when; every faked overview answer parses with the new shape)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `apps/api/src/app.ts`, `apps/api/src/app.int.test.ts`, `apps/api/src/http/session-kinds.int.test.ts`, `apps/api/src/http/owner-routes.int.test.ts` (modified)
- `apps/api/test-support/source-rules.ts` (modified — outside `chat`, only `overview/reminders.service.ts` imports `storeTeamMessage`)

**Acceptance criteria:**
- `POST /clients/:clientId/reminders` (kind B) with "nothing logged" on and the client not reminded: 201, stored as a reminder with the round `training:<id>` of the newest training, or `start` with none; `ClientOverview.reminder` is then `sent` with who and when, the client list's row shows `reminded`, and the feed lists the reminder.
- A second reminder with a new id before the client logs, one while the signal is off, and one to a withdrawn client are `conflict` with nothing stored; a repeated id is answered with the stored reminder, also after the client became reminded.
- Two reminders sent at the same moment on two connections: one is stored and the other is `conflict`.
- After the client logs a training, the client is no longer reminded and `reminder.state` is `available` again once "nothing logged" holds.
- A client, a practitioner not on the team and the owner not on the team are refused.
- The feed on the client's page shows a reminder with who sent it and when.
- Captured logs while reminders are sent and refused (`conflict`, `too_many_attempts`) hold no message text, and no error answer echoes it.
- Every existing test and faked answer of the overview — server and web — is brought to the new shape in this task, and the full suite is green at its close.

**Test plan:**
- Integration tests with `TestClock` and two real connections for the simultaneous case; the route-walking tests list the route; a log-capture test; a component test of the feed with a `reminder` item.

---

## Task 9: The conversation component and the polling hook

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/session/use-polling.ts` and its test (new)
- `apps/web/src/screens/chat/conversation.tsx`, `apps/web/src/screens/chat/team-hours.tsx` and their tests (new)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)

**Acceptance criteria:**
- With the timer under test control, `usePolling(load, 15_000)` asks again 15 seconds after each answer while `document.visibilityState` is `visible`, does not ask while hidden, asks at once when the page shows again, re-checks visibility when its timer fires, never runs two requests at once, and stops on unmount.
- `Conversation` shows the team's hours, each with "online now" where the answer says so, then the messages oldest first with author, role label and time, as plain text with line breaks kept; the sender's own message appears as soon as the send is answered; a send keeps its request id on a retry of the same text and takes a new one when the text changes; a refusal shows a translated message.
- Every text comes from the translation files in Dutch and English.

**Test plan:**
- Component tests with Testing Library and fake timers.

---

## Task 10: The client's tab bar and chat page

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/client-home/client-tab-bar.tsx` and its test (new)
- `apps/web/src/screens/chat/client-chat-page.tsx` and its test (new)
- `apps/web/src/screens/client-home/client-home-page.tsx` (modified — the tab bar)
- `apps/web/src/session/guards.tsx` (modified — `Audience` gains `client`)
- `apps/web/src/router.tsx`, `apps/web/src/router.test.tsx` (modified — `/chat`)
- `e2e/protected-addresses.json` (modified — `/chat`)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)

**Acceptance criteria:**
- The tab bar, with Today and Chat, shows on the client's today screen and chat page and on no other page; Chat carries a mark while `GET /me/chat/mark` answers `newMessages`; today's workout is still reached in at most two taps.
- `/chat` is for a client only; a practitioner is sent away as `RequireRole` does for other audiences.
- After each answer that shows a message newer than the last it marked read, the page sends `POST /me/chat/read` with that message's `sentAt`.
- Laid out for a phone and wider on a PC.

**Test plan:**
- Component tests for the tab bar and the page; the router test for the new address.

---

## Task 11: The team's chat page, the reminder, and the client page and list

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/chat/team-chat-page.tsx` and its test (new)
- `apps/web/src/screens/client-overview/` (modified — the client's page: "Send reminder" or "Reminded by <name> on <date>", links to the chat)
- `apps/web/src/screens/clients/client-list-page.tsx` (modified — "Reminded" on the row)
- `apps/web/src/router.tsx`, `apps/web/src/router.test.tsx` (modified — `/clients/:clientId/chat`)
- `e2e/protected-addresses.json` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified — the reminder text in both languages)

**Acceptance criteria:**
- The page shows the conversation with each reminder marked "Reminder"; "Send reminder" while `ClientOverview.reminder.state` is `available` puts `chat.reminder.text` in the client's language with the client's name into the box, and "Send" then sends it to the reminder route; "Reminder sent by <name> on <date>" while it is `sent`.
- The page reads `ClientOverview.reminder` on opening, after its own reminder is answered (a `conflict` included), and when a refresh shows a reminder it had not shown; `/clients/:clientId/chat?reminder` opens with the reminder text in the box only while the state is `available`.
- A client name such as `{{x}}` appears in the box as written.
- The client's page shows "Send reminder" (a link to `/clients/:clientId/chat?reminder`) or "Reminded by <name> on <date>" beside the "nothing logged" signal; the client list's row shows "Reminded" while it holds. (Open messages and feed items are shown from tasks 7 and 8.)

**Test plan:**
- Component tests for the page, the client page and the list row; the router test for the new address.

---

## Task 12: Online hours on the settings page

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/settings/online-hours-form.tsx` and its test (new)
- `apps/web/src/screens/settings/settings-page.tsx` (modified — practitioners only)
- `e2e/settings.spec.ts` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)

**Acceptance criteria:**
- A practitioner (the owner included) adds and removes from–to times per weekday and "Save" sends the whole week, sorted per day; overlapping times, an end not after its start and a seventh time on a day are shown as refused before sending; a refused save keeps the form as typed.
- A client's settings page shows no online hours.

**Test plan:**
- Component tests; the settings browser test saves Monday 09:00–10:00 and 17:00–18:00 and reads them back.

---

## Task 13: The chat browser test and the project documents

**Status:** NOT STARTED
**Class:** C1
**Reviewers (declared):** tqg
**Files affected:**
- `e2e/chat.spec.ts` (new)
- `e2e/fixtures.ts` (modified — a second browser context with its own page watch)
- `.ndf/project/testing.md` (modified — critical path 4 built; the chat as kind A's example)
- `.ndf/project/conventions.md` (modified — the domain words "online hours", "reminder", "reminded", "read time", "conversation", "round")

**Acceptance criteria:**
- In a browser: a team member's conversation is open in one context while the client, in a second, sends a message; the team's page shows it without a reload within the poll; the client's Chat tab then carries a mark after the team answers, and opening the chat clears it; with "nothing logged" on, a member sends a reminder and a second member's client list shows "Reminded"; "Handled" by the second member clears the client's open message.
  - Verification: automated test — `e2e/chat.spec.ts`, run by `pnpm e2e` as `.ndf/project/testing.md` sets
- `testing.md` and `conventions.md` state what this feature built, and nothing they say elsewhere contradicts it.

**Test plan:**
- `pnpm e2e` for the new spec on the phone and desktop projects.
