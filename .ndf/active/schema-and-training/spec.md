# Spec: schema-and-training

## Problem
A practitioner cannot yet give a client a training plan in the app, and a client cannot see what to train today or record that they trained. Without it the app's core loop — the team plans, the client trains and logs, the team follows up — has nothing in it, and the first pilot cannot start (`.ndf/project/roadmap.md`). The version-one scope asks for a schema editor with several named workouts per client on weekdays, with blocks, exercises, sets, repetitions or seconds, and weight; a today screen that reaches today's workout in at most two taps and lists what changed since the last visit; and a training flow with instructions and optional video, where "done" stores the prescribed sets marked "as prescribed", every set is stored, and effort, pain and a note stay empty unless the client reports them.

## Requirements (P1)

**What a schema is**
1. Each client has at most one schema. A schema holds one or more named workouts (name required, at most 80 characters after trimming). Each workout is assigned to zero or more weekdays (Monday to Sunday); a weekday can have several workouts (`decisions.md` [2026-12-17][a] (6)). A workout with no weekday is never "today's", and the client can still log it (requirement 15).
2. A workout holds one or more blocks in a set order, each with a name (required, at most 80 characters after trimming). A block holds one or more exercise lines in a set order.
3. An exercise line names one exercise of the organisation's library and prescribes: a number of sets (1 to 10), and per set the repetitions (1 to 300) or the seconds (1 to 3,600), and — for an exercise recorded by weight — a weight in kg (0 to 500, in steps of 0.5). The line records repetitions with weight in kg for an exercise the library records by weight, repetitions alone for one recorded by repetitions, and seconds alone for one recorded by seconds; what the line records is fixed when the line is saved, and does not follow a later change to the exercise (requirement 5).
4. A schema has at most 14 workouts, a workout at most 20 blocks, and a block at most 30 lines; a save beyond these limits, or with a value outside requirements 1 to 3, is refused with `invalid_input`.
5. Every save of a schema makes a new version; the client always sees the newest. Each version records who saved it and when. A version is never changed afterwards and never deleted (Key rule 3).

**Changing a schema**
6. Only a practitioner on the client's treatment team can create or change the client's schema (Key rule 2, a kind B route; Key rule 4). The client, any other client, a practitioner not on the team, and the owner not on the team are refused as `.ndf/project/testing.md`'s access matrix lists for kind B; no scheduled job and no client action can change a schema.
7. In the editor the practitioner adds, renames, reorders and removes workouts, blocks and lines, sets a workout's weekdays and a line's prescription, and picks a line's exercise from the library, searching by name. Nothing reaches the client until the practitioner taps Save (`decisions.md` [2026-12-17][a] (7)).
8. An archived exercise cannot be added to a schema (`conflict`). A line whose exercise was archived after the line was added stays in the schema until a practitioner removes it; the editor marks it as archived.
9. A save is refused with `conflict` when another save of the same schema came after the version the editor opened; the editor then says so and keeps the practitioner's unsaved changes on screen, so nothing typed is lost.
10. The editor shows who saved the version it opened, and when.

**The client's today screen**
11. When a client opens the app, their home screen is the today screen. It shows the workouts assigned to today's weekday — today in the organisation's time zone (`decisions.md` [2026-12-17][a] (9)) — each with its name, its number of exercises, and a button that opens its training: from opening the app, the client reaches today's training in at most two taps.
12. On a day with no workout assigned, the today screen says it is a rest day and names the next day that has one. A workout the client has already logged today is shown as done, with the time it was logged.
13. The today screen lists what changed since the client last looked: each new version of their schema, with who saved it and when, until the client marks the list as seen. Later features add their own kinds of item to this list (`decisions.md` [2026-12-17][a] (5)).
14. A client with no schema sees that their team has not set one yet.

