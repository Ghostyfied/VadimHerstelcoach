# Tasks: exercise-library

One flat task list, by the owner's ruling (`decisions.md`, entry [2026-12-11][i]),
in the order of the three stages of `design.md` (#stages): tasks 1 to 15 build
the library with linked videos, tasks 16 to 34 uploaded videos, tasks 35 to 39
what the host needs for them. No task starts before the entry criteria in
`feature.md` hold; Task 19 and later also need ffmpeg and ffprobe on the
machine that runs the tests, since Task 19's start check asks every server
the tests start whether both answer.

In every task: texts come from both translation files; a test that calls a route
builds its callers with foundation's `signInAs`; a faked answer in a web test
parses with its shared schema; and the task ends with the full verification
(`pnpm test`, `pnpm lint`, `pnpm typecheck`), plus `pnpm e2e` where the task
changes a screen or a browser test.

## Backward-traceability tables (M+ only)

**Coverage map: spec P1 requirements → tasks**

| Requirement | Task(s) |
|---|---|
| 1 One library per organisation, for practitioners | 5, 6 |
| 2 Creating an exercise | 2, 3, 6, 12 |
| 3 Who may change an exercise | 4, 7, 11 |
| 4 Copy and adapt | 9, 12, 13, 26, 32 |
| 5 Archiving | 7, 11 |
| 6 Filters | 6, 7, 8, 10 |
| 7 Search | 5, 6, 10 |
| 8 Favourites | 8, 10, 11 |
| 9 What an exercise shows | 6, 10, 11 |
| 10 Accepted links | 2, 9, 13 |
| 11 Played inside the app | 2, 13, 14 |
| 12 One exception to the web app's policy | 13, 14, 15 |
| 13 Uploading | 27, 28, 31, 32 |
| 14 Limits, checked at the door | 16, 18, 21, 22, 27, 28, 32, 36 |
| 15 Conversion | 22, 28, 30 |
| 16 While a video is being converted | 21, 23, 24, 25, 28, 33 |
| 17 Playing | 29, 33 |
| 18 Removing and replacing | 9, 25, 26 |
| 19 Where the files are | 20, 35, 37, 38 |
| 20 An upload that does not arrive | 28, 31, 32 |
| 21 Navigation | 10 |
| 22 Two languages | 2, 10, 11, 12, 13, 18, 32, 33 |
| 23 Phone and PC | 10, 11, 12, 13, 14, 32, 34 |
| 24 Isolation | 3, 5, 8, 20, 29 |

**Design-stage verification map: V-fixtures → tasks**

| V-fixture (`design.md`, Verification ground truth) | Task |
|---|---|
| The look of the library screens | 10 |
| A linked video under the policy | 14 |
| An uploaded video, end to end | 30, 34 |
| `VERIFY-AT-IMPLEMENT`: the ffprobe and ffmpeg argument lists on the machine's and the image's ffmpeg | 22, 35 |
| `VERIFY-AT-IMPLEMENT`: what phones hand the upload controls; a phone's recording states its frame count | 21, 32 |
| `VERIFY-AT-IMPLEMENT`: both real players work inside the frame's `sandbox` value | 13 |
| `VERIFY-AT-IMPLEMENT`: Caddy accepts the proxy's new limits | 36 |
| Unbuilt contracts this design uses | 1 |
| Real phones, real players and the real proxy (the spec's Verification line) | the feature's close; prepared by 39 |

**Design component → tasks**

| Component | Task(s) |
|---|---|
| Shared contracts and address functions | 2 |
| Tables | 3 |
| `authorise.exerciseChange` | 4 |
| Exercises: data, service, routes | 5, 6, 7, 8, 9, 25, 26 |
| Web: library page, exercise page, form | 10, 11, 12 |
| Linked player, policy, page watch | 13, 14, 15 |
| Route helper: stream body, small-body time limit | 16, 17 |
| Error codes | 18 |
| Settings and start checks | 19 |
| Video store, rules, converter, queue, wiring | 20, 21, 22, 23, 24 |
| Check route, upload route, file route | 27, 28, 29 |
| Web: `apiUpload`, video field, uploaded player | 31, 32, 33 |
| Deployment: image, proxy, backup, restore, guide | 35, 36, 37, 38, 39 |

---

## Task 1: Check the plan against what `foundation` built

**Status:** COMPLETE
**Class:** C1
**Reviewers (declared):**
**Cost:** class=C3 · reviewers=pq,pg,sc · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `.ndf/active/exercise-library/design.md` (modified)
- `.ndf/active/exercise-library/tasks.md` (modified)
- `.ndf/active/exercise-library/open-questions.md` (modified)
- `.ndf/active/exercise-library/open-questions-resolved.md` (new)
- `.ndf/active/exercise-library/decisions.md` (modified)
- `.ndf/active/exercise-library/decided-without-owner.md` (new)
- `.ndf/active/exercise-library/feature.md`, `spec.md` (modified)

`VERIFY-AT-IMPLEMENT` (`design.md`, #unbuilt-contracts): every contract of `foundation` this plan uses.

**Acceptance criteria:**
- `main`, into which `feature/foundation/integration` was merged when `foundation` shipped on 2026-12-16 and which no longer has that branch, is merged into this branch, and foundation's four phases read `shipped` in its `meta.yml` (`.ndf/archive/foundation/meta.yml`).
- Each bullet of `design.md` (#unbuilt-contracts) is compared with the built code — the route kinds and `Actor`, a way to read a session again inside a handler, `authorise.practitioner` and how a scope is made, the clock, `SignedInLayout`, the navigation rail and the guards, `makeAccount` and `signInAs`, the deployment files, the proxy's headers, the backup and restore scripts and their tests — and where they differ, `design.md` and the task entries that name the contract are corrected.
- The open question "The plan is written against three phases of `foundation` that are not built yet" is resolved with a `decisions.md` entry saying what was corrected, or that nothing was.
- Any entry tagged `[affects: feature-exercise-library]` in foundation's `decisions.md` or `open-questions.md` is answered in this plan.
- No source or test file is changed.

**Test plan:**
- None: planning artifacts only. The planning-quality check runs on the corrected artifacts.

---

## Task 2: Shared library contracts and the two address functions

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `packages/shared/src/library.ts` (new)
- `packages/shared/src/library.test.ts` (new)
- `packages/shared/src/index.ts` (modified)

**Acceptance criteria:**
- `measures` holds `repetitions`, `weighted_repetitions`, `seconds`.
- `videoLinkSchema` accepts `{ site: 'youtube', ref }` with `ref` of exactly 11 characters of `A–Z a–z 0–9 _ -`, and `{ site: 'vimeo', ref, key? }` with `ref` of 1 to 12 digits and `key` of 1 to 32 characters of `a–z 0–9`, and nothing else.
- `parseVideoAddress` returns the link for every address form listed in `docs/references/video-embeds.md` (YouTube: `watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`, the `m.` and `music.` hosts and the privacy-enhanced host, with extra query values; Vimeo: `vimeo.com/<id>`, `vimeo.com/<id>/<key>`, `vimeo.com/channels/<name>/<id>`, `player.vimeo.com/video/<id>` with and without `?h=`), and `null` for: another scheme than `https`, another host, a host that only contains one of the names, a channel or playlist page, an id of the wrong length or with other characters, text that is not an address, and an address with a user name or a port.
- `playerAddress` returns `https://www.youtube-nocookie.com/embed/<ref>`, `https://player.vimeo.com/video/<ref>?dnt=1` and `…?dnt=1&h=<key>`, and throws for an argument `videoLinkSchema` refuses.
- The request and response schemas of every route in `design.md` (Components and interfaces, Routes) exist, each with only the fields listed there; the opened exercise's `video` is `null`, a link, or `{ kind: 'upload', state }` with the three states; the answer to creating holds `id` and `videoCopied`.
- Name limits (1 to 100 characters), instructions (at most 2,000 characters, empty becoming absent) and search (at most 100 characters) are in the schemas.

**Test plan:**
- Unit tests: one case per accepted address form and per refused one, each naming `docs/references/video-embeds.md` as the source of the form; `playerAddress` for each kind of link and for a forged object; each schema's limits on both sides of the boundary.

---

## Task 3: The two tables

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/src/db/schema.ts` (modified)
- `apps/api/src/db/migrations/` (new: one generated migration, one hand-written for the grants)
- `apps/api/src/db/schema-checks.expected.ts` (modified)
- `apps/api/test-support/factories.ts` (modified)
- `apps/api/src/db/library-tables.int.test.ts` (new)
- `apps/api/src/db/migrations.test.ts`, `deploy/backup-restore.test.ts` (modified) — the migration tests' lists, and the backup test's source holding rows in every table

**Acceptance criteria:**
- `exercises` and `exercise_favourites` exist with the columns, checks, unique `video_id`, composite foreign keys and `isolationPolicy` of `design.md` (Data model); the patterns checked on `video_ref` and `video_key` are the ones of `videoLinkSchema`, and a site other than its two is refused by the ref check (`decisions.md`, entry [2026-12-16][c], item (3)).
- The application role's grants are exactly: on `exercises` select, insert and update of every column but `id`, `organisation_id`, `created_by` and `created_at`, and no delete; on `exercise_favourites` select, insert and delete. `expectedSchema` lists them and the schema checks pass.
- As the application role: a row with a link and an uploaded video together is refused; link columns that do not agree are refused; upload columns that do not agree are refused; a `video_ref` outside its pattern is refused; a name of 0 or 101 characters is refused; an update of `created_by` is refused; a delete from `exercises` is refused.
- `drizzle-kit generate` makes no further migration.
- `makeExercise` and `makeFavourite` insert through the owner connection and fill what a test leaves out.

**Test plan:**
- Integration tests as the application role for each refusal above and for a second organisation's rows being invisible; the existing schema-check and migration tests, with the lists extended.

---

## Task 4: `authorise.exerciseChange`

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/src/access/authorise.ts` (modified)
- `apps/api/src/access/authorise.test.ts` (modified)
- `apps/api/test-support/source-rules.ts` (modified)
- `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- `authorise.exerciseChange(actor, exercise)` returns an `ExerciseChangeScope { exerciseId, practitionerId, asOwner }` for the creator (`asOwner` false) and for the owner on another's exercise (`asOwner` true, whatever the age of the owner's last authenticator code), and throws `NotAllowedError` for a client and for any other practitioner.
- The scope cannot be made outside `access`: its constructor needs the value the file keeps to itself, as foundation's scopes do, and `ExerciseChangeScope` joins the source rules' `scopeClasses`, so the rules against making or casting a scope cover it.
- A source rule fails when `authorise.exerciseChange` is named outside `apps/api/src/access/` and `apps/api/src/library/`. Rule 19 (`ownerCheckPattern` with the paths of `mayNameOwnerChecks`) is extended so that `library/` may name `authorise.exerciseChange` and no other owner check: `library/` is not added to `mayNameOwnerChecks`, and `authorise.owner` named in a `library/` file still fails.

**Test plan:**
- Unit tests: one per caller above, the owner with a stale code and with none, the owner on their own exercise; the source rules shown failing on a planted call outside `library/`, on a planted `authorise.owner` inside `library/`, and on a planted cast.

---

## Task 5: Exercises data access

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.data.ts` (new)
- `apps/api/src/library/exercises.data.int.test.ts` (new)
- `apps/api/test-support/source-rules.ts` (modified)
- `apps/api/src/source-rules.test.ts` (modified)
- `apps/api/test-support/databases.ts` (modified) — `ownerRows` reads `exercises`

**Acceptance criteria:**
- `library` is in the source rules' table of import directions, importing `db`, `access`, `http` and the shared files (Task 28 adds `accounts`); `app.ts` and `server.ts` may import `library`.
- With `library` in that table, the source-rule tests' `rulesBrokenBesideDirections` (which leaves rule 1 out for a part the table did not name) is removed and its call sites use `rulesBroken`, and `mayNameExerciseChange` joins `pathsNamed`, whose test reads every path a rule names (`decisions.md`, entry [2026-12-16][d]).
- Reads: a list by filter (`all`, `mine`, `archived`) and search, and one exercise by id, each with the creator's name read from `accounts`, also for a deactivated account. `all` and `mine` leave archived exercises out.
- The list is ordered by the name without regard to capitals, then by `id`; two exercises of one name come in the same order on every read.
- Search matches text in the name or the instructions without regard to capitals, and treats `%`, `_` and `\` as plain characters.
- Writes: insert an exercise (the creator and the time given by the caller); update name, measure and instructions; set and clear `archived_at`.
- A second organisation's exercises are neither read nor changed by any function of the file.

**Test plan:**
- Integration tests against PostgreSQL with two organisations: each read and write; the order with equal names and mixed capitals; a search for `50%` and `a_b`; the isolation test Key rule 1 requires.

---

## Task 6: List, open and create

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.service.ts` (new)
- `apps/api/src/library/exercises.routes.ts` (new)
- `apps/api/src/library/exercises.routes.int.test.ts` (new)
- `apps/api/src/library/exercises.data.ts`, `exercises.data.int.test.ts` (modified) — the list and the opened exercise read the caller's favourite mark
- `apps/api/test-support/route-tests.ts` (modified) — `stateOf` reads `exercises` and `exercise_favourites`
- `apps/api/test-support/databases.ts` (modified) — `ownerRows` reads `exercise_favourites`, ordered by its key, since it has no `id`
- `apps/api/src/app.ts`, `app.int.test.ts` (modified) — the route set, and the test's list of every registered route

**Acceptance criteria:**
- `GET /exercises`, `POST /exercises` (name, measure, instructions) and `GET /exercises/:exerciseId` answer as `design.md` (Routes) says, through `authorise.practitioner`; `canChange` is true for the creator and for the owner and false for any other practitioner; `video` in the list is `'none'`, `'link'` or `'upload'` as the data access reads it (`decisions.md`, entry [2026-12-16][e]), and `null` in an opened exercise until Tasks 9 and 25 answer a link and an upload.
- A created exercise stores the caller as its creator and the clock's time; an empty instructions text is stored as none.
- `favourite` in the list and in an opened exercise is read from `exercise_favourites` for the caller — never a fixed value — by `listExercises` and `exerciseById` of `exercises.data.ts`, so a mark made with the factory shows, and a colleague's mark does not; Task 8 adds the routes that set it and the `favourites` filter (`decisions.md`, entry [2026-12-16][e]).
- Kind C callers (`.ndf/project/testing.md`, Access matrix): a practitioner sees only their organisation's exercises; a client gets `not_allowed` on each route and nothing is created; nobody signed in gets `not_signed_in`; a practitioner of another organisation gets `not_found` for this organisation's id. A second-step and a setup session are refused on each route.
- Each limit of the create body is refused as `invalid_input` with nothing stored.
- Two practitioners of one organisation read the same exercises.
- The creator stored is the `practitionerId` of the caller's scope; a create body that names a creator, an organisation or an id is refused as `invalid_input` (the shared schema is strict). The table checks the creator's organisation, not that the account is a practitioner (`decisions.md`, entry [2026-12-16][c]).

**Test plan:**
- Integration tests through the HTTP API for each route: the success case, each validation failure, and each caller of kind C with the assertion that nothing changed on a refusal. The shared snapshot of the route tests (`stateOf` in `apps/api/test-support/route-tests.ts`) reads only foundation's tables: it is extended to `exercises` and `exercise_favourites` here, so that "nothing changed" covers them in this task and in Tasks 7 to 9 (`decisions.md`, entry [2026-12-16][c]).

---

## Task 7: Change, archive and unarchive

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.service.ts` (modified)
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/exercises.change.int.test.ts` (new)
- `apps/api/test-support/route-tests.ts`, `apps/api/src/app.int.test.ts` (modified) — `call` sends a body with `PUT`; the list of every registered route

**Acceptance criteria:**
- `PUT /exercises/:exerciseId`, `POST …/archive` and `POST …/unarchive` read the exercise inside the transaction, call `authorise.exerciseChange`, and pass its scope — never a separate id — to the service. The exercise handed to the check is the row the data access returned in that transaction, never an object built from the request; an id of another organisation finds no row and answers `not_found` before the check runs. The scope's `practitionerId` is the acting practitioner, the owner on a colleague's exercise: no service writes it as the creator (`decisions.md`, entry [2026-12-16][d]).
- The creator can change, archive and unarchive; the owner can do the same on a colleague's exercise, also with an old authenticator code; any other practitioner gets `not_allowed` and a client `not_allowed`, with nothing changed.
- An exercise whose creator's account is deactivated stays in the list and can be changed by the owner alone.
- An archived exercise answers `conflict` to a change; archiving an archived exercise and unarchiving one that is not are `conflict`.
- An archived exercise is absent from `all` and `mine`, present under `archived` for every practitioner, and after unarchiving is as it was.
- A change shows in the next read of every practitioner.
- A change, an archiving or an unarchiving made with `asOwner` true writes one log line with the exercise's id, the route's pattern and the acting account's id, and no text of the exercise; the creator's own change writes none. After the owner changes a colleague's exercise, its creator is still the colleague.

**Test plan:**
- Integration tests: each route with the creator, the owner (fresh code, stale code), another practitioner, a client, another organisation's practitioner; the deactivated creator; each `conflict`; the captured log holding the owner's line and nothing of the exercise's name or instructions. "Nothing changed" on a refusal is read with `stateOf`, which reads the library's tables from Task 6.

---

## Task 8: Favourites

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Files affected:**
- `apps/api/src/library/favourites.data.ts` (new)
- `apps/api/src/library/favourites.data.int.test.ts` (new)
- `apps/api/src/library/exercises.service.ts` (modified)
- `apps/api/src/library/exercises.data.ts` (modified)
- `apps/api/src/library/exercises.data.int.test.ts` (modified) — the `favourites` filter; its test of an unknown filter takes another value than `favourites`
- `apps/api/src/library/exercises.routes.int.test.ts` (modified) — Task 6's refusal of `filter=favourites` becomes a list
- `apps/api/test-support/route-tests.ts` (modified) — the practitioner routes' refused callers and `pendingCookie`, copied in the route tests of Tasks 6 and 7, move here before a third copy
- `apps/api/src/library/exercises.change.int.test.ts`, `apps/api/src/app.int.test.ts` (modified) — Task 7's copy of those helpers; the list of every registered route
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/favourites.int.test.ts` (new)

**Acceptance criteria:**
- `PUT` and `DELETE /exercises/:exerciseId/favourite` mark and unmark an exercise for the calling practitioner; marking twice and unmarking an unmarked one both answer 204 and leave one row or none.
- A mark made through these routes is seen by its practitioner — `favourite` in the list and in the opened exercise, which Task 6 reads, and the `favourites` filter, which this task adds to `listExercises`, removing Task 6's route-level refusal of it (`decisions.md`, entry [2026-12-16][f]) — and by no other practitioner, on an own exercise and on a colleague's.
- An archived exercise answers `conflict` to a new mark; a mark made before it was archived can still be removed, is kept through archiving, and the exercise is back under `favourites` after unarchiving. The `favourites` filter leaves archived exercises out.
- A second organisation's favourites are neither read nor changed.
- A mark is written and removed for the `practitionerId` of the caller's scope only: no route takes an account from the request, and marking or unmarking leaves another practitioner's mark on the same exercise as it was (`decisions.md`, entry [2026-12-16][c]).

**Test plan:**
- Integration tests: the routes with two practitioners and a client; the archived cases; the data file's isolation test; another practitioner's mark unchanged by marking and unmarking. "Nothing changed" on a refusal is read with `stateOf`, which reads the library's tables from Task 6.

---

## Task 9: A linked video on the server

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.service.ts` (modified)
- `apps/api/src/library/exercises.data.ts` (modified)
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/video-link.int.test.ts` (new)
- `apps/api/src/library/exercises.routes.int.test.ts` (modified) — the refusal of `videoAddress` and `videoOf` and the opened exercise's `video: null` for a link, both Task 6's for now
- `apps/api/src/library/exercises.data.int.test.ts`, `apps/api/src/app.int.test.ts` (modified) — `updateVideoLink` among the data file's writes; the list of every registered route

**Acceptance criteria:**
- Each route of this task that changes a video hands `authorise.exerciseChange` the row the data access returned in its transaction, as Task 7's routes do (`decisions.md`, entry [2026-12-16][d]).
- Task 6's route refuses `videoAddress` and `videoOf` on `POST /exercises` as `invalid_input`, and answers `video: null` in an opened exercise: this task lifts both — the two fields are taken as `design.md` (Routes) says, and an opened exercise with a link answers the link (`decisions.md`, entry [2026-12-16][f]).
- `PUT /exercises/:exerciseId/video-link` parses `address` with `parseVideoAddress` and stores the site, the video and a Vimeo key; an address it does not recognise is `invalid_input` and the exercise's video stays as it was. The server contacts neither site.
- `DELETE /exercises/:exerciseId/video` removes the link. Both routes use `authorise.exerciseChange`.
- `POST /exercises` accepts `videoAddress` (parsed the same way) or `videoOf` (the id of a readable exercise that is not archived, whose link is copied), never both (`invalid_input`); `videoOf` naming an archived exercise is `conflict`, an unknown one `not_found`. `videoCopied` is true when a link was copied.
- The list shows `video: 'link'`; an opened exercise shows `{ kind: 'link', site, ref, key? }` and nothing of the address as typed.
- After a copy, changing or removing the link of either exercise leaves the other's as it was.
- `PUT …/video-link` and `DELETE …/video` made by the owner on a colleague's exercise write the owner's log line of Task 7 (through `changeOfExercise`, which Task 25 keeps for them, the replaced video's file removed after it returns), and the creator's own change writes none (`decisions.md`, entry [2026-12-16][g]).
- An unlisted Vimeo video's key is written to no log line and to no error answer: a refused link answers `invalid_input` with the shared fixed text, and the log line of an owner's change holds no part of the link (`decisions.md`, entry [2026-12-16][c]). A test makes the table's key check refuse a key (written past the service) and shows the key and the constraint's detail in neither the answer nor the captured log: an unexpected error goes through the central handler, which never prints a driver error's message.

**Test plan:**
- Integration tests: each route's success case; three refused addresses (another site, a `javascript:` address, a name that only contains "youtube.com"); the callers of Task 7; the copy cases; the owner's line on both routes for a colleague's exercise and none for the creator; the table's key check made to refuse a key, with neither the key nor the constraint's detail in the answer or the captured log.

---

## Task 10: The library page and the navigation entry

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=13 · runtime=n/a
**Files affected:**
- `apps/web/src/screens/library/library-page.tsx` and its style sheet (new)
- `apps/web/src/screens/library/exercise-card.tsx` and its style sheet (new)
- `apps/web/src/screens/library/library-page.test.tsx` (new)
- `apps/web/src/router.tsx` (modified)
- `apps/web/src/ui/navigation-rail.tsx` (modified)
- `apps/web/src/ui/navigation-rail.test.tsx` (modified)
- `apps/web/src/layouts/signed-in-layout.test.tsx` (modified)
- `e2e/protected-addresses.json` (modified); `apps/web/src/router.test.tsx` unchanged — its test of the guarded pages reads that file
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `e2e/look.spec.ts` (modified)
- `apps/web/src/ui/navigation-rail.module.css`, `apps/web/src/ui/button.tsx`, `button.module.css`, `button.test.tsx`, `apps/web/test-support/fake-api.ts`, `e2e/first-run.spec.ts`, `e2e/sign-in.spec.ts` (modified) — the rail's padding at phone width, `LinkButton`, the fake list answer, and the browser tests that count the rail's entries

**Acceptance criteria:**
- `/library` lists the exercises `GET /exercises` returns, with the four filters as one segmented control, a search field and the primary button for a new exercise; choosing a filter or typing a search asks the server again.
- A card shows the name, the creator's name, the measure, a mark when the exercise has a video and a star that shows and toggles the favourite; it holds no player and no frame.
- An empty list says so, with its own text under *Favourites*; a failed load shows the shared error notice.
- Every practitioner's navigation has the library entry ("Bibliotheek", "Library") — `{ to: '/library', label: 'rail.library' }` in the rail's `practitionerEntries` — and the library's addresses sit in `router.tsx`'s `RequireRole audience="practitioner"` group; a client's navigation has none, and the guard does not show a client the library's pages. The rail test in `e2e/look.spec.ts` that counts the owner's entries counts the new one. `/library` joins `e2e/protected-addresses.json`, so the router's test of the guarded pages and the browser test that opens each listed address signed out cover it.
- The look follows the concept on the binding elements of `design.md` (Verification ground truth, "The look of the library screens").
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, its library page, at 1280 and 390 pixels wide, on the binding elements of `design.md`.

**Test plan:**
- Component tests with the fake API: the list with its fields; each filter and the search sending its request; the star's two requests; both empty texts; the error notice; the navigation for a practitioner and for a client; no `iframe` in the list. `e2e/look.spec.ts` gains the library page at both widths.

---

## Task 11: The exercise page

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `apps/web/src/screens/library/exercise-page.tsx` and its style sheet (new)
- `apps/web/src/screens/library/exercise-page.test.tsx` (new)
- `apps/web/src/screens/library/favourite-star.tsx` and its style sheet (new), `exercise-card.tsx` and its style sheet, `library-page.tsx` (modified) — the star, taken out of the card so the card and the page share it
- `apps/web/src/ui/button.tsx`, `apps/web/test-support/fake-api.ts`, `render-app.tsx`, `e2e/look.spec.ts` (modified) — `LinkButton` passing router state, the opened-exercise answer, an address with state in the tests, the page at 390 pixels
- `apps/web/src/router.tsx` (modified)
- `e2e/protected-addresses.json` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)

**Acceptance criteria:**
- `/library/:exerciseId` joins `e2e/protected-addresses.json`.
- The favourite star is one component the card and the page share, with one label and one rule: on an archived exercise it can only remove a mark made earlier, as on the card (`decisions.md`, entries [2026-12-16][h] and [2026-12-16][j]).
- `/library/:exerciseId` shows the name, the measure, the creator's name, the instructions as text with their line breaks — never as markup — and the favourite star.
- With `canChange` true it offers edit, archive or unarchive, and "copy and adapt"; with `canChange` false it offers "copy and adapt" and the star only. An archived exercise says that it is archived and offers unarchive to who may change it, and no edit or copy; its star only removes a mark made earlier.
- Archiving and unarchiving ask the server and show the result; a `conflict` answer shows the action's own text and loads the exercise again.
- An id the server answers `not_found` shows the not-found text inside the layout.

**Test plan:**
- Component tests with the fake API: each of the three sets of actions; instructions holding `<b>` shown as text; archive and unarchive; `conflict`; `not_found`. The page's star: marking and unmarking, each request and the exercise loaded again; on an archived exercise with a mark made earlier the star removes it, and without one it is disabled. The card's star tests in `library-page.test.tsx` keep passing on the shared component.

---

## Task 12: The exercise form: new, edit and copy

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/web/src/screens/library/exercise-form.tsx` and its style sheet (new)
- `apps/web/src/screens/library/exercise-form.test.tsx` (new)
- `apps/web/src/screens/library/library-page.tsx`, `library-page.test.tsx` (modified) — the "new exercise" link hands on the library's address
- `apps/web/src/router.tsx` (modified)
- `e2e/protected-addresses.json` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `apps/web/src/screens/library/exercise-page.tsx`, `exercise-page.test.tsx`, `exercise-card.tsx` (modified) — the "video was not copied" notice on the saved exercise's page, `libraryAddressIn` shared from the card
- `apps/web/src/ui/text-field.tsx`, `text-field.module.css`, `text-field.test.tsx` (modified) — `TextField`'s `prose` option and `TextArea`
- `apps/web/test-support/fake-api.ts`, `e2e/look.spec.ts` (modified) — the created-exercise answer; the form at 390 pixels

**Acceptance criteria:**
- `/library/new` and `/library/:exerciseId/edit` join `e2e/protected-addresses.json`.
- The library page's "new exercise" link hands on the library's address with its filter and search (`OpenedFromLibrary` router state), as the exercise page's edit and copy links do.
- `/library/new` creates and `/library/:exerciseId/edit` changes an exercise: name, measure (three choices), instructions, in that order; the limits are checked before sending with the shared schemas, and each has its own text.
- `/library/new?copy=<id>` opens filled with that exercise's name, measure and instructions and stores nothing until saved; saving sends `videoOf` with that id. A copy whose answer has `videoCopied` false although the original had a video says that the video was not copied. (Task 13 narrows both once the copy form has a video field: no `videoOf` when the link is changed or emptied, and the notice only when `videoOf` was sent.)
- A failed save keeps what was entered and offers a retry; a successful one opens the exercise's page, handing on the library's address the form was opened with (`OpenedFromLibrary` router state), so the page's way back still returns to the filtered list (`decisions.md`, entry [2026-12-16][k]).
- The form works at 390 pixels wide: no field is cut off and every control can be reached.

**Test plan:**
- Component tests with the fake API: a valid create and a valid edit; each limit; a failed save keeping the values; the copy form filled and sending nothing on opening; the "video was not copied" text. A save hands on the `OpenedFromLibrary` state the form was opened with, and the page falls back to the plain list when the form was opened without one; the library page's "new exercise" link carries the filtered address.

---

## Task 13: The linked player, the link field and the preview's policy

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `apps/web/src/ui/linked-video-player.tsx` and its style sheet (new)
- `apps/web/src/ui/linked-video-player.test.tsx` (new)
- `apps/web/src/screens/library/video-field.tsx` (new)
- `apps/web/src/screens/library/video-field.test.tsx` (new)
- `apps/web/src/screens/library/exercise-form.tsx`, `exercise-page.tsx` (modified)
- `apps/web/src/screens/library/exercise-form.test.tsx` (modified) — Task 12's tests of the copy's `videoOf` and the "not copied" notice narrowed to the copy's link
- `apps/web/src/screens/library/exercise-page.test.tsx` (modified) — Task 11's test "holds no player and no frame" for an exercise with a link becomes the test that the page shows the player
- `apps/web/vite.config.ts`, `apps/web/vite-config.test.ts` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `packages/shared/src/library.ts`, `index.ts`, `library.test.ts` (modified) — `watchAddress`, the address shown for a stored link, beside `playerAddress`
- `e2e/look.spec.ts` (modified) — the video field in the form's 390-pixel test

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): both real players work inside the frame's `sandbox` value. The tests never contact the sites; the owner's check at the feature's close is the test. If a player does not work in it, the value is dropped for both and the reason recorded in `decisions.md`.

**Acceptance criteria:**
- `LinkedVideoPlayer` renders a frame whose `src` is `playerAddress(link)` and nothing a user typed, with `referrerpolicy="strict-origin-when-cross-origin"`, `allow="fullscreen; picture-in-picture; encrypted-media"`, the `sandbox` value of `design.md` (Web app), a translated `title`, and a size of at least 200 by 200 pixels. With `load="tap"` it renders a play control and no frame until that is activated.
- The exercise page shows the player, with `load="open"`, for an exercise with a link; the list never does. The opened exercise's link carries `kind: 'link'`, which `videoLinkSchema` and so `playerAddress` refuse: the page hands the player the link without it (`decisions.md`, entry [2026-12-16][b]), and a component test with a faked answer that parses with the shared schema shows the frame.
- The form's video field has a link input; saving a new or changed link calls `PUT …/video-link` (or sends `videoAddress` when creating), a refused link shows "the link is not recognised" at the field and keeps what was typed, and a link can be removed.
- A blank or emptied field sends no address: creating leaves `videoAddress` out, and an emptied field on an exercise with a link calls `DELETE …/video`, never `PUT` with an empty address, which the server refuses. On a copy, a link typed in the field is sent as `videoAddress` and `videoOf` is dropped (the server refuses both together). A `conflict` from the two link routes shows a text of its own and loads the exercise again (`decisions.md`, entry [2026-12-16][i]).
- The copy form opens with the original's link in the field (`spec.md`, Success criteria, Copy): left as it is, the save sends `videoOf`; changed, it sends `videoAddress` and no `videoOf`; emptied, it sends neither, and the copy has no video. The link shown is built from the stored link (the opened exercise holds no typed address) and parses back to it with `parseVideoAddress`, which a test pins; an original whose video is uploaded shows an empty field, and left untouched the save still sends `videoOf` (Task 32 names that video in the field). The "video was not copied" notice of Task 12 shows only when `videoOf` was sent (`decided-without-owner.md`, entry 8).
- A save of the exercise that succeeds while the link's request after it fails keeps the form open, with the link's own text at the field and everything entered kept; a retry sends both again, which is harmless.
- The policy of the preview is exactly `default-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'`, and the test of the web app's settings pins that text. (Task 15 adds `base-uri 'self'; form-action 'self'` to it — `decisions.md`, entry [2026-12-16][o].)

**Test plan:**
- Component tests: the frame's attributes for a YouTube link, a Vimeo link and one with a key; a link object with a forged `ref` rendering no frame; `load="tap"` before and after the tap; the field's save, refusal and removal. The settings test with the new policy text.
- Form tests with the fake API (`exercise-form.test.tsx`): a copy with the link unchanged sends `videoOf` and no `videoAddress`; changed, `videoAddress` and no `videoOf`; emptied, neither; the shown link parses back to the stored link with `parseVideoAddress`, for a YouTube link, a Vimeo link and one with a key; an original with an uploaded video and its field left empty sends `videoOf`; the "not copied" notice shows when `videoOf` was sent and `videoCopied` is false, and not when the link was changed or emptied; a link request failing after a successful save keeps the form open with the link's own text and every value, and the retry sends both; a `conflict` from each link route shows its own text and loads the exercise again.

---

## Task 14: The page watch's named hosts and the library's browser tests

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,pq · promotions=1 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `e2e/fixtures.ts` (modified)
- `e2e/library.spec.ts` (new)
- `e2e/fixtures.spec.ts` (modified)
- `e2e/look.spec.ts` (modified) — the opened exercise with its player at 390 pixels
- `.ndf/project/testing.md` (modified)

**Acceptance criteria:**
- `pageWatch.answerWithEmptyPage(address)`, which names the address's host and answers the address with an empty page (named `answersItself(host)` until Task 14's review joined the naming and the answer — `decisions.md`, entry [2026-12-16][n]): a request to a host a test named is not reported; a named host that received no request fails the test; a request to any host a test did not name fails it as before, which the existing test of a request to another host still shows.
- A browser test, at the phone's and the desktop's width, has a practitioner reach the library from the navigation, create an exercise with a YouTube link, find it under *Mine*, mark it and find it under *Favourites*, and open it.
- On the opened exercise the test answers the player's address itself with a stand-in page: the frame's document loads, no policy violation is reported, the request's `referer` — read with `request.headerValue('referer')` — is the app's origin and nothing more of the page's address, and a frame from a host the policy does not name is refused and reported.
- `.ndf/project/testing.md` (Suite execution) lists the library path among the browser tests' critical paths.
- At 390 pixels wide the opened exercise with a link fits: the player's frame lies inside the main area, measures at least 200 by 200 pixels, and the page does not scroll sideways (`e2e/look.spec.ts`, with the player's host named to the page watch; left by Task 13, whose look test could not name it — `decisions.md`, entry [2026-12-16][m]).

**Test plan:**
- The browser tests above, and the exercise page with its player in the 390-pixel look test. The stand-in answer mocks no response of YouTube's: it is an empty page; only the player's address form is taken from `docs/references/video-embeds.md` — no source for a body, implementation-derived. A test of the fixture itself for each of its three outcomes.

---

## Task 15: The proxy's policy for the players

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr,sc,pg,pq · promotions=0 · waivers=0 · dispatches=12 · runtime=n/a
**Files affected:**
- `deploy/proxy/Caddyfile` (modified)
- `deploy/compose.test.ts` (modified) — its tests of the Caddyfile
- `deploy/HOSTING.md` (modified)
- `apps/web/vite.config.ts`, `apps/web/vite-config.test.ts` (modified) — `base-uri` and `form-action` in the preview's policy

**Acceptance criteria:**
- The proxy's content security policy is the same text as the preview's (Task 13); a test reads both files and fails when they differ.
- Both policies are the text of `design.md` (Web app), which adds `base-uri 'self'; form-action 'self'` to Task 13's (`decisions.md`, entry [2026-12-16][o]); the test of the web app's settings is the one pin of the text, and the proxy's tests compare with it.
- The proxy sends a `Permissions-Policy` that names `https://www.youtube-nocookie.com` and `https://player.vimeo.com` for `fullscreen`, `picture-in-picture` and `encrypted-media`, and nobody for the other features it lists — among them the camera, the microphone, location, payments, USB devices and the browser's advertising topics (`browsing-topics`). `attribution-reporting`, `join-ad-interest-group` and `run-ad-auction` were probed and left out: Chromium 153 does not know them, and a name it does not know writes an error to the console on every page (`decisions.md`, entry [2026-12-16][o]).
- `caddy validate` accepts the configuration in the image's build.
- The hosting guide says that the app's pages load a player from those two sites and nothing else from another website, and what opening a video tells those sites: the visitor's internet address and the app's origin; that the player may set cookies and loads from further hosts of its own; and that whether that needs the visitor's consent was not established.

**Test plan:**
- The text tests of the proxy configuration, extended: the header block pins the `Permissions-Policy`, every feature but the player's three with nobody allowed; the comparison with `apps/web/vite.config.ts`; `apps/web/vite-config.test.ts` pinning the new policy text; a test that the hosting guide names both player sites, taken from the Caddyfile's `frame-src` (the guide's other statements are checked by review against `docs/references/video-embeds.md`, not pinned as prose).
- A probe of the installed Chromium for each feature name, its result in `decisions.md`.
- The browser tests run under the new policy and fail on any violation, which shows that no page sets a `<base>` or posts a form to another address.

---

## Task 16: A route that takes a stream body

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/api/src/http/routes.ts` (modified)
- `apps/api/src/http/create-app.ts` (modified)
- `apps/api/src/http/cross-site-check.ts` (modified)
- `apps/api/src/http/create-app.test.ts`, `cross-site-check.test.ts`, `routes.test.ts` (modified)
- `apps/api/src/server.int.test.ts` (modified)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- The option is set by a route set method of its own, `fullStream(method, path, handler, streamBody)`, a full-session route; it joins the source rules' `routeSetMethods`, so the rules on where routes are registered cover it.
- Before the helper is changed, tests show that every registered route refuses a body over 100 kilobytes and a body that is not JSON; they stay green through the task.
- A route can be registered with `{ contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] }, maxBytes }`; the registry records it.
- For a request whose method and path pattern match such a route: the 100-kilobyte limit does not apply; a content type with the prefix or the exact value is accepted and any other, or none, is `not_allowed`; a request without the app's own origin is `not_allowed` exactly as on every route; the handler receives the body unread.
- The same path with another method, and every other route, is held to both rules as before.

**Test plan:**
- Unit tests on a test-only route set with one stream route: each line above; integration test on the started server sending 200 kilobytes to the stream route (accepted, counted by the handler) and to another route (refused). The test of the registry holding exactly one stream route comes with the route, in Task 28.

---

## Task 17: A time limit on a small body, and Node's limit on a request

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=11 · runtime=n/a
**Files affected:**
- `apps/api/src/http/body-deadline.ts` (new)
- `apps/api/src/http/body-deadline.int.test.ts` (new)
- `apps/api/src/http/create-app.ts` (modified)
- `apps/api/src/errors.ts` (modified)
- `apps/api/src/server.ts` (modified)
- `apps/api/test-support/hono-routes.ts` (modified) — the count of the app's global middleware

**Acceptance criteria:**
- A request on a route without the stream option whose body has not arrived completely 30 seconds after the request began is answered `invalid_input` with a fixed text and `Connection: close`, through an error class in `apps/api/src/errors.ts`; the time allowed is a parameter, so a test uses a short one.
- The time runs to the end of the body, not of the handler: a request whose body arrived in time and whose handler then works longer than the limit is answered normally.
- A request on a stream route is not timed by it — known from the same match result the body limit and the content-type rule use (`streamBodyOf` in `create-app.ts`; `decisions.md`, entry [2026-12-16][q]), never from a check of its own. A request without a body is not delayed.
- The check runs before the body limit. Under an in-process test request, which has no incoming request to time, it does nothing.
- `server.ts` sets the limit on a whole request (`requestTimeout` on the server `serve` returns, Node's default of 300 seconds before this task) to 30 minutes.

**Test plan:**
- Integration tests on the started server with a body sent in two parts around a short limit; a slow handler after a fast body; a stream route unaffected. Durations asserted are measured with `performance.now()`.

---

## Task 18: Three error codes for an upload

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `packages/shared/src/errors.ts`, `errors.test.ts` (modified)
- `apps/api/src/errors.ts`, `errors.test.ts` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `packages/shared/src/translations.test.ts` (modified) — each text naming its limits

**Acceptance criteria:**
- `video_too_long` (status 422), `video_too_large` (413) and `not_a_video` (415) are in the shared list of codes, each with an error class whose message is a fixed text, a status, and a text in both translation files that names the limit — 60 seconds; 500 megabytes, a picture beyond 4K or more than 240 frames a second (requirement 14; all three end up as `video_too_large` — the size in Tasks 20, 27 and 28, the picture and rate in Task 21); an MP4 or MOV video.

**Test plan:**
- The existing tests of the codes, the statuses and the translation keys, extended to the three; a test that each text names its limits in both languages.

---

## Task 19: Video settings, start checks, README and tooling

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=1 · waivers=0 · dispatches=16 · runtime=n/a
**Files affected:**
- `apps/api/src/config.ts`, `config.test.ts` (modified)
- `./.env.example`, `apps/api/src/env-example.test.ts` (modified)
- `apps/api/src/server.ts`, `server.int.test.ts` (modified)
- `apps/api/test-support/local-settings.ts`, `test-servers.ts` (modified)
- `e2e/playwright.config.ts` (modified)
- `./README.md` (modified)
- `CLAUDE.project.md` (modified)
- `apps/api/src/library/video-converter.ts`, `video-converter.test.ts` (new) — `answersVersion`, the start check's question to each program, and its limit; Task 22 adds `probe` and `convert`
- `apps/api/src/tooling-docs.test.ts` (new) — the README and `CLAUDE.project.md` naming ffmpeg and the settings
- `e2e/prepare-database.ts`, `.gitignore` (modified) — the browser tests' video folder
- `apps/api/test-support/local-settings.test.ts`, `browser-test-servers.test.ts` (modified) — the settings the server is given
- the tests that build a server's settings by hand (modified) — `testSettings` instead
- `.ndf/project/testing.md` (modified) — ffmpeg among what the tests need
- `apps/web/src/session/use-loaded.test.tsx` (modified) — a race in a held-answer test, found by the full run

**Acceptance criteria:**
- `VIDEO_DIR`, `FFMPEG_PATH` and `FFPROBE_PATH` are required settings, each an absolute path; a missing or relative one stops the start with a message that names the setting and no value.
- At its start the server checks that `VIDEO_DIR` exists and can be written, and that both programs answer their version; it stops with the setting's name otherwise.
- Every test that starts the server (`test-servers.ts`, which `server.int.test.ts` uses), the browser tests (`e2e/playwright.config.ts`, through `localVideoSettings` of `local-settings.ts`, beside `localServerSettings`, which the host commands also use and which stays free of the programs) and `pnpm dev` (which reads the root `.env`; `.env.example` and the README carry the three settings, and each developer adds them to their own `.env`) give it a video directory of their own — a temporary one for tests — and the programs' paths; a test server's directory is removed when it stops.
- The README says how to install ffmpeg and what the three settings are; `CLAUDE.project.md` (Required tooling) names ffmpeg and ffprobe.

**Test plan:**
- Unit tests of the three settings; started-server tests for a directory that cannot be written and a program path that does not exist; the example-file test.

---

## Task 20: The video store

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=1 · waivers=0 · dispatches=14 · runtime=n/a
**Files affected:**
- `apps/api/src/library/video-store.ts` (new)
- `apps/api/src/library/video-store.test.ts` (new)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `.ndf/project/testing.md` (modified)
- `apps/api/src/server.ts`, `server.int.test.ts` (modified) — the start check's probe of the directory moves into the store

**Acceptance criteria:**
- The start check's probe of the video directory, built in `server.ts` by Task 19 at the directory's root, is the store's `checkWritable()`, which `server.ts` calls; it also asks whether the root is writable, making nothing there, and refuses `incoming/` on another file system than the root: it makes `incoming/` if it is missing — not recursively, so a missing `VIDEO_DIR` still fails, as Task 19's test of it shows — and its probe folder inside it, so a probe folder a killed start left is emptied with `incoming/` by `clearIncoming()` (`decisions.md`, entry [2026-12-17][t]).
- `receive(stream, maxBytes, signal)` writes a stream into `incoming/<random uuid>/`, counting; at `maxBytes` plus one byte it stops and reports `video_too_large`; on that, on a stream error, on an abort and when no byte has arrived for 60 seconds it removes the folder it made; the 60 seconds is a parameter, so a test uses a short one. A folder name that exists is an error, never reused.
- `place`, `copy`, `remove`, `discard`, `open(…, range?)`, `size(…)`, `freeBytes()` and `clearIncoming()` behave as `design.md` (Library, `video-store.ts`) says; `open` returns the size and a stream of the whole file or of the asked part, and refuses anything that is not a regular file, a symbolic link included.
- A file's path is `<VIDEO_DIR>/<organisation id in lower case>/<video id>.mp4`, built from an `OrganisationRef` and a video id — the store lower-cases the id `organisationIdOf` returns, which keeps the case it was made with; a video id that is not a UUID is refused before any path is made. Two organisations' files are in two folders, and no function reaches one organisation's file with the other's reference.
- `copy` writes the copy in an upload folder of its own and renames it into place; a copy that fails or is cut off leaves nothing in the organisation's folder.
- Source rules: within `library` only `video-store.ts` imports `node:fs` and `organisationIdOf`.
- `.ndf/project/testing.md` (Mocking conventions) says that the video store is tested on a temporary directory.

**Test plan:**
- Unit tests on a temporary directory: each function; `checkWritable()` on a missing `VIDEO_DIR` (refused, nothing made), on one without `incoming/`, on a root that cannot be written and on `incoming/` on another file system; `size()` with the guards of `open`; a probe folder a killed start left, emptied by `clearIncoming()`; the limit at its boundary; an aborted stream; a copy that fails part-way, leaving the organisation's folder without it and no upload folder behind; a stream that stalls; a symbolic link planted in the organisation's folder; an upper-case organisation id; the isolation between two organisations; the source rules on planted imports.

---

## Task 21: The video rules

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/api/src/library/videos.rules.ts` (new)
- `apps/api/src/library/videos.rules.test.ts` (new)

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): a phone's recording states its frame count — checked here on files ffmpeg made in the phones' forms; a phone's own file is carried to Task 32's owner check (`decisions.md`, entry [2026-12-17][v]). `checkProbe` refuses a file that states none; if real phone files turn out to state none, the rule is corrected through the plan, and with it the `not_a_video` text, which tells such a file's owner to choose an MP4 or MOV video (`decisions.md`, entry [2026-12-16][s]).

