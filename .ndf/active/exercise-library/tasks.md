# Tasks: exercise-library

Built on `foundation` as it stands on `origin/feature/foundation/phase-hosting` (all four phases, read 2026-12-16). `/implement` starts only once `foundation` has shipped (feature.md, Entry criteria), so that code is on the branch these tasks build on.

## Backward-traceability tables (M+ only)
**Coverage map: spec P1 requirements → tasks**
| Requirement | Task(s) |
|---|---|
| 1 — the exercise's fields and record | 1, 2, 3, 4, 5 |
| 2 — video link accepted only for one YouTube or Vimeo video; parts stored | 1, 2, 4 |
| 3 — full-session practitioners only | 4, 5 |
| 4 — everyone in the organisation sees every exercise | 3, 4, 6 |
| 5 — any practitioner creates | 4 |
| 6 — only the creator and the owner change | 3, 4 |
| 7 — copy and adapt | 4, 8 |
| 8 — archive and restore by the creator or the owner; no deletion | 2, 3, 5 |
| 9 — the state rules | 4, 5, 7, 8 |
| 10 — Mine, Organisation and Archived, by name | 6 |
| 11 — search on name and instructions | 6 |
| 12 — what each listed exercise shows | 4, 6 |
| 13 — favourites, private | 3, 5, 6, 7 |
| 14 — the video panel, loaded after a tap | 1, 7, 10 |
| 15 — privacy-enhanced address; frames from the two providers only | 1, 9, 10 |
| 16 — "Library" in the navigation; phone and PC | 6, 7, 8 |
| 17 — translations | 6, 7, 8 |
| 18 — only allowed actions; a refusal reloads | 7, 8 |
| 19 — organisation isolation | 2, 3, 4 |

**Design-stage verification map: V-fixtures → tasks**
| V-fixture | Task |
|---|---|
| Concept look of the library screens (`Herstelcoach-concept-v0.2.html`, `renderLib` and the `newEx` modal; design.md, Verification ground truth) | 6, 8 |
| The video panel against a real YouTube and Vimeo player behind the host's proxy (spec.md, Verification) | feature close — the close-level `**Verification:**` in spec.md |

---

## Task 1: Shared library contracts — the video link parser, the embedding address and the request and response schemas

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `packages/shared/src/library.ts` (new)
- `packages/shared/src/library.test.ts` (new)
- `packages/shared/src/index.ts` (modified: re-exports)

**Acceptance criteria:**
- `parseVideoLink` returns `{ provider: 'youtube', id }` for each YouTube form in design.md (Components and interfaces): `youtube.com`, `www.`, `m.` and `music.` with `/watch?v=`, `/shorts/`, `/live/`, `/embed/`; `youtu.be/<id>`; `www.youtube-nocookie.com/embed/<id>`; an id that matches `^[A-Za-z0-9_-]{11}$`; with other query parameters ignored.
- `parseVideoLink` returns `{ provider: 'vimeo', id, hash }` for `vimeo.com/<id>`, `vimeo.com/<id>/<hash>`, `vimeo.com/channels/<name>/<id>` and `player.vimeo.com/video/<id>` with and without `h=<hash>`; the id matches `^[0-9]{1,12}$`, the hash `^[0-9a-f]{1,32}$`, and `hash` is `null` when the link has none.
- `parseVideoLink` returns `null` for another scheme than `http` or `https`, another host, a look-alike host (`youtube.com.example.org`, `evilyoutube.com`), a playlist, `vimeo.com/showcase/<id>`, `vimeo.com/channels/<name>` without a video id, an id or a hash outside its pattern, and text that is not an address.
- `embedAddress` gives `https://www.youtube-nocookie.com/embed/<id>?autoplay=1&playsinline=1` and `https://player.vimeo.com/video/<id>?h=<hash>&dnt=1&autoplay=1&playsinline=1`, with `h` first and only when there is a hash; `videoLinkText` gives the provider's watch address.
- The `Video` schema refuses an id or a hash outside its pattern, so a response or a stored value that does not match cannot reach `embedAddress`.
- `ExerciseInput` trims the name and refuses an empty name or one over 120 characters, instructions over 4,000 characters, a `recording` other than `repetitions`, `weight` or `seconds`, and a non-null `videoLink` that `parseVideoLink` cannot read; `ExerciseSummary` and `Exercise` hold exactly the fields in design.md (Components and interfaces), and no email address.