**Training and "done"**
15. From the today screen the client can open any of their workouts, on any day (`decisions.md` [2026-12-17][a] (1)).
16. The training flow shows the workout's blocks and lines in order. Each line shows the exercise's name and its prescription; opened, it shows the exercise's instructions, the exercise's video panel when the exercise has a video — the player loading only after the client taps it, as in the library (`decisions.md` [2026-12-17][a] (8)) — and one row per prescribed set, filled with the prescribed values.
17. Before saving, the client can change any set's values and mark a set or a whole line as not done. The client cannot add sets, add or swap exercises, or change the schema (version-one out of scope).
18. Per line the client can report effort (a whole number 0 to 10) and pain compared with last time (less, same or more), both optional (`decisions.md` [2026-12-17][a] (2)); and for the training one note (optional, at most 2,000 characters).
19. Tapping "done" stores the training: the client, when it was logged, the workout's name, and for every line the exercise's name, what the line records and its prescription as the client saw them, plus every set as performed. A set the client did not change is stored with the prescribed values and marked "as prescribed"; a changed set is stored with the values the client entered; a set marked not done is stored as not done. Effort, pain and the note are stored only when the client entered them, and are empty otherwise (Key rule 4).
20. A training is logged against the version the client opened. A schema saved while the client was training changes nothing in that training; it applies from the next one.
21. When saving fails — no connection, or a server error — everything the client entered stays on screen with a message and a button that tries again; nothing has to be typed again.

**After "done"**
22. The client can see a list of their own logged trainings, newest first, and open each one.
23. The client can change a saved training at any time — its sets' values and "not done" marks, its effort and pain, and its note. A changed training records when it was last changed and shows that it was edited and when; a set changed after saving is no longer marked "as prescribed". The earlier values are not kept (`decisions.md` [2026-12-17][a] (3)). Nothing deletes a training or a set (Key rule 3).
24. A logged training always shows what was stored with it: a later change to the schema or to the library's exercise — its name, how it is recorded — changes nothing in it (Key rule 3).
25. Logging a training and changing a saved one are the client's own actions: only the client themself may do them. A practitioner — on the client's team or not, the owner included — is refused with `not_allowed`; a training of another client or of another organisation is answered `not_found`; nobody signed in is answered `not_signed_in`. Reading a client's trainings is a kind A route of `.ndf/project/testing.md`'s access matrix: the client and the practitioners on the client's team may read them. This feature builds only the client's screens for them; the practitioners' screens come with `client-overview` (`decisions.md` [2026-12-17][a] (4)). Who reaches each route is decided by the shared access functions in `apps/api/src/access/` (Key rule 2), never by the route; the access matrix gains this new kind, "the client's own action".

**Interface and isolation**
26. A "Schema" entry on the client's page in the practitioner screens opens the editor. The editor is designed for a PC and usable on a phone; the client screens are designed for a phone and laid out wider on a PC (`.ndf/project/conventions.md`, Interface).
27. Every text the screens show comes from the Dutch and English translation files (Key rule 6). Workout, block and note texts are stored once, in the language they were written in.
28. Every table this feature adds stores `organisation_id`, carries the organisation policy, and is reached only through the organisation's database context; each data module has a test showing a second organisation's rows can be neither read nor changed (Key rule 1).
29. A response to a client is built from an allow-list of fields (Key rule 2). Application logs never contain a note's text or a pain value (Key rule 5).

## Requirements (P2 — nice-to-have)
None.

## Out of scope
- Practitioners seeing logged trainings, open items, "handled", the two signals and the activity feed: `client-overview`. Critical path 2 in `.ndf/project/testing.md` ends with the practitioner seeing the training as an open item; this feature covers the path up to "done", and `client-overview` adds its last step.
- Progress per exercise, charts and tables: `progress-and-goals`.
- A client uploading a video of their execution: `execution-videos`.
- Training days in the client's agenda, and appointments: `agenda`.
- A client tab bar: the today screen links to the client's trainings; the tabs come with the features that add their screens.
- Logging a training for an earlier date: a training is dated when it is saved.
- Copying a workout or a schema between clients, and schema templates.
- Keeping the earlier values of an edited training (`decisions.md` [2026-12-17][a] (3)).
- A practitioner's note on a schema line.
- Offline use (version-one out of scope).

