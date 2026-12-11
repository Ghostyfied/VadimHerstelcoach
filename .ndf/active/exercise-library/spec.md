# Spec: exercise-library

Written as a delta: what this feature adds to, and changes in, the app the
`foundation` feature builds. The governing scope is section 4 of
`docs/01-product-definition.md` (Practitioner side, the exercise library line)
with answers S12, S14 and S17; `Herstelcoach-concept-v0.2.html` is the reference
for look and feel only.

## Problem

The app has nowhere to keep exercises. Without a library the `schema-and-training`
feature has nothing to put into a workout, and each practitioner would describe
the same exercise again for every client. The team wants one library for the
organisation: every practitioner finds and reuses what a colleague made, each
keeps their own short list through "mine" and favourites, and an exercise can
show how it is done with a video — one that already exists on YouTube or Vimeo,
or one the practitioner films with their own phone.

## Requirements (P1)

**The library and its exercises**

1. **One library per organisation, for practitioners.** Every practitioner of the organisation can read every exercise in its library. There are no private exercises. A client cannot read the library or anything in it: the server refuses a client on every route of this feature. The library starts empty, and no exercise ships with the app.
2. **Creating an exercise.** Any practitioner can create an exercise with:
   - a name, required, 1 to 100 characters;
   - a measure, required — what the client will fill in: repetitions, repetitions with weight, or time in seconds;
   - instructions, optional, at most 2,000 characters, line breaks kept (one tip per line); left empty, they stay empty;
   - an optional video: a link (requirements 10 to 12) or an uploaded file (requirements 13 to 20), never both.

   The exercise stores who created it and when. Two exercises may have the same name.
3. **Who may change an exercise.** Only the practitioner who created an exercise and the owner can change it: its name, measure, instructions and video, and archiving or restoring it. The server refuses every other practitioner with "not allowed", and the web app does not offer them the actions. A change shows for every practitioner from then on. When the creator's account is deactivated the exercise stays in the library, and the owner is the only one who can change it.
4. **Copy and adapt.** Any practitioner can start a new exercise from any exercise that is not archived, their own included. The new-exercise form opens filled with the original's name, measure, instructions and video. Nothing is stored until the practitioner saves. The saved exercise is theirs, and a later change to either one does not change the other.
5. **Archiving.** The creator or the owner can archive an exercise and restore it. No route, screen or command deletes an exercise. An archived exercise can be read and restored, and nothing else: it cannot be edited, marked as favourite or copied. It keeps its video and its favourite marks.
6. **Filters.** The library has four filters:
   - *All* — every exercise that is not archived;
   - *Mine* — those the practitioner created;
   - *Favourites* — those the practitioner marked;
   - *Archived* — every archived exercise, readable by every practitioner.

   *Mine* and *Favourites* leave archived exercises out. A list is in the order of the names.
7. **Search.** Within the chosen filter the practitioner can search on text in an exercise's name or instructions, without regard to capitals.
8. **Favourites.** A practitioner can mark any exercise that is not archived as favourite, their own included, and remove the mark. The mark is personal: no other practitioner sees it. A favourite is not a copy; it is the exercise itself.
9. **What an exercise shows.** In a list: its name, its measure, its creator's name, whether it has a video, and whether the practitioner marked it. Opened: all of that, the instructions, the video in its player, and the actions the practitioner may take.

**A linked video**

10. **Accepted links.** A practitioner who may change an exercise can give it the address of one video on YouTube or Vimeo. The server accepts an address only when it recognises it as exactly that, and stores which site and which video. Any other address is refused as invalid input, and the form says that the link is not recognised and keeps what was typed.
11. **Played inside the app.** A linked video plays on the exercise's own screen, in the site's own player placed in the page (`decisions.md`, entry [2026-12-11][a]). The player's address is built by the app from the stored site and video, never from text a user typed. The player is placed only on the screen of an opened exercise, never in a list.
12. **One exception to the web app's policy.** The web app's content security policy allows a frame from the player addresses of YouTube and Vimeo, and allows nothing else from another website. Every other part of the policy stays as it is, wherever the policy is stated: the preview the browser tests use, and the proxy on the host.