**Test plan:**
- Unit tests in `library.test.ts`: one table of accepted links with the parts each yields, one table of refused links, the two embedding addresses with and without a hash, and the schemas' refusals. No external call: the link forms are the ones recorded in spec.md (Research findings, "Link forms" and "Unlisted videos") and `docs/references/youtube-vimeo-embeds.md`.

---

## Task 2: The two tables, their grants, the schema checks and the factories

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/db/schema.ts` (modified: `exercises`, `exercise_favourites`)
- `apps/api/src/db/migrations/` (new: one generated migration and one hand-written grants migration, and the journal)
- `apps/api/src/db/schema-checks.expected.ts` (modified: `expectedSchema`)
- `apps/api/src/db/migrations.test.ts` (modified only if it names the last pair by position)
- `apps/api/src/db/library-tables.int.test.ts` (new)
- `apps/api/test-support/factories.ts` (modified: `makeExercise`, `makeFavourite`)

**Acceptance criteria:**
- `exercises` and `exercise_favourites` have the columns, checks, composite references, unique key and primary key of design.md (Data model), `updated_by` included, and carry `isolationPolicy`.
- The database refuses: a `recording` or a `video_provider` outside its list; a provider without an id or an id without a provider; a hash on a YouTube video; `archived_at` without `archived_by` or the reverse; a creator, an updater, an archiver, a copied-from exercise or a favourite's account or exercise from another organisation.
- The application role has on `exercises` `SELECT`, `INSERT` and `UPDATE` of `name`, `recording`, `instructions`, `video_provider`, `video_id`, `video_hash`, `updated_at`, `updated_by`, `archived_at`, `archived_by` only, and no `DELETE`; on `exercise_favourites` `SELECT`, `INSERT` and `DELETE`; the schema checks pass with both tables and these grants listed.
- As the application role, a second organisation's rows of either table can be neither read nor changed, and a `delete` from `exercises` is refused.
- `drizzle-kit generate` produces nothing new after the migrations, and the migration tests that read the journal by position pass.

**Test plan:**
- Integration tests in `library-tables.int.test.ts` against PostgreSQL, in the form of `foundation`'s `team-tables.int.test.ts`: each refused write above, the grants, the isolation of both tables.
- The existing schema checks and migration tests, run unchanged apart from the expected list.

---

## Task 3: The change rule and the library's data functions

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/library/exercise.rules.ts` (new)
- `apps/api/src/library/exercise.rules.test.ts` (new)
- `apps/api/src/library/exercise.data.ts` (new)
- `apps/api/src/library/favourite.data.ts` (new)
- `apps/api/src/library/exercise.data.int.test.ts` (new)
- `apps/api/src/library/favourite.data.int.test.ts` (new)
- `apps/api/test-support/source-rules.ts` (modified: `library: ['db', 'access', 'http']` in `directions`; `ChangeGrant` and `LockedExercise` in `guardedValueClasses`)

**Acceptance criteria:**
- `mayChange(actor, { createdBy })` is true for the creator and for an actor whose `account.isOwner` is set, and false for any other practitioner; `changeGrant` throws `NotAllowedError` when `mayChange` is false and otherwise returns a `ChangeGrant` that `isChangeGrant` accepts; a copy of a grant or an object of the same shape is not accepted.
- `listExercises(ctx, scope)` and `exerciseById(ctx, scope, id)` return the joined `ExerciseRow` of design.md (Module contracts): the creator's name, the copied-from exercise's id and name, and whether the scope's practitioner has marked it a favourite; `exerciseById` throws `NotFoundError` for an id that is not an exercise of the organisation.
- `lockExercise(ctx, id, 'update' | 'share')` returns a `LockedExercise` only it makes, and throws `NotFoundError` when absent.
- `insertExercise` sets the creator and the updater to the scope's practitioner and returns the id; `updateExercise` takes a `ChangeGrant` and sets the content fields, `updated_at` and `updated_by`; `setArchived` takes a `ChangeGrant` and sets or clears `archived_at` and `archived_by` and leaves `updated_at` and `updated_by` as they were.
- `addFavourite` writes the mark of the scope's practitioner only, and a second call writes nothing more; `removeFavourite` deletes only the scope's practitioner's own mark, so a practitioner cannot remove another practitioner's mark on the same exercise.
- Each data module's test shows a second organisation's exercises and favourites can be neither read nor changed (Key rule 1).
- The source rules pass with the `library` row, and fail on a cast to `ChangeGrant` or `LockedExercise` or on either being made outside its own file.