## Success criteria
- An integration test saves schemas through the HTTP API as a team practitioner, and each value outside requirements 1 to 4 answers `invalid_input`; each save makes a new version recording who saved it and when, and an earlier version reads back unchanged. (Req. 1–5, 10)
- Every schema route answers each caller of the access matrix as its kind lists — kind B for changing, kind A for reading — and a refused call changes nothing. (Req. 6)
- Reading a client's trainings answers each kind A caller of the access matrix as listed; logging and changing a training allow the client themself alone, answer a practitioner — on the team, not on it, and the owner — `not_allowed`, another client's or another organisation's training `not_found`, and nobody signed in `not_signed_in`; a refused call changes nothing. (Req. 25)
- Adding an archived exercise answers `conflict`; a line whose exercise was archived later stays and reads back marked archived; a save based on an older version answers `conflict`. (Req. 8, 9)
- A component test of the editor adds, renames, reorders and removes workouts, blocks and lines, sends one save, keeps the unsaved changes on screen after a `conflict`, and marks an archived exercise. (Req. 7–9)
- A unit test of the rule that picks today's workouts, run with an injected clock, gives the workouts of the weekday in Europe/Amsterdam on both sides of midnight UTC and on both clock changes of the year, and the next training day on a rest day. (Req. 11, 12)
- An integration test stores a training through the HTTP API: untouched sets read back with the prescribed values marked "as prescribed", changed sets with the entered values, a not-done set as not done, and effort, pain and note empty when not sent; a training logged against an older version keeps that version's prescription. (Req. 19, 20)
- An integration test changes a schema's exercise in the library — its name and how it is recorded — and saves a new schema version after a training was logged, and the training reads back unchanged. (Req. 24; Key rule 3)
- An integration test edits a saved training: the changed values read back, edited-at is set, a changed set is no longer "as prescribed", and no row was deleted. (Req. 23)
- A component test of the training flow shows no video player before the tap, keeps every entered value with a retry button when the save fails, and sends effort and pain only for lines where the client set them. (Req. 16–18, 21)
- The today screen lists each new schema version since the client last marked the list seen, and nothing after marking it. (Req. 13)
- A browser test, at phone size: a practitioner saves a schema; the client opens the app, reaches today's training in at most two taps, taps "done", and the training appears in their list; the practitioner changes the schema and the client's next training shows the change (critical paths 2 up to "done", and 3). (Req. 11, 15, 19, 22)
- The translation-file test passes with the new keys in both files; the log-capture test shows no note text or pain value; the schema checks pass with the new tables and grants listed; each data module's isolation test passes. (Req. 27–29)

**Verification:** rendered-output check — the today screen and the training flow at phone width and the schema editor at PC width, against the concept `Herstelcoach-concept-v0.2.html` (functions `pToday`, `pTraining` and `fSchema`), with the binding and incidental parts the design lists; runnable in the cloud session as the recipe in `.ndf/project/testing.md` (Verification recipes) describes.

## Open questions (linked from open-questions.md)
- `exercise-library`'s [DEFERRED] "What does a logged training show when the exercise behind it is changed later?" (its `open-questions.md`): requirements 3, 19 and 24 state what this feature does; the design says how.
- `exercise-library`'s [DEFERRED] "May a client play an exercise's video?" (its `open-questions.md`): answered by `decisions.md` [2026-12-17][a] (8).

## Assumptions (M+ only)
- Workouts follow weekdays and repeat every week; there are no alternating weeks or one-off dates. Confirmed by the owner (`decisions.md` [2026-12-17][a] (9)); if wrong, a workout would need dates or a week pattern.
- "Today" is the day in the organisation's time zone, Europe/Amsterdam, for every client, also one training abroad. Confirmed by the owner; if wrong, each client would need their own time zone.
- A client's schema stays small — at most 14 workouts of at most 20 blocks of at most 30 lines — so the editor loads and saves the whole schema at once.
- The owner's privacy notice, which lives outside the app, names YouTube and Vimeo now that a client's tap can load their player; the app has no privacy notice of its own.
- `exercise-library` ships as planned on its branch: exercises with how each is recorded (repetitions, weight or seconds), archiving, the exercise list for practitioners, and the video panel component, with the page protection allowing the two players' frames for the whole app.
- `foundation` ships as built on its phase branches; `organisations.time_zone` holds the organisation's time zone.