**An uploaded video**

13. **Uploading.** A practitioner who may change an exercise can give it a video file from a phone or a PC. On a phone the upload control offers filming on the spot as well as choosing an existing video.
14. **Limits.** An uploaded video is at most 60 seconds long (`decisions.md`, entry [2026-12-11][b]) and at most [NEEDS CLARIFICATION: the largest file accepted, in megabytes — Research measures what phones produce for 60 seconds]. It must be a video file the conversion can read. The server enforces all three, whatever the web app checked first; a refusal says which limit was passed, and the form keeps what was entered.
15. **Conversion.** The app converts every accepted upload to one format that plays in the current browsers on an iPhone, an Android phone and a PC, with its sound, and with the picture reduced to at most [NEEDS CLARIFICATION: the target format and picture size — Research]. Only the converted file is kept; the file as uploaded is removed when the conversion ends, whether it succeeded or failed.
16. **While a video is being converted.** [NEEDS CLARIFICATION: whether the conversion runs inside the upload request or after it — Research measures how long it takes.] Either way the practitioner is not left guessing: until the video can be played the exercise says that it is being prepared, and the exercise itself can be saved, read and changed in the meantime. When a conversion fails the exercise says that the video could not be used and offers uploading again; the exercise is kept.
17. **Playing.** An uploaded video plays inside the app on the exercise's screen, and the viewer can pause it and move forward and back in it. The server gives a video file only to a signed-in practitioner of the organisation the video belongs to; anyone else gets no part of it.
18. **Removing and replacing.** A practitioner who may change an exercise can remove its video or replace it, by a link or by another upload. A stored file that no exercise uses any more is deleted from storage. An exercise that was copied earlier keeps its video when the original's is removed or replaced, and the other way round.
19. **Where the files are.** Video files are stored on the app's own host (Key rule 5 in `CLAUDE.project.md`), apart per organisation. The backup holds them and the restore brings them back, together with the database they belong to.
20. **An upload that does not arrive.** An upload that is broken off, or refused, leaves the exercise as it was and leaves no file behind. The form keeps what the practitioner entered and offers a retry.

**The shell**

21. **Navigation.** Every practitioner has a library entry in the navigation ("Bibliotheek" in Dutch, "Library" in English). A client has none.
22. **Two languages.** Every text of these screens comes from the Dutch and English translation files (Key rule 6). An exercise's name and instructions are stored once, as written, with no translation field.
23. **Phone and PC.** The screens are built for a PC and remain usable on a phone. Creating an exercise and uploading its video from a phone is a main path, not an afterthought: the form and the upload work at a phone's width. The look follows the library screen and the new-exercise dialog of the concept file, as far as the Design marks them binding.
24. **Isolation.** Every table of this feature holds an organisation's data under Key rule 1: a non-null organisation, the isolation policy, and a test per data-access module proving that a second organisation's rows can be neither read nor changed. The same holds for a video file: no request reaches a file of another organisation.

## Requirements (P2 — nice-to-have)

Out of scope for this feature:

- A copy showing which exercise it was made from.
- A still picture of an uploaded video in the list.
- Counts on the filters, and "in n schemas" on an exercise.
- Categories, muscle groups or tags.

## Out of scope

- Adding an exercise to a client's schema, and showing an exercise or its video to a client (`schema-and-training`). No client can fetch a video in this feature (`open-questions.md`, "May a client's browser fetch an instruction video?").
- A client's execution videos, their review and their removal after 6 months (`execution-videos`). The upload built here is for instruction videos; whether that feature reuses it is its own design's choice.
- Deleting an exercise (`decisions.md`, entry [2026-12-11][d]).
- Private exercises, a switch that shares or hides one's exercises, and a "practice" source of exercises: `docs/01-product-definition.md`, answer S12, dropped these from the concept.
- Exercises or instruction texts shipped with the app, and translation fields (answers S11 and S17).
- Video sites other than YouTube and Vimeo; any file that is not a video; cutting or editing a video in the app.
- Entries in the audit log for library changes.
- Splitting a long list over pages: the library holds a few hundred exercises (Assumptions).