**Test plan:**
- Unit tests for `mayChange` and `changeGrant` in `exercise.rules.test.ts`.
- Integration tests against PostgreSQL for both data files: the joined row, the writes and the fields they set, the favourite bound to its practitioner, `not_found`, and isolation from a second organisation.
- `apps/api/src/source-rules.test.ts` runs unchanged against the extended lists.

---

## Task 4: The library's routes for listing, reading, creating, changing and copying

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/library/exercise.service.ts` (new: `list`, `get`, `create`, `change`)
- `apps/api/src/library/exercise.routes.ts` (new: `GET /exercises`, `GET /exercises/:id`, `POST /exercises`, `PUT /exercises/:id`)
- `apps/api/src/library/exercise.routes.int.test.ts` (new)
- `apps/api/src/app.ts` (modified: `appRouteSets`)
- `apps/api/test-support/source-rules.ts` (modified: `library` in the `app.ts` and `server.ts` rows)

**Acceptance criteria:**
- Every route is a `.full` route that calls `authorise.practitioner(actor)` before any data and works inside `deps.db.inOrganisation`; on each route a practitioner and the owner are served, a client is refused `not_allowed`, nobody signed in is refused as not signed in, a limited session is refused as every practitioner route refuses it, and another organisation's id answers `not_found` (`.ndf/project/testing.md`, access matrix, kind C).
- `GET /exercises` answers every exercise of the organisation, archived ones included, each with `mine`, `favourite` and `mayChange` for the caller; `GET /exercises/:id` answers the `Exercise`.
- `POST /exercises` stores the exercise with the caller as creator and answers 201 with it; with `copiedFrom`, the original is locked `for share`, an archived original answers `conflict`, and the copy records its original, which is not changed.
- `PUT /exercises/:id` by the creator or the owner changes every field but the creator, the creation time and the copied-from exercise, and records the changer and the time; by another practitioner it answers `not_allowed`; on an archived exercise it answers `conflict`; when the caller is neither creator nor owner and the exercise is archived, it answers `not_allowed` (the order of checks, design.md #fm-race).
- A body with a link `parseVideoLink` cannot read, or any other body the shared schema refuses, answers `invalid_input`; each accepted YouTube form stores the provider and id, and each Vimeo form that carries a hash stores the id and the hash (spec.md, success criteria).
- A response contains no email address and no field outside the shared response schema.

**Test plan:**
- Route integration tests through the HTTP API with `signInAs`, for creator, owner, another practitioner, a client, a limited session, no session and a second organisation; the link table from Task 1 sent through `POST /exercises`; each answer parsed with the shared schema.

---

## Task 5: Archive, restore and favourites, and the races between them

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/api/src/library/exercise.service.ts` (modified: `archive`, `restore`, `favourite`, `unfavourite`)
- `apps/api/src/library/exercise.routes.ts` (modified: `POST /exercises/:id/archive`, `POST /exercises/:id/restore`, `PUT /exercises/:id/favourite`, `DELETE /exercises/:id/favourite`)
- `apps/api/src/library/exercise.routes.int.test.ts` (modified)
- `apps/api/src/library/exercise.race.int.test.ts` (new)