## Impact analysis (brownfield only)
`foundation`'s four phases are built and closed on their phase branches and not merged into `feature/foundation/integration`; `origin/feature/foundation/phase-hosting` carries all four. Every file marked *built* was read there on 2026-12-17. `exercise-library` is planned and not built; files marked *planned* are named in its `design.md` on `feature/exercise-library`.
- **Server.** `apps/api/src/app.ts#appRouteSets` (built) gains this feature's route sets; routes use `apps/api/src/http/routes.ts#defineRoutes` `.full` (built). A new module directory under `apps/api/src/` needs its row in the `directions` table of `apps/api/test-support/source-rules.ts` (built) and its name in the `app.ts` and `server.ts` rows. Access goes through `apps/api/src/access/authorise.ts#authorise` (built): `authorise.clientAsPractitioner` for changing a schema, and `authorise.client` for reading a schema and a client's trainings. `authorise.client` also admits a team practitioner (its `ClientScope` carries `viewer: 'team'`), so logging and changing a training need a shared check that admits the client themself alone (requirement 25); the design places it in `apps/api/src/access/`. `apps/api/src/db/schema.ts#organisations` (built) holds `time_zone`, which no code reads yet.
- **Database.** `apps/api/src/db/schema.ts` (built) gains the feature's tables with `isolationPolicy`; a generated migration plus a hand-written grants migration in `apps/api/src/db/migrations/` (built pattern); `apps/api/src/db/schema-checks.expected.ts#expectedSchema` (built) lists the new tables and grants; `apps/api/test-support/factories.ts` (built) gains factories; `apps/api/test-support/route-tests.ts#stateOf` (built) lists the tables a refused call must leave unchanged and gains the new ones. The library's `exercises` table (planned, `exercise-library` design, Data model) is referred to.
- **Shared contracts.** A new schema file in `packages/shared/src/`, re-exported from `packages/shared/src/index.ts` (built); `packages/shared/src/translations/nl.json` and `en.json` (built), checked by their translation test.
- **Web app.** `apps/web/src/screens/client-home/client-home-page.tsx#ClientHomePage` (built) — the client's home, today a greeting and the team panel — becomes the today screen or opens it; `apps/web/src/session/guards.tsx` (built) renders it for a client. `apps/web/src/router.tsx` (built) gains the client's training routes and the practitioner's editor route; `apps/web/src/screens/clients/client-summary-page.tsx` (built) gains the "Schema" entry. The video panel (planned, `exercise-library` design, `VideoPanel`) is reused in the training flow.
- **Browser tests.** `e2e/client-home.spec.ts` (built) checks the client's home and changes with it; `e2e/protected-addresses.json` (built) gains the new addresses; `e2e/fixtures.ts#makePractice` (built) sets up the practice.
- **Description and testing guide.** `.ndf/project/architecture.md` (Parts, Where state lives), `architecture/access.md` (the new check for the client's own actions) and the pages the design declares; `.ndf/project/testing.md` (built), whose access matrix gains the kind "the client's own action" (requirement 25).
- **Records.** `Names searched:` `appRouteSets`, `defineRoutes`, `directions`, `source-rules.ts`, `authorise`, `authorise.ts`, `authorise.client`, `ClientScope`, `clientAsPractitioner`, `testing.md`, `organisations`, `time_zone`, `schema.ts`, `isolationPolicy`, `schema-checks.expected.ts`, `expectedSchema`, `factories.ts`, `route-tests.ts`, `stateOf`, `index.ts`, `nl.json`, `en.json`, `client-home-page.tsx`, `ClientHomePage`, `guards.tsx`, `router.tsx`, `client-summary-page.tsx`, `client-home.spec.ts`, `protected-addresses.json`, `fixtures.ts`, `makePractice`, `exercises`, `VideoPanel`. Entries in this feature's `decisions.md` and `open-questions.md` that name them: None.
- **Coverage gaps.** None: every touched built file has its own tests in `foundation`.