## Success criteria

- **Library (1, 6, 7, 9).** Integration tests show two practitioners of one organisation reading the same exercises; each filter returning exactly its exercises in name order; the search finding text in a name and in instructions whatever its capitals; and a client refused on every route of the feature.
- **Creating and changing (2, 3).** Integration tests show an exercise stored with its creator and time; each field's limits refused as invalid input; a practitioner who is neither creator nor owner refused with "not allowed" on every changing route; the owner changing a colleague's exercise; and an exercise whose creator is deactivated still listed and changeable by the owner alone.
- **Copy (4, 18).** A test shows that opening the copy form stores nothing, that the saved copy belongs to the copier, and that changing or removing the video of either leaves the other as it was.
- **Archive (5).** A test shows an archived exercise absent from *All*, *Mine* and *Favourites*, present under *Archived*, refused for edit, favourite and copy, and back as it was — with its video and favourite marks — after a restore. The source rules or a test show that no code deletes a row from the exercises table.
- **Favourites (8).** A test shows a mark seen by its practitioner and by no other, on an own and on a colleague's exercise.
- **Link (10, 11).** Unit tests show every accepted form of a YouTube and a Vimeo address stored as site and video, and a list of refused addresses — another site, a channel or playlist page, an address with a script or another scheme, an address that only contains "youtube.com" in its path — each refused. A component test shows the player's address built only from the stored site and video.
- **Policy (12).** The test of the web app's settings pins the new policy text. A browser test opens an exercise with a linked video under that policy: the test names the player's host to the page watch and answers the request for the player's address itself with a stand-in page, so nothing reaches YouTube or Vimeo; the frame loads and no policy violation is raised, and a frame from any other website is still refused. The existing browser test of a request to another host (`e2e/start-page.spec.ts`) still fails on a host no test named. That a real player plays is shown by the owner's check on the Verification line below, not by this test.
- **Upload limits (13, 14, 20).** Integration tests on the started server show a video over 60 seconds, a file over the size limit and a file that is not a video each refused with its own reason, with no file left in storage, and a broken-off upload leaving none either.
- **Conversion (15, 16).** An integration test converts sample videos — one as an iPhone films it and one as an Android phone films it — and shows each stored in the one target format within the picture limit, with sound, and the uploaded original gone. A test shows the "being prepared" and the "could not be used" states.
- **Playing (17, 24).** Integration tests show a practitioner fetching a part of a video file from the middle, a signed-out caller and a client refused, and a practitioner of a second organisation getting nothing of the first organisation's file.
- **Storage (18, 19).** A test shows a file deleted once no exercise uses it and kept while one does; the backup round-trip test shows the video files back after a restore.
- **Shell (21, 22, 23).** A browser test, at a phone's and a desktop's width, shows a practitioner reaching the library from the navigation, creating an exercise with a link, finding it under *Mine*, marking it and finding it under *Favourites*; the translation test shows every new key in both files; the rendered-output check compares the library screen with the concept file on the elements the Design marks binding.
- **Isolation (24).** Each data-access module of the feature has the two-organisation test, and the schema checks pass with the new tables listed.

**Verification:** human judgement — in the running app the owner (a) films one video with an iPhone and one with an Android phone, each under 60 seconds, and uploads each from the phone to an exercise, and (b) gives one exercise the address of a real YouTube video and another that of a real Vimeo video. The owner then opens all four exercises on an iPhone, an Android phone and a PC: each video plays inside the app with picture and sound, and each uploaded one can be moved forward and back. The reference is what the owner sees and hears: the automated tests cannot show that a real phone's file plays on a real phone, and they never contact YouTube or Vimeo, so they cannot show that a real player plays under the app's policy. Once the app runs behind the host's proxy, (b) is done once more there, because the proxy states the policy a second time.

## Open questions (linked from open-questions.md)

- `.ndf/active/exercise-library/open-questions.md`: "The plan is written against three phases of `foundation` that are not built yet"; "May a client's browser fetch an instruction video?"; "May the measure of an exercise change once a schema uses it?"; "Is 60 seconds still the right length for an uploaded instruction video after the pilot's first round?".