**Acceptance criteria:**
- The four routes follow the access matrix as in Task 4.
- Archive and restore by the creator or the owner answer 204 and record who archived; by another practitioner they answer `not_allowed`; archiving an archived exercise or restoring one that is not archived answers `conflict`; nothing deletes an exercise.
- Favouriting an exercise of the organisation answers 204, twice as well; favouriting an archived one answers `conflict`; removing one's own mark answers 204 also when there is none and on an archived exercise; either favourite route answers `not_found` for an id that is not an exercise of the organisation.
- A favourite is invisible to another practitioner in `GET /exercises` and cannot be removed by one.
- Races (design.md #fm-race): a change waiting on an archive of the same exercise answers `conflict`; a favourite or a copy waiting on an archive answers `conflict`; and a change that took its lock `for share` instead of `for update` would fail the test — each shown with two connections, the second statement blocked until the first commits.

**Test plan:**
- Route integration tests as in Task 4 for the four routes and the state rules.
- `exercise.race.int.test.ts`: two transactions on two pool connections, the first holding the exercise's row through an archive, the second starting a change, a favourite or a copy, released in order; the answer and the stored state checked after both commit.

---

## Task 6: The library screen and the "Library" entry in the navigation

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/library/library-page.tsx` (new)
- `apps/web/src/screens/library/library-page.test.tsx` (new)
- `apps/web/src/router.tsx` (modified: `/library`)
- `apps/web/src/ui/navigation-rail.tsx` (modified: a "Library" practitioner entry)
- `apps/web/src/ui/navigation-rail.test.tsx` (modified: the entries it expects)
- `packages/shared/src/translations/nl.json`, `packages/shared/src/translations/en.json` (modified)

**Acceptance criteria:**
- The navigation shows "Library" to every practitioner, the owner included, and it opens `/library`.
- The screen shows "Mine" (the caller's own and favourite exercises), "Organisation" (every exercise) and "Archived", the first two without archived exercises, each sorted by name and with its count; the search box narrows the shown view to exercises whose name or instructions contain the text, ignoring case.
- Each row shows the name, how it is recorded, the creator's name, a video mark when it has a video, a favourite star when it is one, and "copy of <name>" for a copy; "New exercise" leads to the create form.
- Every text comes from both translation files, and the translation-file test passes; the screen renders at phone and PC width.
- The screen follows the concept's binding parts: the three views as a segmented control with counts, a search box, a row per exercise with name, how recorded, source line, video mark and favourite star.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, `renderLib`; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with the HTTP fake, every faked response parsed with the shared `GET /exercises` schema: each view's content, the counts, the sort, the search on name and on instructions in both cases, a favourite of the caller in "Mine", an archived exercise only in "Archived".
- The navigation rail's test expects the new entry for a practitioner and for the owner.
- Browser tests: `pnpm e2e` runs once, since the task changes a screen; an existing browser test that lists the rail's entries is updated with it.

---

## Task 7: The exercise screen and the tap-to-load video panel

**Status:** NOT STARTED
**Class:** C3 +security
**Reviewers (declared):** tqg, pg, sc, sr
**Files affected:**
- `apps/web/src/ui/video-panel.tsx` (new)
- `apps/web/src/ui/video-panel.test.tsx` (new)
- `apps/web/src/screens/library/exercise-page.tsx` (new)
- `apps/web/src/screens/library/exercise-page.test.tsx` (new)
- `apps/web/src/router.tsx` (modified: `/library/:id`)
- `packages/shared/src/translations/nl.json`, `packages/shared/src/translations/en.json` (modified)

**Acceptance criteria:**
- Before a tap, `VideoPanel` shows a play button labelled with the exercise's name and the line "Video from YouTube" or "Video from Vimeo", and renders no element with an outside address.
- After the tap it shows a frame whose address is `embedAddress(video)`, with `referrerPolicy="strict-origin-when-cross-origin"`, the `allow` list of spec.md requirement 14, and the exercise's name as its title, in a 16:9 box.
- The exercise screen shows the instructions line by line, the video panel when there is a video, and only the actions allowed on the exercise as shown: favourite and copy and adapt when it is not archived; edit and archive when `mayChange` and not archived; restore when `mayChange` and archived; none of edit, copy and favourite on an archived exercise.
- A `conflict` from archive, restore or favourite shows that action's own text and reloads the exercise; a `not_found` shows the not-found state.
- Every text comes from both translation files; the screen renders at phone and PC width.

**Test plan:**
- Component tests for `VideoPanel`: nothing outside before the tap; the frame's address for a YouTube video and a Vimeo video with and without a hash, its referrer policy, its `allow` list and its title after the tap.
- Component tests for the exercise screen with the HTTP fake, every faked response parsed with the shared schemas, a faked error with the shared error schema: the actions for each combination of `mayChange` and archived, the conflict reload, not found.
- Browser tests: `pnpm e2e` runs once.

---

## Task 8: The exercise form for create, edit and copy

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `apps/web/src/screens/library/exercise-form-page.tsx` (new)
- `apps/web/src/screens/library/exercise-form-page.test.tsx` (new)
- `apps/web/src/router.tsx` (modified: `/library/new`, `/library/:id/edit`, `/library/:id/copy`)
- `packages/shared/src/translations/nl.json`, `packages/shared/src/translations/en.json` (modified)

**Acceptance criteria:**
- One form with name, how recorded, instructions and video link, in that order; the edit form is filled from the exercise with the link as `videoLinkText` gives it; the copy form is filled from the original and posts `copiedFrom`.
- While the practitioner types a link the form says "YouTube video", "Vimeo video" or "not a YouTube or Vimeo video", from `parseVideoLink`; the server's answer decides.
- A valid submit saves and opens the exercise; an `invalid_input` shows the error and keeps every entered value; a failed save keeps every entered value; a `conflict` on saving a copy whose original was archived shows its own text and keeps what was typed; a `not_allowed` on edit shows its text.
- Every text comes from both translation files; the form renders at phone and PC width.
- The form follows the concept's `newEx` modal in its fields and their order.
  - Verification: rendered-output check — `Herstelcoach-concept-v0.2.html`, the `newEx` modal; binding and incidental parts as listed in design.md (Verification ground truth)

**Test plan:**
- Component tests with the HTTP fake, every faked response and error parsed with the shared schemas: valid submit for create, edit and copy; invalid input; a failed save; the copy conflict; the live hint for each kind of link.
- Browser tests: `pnpm e2e` runs once.

---

## Task 9: The page protection allows the two players' frames

**Status:** NOT STARTED
**Class:** C1 +security
**Reviewers (declared):** tqg, sr
**Files affected:**
- `apps/web/vite.config.ts` (modified: the preview's policy value)
- `apps/web/vite-config.test.ts` (modified: test "serves the preview, and only the preview, under the content security policy")
- `deploy/proxy/Caddyfile` (modified: the policy value)
- `deploy/compose.test.ts` (modified: test "sets the four headers and removes Server in one deferred header block")

**Acceptance criteria:**
- The preview server and the host's proxy both send `default-src 'self'; frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com`, and every other header stays as it was, `Referrer-Policy no-referrer` included.
- The two tests expect exactly that value; no other file in the repository holds the old value outside the records.

**Test plan:**
- The two existing tests, changed to the new value. A search of the repository for `frame-ancestors` finds no other copy to change.

---

## Task 10: A browser test of the video panel under the page protection

**Status:** NOT STARTED
**Class:** C3
**Reviewers (declared):** tqg, pg, sc
**Files affected:**
- `e2e/fixtures.ts` (modified: `pageWatch.expectRequestTo(host)`)
- `e2e/fixtures.spec.ts` (modified: the new method's own test)
- `e2e/library.spec.ts` (new)
- `.ndf/project/testing.md` (modified: Suite execution, the critical paths gain "a practitioner plays an exercise's video under the page protection")

**Acceptance criteria:**
- `expectRequestTo(host)` lets one test allow requests to that exact host; any other host still fails the test, and a host named but never requested fails it too.
- Signed in as a practitioner, with the policy of Task 9, opening an exercise with a YouTube video and one with a Vimeo video makes no request to either provider before the tap; after the tap the frame is requested from the embedding address, answered by a stub page, with no policy violation and no unexpected console error.
- The critical-path list in `testing.md` names this path.

**Test plan:**
- `e2e/fixtures.spec.ts`: the method allows one named host, still refuses another, and fails when the named host is never asked.
- `e2e/library.spec.ts`: the provider's embedding addresses are answered with `page.route` by a stub HTML page (contract source: `docs/references/youtube-vimeo-embeds.md`, Embedding addresses); exercises made with the factories through the browser tests' database step.
- VERIFY-AT-IMPLEMENT: that `page.route` answers the frame's document request, which Playwright's network page does not name for subframes (stack-canon review, Stage 4); probe it first in the scratch tests folder, and if it does not, answer the frame with a stub server the test starts and name that host instead.