**Acceptance criteria:**
- `stateOf(exercise, now)` gives `being_prepared`, `ready` or `failed`; a stored *being prepared* whose upload time is more than 15 minutes before `now` is `failed`, and exactly 15 minutes is still `being_prepared`.
- `checkProbe(probe)` gives `ok` only for (Task 22 adds the codec allowlist, `decisions.md`, entry [2026-12-17][w]): the MP4 and MOV family; at most 8 streams; a video stream that is not an attached picture; a stated frame count equal to the counted packets; a length over 0 and at most 60.5 seconds; a picture of at most 3840 by 2160 points either way round; at most 240 frames a second; at most 14,520 frames.
- It gives `not_a_video` for another family, no real video stream (the first video stream judged, an attached picture there refused), no stated frame count, or a count that differs from the packets; `video_too_long` over 60.5 seconds; `video_too_large` beyond the picture, rate or frame ceilings.
- `needsToneMapping(probe)` is true exactly when the video stream's `color_transfer` is `arib-std-b67` or `smpte2084`, the two values `docs/references/ffmpeg.md` ("The conversion") names for an HDR recording, and false for any other value or none. It is the only place that decides the `hdr` option of a conversion.
- The input is what ffprobe prints, parsed as unknown data: a missing, malformed or non-numeric field is `not_a_video`, never an exception.