## Assumptions (M+ only)

Confirmed by the owner on 2026-12-11 (`decisions.md`, entry [2026-12-11][c]):

- **The `foundation` feature ships as planned.** If a phase builds something else than its plan says, the parts of this plan that use it are corrected before the task list is final.
- **A change to an exercise shows for everyone.** If practitioners turn out to need their own wording of a shared exercise more often than "copy and adapt" serves, the rule of requirement 3 is the one to revisit.
- **A few hundred exercises at most, perhaps half with an uploaded video.** If the library grows into the thousands, the list needs pages and the storage needs a plan of its own.
- **Practitioners film with their own phones, iPhone and Android.** If the team only ever links existing videos, requirements 13 to 20 are more than is needed.

The planner's own, to be settled by Research:

- **The host can convert a 60-second video itself**, in a time a practitioner will wait for or that can run behind the upload, without a second machine.
- **A conversion tool can be installed in the server's image and on a developer's machine.** None is installed on the machine this plan was written on: `which ffmpeg ffprobe` found neither on 2026-12-11.
- **One format plays in the current browsers on an iPhone, an Android phone and a PC.**
- **The browser the browser tests use can play that format**, or the tests show playing some other way.

## Impact analysis (brownfield only)

**Existing files and why.** Found by searching `apps/`, `e2e/` and `packages/` on 2026-12-11 for the symbols and pinned values named here.