**Test plan:**
- Unit tests: both sides of each boundary (60.5 seconds, 3840 by 2160 and 2160 by 3840, 240 frames a second, 8 streams, 15 minutes); each `not_a_video` case, built from the outputs recorded in `docs/references/ffmpeg.md` ("Reading a file before converting"); `needsToneMapping` for both HDR values, for `bt709` and for a stream without the field; malformed input.

---

## Task 22: Sample videos and the converter

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=1 · waivers=0 · dispatches=31 · runtime=n/a
**Files affected:**
- `apps/api/test-support/sample-videos.ts` (new)
- `apps/api/src/library/video-converter.ts`, `video-converter.test.ts` (modified; made by Task 19 with `answersVersion`) — the unit tests of the start function and the command lines on stand-in programs
- `apps/api/src/library/video-converter.int.test.ts` (new)
- `apps/api/test-support/stand-in-converter.ts` (new)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)
- `docs/references/ffmpeg.md` (modified)
- `.ndf/project/testing.md` (modified) — the stand-in for one start of a program, in the converter's tests
- `apps/api/src/library/videos.rules.ts`, `videos.rules.test.ts` (modified) — the codec allowlist in `checkProbe`, `allowedCodecs` written there once
- `packages/shared/src/translations/en.json`, `nl.json`, `packages/shared/src/translations.test.ts` (modified) — the `not_a_video` text names a phone camera's video

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): the ffprobe and ffmpeg argument lists behave on this machine's ffmpeg as they did on Debian 12's 5.1.9. The task's tests are the probe; where an argument behaves otherwise the plan is corrected first.

**Acceptance criteria:**
- `sample-videos.ts` makes, with ffmpeg, short samples in the forms of `docs/references/ffmpeg.md`: a rotated HEVC `.mov`, a 10-bit HDR-tagged one, an H.264 `.mp4`, one without sound, one past the 60.5-second limit (70 seconds, so the conversion's cap of 61 shows too), one cut to half its bytes with its index first; and non-videos: a renamed JPEG, a text file, an MP4 with sound only, a playlist naming a local file, an AVIF still; off the allowlist: an MPEG-4 Part 2 video, an H.264 video with MP3 sound; beside an H.264 video: cover art (MJPEG) after it and a second sound in MP3, each with a decoder off the list; and a data track (a timecode), which has no decoder. Each recipe runs on this ffmpeg and on the image's (Task 35), or names the version it needs and its other form.
- `probe(path)` and `convert(inputPath, outputPath, { hdr })` start the configured programs from their absolute paths with an argument array, no shell, an empty environment, the input's folder as working directory, `-protocol_whitelist file`, `-format_whitelist mov`, `-codec_whitelist` of `allowedCodecs` before the input, `-nostdin` for ffmpeg (ffprobe has none; its input is `/dev/null`, never a free descriptor 0, which a test asserts), ignored output, a lowered priority (started through `/usr/bin/nice`, the program's absolute path after it), and a kill of the program's whole process group at their limit (30 seconds; 10 minutes) or on an abort of the optional `signal` each takes, ending as `cancelled`; ffprobe's output is read up to 1 MiB, more being a refusal; neither `-enable_drefs` nor `-use_absolute_path` is ever passed, which a sample whose external data reference names a named pipe proves; `convert` runs with 2 threads for decoding, encoding and the filters. The limits are parameters, so a test uses short ones.
- Each video sample converts to H.264 High with 8-bit colour, at most 30 frames a second, AAC stereo where the input had sound, upright, the shorter side at most 720 points and not enlarged, its index before its data — read back with `probe`. The HDR-tagged sample, converted with `hdr` as `needsToneMapping` gives it for that sample's own probe, reads back with 8-bit colour and `bt709` as its transfer, primaries and colour space. The command tags every output `bt709`, so the tags cannot tell a wrong choice: the test decodes a frame of the sample converted with `hdr` as `needsToneMapping` gives it and one converted with `hdr` flipped, and finds the first darker by a margin of a few points (measured on 6.1.1 at about 113 against 125), which shows the test would notice a wrong or inverted choice (`decisions.md`, entry [2026-12-17][w]).
- With `checkProbe`, the 70-second sample is `video_too_long`, and the cut file, the JPEG, the text file, the sound-only file and the playlist are `not_a_video`; the playlist's local file is not read.
- A run past its limit is killed and reported as a failure; a program that cannot be started is a failure, not an exception that reaches a route. An ffprobe that ends on its own with a status other than 0 — the file refused — is not a failure: `probe` returns the documents it printed, or empty ones, and `checkProbe` gives `not_a_video`, so a file ffprobe refuses (cover art or a second sound off the list, a text file) answers as one that is not a usable video, never as the server's fault (`decisions.md`, entry [2026-12-17][w]).
- `answersVersion` (Task 19), `probe` and `convert` start their programs through one function of `video-converter.ts`, which holds what they share — absolute path, argument array, no shell, empty environment, a kill at a limit that ends the run even when a child of the program keeps its output open — and takes whether the output is read; the whitelists, `-nostdin`, the working directory, the priority and the threads are `probe`'s and `convert`'s own (`design.md`, Library; `decisions.md`, entry [2026-12-17][t]). The tests of `answersVersion` in `server.int.test.ts` and `video-converter.test.ts` keep passing.
- Without ffmpeg the tests fail with a message that names it; they are never skipped.
- The codec allowlist applies (`decisions.md`, entry [2026-12-17][w]): `allowedCodecs` — H.264, HEVC, AAC — is written once, in `videos.rules.ts`; `probe` and `convert` pass it as `-codec_whitelist`, so neither ffprobe nor ffmpeg opens any other decoder; `checkProbe` judges the streams the conversion takes — the first video stream (`0:v:0`) and the first sound (`0:a:0`) — and gives `not_a_video` when either is off the list. ffprobe under the allowlist refuses a file any of whose streams has a decoder off it, so a file with cover art or a later sound off the list is `not_a_video` before the rules see it (measured on 6.1.1); a data track has no decoder, passes, and the file converts (an iPhone's file carries data tracks). The `not_a_video` text tells the owner to choose a video a phone's camera filmed, MP4 or MOV. The rules bound the counted frames; the picture size and rate they read come from the file's header and bound nothing against a hostile file — the allowlist, and the conversion's own limits (time, threads, priority, and the container's memory from Task 35), do (`decisions.md`, entry [2026-12-17][v]).
- Only `video-converter.ts` imports `node:child_process` among the files of `apps/api/src` that are not tests — a new source rule in the shape of the rule on database libraries (`databaseLibraries`), since no rule covers a `node:` import today. The stand-in converter answers from a table the test gives it and starts nothing.
- `docs/references/ffmpeg.md` records the version these tests ran on, that the format whitelist `mov` with nothing else beside it was run, the codec allowlist, and what [w] measured: both probe commands' shapes, `{}` and exit 1 for a refused file, a playlist read as one only when its name ends in `.m3u8`, the exit statuses that differ from 5.1.9's, that the rules judge the first video stream, that ffprobe under the allowlist refuses a file any of whose decoders is off it, that ffprobe has no `-nostdin`, the decoder names (`mp3float` for MP3), and that a newer ffmpeg decoding a track phones write (APAC, 7.1) would refuse such files until the list names it.

**Test plan:**
- Integration tests with the real programs on the samples; a conversion with a limit shorter than it takes; the source rule on a planted import. The stand-in's answers have the shape recorded in `docs/references/ffmpeg.md`. `probe` returns `Probe` (`{ entries, packets }`, Task 21) from the note's two commands, each with `-format_whitelist mov` and the codec allowlist, and `checkProbe` judges each sample; an AVIF still, which this ffmpeg writes and reads in the MOV family, is `not_a_video` (this ffmpeg has no HEIC writer, so no HEIC is tested); each sample off the allowlist is refused through `probe` and `checkProbe`, and `checkProbe`'s own codec cases in `videos.rules.test.ts` use documents recorded without the allowlist, since under it such a file reaches the rule empty, and ffprobe itself is shown refusing to open its decoder (its log names the whitelist, no field read from the decoded stream is printed); the samples with cover art and with a second MP3 sound are refused by ffprobe (its exit and its log naming the whitelist) and answer `not_a_video` through `probe` and `checkProbe`, not as a failure, and the sample with a data track is `ok` and converts; the argument lists are asserted: `/usr/bin/nice` first, `-codec_whitelist` before `-i`; `translations.test.ts` checks that the `not_a_video` text, in both languages, names a phone's camera besides MP4 and MOV; a started child's priority is read as lowered (`ps -o ni`, or the arguments a test double sees); the recorded documents in `videos.rules.test.ts` are re-recorded where this ffprobe prints them otherwise. The playlist sample is named `.m3u8` and names a `.ts` that is a named pipe, so a program that opens it blocks: a run without `-format_whitelist` opens it, `probe` finishes before its limit. A rotated sample is made with `-display_rotation` where the ffmpeg has it (6.0 and later), and with `-metadata:s:v rotate=` on 5.1.9, which the image runs (Task 35). The note is corrected where it says "a stream whose `codec_type` is `video`": the rules judge the first video stream, the one `-select_streams v:0` counts and `-map 0:v:0` converts.
---

## Task 23: The conversion queue

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,pq · promotions=0 · waivers=0 · dispatches=6 · runtime=n/a
**Files affected:**
- `apps/api/src/library/conversion-queue.ts` (new)
- `apps/api/src/library/conversion-queue.test.ts` (new)

**Acceptance criteria:**
- One job runs at a time, in the order the places were reserved; at most 5 places wait.
- `reserve()` answers a place or nothing; `start(job)` on a place queues the job and answers whether it was taken — false for a place already started or released, or a queue stopped; `release()` frees an unused place and does nothing to a started one; `waiting()` counts reserved and waiting places. `waitingLimit` (5) is exported, for Task 27 to read (`decisions.md`, entry [2026-12-17][y]).
- A job that throws does not stop the queue; its error is logged by class.
- `stop()` takes no more work, calls the running job's cancel so its program is killed, forgets the waiting jobs, and resolves when the running job has ended. The cancel is the `signal` `convert` and `probe` take, which kills the program's whole process group (Task 22; `decisions.md`, entry [2026-12-17][x]).
**Test plan:**
- Unit tests with jobs the test controls: the order; the sixth reservation refused; a released place reusable; a throwing job; `stop()` during a run and with jobs waiting.

---

## Task 24: The video parts reach the handlers; start and stop

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/app.ts` (modified)
- `apps/api/src/server.ts`, `server.int.test.ts` (modified)
- `apps/api/test-support/test-server.entry.ts`, `test-servers.ts`, `dependencies.ts` (modified)
- `apps/api/src/http/owner-routes.int.test.ts`, `apps/api/src/http/session-kinds.int.test.ts` (modified) — `appRouteSets(videoParts)`
- `apps/api/src/http/create-app.test.ts`, `apps/api/src/library/video-link.int.test.ts` (modified) — the parts taken out of `testDependencies` before `createApp`
- `apps/api/src/library/video-converter.ts`, `video-converter.test.ts`, `video-converter.int.test.ts` (modified) — the program killed when the process exits, its listener removed when the run ends; `processesNaming` moved to `test-servers.ts`
- `apps/api/src/library/video-store.ts`, `video-store.test.ts` (modified) — `clearIncoming` limited to the names the store makes

**Acceptance criteria:**
- The library's route set is made by `exercisesRoutes(videoParts)`, where `videoParts` holds the video store, the converter and the queue. `app.ts` owns `ServerDependencies = RouteDependencies & { videoParts }`; `buildApp(deps: ServerDependencies)` keeps one argument and hands `createApp` the rest; `appRouteSets` becomes `appRouteSets(videoParts)`, so the tests that read every registered route still see the library's. `testDependencies` gives `videoParts` a value whose functions fail when called, so the tests that never touch the library are unchanged; `server.ts` and the test servers make real parts, and tests can give a stand-in converter. `http`'s dependencies and `gated()` are unchanged, and `http` imports nothing of `library` (`design.md`, Library, "How the video parts reach the handlers").
- At its start the server empties `incoming/` of what the store made there — upload folders and the start check's folder, leaving any other entry (`design.md`, Library, `video-store.ts`) — after its checks of Task 19.
- A program the converter started is killed with its process group when the server's process exits while it runs (`process.exit`, an uncaught error); a process ended by the same stop signal sent again runs no exit handler, and that path is accepted (`decisions.md`, entry [2026-12-17][z]).
- At a stop the server stops the queue before the pool closes, in the stop path `serveApp` hands `startServer`; a stop during a conversion ends within the 20 seconds `startServer` gives a stop — measured by the tests; that deadline closes the connections and does not bound the queue's stop (`decisions.md`, entry [2026-12-17][y] item (4)) — and leaves no running program.

**Test plan:**
- Started-server tests: an upload folder and a start check's folder planted in `incoming/` gone after a start and a foreign file left; a stop while the stand-in converter is held open; a stop while the real converter runs on a sample, with no ffmpeg process left; an uncaught error while the real converter runs, with no ffmpeg process left. Unit tests of `clearIncoming` on the names it removes and the ones it leaves, and of the converter's exit listener, removed after a run that ends and after one cancelled.

---

## Task 25: Storing an upload: accept, finish, state and removal

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/api/src/library/videos.rules.ts` (modified) — `earliestStillPrepared`, the 15-minute line `stateOf` and `finishUpload` share
- `apps/api/test-support/route-tests.ts` (modified) — `appWithRecordingMailer` takes a real video store
- `apps/api/test-support/video-files.ts` (new) — a temporary video directory, a planted video file, an exercise's upload id, for the video tests
- `apps/api/src/library/exercises.service.ts` (modified)
- `apps/api/src/library/exercises.data.ts` (modified)
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/video-state.int.test.ts` (new)
- `apps/api/src/library/exercises.routes.int.test.ts` (modified) — a test that opening an exercise with an uploaded video answers its state; Task 6's route answers `video: null` for it, and no test pins that
- `apps/api/src/library/video-link.int.test.ts` (modified) — Task 9's `conflict` on `PUT …/video-link` and `DELETE …/video` for an exercise with an uploaded video becomes a replacement and a removal
- `apps/api/src/library/exercises.data.int.test.ts` (modified) — `updateVideoLink`'s test of an exercise with an uploaded video, which pins the same `conflict` at the data level

**Acceptance criteria:**
- `acceptUpload(ctx, changeScope, { videoId, uploadedAt })` locks the exercise's row, answers `conflict` when it is archived, sets the video to `videoId`, *being prepared*, clears a link, and returns the id of the uploaded video it replaced, if any.
- `finishUpload(ctx, { exerciseId, videoId, outcome, now })` is one conditional update — this exercise, still this video, still *being prepared*, uploaded no more than 15 minutes before `now` — and returns whether it changed a row; a late *ready*, and a finish for a replaced or removed video, change nothing.
- `removeVideo` and `setVideoLink` return the id of an uploaded video they let go of, and their routes remove that file after the transaction; a removal that fails is logged and the request still answers. Until this task, `PUT …/video-link` and `DELETE …/video` answer `conflict` for an exercise with an uploaded video and change nothing (`decisions.md`, entry [2026-12-16][i]); here they replace or remove it: the update clears the upload columns with the link's, and takes the replaced video's id from the row locked `for update` in the same transaction, so a concurrent upload cannot make it remove the wrong file. Their routes go through `changeOfExercise`, which writes the owner's log line of Task 7 with `logOwnerChange` once the change has committed, its work collecting the replaced video's id, and remove that file after it returns (`decisions.md`, entry [2026-12-17][aa]); the upload route of Task 28 writes the line for `acceptUpload`.
- The list shows `video: 'upload'` in any state; an opened exercise shows `{ kind: 'upload', state }` from `stateOf` in place of the `video: null` Task 6 answers for now (`decisions.md`, entry [2026-12-16][f]), so a video still *being prepared* after 15 minutes reads `failed` and stays so.
- While its video is *being prepared* an exercise can be read, changed, marked and archived; after a failed conversion the exercise is as it was but for the video's state.
- Two `acceptUpload` calls for one exercise follow one another, and the second returns the first's video id.
- A video id is always made by the server (`randomUUID`), never taken from a request; `video_id` is unique across organisations, so a clash on `exercises_video_id_unique` — which only a server fault could cause — answers as an unexpected error, with nothing of the constraint's detail in the answer or the captured log, which a test that forces the clash shows (`decisions.md`, entry [2026-12-16][c]).

**Test plan:**
- Integration tests with the clock moved: each state; `finishUpload` on time, late, after a replacement and after a removal; the changes of an exercise while *being prepared*; two transactions at once on one exercise; the file removed after a link replaces an upload, on a temporary video directory; a link set or a video removed while an `acceptUpload` holds the row, removing the right file; a forced clash on `exercises_video_id_unique`, with nothing of the constraint's detail in the answer or the captured log.

---

## Task 26: Copying an uploaded video

**Status:** COMPLETE
**Class:** C2 +security
**Reviewers (declared):** tqg, pg, sr
**Cost:** class=C2+security · reviewers=tqg,pg,sc,sr,pq · promotions=1 · waivers=0 · dispatches=11 · runtime=n/a
**Files affected:**
- `apps/api/src/library/videos.rules.ts`, `videos.rules.test.ts` (modified) — `keepsFreeSpaceFloor`, the 5-gigabyte floor written once
- `apps/api/src/library/exercises.data.int.test.ts` (modified) — `insertExercise` takes `copiedVideo`
- `apps/api/src/library/exercises.change.int.test.ts`, `apps/api/test-support/route-tests.ts` (modified) — `linesBesideRequests` shared
- `apps/api/src/library/exercises.service.ts` (modified)
- `apps/api/src/library/exercises.data.ts` (modified) — an insert that carries a copied video
- `apps/api/src/library/video-link.int.test.ts` (modified) — Task 9's `videoCopied: false` for an original with a *ready* upload becomes a copy
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/video-copy.int.test.ts` (new) — its video files planted and its temporary video directory made with `test-support/video-files.ts` (Task 25)

**Acceptance criteria:**
- Until this task, such a `videoOf` gives a new exercise without a video and `videoCopied: false` (`decisions.md`, entry [2026-12-16][i]); this task lifts that.
- `POST /exercises` with `videoOf` naming an exercise whose uploaded video is *ready*: the file is copied under a new video id first, then the exercise is inserted with that video, *ready*; `videoCopied` is true, and the two files are separate.
- The exercise is created without a video and `videoCopied` is false when the named exercise's video is *being prepared* or failed, when the copy fails or the source's file has gone, and when the copy would leave less than 5 gigabytes free — the source's size read with the store's `size(organisation, videoId)`, set against `freeBytes()` by `keepsFreeSpaceFloor` of `videos.rules.ts` (`decisions.md`, entry [2026-12-17][u]).
- When the insert fails after a copy, the copy is removed.
- Removing or replacing the video of the original or of the copy leaves the other's file and state as they were.

**Test plan:**
- Integration tests on a temporary video directory: each case above; the source file removed before the request; the store's free space and failures forced at Node's level within `testing.md`'s exception — `statfs`'s free blocks, one `randomUUID` answering a video id another organisation holds so the insert fails after the copy, and one `rm` rejecting, for a copy that fails after its file was placed and for a copy whose removal fails (`decisions.md`, entry [2026-12-17][ab]).

---

## Task 27: The check route

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=9 · runtime=n/a
**Files affected:**
- `apps/api/test-support/route-tests.ts` (modified) — one `videoParts` option over the failing parts
- `apps/api/test-support/free-space.ts` (new) — the `statfs` stand-in of the free space, shared by the copy's, the check's and the upload's tests
- `apps/api/src/app.int.test.ts` (modified) — the check route in the list of registered routes
- `apps/api/src/library/video-copy.int.test.ts`, `video-link.int.test.ts`, `video-state.int.test.ts` (modified) — the shared stand-in and option
- `apps/api/src/library/upload-admission.ts` (new)
- `apps/api/src/library/upload-admission.test.ts` (new)
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/upload-check.int.test.ts` (new)

**Acceptance criteria:**
- The exercise handed to `authorise.exerciseChange` is the row the data access returned in the request's transaction, as Task 7's routes do (`decisions.md`, entry [2026-12-16][d]).
- One function decides whether an upload is admitted, in this order, and is the only place these numbers are applied, each written once — here (the declared types), in `packages/shared` for the largest size, or for the waiting limit in `conversion-queue.ts`, or for the free-space floor in `keepsFreeSpaceFloor` of `videos.rules.ts`, which a copy (Task 26) applies too (`decisions.md`, entry [2026-12-17][ab]): the exercise exists (`not_found`) and is not archived (`conflict`); `authorise.exerciseChange` (`not_allowed`); the content type starts with `video/` or is `application/octet-stream` (`not_allowed`), judged by `acceptsContentType` of `http/cross-site-check.ts` with the declared types this file writes and exports beside the largest size (`VIDEO_UPLOAD_MAX_BYTES` of `packages/shared` since Task 32, which the web form reads too; `decisions.md`, entry [2026-12-17][ah]) — `{ prefix: 'video/', exact: ['application/octet-stream'] }` — which Task 28 registers the stream route with, so the check and the upload route read a type alike (`decisions.md`, entry [2026-12-16][q]); the size is at most 524,288,000 bytes (`video_too_large`); fewer than 2 uploads are being received and none by this account, and fewer conversions wait — the conversions counted before a place is taken, so a full queue takes none — than `waitingLimit` of `conversion-queue.ts` (Task 23), read through the queue's `waiting()` and imported, never written again here (`conflict`); the store would keep 5 gigabytes free after this size, judged by `keepsFreeSpaceFloor` with `freeBytes()`, imported and never written again (`conflict`, and one log line).
- Places for uploads being received are counted in the same step that takes one, with nothing awaited between, and are handed back when the holder ends.
- `POST /exercises/:exerciseId/video-upload/check` `{ bytes, contentType }` answers 204 or the refusal; it stores nothing, takes no place and writes no file.

**Test plan:**
- Unit tests of the function for each refusal, in the order above — the content type with a type in capitals and one with parameters, read as the upload route reads them — and of the places under two takers at once. Integration tests of the route with the callers of Task 7 and each refusal, asserting an empty `incoming/`.

---

## Task 28: The upload route and the conversion job

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=15 · runtime=n/a
**Files affected:**
- `apps/api/src/library/exercises.routes.ts` (modified)
- `apps/api/src/library/upload.ts` (new)
- `apps/api/src/library/upload.int.test.ts` (new)
- `apps/api/src/library/video-removal.ts` (new) — `removeVideoFile` and `discardUpload`, shared by the routes and the job
- `apps/api/src/log.ts`, `log.test.ts` (modified) — `errorFields`
- `apps/api/src/errors.ts`, `errors.test.ts` (modified) — `ProbeFailedError`
- `apps/api/src/http/create-app.ts` (modified) — `Connection: close` on every error of a stream route
- `apps/api/test-support/stand-in-converter.ts` (modified) — an answer made by a function of the call and its signal; a conversion that writes its output
- `apps/api/test-support/started-server.ts` (new) — `startTestServer`, used by `upload.int.test.ts`, `http/body-deadline.int.test.ts` and `server.int.test.ts`
- `apps/api/src/http/body-deadline.int.test.ts`, `apps/api/src/server.int.test.ts` (modified) — `startTestServer`
- `apps/api/src/app.int.test.ts`, `apps/api/src/http/session-kinds.int.test.ts` (modified) — the registry's one stream route; a stream route called with a video type
- `apps/api/src/http/routes.test.ts` — declared, unchanged: the registry's stream route is checked in `app.int.test.ts`, which builds the app
- `apps/api/src/accounts/sessions.service.ts`, `sessions.data.ts` (modified)
- `apps/api/src/accounts/sessions.service.int.test.ts`, `sessions.data.int.test.ts` (modified)
- `apps/api/test-support/source-rules.ts`, `apps/api/src/source-rules.test.ts` (modified)

**Acceptance criteria:**
- The exercise handed to `authorise.exerciseChange` before the body is read is the row the data access returned, as Task 7's routes do (`decisions.md`, entry [2026-12-16][d]).
- `PUT /exercises/:exerciseId/video-upload` is registered with the stream option and 524,288,000 bytes, its size and its declared types both imported from `upload-admission.ts` (Task 27), never written again; the registry holds exactly one route with the option, with those values. The stream route's helper records `maxBytes` and does not enforce it: this route does — the declared length is refused above it before the body is read, and the store's `receive` is given the declared length as its limit (Task 20) — and a test shows the handler counting no more than the declared bytes of a body sent longer (`decisions.md`, entry [2026-12-16][q]).
- Before it reads the body the route requires a declared length — a positive whole number of bytes, as the check route's schema takes, `invalid_input` when it is missing, not a number, or not positive, since the admission trusts the `bytes` it is given — and makes the decisions of Task 27's function with it, taking a place through `admitUpload` with `admissionParts`, whose places the check route reads too; every refusal is answered with `Connection: close` and leaves `incoming/` empty.
- Then it receives the body through the store; a body longer than it declared is `video_too_large`; an abort removes the upload's folder.
- Then it probes: `checkProbe`'s `not_a_video`, `video_too_long` and `video_too_large` are answered with their codes and the folder removed. A probe that fails — timed out, not started, cancelled, killed, its output broken off — is the server's fault, answered as unexpected with the folder removed, never `not_a_video`: a load spike must not tell a practitioner the file is no video (`decisions.md`, entry [2026-12-17][x]).
- The conversion job removes its upload's folder whatever the conversion ends in — converted, refused, timed out, cancelled, killed, not started — since a killed conversion leaves a part of its output, and catches a rejection of `convert` (a path the server made wrongly; the probe's runs in the route, answered as unexpected) as a failure, logged, never an unhandled rejection; a conversion that is refused, times out, does not start, or is killed marks the video *could not be used*; one cancelled by a stop leaves it *being prepared*, which the 15-minute rule (`stateOf`) turns into *could not be used*, and the files an interrupted conversion left are removed at the next start (Task 24).
- `sessionStillUsable(ctx, actor, now)` in `apps/api/src/accounts/sessions.service.ts` reads, inside the organisation context and through a new function of `sessions.data.ts` that takes no lock (`lockSession` locks and returns neither the expiry nor the account's state), the actor's session's end and expiry and the account's state, and applies `isUsable` (`access/session.rules.ts`); it answers false for a session ended or expired and for an account no longer active. `library` may import `accounts`, and a source rule in the shape of rule 22 holds that `sessionStillUsable` is all it takes from it.
- Then the route reserves a place in the queue, answering `conflict` and discarding when there is none; reads the session again with `sessionStillUsable` in the same transaction as `acceptUpload`, so the check holds for the write, answering `not_signed_in` and discarding when the session is no longer usable (`decisions.md`, entry [2026-12-17][ad]); calls `acceptUpload` with the scope made before the body was read, a video id it makes with `randomUUID` and, as `uploadedAt`, the time of this call — after the body and the probe — so the 15 minutes run from acceptance (`decisions.md`, entry [2026-12-17][aa]), and once it has committed writes the owner's line with `logOwnerChange` (Task 7) when the scope's `asOwner` is true; removes the replaced video's file, also when writing the owner's line failed; gives the place its job; and answers 202. Until `acceptUpload` succeeds, a refusal leaves the exercise's earlier video in place. A queue place once reserved is released on every path that does not reach `start` — a refusal or an error of `acceptUpload` or of `logOwnerChange` among them — since a place never released holds back every later conversion until a restart; on such an error after `acceptUpload` has committed, the route also removes the upload's folder and answers as unexpected, and the video stays *being prepared*, which the 15-minute rule (`stateOf`) turns into *could not be used*. A failed removal of the replaced video's file is logged and the route goes on to `start`, as Task 25's removal does. When `start` answers false (the queue was stopped in between), the route removes the upload's folder and answers 202, the upload having been accepted, and the video ends *could not be used* by the same rule, as for a conversion cancelled by a stop.
- The job converts inside the upload's folder, with `hdr` as `needsToneMapping` gives it for the upload's probe, places the result, calls `finishUpload` with the `OrganisationRef` of the request, removes the placed file when that changed no row, marks a failed conversion, and removes the upload's folder in every case; a failed `place` is logged as `place_failed` and a failed `finishUpload` as `record_failed`, each marking the video *failed* where it can, the placed file kept after a failed record (`decisions.md`, entry [2026-12-17][ad]). The log gets the exercise's id and a reason code, never a program's output; a probe or conversion that crashed on the file (`crashedBy`, Task 22) is logged under a reason of its own with the signal's name, apart from a plain refusal; a run `killed` — an out-of-memory kill among them — is logged under its own reason too, so repeated kills from one account can be seen.
- The place for receiving is handed back however the request ends: `admitUpload` holds none on a refusal, and once it returns a place, a `try`/`finally` entered with nothing awaited between covers everything after — the body, the probe, `acceptUpload`, `start` — and calls `release()`, which may run twice. A place held for more than 10 minutes is logged once, as `upload place held long` with the request's, the account's and the exercise's ids, its timer cleared in that `finally`, so an account that holds the server's places by sending slowly can be found (`decisions.md`, entry [2026-12-17][ac]).

**Test plan:**
- Integration tests on the started server with the stand-in converter and a temporary video directory: the success path to *ready*; each refusal before the body with no byte written (the test's body is a stream that records whether it was read); a client and a signed-out caller; the body-length, abort and probe refusals, among them a body sent longer than its declared length, of which no more than the declared bytes are counted; the registry's one stream route with Task 27's size and types; the session ended during the upload; a full queue after the body; the check route answering `conflict` while an upload of the same account is being received, and again with two uploads of other accounts, so the check reads the stream route's places; a declared length missing, not a number, 0 or negative, each `invalid_input` before admission; the place handed back after every ending, and a place held past 10 minutes logged once on a moved clock; a path failing after the place was reserved (an `acceptUpload` refusal, an error thrown there, and an error of `logOwnerChange` after the commit, its folder removed) after which the queue still takes and runs the next upload's job; a failed removal of the replaced file, logged, the job still started; `start` answering false after a stop, answered 202 with the folder removed; the `hdr` the stand-in converter was given for an HDR-tagged probe and for a plain one; a conversion that fails; a probe that fails (timed out, not started, cancelled, killed, output broken off) answered as unexpected, never `not_a_video`; the upload's folder gone after each of the conversion's endings; a rejection of `convert` caught and logged in the job, one of `probe` answered as unexpected; a crash (`crashedBy`) and a kill (`killed`) each logged under its own reason, apart from a plain refusal, from a stand-in converter answering so; one finishing after 15 minutes; a video replaced during its conversion; two uploads to one exercise. `sessionStillUsable` for an ended, an expired and a deactivated caller. The source rule on what `library` takes from `accounts`, failing on a planted import of `sessions.data.ts`, a planted `import * as` of the sessions service and a planted re-export.

---

## Task 29: The video file route

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=10 · runtime=n/a
**Files affected:**
- `apps/api/src/app.int.test.ts` (modified) — the route in the list of registered routes
- `apps/api/src/library/video-store.test.ts`, `apps/api/test-support/video-files.ts` (modified) — `openFiles` and `until` shared; `plantVideo` takes bytes or a sparse length
- `apps/api/src/library/video-file.routes.ts` (new)
- `apps/api/src/library/range.rules.ts` (new)
- `apps/api/src/library/range.rules.test.ts` (new)
- `apps/api/src/library/video-file.int.test.ts` (new)
- `apps/api/src/app.ts` (modified)

**Acceptance criteria:**
- The route's set is made by `videoFileRoutes(videoParts)` and joins `appRouteSets(videoParts)` (Task 24).
- `GET /exercises/:exerciseId/video-file` answers for a practitioner of the exercise's organisation when its video is *ready*; otherwise `not_found` — for an exercise without an uploaded video, one *being prepared* or failed, one of another organisation, and a ready one whose file is missing, which is logged as `video file missing` with its ids; an archived exercise's ready video is served (`decisions.md`, entry [2026-12-17][ae]); a client gets `not_allowed`, nobody signed in `not_signed_in`.
- Every answer with a body has `Content-Type: video/mp4`, `Content-Length`, `Accept-Ranges: bytes`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Cross-Origin-Resource-Policy: same-origin` and `Cache-Control: no-store`.
- `Range: bytes=a-b`, `bytes=a-` and `bytes=-n` inside the file: 206, `Content-Range`, exactly those bytes. A range that starts beyond the file: 416 with `Content-Range: bytes */<size>`. The store's `open` takes the range as a function of the size it reads from the open file and refuses one outside the file with a `RangeError` (`decisions.md`, entry [2026-12-17][u]): the range rule clamps a `b` past the file's end to its last byte, and a range starting beyond the file is answered from the rule's own result, never by catching the store's error. Several ranges, `bytes=5-2`, `bytes=-`, another unit, or numbers too large to read: the whole file with 200.
- When the client goes away the file's stream is closed.

**Test plan:**
- Unit tests of the range rule for each form above, a `b` past the file's end clamped among them. Integration tests on the started server: the callers of kind C; a part from the middle compared byte for byte; each header; a second organisation's practitioner; a client that disconnects.

---

## Task 30: An uploaded video, end to end

**Status:** COMPLETE
**Class:** C1
**Reviewers (declared):** tqg
**Cost:** class=C1 · reviewers=tqg,pq · promotions=0 · waivers=0 · dispatches=5 · runtime=n/a
**Files affected:**
- `apps/api/src/library/upload-end-to-end.int.test.ts` (new)

**Acceptance criteria:**
- On the started server with the real programs and a temporary video directory, for the rotated HEVC sample and the HDR-tagged one: the check route answers 204, the upload 202, the exercise's video becomes *ready*, the stored file reads back with ffprobe as H.264 with AAC, upright, within the picture limit and — for the HDR-tagged one too — with 8-bit colour tagged `bt709`, a request for a part of the file answers 206 with exactly those bytes and their length, and `incoming/` is empty.
- The 70-second sample is refused `video_too_long`, the renamed JPEG `not_a_video`, and neither leaves a file.

**Test plan:**
- The integration test above; it fails with a message naming ffmpeg when the programs are missing.

---

## Task 31: `apiUpload`

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,pq · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/web/src/api/api-client.ts` (modified)
- `apps/web/src/api/api-client.test.ts` (modified)
- `apps/web/test-support/fake-api.ts` (modified) — `fakeUploads`, `refuseUploads`, `stalledBodyAnswerOf`
- `apps/web/test-support/fake-api.test.ts` (new) — the fake upload's give-up paths, held to the XHR Standard
- `apps/web/src/test-setup.ts` (modified) — every test refuses an upload it did not fake

**Acceptance criteria:**
- `apiUpload(path, file, onProgress)` sends the file as the body of a `PUT` with `XMLHttpRequest`, with the file's own type as the content type when it starts with `video/` and `application/octet-stream` otherwise, and reports progress.
- `apiRequest` and `apiUpload` read an answer and map its error code through one shared function, taken out of `apiRequest`, which maps it inline today; `apiRequest`'s behaviour and signature are unchanged, which its existing tests show. An upload is not given up after `apiRequest`'s 60 seconds (`requestTimeLimitMs`).
- An upload that ends without an answer throws `ApiError('unreachable')`; an answer with an error code throws that code.

**Test plan:**
- Unit tests with a fake `XMLHttpRequest`: the method, the body, both content types, progress, an error answer, no answer; the existing `apiRequest` tests unchanged.

---

## Task 32: The video field's upload controls and the upload flow

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,pq · promotions=0 · waivers=0 · dispatches=13 · runtime=n/a
**Files affected:**
- `apps/web/src/screens/library/video-field.module.css` (new) — the progress row and the help line
- `apps/web/src/ui/button.tsx`, `button.module.css`, `button.test.tsx` (modified) — `FileButton`, a file control styled as a button; `Button`'s `disabled`
- `apps/web/src/api/api-client.ts` (modified) — `uploadContentTypeOf`, shared by the check and the upload
- `packages/shared/src/library.ts`, `index.ts` (modified) — `VIDEO_UPLOAD_MAX_BYTES`
- `apps/api/src/library/upload-admission.ts` (modified) — `largestUploadBytes` read from shared
- `apps/web/src/screens/library/video-field.tsx`, `video-field.test.tsx` (modified)
- `apps/web/src/screens/library/exercise-form.tsx`, `exercise-form.test.tsx` (modified)
- `packages/shared/src/translations/en.json`, `nl.json` (modified)
- `e2e/look.spec.ts` (modified) — the upload controls in the form's 390-pixel test

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): what an iPhone's and an Android phone's browser hand the two controls is what Research read in documentation, and the file each phone's camera makes is admitted — it states its frame count, is not a fragmented MP4, and its video is H.264 or HEVC, its first sound AAC, and no stream in it has a decoder off the list, which ffprobe refuses — among them an iPhone 15 Pro or 16 with spatial sound, an iPhone in Cinematic mode and an Android phone, the likeliest to carry a second track, whose decoder off the list makes ffprobe refuse the file; such a refusal is fixed by widening `allowedCodecs` (`decided-without-owner.md`, entry 12) (Task 21's own check, which ffmpeg-made files passed; `decisions.md`, entry [2026-12-17][v]). Not testable here; the owner's check at the feature's close is the test.

**Acceptance criteria:**
- The field has two upload controls, both limited to videos: one that films (`accept="video/*"` with `capture`) and one that chooses an existing video.
- For a chosen file the form saves the exercise first, then refuses a file over 524,288,000 bytes itself, then calls the check route, and only after a 204 sends the file with `apiUpload`; a refusal by the check route sends no file. A retry after the exercise was saved changes that exercise and never creates a second one: the new form holds the created exercise's id from its first save on.
- It shows the upload's progress, and takes the upload as done only when `apiUpload` resolves, not when the progress reaches its end, since the server answers after its probe; on a refusal the reason — too long, too large, not a video, no room right now — and on an upload that did not arrive that text, which an upload's `unreachable` and its `unexpected` both show — a proxy's or Node's answer to a broken upload carries no error code (`decisions.md`, entry [2026-12-17][ag]); in each case the entered values stay, the exercise is saved, and a retry is offered.
- After a successful upload the exercise's page opens. A link and an upload are never both sent: choosing one clears the other.
- A `conflict` from the check or the upload — the server busy, no room, the queue full after the body, or the exercise archived meanwhile, which the server answers alike — shows the one "try again in a few minutes" text; a `not_signed_in` after a long upload goes the way every signed-out answer goes (`decisions.md`, entry [2026-12-17][ad]).
- On a copy of an exercise with an uploaded video, the field says that the original's video will be copied and offers to leave it out; left in, the save sends `videoOf`; left out, or replaced by a link or a chosen file, it does not (`decided-without-owner.md`, entry 8).
- An empty file is refused by the form as not a video, before the check. While a file is under way the save button is disabled, and a reload or a closed tab asks first (`decided-without-owner.md`, entry 14). Removing a chosen file, or emptying a link typed over a kept video, brings back what it replaced — the edit's link, or a copy's or an edit's uploaded video — except on a copy already created, whose original cannot come back.
- On an edit of an exercise with an uploaded video, in any state, the field says the exercise has one and offers to remove it: removed and saved, the form sends `DELETE …/video` (Task 25), as for a link; left in place, nothing about the video is sent; replaced by a link or a file, those flows run (spec requirement 18; `decisions.md`, entry [2026-12-17][ah]).
- The field works at 390 pixels wide.

**Test plan:**
- Component tests with the fake API and a fake upload: the order save, check, upload; each refusal's text; progress; an upload ending `unreachable`, and one ending `unexpected`, each showing the "did not arrive" text with a retry and the entered values kept; progress at its end not showing the upload as done until `apiUpload` resolves; an empty file refused before the check; the save button disabled while a file is under way; the browser's question on leaving only then; a removed file and an emptied link (or one of spaces) bringing back what they replaced, but not a created copy's original; on an edit, an uploaded video in each state shown, removed with `DELETE …/video`, kept with nothing sent, or replaced by a link or a file; no upload after a refused check; retry, which on a new exercise sends no second `POST /exercises`; the two controls' attributes. The upload controls in the form's 390-pixel look test. On a copy of an exercise with an uploaded video: the field names the video; left in, the save sends `videoOf`; left out, or replaced by a link or a chosen file, it sends no `videoOf`, and no "not copied" notice shows.

---

## Task 33: The uploaded video's player and its states

**Status:** COMPLETE
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Cost:** class=C3 · reviewers=tqg,pg,sc,pq · promotions=0 · waivers=0 · dispatches=8 · runtime=n/a
**Files affected:**
- `apps/web/src/ui/uploaded-video-player.tsx` and its style sheet (new)
- `apps/web/src/ui/uploaded-video-player.test.tsx` (new)
- `apps/web/src/screens/library/exercise-page.tsx`, `exercise-page.test.tsx` (modified)
- `apps/web/src/screens/library/exercise-card.tsx` — declared, unchanged: its mark already showed for any video; `library-page.test.tsx` (modified) pins it
- `apps/web/src/session/use-loaded.ts`, `use-loaded.test.tsx` (modified) — a quiet load that keeps the shown value when it fails
- `packages/shared/src/translations/en.json`, `nl.json` (modified)

**Acceptance criteria:**
- For a *ready* video the exercise page shows a `video` element with `controls`, `playsinline`, `preload="metadata"` and the file route as its source. When the element cannot load its file — the file route answers `not_found` for a ready video whose file was lost (`decisions.md`, entry [2026-12-17][ae]) — the page says the video cannot be played, in place of a broken player.
- For one *being prepared* it says so and asks for the exercise again 5 seconds after each answer, shows the player as soon as the state is *ready*, and stops asking when the state changes or the page is left; a check that fails leaves the page as it was and asks again 5 seconds later, never replacing it with the failure view a first load shows (`decisions.md`, entry [2026-12-17][ai]). A player whose video fires `error` offers to try again.
- For a failed one it says that the video could not be used and, to who may change the exercise, offers uploading again.
- A card's video mark is the same for a link and for an uploaded video in any state.

**Test plan:**
- Component tests with a controlled timer: each state; the `video` element's `error` event replacing the player with the "cannot be played" text; a ready video of an archived exercise shown in the player; the change from *being prepared* to *ready* without an action; no further request after leaving; the offer only with `canChange`; a failed check keeping the page and the next following 5 seconds later; a `not_signed_in` check whose session turns out usable, after which the checks go on; the player's try-again after `error`, loading the file anew; the quiet load in `use-loaded.test.tsx`.

---

## Task 34: Browser test: upload and play

**Status:** COMPLETE
**Class:** C1
**Reviewers (declared):** tqg
**Cost:** class=C1 · reviewers=tqg,pq · promotions=1 · waivers=0 · dispatches=5 · runtime=n/a
**Files affected:**
- `e2e/library.spec.ts` (modified)
- `.ndf/project/testing.md` (modified)

**Acceptance criteria:**
- At the phone's and the desktop's width a practitioner creates an exercise, chooses a short sample video in the form, sees the progress (the progress bar or the "being checked" text, never a percentage, which a small sample on one machine passes too fast to read), lands on the exercise's page, sees "being prepared" turn into the player without reloading — or, if the conversion ended before the page's first request, the player at once, in which case this test does not see the change and Task 33's component tests are what pin it — and the video plays: started by the test (muted, since the page does not play on its own), its current time moves past zero, read with a poll rather than a fixed wait, which also shows that the browser sends the session with its requests for parts of the file. The test sets its own time limits for the conversion and the page's checks 5 seconds apart, above Playwright's defaults (`decisions.md`, entry [2026-12-17][ai]).
- `.ndf/project/testing.md` (Known testing gaps) says that real phones' files and real players are checked by the owner, not by the suite.

**Test plan:**
- The browser test above, with the real programs converting the sample.

---

## Task 35: ffmpeg in the server image, the video volume and the limits

**Status:** COMPLETE
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Cost:** class=C3+security · reviewers=tqg,pg,sc,sr,pq · promotions=0 · waivers=0 · dispatches=13 · runtime=n/a
**Files affected:**
- `deploy/server.Dockerfile` (modified)
- `deploy/compose.yaml`, `deploy/production.env.example`, `deploy/local.env` (modified); `deploy/compose.local.yaml` — declared, unchanged: `local.env` carries the setting
- `apps/api/src/library/video-converter.int.test.ts` (modified) — ffmpeg's own refusal under the codec allowlist
- `deploy/compose.test.ts` (modified)
- `docs/references/ffmpeg.md` (modified)

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): the argument lists behave on the image's ffmpeg as measured. The converter's tests are run once inside the built image, and must pass there, the codec allowlist's refusal of an off-list decoder by ffprobe and by ffmpeg among them, and ffprobe's refusal of a file with off-list cover art or a second MP3 sound; the server's container also limits its number of processes, beside its memory, so a program a crafted file takes over cannot fork without bound: the allowlist guards only where the image's ffmpeg enforces it (`decisions.md`, entry [2026-12-17][w]).

**Acceptance criteria:**
- The image's base names its Debian release (`node:24.23.0-slim` is bookworm without saying so; the test that pins the base as `node:<.nvmrc>-slim` changes with it), and the image installs that release's `ffmpeg` package; `FFMPEG_PATH` and `FFPROBE_PATH` are set to where it puts the programs.
- One volume holds `VIDEO_DIR`: writable in `server`, read-only in `cli`, which runs the backup (`docker compose run --rm -T cli backup`), writable in `restore`.
- The server's container has a memory limit with no swap, a limit on its number of processes, a core-file limit of 0, so a program that crashes on an upload leaves no copy of its memory — the upload's data among it — on disk, and an init process that reaps the programs the converter kills, so they do not count against the process limit. The process limit (256) and the core-file limit are written in `compose.yaml` and cannot be changed by a host's settings; the memory limit, which depends on the host, is the one setting the environment examples carry, tested to be at least 768 MiB: a 60-second 4K HDR conversion measured in the image at 403 MiB, Node included, with room for the server's own memory (`decisions.md`, entry [2026-12-17][ak]).
- The converter's tests of Task 22 pass inside the built image, and `docs/references/ffmpeg.md` records that version.
  - Verification: real-system exercise — the built server image; the reference is the converter tests' own assertions (`docs/references/ffmpeg.md`).

**Test plan:**
- The text tests of the Dockerfile and the Compose files, extended: the release named, the package, the mounts and their modes, the memory limit with no swap, the process limit and the core-file limit of 0 written in `compose.yaml`, `init`, the examples' memory setting at least 768 MiB, above a conversion measured in the image, no secret given to a service that did not have it. The converter's tests, ffmpeg's own refusal of an off-list decoder among them, run inside the built image by the recipe in `docs/references/ffmpeg.md`.

---

## Task 36: The proxy's limits for an upload

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr,pq · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `deploy/proxy/Caddyfile` (modified)
- `deploy/compose.test.ts` (modified) — its tests of the Caddyfile

`VERIFY-AT-IMPLEMENT` (`design.md`, #verify): Caddy accepts the limits as its documentation describes them (`docs/references/caddy-request-limits.md`). `caddy validate` in the image's build and the container check of Task 39 are the probe; if `read_body_idle` cannot be used, the whole-body limit of 30 minutes stands alone and `decisions.md` says so. Likewise for `write_idle`: the documentation gives it a default of one minute; the Caddyfile sets it to `1m` explicitly so the text test can pin it, and if Caddy refuses the setting `decisions.md` says what ends a silent reader instead.

**Acceptance criteria:**
- The whole-body limit of 30 seconds is replaced by a limit between two reads (`read_body_idle`) under a whole-body limit of 30 minutes.
- A body-size limit of `100KiB` holds for every request but a `PUT` on the upload route's path, and one of `500MiB` for that request; the two matchers exclude each other.
- A request's body is passed on as it arrives (no `request_buffers`).
- The limit on writing an answer, `write_idle 1m` in the server's `timeouts`, does not end a video part sent to a slow client within a minute of silence, and does end one whose reader has taken nothing for longer, so a slow reader cannot hold the video file route's open files (`decisions.md`, entry [2026-12-17][ae]).
- `caddy validate` accepts the configuration.

**Test plan:**
- The text tests of the proxy configuration, extended to each line above, `write_idle 1m` among them (the existing test that pins the `timeouts` block exactly changed with it); `caddy validate` in the build.

---

## Task 37: Video files in the backup

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr,pq · promotions=0 · waivers=0 · dispatches=7 · runtime=n/a
**Files affected:**
- `deploy/scripts/backup.sh` (modified)
- `deploy/backup-restore.test.ts` (modified)

**Acceptance criteria:**
- Each backup run writes, beside its dump and named after the same run, a folder with every organisation's video files as `<organisation id>/<video id>.mp4`, never anything from `incoming/`.
- Files are copied before the dump is taken and once more after it; a file already in the previous completed run's folder is a hard link to it, made with `cp`; a run that failed is not linked from.
- A run's folder is written under a name that marks it unfinished and renamed when complete, holds its files at 0600 and its folders at 0700, as the dumps are kept from others, and is removed when its dump is rotated out — the script keeps the newest 14 dumps by their stamped names and writes each through a `.partial` name and a link; a file two runs share survives the older run's removal.

**Test plan:**
- Tests of the script on temporary folders: a first run; a second run sharing a file (same inode); rotation keeping a shared file; a file that appears between the two copies; `incoming/` left out; a failed run leaving nothing a later run links from.

---

## Task 38: Video files in the restore, and the round trip

**Status:** COMPLETE
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Cost:** class=C1+security · reviewers=tqg,sr,pq · promotions=0 · waivers=0 · dispatches=15 · runtime=n/a
**Files affected:**
- `deploy/scripts/restore.sh` (modified)
- `deploy/backup-restore.test.ts` (modified) — its round-trip case, "restores every row of every table into the emptied target…"

**Acceptance criteria:**
- The restore copies a run's video folder into the video directory: regular files named `<organisation id>/<video id>.mp4` only, following no link, readable by the server's user afterwards. The folder is the one beside the dump it is given, `<the dump's name without .dump>.videos` (Task 37). When that folder is absent the restore refuses before it changes anything, saying so, unless it is told to restore without the videos — then it restores the database alone, leaves the video directory as it is, and lists every ready video without a file there (`decided-without-owner.md`, entry 15). When it restores the videos, it refuses a video directory holding anything but the server's `incoming/`, and it copies the files aside before the database is loaded and moves them into place after (`decisions.md`, entry [2026-12-17][an]).
- After the database is restored it lists every exercise whose video is *ready* and has no file the server would serve — a regular file it can read, with no link on it or its organisation's folder — and exits successfully with that list printed.
- The round trip — backup, a fresh database and an empty video directory, restore — brings back an exercise and its video file, byte for byte; a video removed between a run's two copies is listed as missing.

**Test plan:**
- The round-trip test, extended; the restore on a folder with a planted symbolic link and a planted file of another name, neither copied.

---

## Task 39: The hosting guide and the container check

**Status:** COMPLETE
**Class:** C1
**Reviewers (declared):** tqg
**Cost:** class=C1 · reviewers=tqg,sr,pq,av · promotions=1 (sr: the guide's security instructions) · waivers=0 · dispatches=15 · runtime=two container-check runs and two targeted checks on the owner's Docker
**Files affected:**
- `deploy/HOSTING.md` (modified)
- `.ndf/project/testing.md` (modified)
- `README.md` (modified) — its note that the stack's server does not start for want of ffmpeg and a video volume, false since Task 35
- `deploy/scripts/run.sh`, `deploy/compose.test.ts` (modified) — the usage line's `restore [--without-videos] <file>` and its test
- `deploy/compose.yaml`, `deploy/compose.local.yaml`, `deploy/compose.test.ts` (modified) — a core-file limit of 0 on every service, not only the server (security-reviewer, `decisions.md`, entry [2026-12-17][ao])
- `apps/api/src/library/video-store.ts`, `video-store.test.ts`, `upload-end-to-end.int.test.ts` (modified) — video files written 0600 and their folders 0700, as the backup and the restore write them ([ao])
- `docs/references/caddy-request-limits.md` (modified) — an "as run on Caddy 2.11.9" section: the rate of `read_body_idle`, the `path` matcher ignoring case, no read timeout inside `request_body` (`decisions.md`, entry [2026-12-17][al]); its opening's "nothing here was run" corrected

**Acceptance criteria:**
- From Task 35's review (`decisions.md`, entry [2026-12-17][ak]): the guide names the one new setting, `SERVER_MEMORY_LIMIT`, which every `docker compose` command — the scheduled backup's too — needs in the host's `.env`; it has the owner check `/proc/sys/kernel/core_pattern`, since a host that hands cores to a program writes them outside the container's limit of 0, and `docker info` for a warning that swap cannot be limited; its restore section says what to do with the `videos` volume, which has no switch like `DB_VOLUME`, and how to read the list of exercises left without their file (Task 38): a restore of the videos refuses a `videos` volume holding anything but `incoming/`, so an owner whose database is lost but whose videos are intact either restores with `--without-videos`, keeping the volume, or empties or replaces the volume first — keeping it only when the owner trusts what is in it, since a kept file plays for its restored exercise as it is: after a server was taken over, the guide has the owner restore with the videos into a new, empty volume; `restore --without-videos <file>` restores the database alone — when the backup's video folder is lost, or the volume is intact — and lists every ready video without a file in the volume; and a holding folder `.herstelcoach-restore.<n>.partial` left by a restore that was killed is removed with one command the guide gives (`decisions.md`, entry [2026-12-17][an]). The usage line of `run.sh` — its message, its header comment, and the guide's quotation of it — reads `restore [--without-videos] <file>`, and `compose.test.ts`'s case that pins the usage line follows it. From Task 36's review (`decisions.md`, entry [2026-12-17][al]), the container check shows the proxy's limits at work: a `POST` of 101 KiB to the upload route's path and a `PUT` of 101 KiB to another `/api` path are refused by the proxy, and an upload larger than 100 KiB is let through; a body that pauses for more than a minute is ended, and one dripped below 1,024 bytes a second is ended once it is a minute behind that rate — after about 60/(1 − rate/1024) seconds, so about a minute only far below it, and within `read_body`'s 30 minutes near it (`decisions.md`, entry [2026-12-17][ao]) — while one with pauses under a minute that sends above that rate on average and takes longer in all goes on; a `PUT` of 101 KiB to a case variant of the upload's path is refused as any other request; a video part read with pauses under a minute completes, and one not read for more than a minute is ended, the server's file closed, and a video paused for longer plays on when it is started again. The container check also adds three results to those of the next criterion: `/videos` owned by `node` with mode 0700 in the server after `cli` mounted the new volume read-only first; the running server's limits read from `/proc/1/limits` or `docker inspect` (no core files, 256 processes); and the server's stop ending within its 30-second grace with the init process. Its step that starts the image alone expects `VIDEO_DIR` among the settings it names (`.ndf/project/testing.md`, the container check). The README's note above is removed.
- The guide says: that the video directory shares the host's disk with the database, and what the 5-gigabyte floor is for; how much memory the server's container needs for a conversion; that a backup kept elsewhere must be copied in a way that keeps hard links, and that the rules for keeping a backup cover the video folders; that every `ls … | tail` that finds the newest backup — the weekly look, the encrypted copy's, the restore's list — lists `*.dump`, since the run's `.videos` folder now sorts after its dump (`decisions.md`, entry [2026-12-17][am]); that a backup is a dump and a `.videos` folder of the same stamp, fourteen of each kept, the first run a full copy of the videos and later ones adding only new files, on the host's disk beside the database and the videos; how the off-host copy takes a run's video folder too — packed so its links survive and encrypted as the dump is — and how the decrypting restore brings it back beside its dump; that a video removed lives on in the runs that hold it, up to fourteen; and the owner's check of `spec.md` (the Verification line) as steps, to be done once more behind the proxy.
- The container check passes with these additions: through the proxy, a practitioner's upload of a sample video answers 202 and becomes *ready*; a request for a part of the file answers 206 with `Cache-Control: no-store`; a JSON body over 100 kilobytes is refused by the proxy; a signed-out `PUT` to the upload route declaring 500 megabytes is refused as soon as its body begins and the connection ends, the rest of the body never sent — seen as the answer arriving after the first byte of the body with the rest unsent, and the server's log holding no upload line for it; the proxy passes a request on only once its body starts (`decisions.md`, entries [2026-12-17][ad] and [ao]); a page's answer carries the policy with the two player hosts and the `Permissions-Policy`. The proxy's image build in this check is the first run of `caddy validate` on Task 15's Caddyfile (`decisions.md`, entry [2026-12-16][p]).
  - Verification: real-system exercise — the Compose stack on a machine with a Docker daemon (`.ndf/project/testing.md`, Verification recipes, container check); the observable behaviour is the results above.
- The local stack (`pnpm stack:up`), whose server has refused to start since Task 19 for want of the three video settings, starts again and its server passes the start check (`decisions.md`, entry [2026-12-17][t]).
- `.ndf/project/testing.md` records the run of the container check.
- From the review of the guide (`decisions.md`, entry [2026-12-17][ao]): the server writes a video's files 0600 and its folders — `incoming/` and each organisation's — 0700, the converted file too; every service of both Compose files has a core-file limit of 0; and the guide's copies print a marker and are verified before upload, its one removal of the `videos` volume is gated on the backup's `.videos` folder being there and preceded by a copy aside, and its decrypts never run over an existing file. A targeted container check after the fix shows the modes on a fresh volume and the limits in every service, recorded in `.ndf/project/testing.md`.

**Test plan:**
- `compose.test.ts`'s case that pins `run.sh`'s usage line, changed to `restore [--without-videos] <file>`, a case that the option reaches `restore.sh`, and one that the guide quotes the line as the script prints it.
- From the review of the guide ([2026-12-17][ao]): `video-store.test.ts`'s mode cases, under a set umask — a received, a converted and a copied file 0600, `incoming/`, an upload's and an organisation's folder 0700, an older folder keeping its mode; `upload-end-to-end.int.test.ts`'s modes after a real conversion; `compose.test.ts`'s core-file limit in every service, with the set of services pinned.
- Nothing else automated beyond the earlier tasks' tests: the guide is prose, and the container check is the task's verification.