- The route helper and the app — `apps/api/src/http/routes.ts` (`defineRoutes`, `RouteSet`, `RouteDefinition`) and `apps/api/src/http/create-app.ts` (`createApp`, `maxBodyBytes`). Every request passes the 100-kilobyte body limit, and every request that is not a GET or HEAD must have the JSON content type (`apps/api/src/http/cross-site-check.ts`, `crossSiteCheck`). A video upload is neither small nor JSON, so the route helper gains a declared option for such a route.
- `apps/api/src/app.ts` (`buildApp`) lists the route sets; the library's join it. `apps/api/test-support/test-server.entry.ts` builds the same app for tests.
- `apps/api/src/db/schema.ts` (`isolationPolicy`), `apps/api/src/db/migrations/` and `apps/api/src/db/schema-checks.expected.ts` (`expectedSchema`): the new tables, their policies, their grants and their entries in the schema checks' lists.
- `apps/api/src/config.ts`, `./.env.example` and `apps/api/src/server.ts`: where the video files are kept and how the conversion tool is found are new settings.
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts`: the new module joins the list of allowed import directions.
- `apps/api/test-support/factories.ts`: factories for an exercise, a favourite and a video.
- `packages/shared/src/index.ts`, `packages/shared/src/errors.ts` and `packages/shared/src/translations/en.json` and `nl.json`: the request and response schemas, any new error code, and the texts.
- `apps/web/src/router.tsx`: the library's routes. `apps/web/vite.config.ts` (`webConfig`): the content security policy of the preview.
- `e2e/fixtures.ts` (`pageWatch`): every browser test fails on a policy violation and on a request to another host than the app's own. The watch records every request the page makes, by its host, so it would also fail a test that answers the player's address itself. The watch therefore changes: one test can name a host whose requests it answers itself, as it can already name a console error it expects. A request to any host a test did not name fails the test as before, and so does a named host the test never answered.
- Planned by `foundation`, not built yet, and changed by this feature once they exist: the navigation rail and `SignedInLayout` (`phase-people-and-teams/design.md`, Components and interfaces, Web app) gain the library entry; `authorise` (`phase-people-and-teams/design.md`, Components and interfaces, Access) has `authorise.practitioner` and no check for "creator or owner"; the deployment files (`phase-hosting/design.md`) need the conversion tool in the server image, a place for video files, the files in the backup and the restore, the proxy's new policy, and a proxy limit on a request's body that an upload can pass.

**Existing tests that cover the affected code.** `apps/api/src/http/create-app.test.ts`, `cross-site-check.test.ts` and `routes.test.ts`, and `apps/api/src/server.int.test.ts` (the body limit and the JSON rule on the started server); `apps/api/test-support/hono-routes.ts` (counts the handlers on a path); `apps/api/src/db/schema-checks.int.test.ts` and `migrations.test.ts`; `apps/api/src/config.test.ts` and `env-example.test.ts`; `apps/api/src/source-rules.test.ts`; `apps/web/vite-config.test.ts` (pins the policy text); `apps/web/src/styles/style-sheets.test.ts` ("name no address on another host, in a style sheet or in the page"); `e2e/start-page.spec.ts` (the request to another host) and `e2e/built-files.spec.ts`; `packages/shared/src/translations.test.ts`.

**Documents and configuration.** `./README.md` (the tools to install); `CLAUDE.project.md` (Required tooling); `.ndf/project/testing.md` (a recipe for a check that plays a video, if one is established); `.ndf/project/conventions.md` (Naming: the domain words this feature adds); `.ndf/project/architecture.md` (Parts; Where state lives; Deliberately absent, which says "no third-party host contacted by the web app").

**Gaps in existing coverage.** The body limit and the JSON rule are tested as holding for every route; no test yet shows a route that is exempt from them while every other route stays bound. That test comes before the helper is changed.

**Names searched:** `defineRoutes`, `RouteSet`, `RouteDefinition`, `createApp`, `maxBodyBytes`, `crossSiteCheck`, `buildApp`, `isolationPolicy`, `expectedSchema`, `webConfig`, `pageWatch`, `apps/api/src/http/routes.ts`, `apps/api/src/http/create-app.ts`, `apps/api/src/http/cross-site-check.ts`, `apps/api/src/app.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/db/schema-checks.expected.ts`, `apps/api/src/config.ts`, `apps/api/src/server.ts`, `apps/api/test-support/source-rules.ts`, `apps/api/test-support/factories.ts`, `apps/api/test-support/test-server.entry.ts`, `packages/shared/src/index.ts`, `packages/shared/src/errors.ts`, `apps/web/src/router.tsx`, `apps/web/vite.config.ts`, `e2e/fixtures.ts`.

This feature's own `decisions.md` and `open-questions.md` hold only entries this planning run wrote: `None`.

Records of the `foundation` feature that name the same code, read because this plan changes what they describe:
- `.ndf/active/foundation/decisions.md`, "[2026-12-08][g] — Task 10: what the cross-site request check and the body limit hold a request to": "A later route that takes another content type, such as a video upload, is refused until the phase that adds it gives the route helper a declared option for it; the content type stays checked." This plan keeps to it: requirement 14 and the first bullet above.
- `.ndf/active/foundation/decisions.md`, "[2026-12-10] — Hosting design: the planner's choices", item (8): "The proxy limits a request's body to 30 seconds in total; the feature that adds video uploads revisits it." This plan revisits it: open — the design settles this.
- `.ndf/active/foundation/cross-phase.md` (Design, Deployment files): the proxy sets "a content security policy of `default-src 'self'` with `frame-ancestors 'none'`". Requirement 12 changes that text by the owner's decision (`decisions.md`, entry [2026-12-11][a]).

## Brownfield notes (only when modifying an existing system)

- Three layers in the server, called downwards only: routes, services, data access; a rule that decides something is a pure function in a `*.rules.ts` file (`.ndf/project/conventions.md`, Server structure).
- A handler opens its organisation's transaction once, through `inOrganisation`; no rule reads the time from SQL, and times a rule reads come from the injected clock.
- Errors are thrown from the one small set; a new code is added only for a case the user must be told apart, in the four places the shared error codes live.
- Grants are written by hand in a migration, and the schema checks fail on a table, a grant or a function that is not on their lists.
- A request for something of another organisation is answered "not found"; "not allowed" is for a refusal inside the user's own reach.
- In the web app: no text between tags that is not a translation key, colours and sizes only from the tokens, every request through `apiRequest`, and a faked answer in a test must parse with its shared schema.
- The browser tests run once per task that changes a screen, never per fix round, and start the app's own server.
- A name the concept file uses that the product definition dropped is not built (`.ndf/project/conventions.md`, Interface).
