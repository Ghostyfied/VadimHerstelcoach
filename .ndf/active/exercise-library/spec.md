# Spec: exercise-library

## Problem
Practitioners have no place in the app to keep the exercises they prescribe. Without a shared library, every schema (the next feature, `schema-and-training`) would have to describe each exercise from scratch, colleagues could not reuse each other's exercises, and the instructions and videos a client trains from would live outside the app. The version-one scope asks for one organisation-wide library with a "mine" filter, favourites, copy and adapt, and an optional video; it starts empty.

## Requirements (P1)

**What an exercise is**
1. An exercise belongs to one organisation and has: a name (required, at most 120 characters after trimming); how the client records it — exactly one of repetitions, weight (kg) or seconds (required); instructions (optional, at most 4,000 characters, shown line by line); and an optional video link. It also records who created it and when, who last changed it and when, whether, when and by whom it was archived, and, for a copy, which exercise it was copied from.
2. A video link is accepted only when it names one YouTube or one Vimeo video; any other address, or an address that names no single video, is refused with `invalid_input`. What is stored is the provider, the video's id and, for Vimeo, the privacy hash when the link carries one — an unlisted Vimeo video plays embedded only with it (Research findings) — not the text pasted; the embedding address the app later uses is built from those parts.

**Who reaches the library**
3. Only a signed-in practitioner with a full session reaches the library's routes, the owner included; a client, a limited session or no session is refused as every other practitioner route refuses them. The library holds no client data, so the team rule (Key rule 2) does not apply to it.
4. Every practitioner of the organisation sees every exercise of the organisation; no exercise is private.

**Creating and changing**
5. Any practitioner can create an exercise; they become its creator.
6. Only the exercise's creator and the owner can change it; anyone else is refused with `not_allowed`. A change can set every field of requirement 1 except the creator, the creation time and what it was copied from.
7. "Copy and adapt": any practitioner can copy an exercise that is not archived. The screen opens the create form filled with the original's fields; saving makes a new exercise whose creator is the practitioner and which records the original it was copied from. The original is not changed.
8. Only the creator and the owner can archive an exercise or restore an archived one; anyone else is refused with `not_allowed`. Nothing deletes an exercise (Key rule 3).
9. An archived exercise cannot be changed, copied or made a favourite (`conflict`); it stays readable. Archiving an archived exercise and restoring one that is not archived are refused with `conflict`; removing a favourite mark from an exercise of the organisation is always accepted, also from an archived exercise or when no mark is there, and marking a favourite twice is accepted. A copy whose original was archived after the form opened is refused with `conflict` on saving, and the form keeps what was typed.

**Finding exercises**
10. The library screen has two lists: "Mine" — the exercises the practitioner created plus their favourites — and "Organisation" — every exercise. Both leave out archived exercises and are sorted by name. A third view, "Archived", lists the organisation's archived exercises.
11. A search box narrows the shown list to exercises whose name or instructions contain the typed text, ignoring upper and lower case.
12. Each exercise in a list shows its name, how it is recorded, its creator's name, whether it has a video, and whether it is a favourite; a copy also shows the name of the exercise it was copied from.
13. A practitioner can mark any exercise that is not archived as a favourite and remove that mark. Favourites are each practitioner's own; nobody else sees or removes them.

**Video**
14. An exercise with a video shows, in its place, a panel with a play control and a line naming the provider (YouTube or Vimeo). The provider's player is loaded only after the practitioner taps that control; before the tap the page makes no request to YouTube or Vimeo. The player's frame asks the provider with the referrer policy `strict-origin-when-cross-origin`, which sends only the app's own address — without it YouTube refuses to play under the host's `Referrer-Policy: no-referrer` (Research findings) — and allows autoplay, fullscreen and picture-in-picture; Vimeo's embedding address carries `dnt=1`.
15. The player is loaded from the provider's embedding address — for YouTube its privacy-enhanced address — and the page protection (content security policy) allows frames from those embedding addresses alone; every other part of the policy stays as `foundation` set it, in the web app's preview server and in the host's proxy.

**Interface**
16. A "Library" entry in the practitioner navigation opens the library. Its screens work on a phone and lay out wider on a PC, as every feature's screens do.
17. Every text the library shows comes from the Dutch and English translation files (Key rule 6). Exercise content is stored once, in the language it was written in.
18. The screens offer only the actions the practitioner may take on the exercise as shown; when the server refuses one anyway because the state changed meanwhile, the screen says so and reloads, as the `people-and-teams` screens do.

**Isolation**
19. Every table this feature adds stores `organisation_id`, carries the organisation policy, and is reached only through the organisation's database context; each data module has a test showing a second organisation's rows can be neither read nor changed (Key rule 1).

## Requirements (P2 — nice-to-have)
None.

## Out of scope
- Uploading a video file for a library exercise: left to `execution-videos` (decisions.md, [2026-12-16][a]).
- Putting exercises into a schema, a client seeing an exercise, and what an exercise looks like in the training flow: `schema-and-training`.
- Private exercises, and exercise content shipped with the app (version-one out of scope).
- Deleting an exercise or a version history of its changes.
- Categories, tags or body regions; paging.
- Anything a client does in the library.

## Success criteria
- An integration test creates, changes, copies, archives and restores exercises through the HTTP API as creator, as owner and as another practitioner, and each refusal of requirements 6, 8 and 9 answers its code; the stored record shows who last changed and who archived each exercise. (Req. 1, 5–9)
- An integration test answers `invalid_input` to a set of non-YouTube, non-Vimeo and no-single-video addresses, stores the provider and id for each accepted YouTube form, and stores the id plus the hash for each Vimeo form that carries one (`vimeo.com/<id>/<hash>`, `player.vimeo.com/video/<id>?h=<hash>`). (Req. 2)
- A client session, a limited session and no session are refused on every library route. (Req. 3)
- Lists: "Mine" holds exactly the caller's own exercises and favourites, "Organisation" every unarchived exercise, "Archived" the archived ones; search narrows by name and instructions regardless of case; a favourite is invisible to another practitioner and cannot be removed by one. (Req. 4, 10–13)
- A component test shows no player before the tap and, after it, a frame whose address is the embedding address built from the stored parts, with the referrer policy `strict-origin-when-cross-origin` and the `allow` list, and the provider line. A browser test opens an exercise with a video under the app's content security policy, with the provider's embedding address faked at the browser's network boundary by a stub page (contract source: `docs/references/youtube-vimeo-embeds.md`, Embedding addresses) and the shared fixture extended so a test can name a host it expects a request to: before the tap no request goes to YouTube or Vimeo; after it the frame is requested from the embedding address with no policy violation. (Req. 14, 15)
- The preview server's content security policy test (`apps/web/vite-config.test.ts`) and a new test of the host proxy's configuration, which `foundation` does not test for this value, expect the old value plus the frame sources for the two embedding addresses, and nothing else changed. (Req. 15)
- The library screens render at phone and PC width; the translation-file test passes with the new keys in both files. (Req. 16–18)
- The schema checks pass with the new tables listed, and each data module's isolation test passes. (Req. 19)

**Verification:** rendered-output check — on the owner's computer, in the app the container check runs behind the host's proxy (Docker; `.ndf/project/testing.md`, Verification recipes), signed in as a practitioner: an unlisted YouTube video and an unlisted Vimeo video (with its hash) each load in the exercise's panel after a tap and play, from that tap or from the player's own play control, with no policy violation in the browser's console. Unproven until run there.

## Open questions (linked from open-questions.md)
- [DEFERRED] What a logged training shows when the exercise behind it is changed later (`open-questions.md`).
- [DEFERRED] Whether a client may play an exercise's video, which would have the client's browser contact YouTube or Vimeo (`open-questions.md`).

## Assumptions (M+ only)
- The library stays small — at most a few hundred exercises per organisation — so one list with search and no paging is enough. Wrong if the team imports a large exercise set; paging would then be added.
- YouTube and Vimeo let an unlisted video play in an embedded player on another site. Research found YouTube does so while the uploader leaves "Allow embedding" on, and Vimeo with the video's privacy hash; a video whose uploader switched embedding off shows the provider's own refusal inside the panel.
- Only practitioners use the library in this feature; clients meet an exercise through their schema in `schema-and-training`, where showing them the video player is a decision still to make (`open-questions.md`).
- `foundation` ships what the library builds on, as planned: signed-in practitioner routes, the owner mark, the practitioner navigation, and the host's proxy with its content security policy.

## Research findings (when Research ran)
- **YouTube refuses to play without a referrer; the iframe's own referrer policy fixes it.** Probe, 2026-12-16, Chromium from the installed Playwright, a local page sent with `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com` and `Referrer-Policy: no-referrer` (the value `foundation`'s host proxy plans): an iframe of `https://www.youtube-nocookie.com/embed/<id>` with no `referrerpolicy` attribute sent no `Referer` and the player showed "Video player configuration error — Error 153"; the same iframe with `referrerpolicy="strict-origin-when-cross-origin"` sent `Referer: http://localhost:4789/` (the origin only, no path) and the player loaded the video. YouTube's developer terms require embedders to send a referrer and recommend that policy (developers.google.com/youtube/terms/required-minimum-functionality); the referrer-policy specification lets an element's non-empty `referrerpolicy` override the document's policy for that request (w3c.github.io/webappsec-referrer-policy, sections 3.9 and 4.3). So the proxy's `Referrer-Policy: no-referrer` can stay as `foundation` plans it.
- **Vimeo plays with or without the referrer.** Same probe, `https://player.vimeo.com/video/<id>?dnt=1`: the player loaded in both cases. Vimeo's "specific domains" embed setting checks the referrer (help.vimeo.com, article 35817429341457), so the same iframe attribute is used for both providers. `dnt=1` stops the player's session data and analytics collection (help.vimeo.com, article 12426260232977).
- **The two frame sources are enough, and nothing is contacted before the tap.** Second probe, same headers, iframe created by a script on a button click: no request to any YouTube, Vimeo or Google host before the click, requests after it, and no content security policy violation in either probe. The player's own resources are governed by the provider's policy inside the frame, not the app's.
- **One tap does not reliably start playback.** In the second probe, with `?autoplay=1` and `allow="autoplay; fullscreen; picture-in-picture"`, YouTube's video stayed paused at 0 s and Vimeo's reported not paused but at 0 s after 10 s, in headless Chromium. Chrome passes a user's tap on to a cross-origin frame that has `allow="autoplay"` (developer.chrome.com/blog/autoplay); Vimeo says Safari and iOS allow only muted autoplay (help.vimeo.com, article 29677068222737). The player may need its own play tap after the app's tap.
- **Unlisted videos.** A YouTube unlisted video plays for anyone with the link (support.google.com/youtube/answer/157177), embedded only while the uploader leaves "Allow embedding" on (answer/171780). A Vimeo unlisted video embeds only with its privacy hash: `https://player.vimeo.com/video/<id>?h=<hash>`, other parameters after it (help.vimeo.com, article 12426470858001); its share link has the form `vimeo.com/<id>/<hash>` (community sources, not an official page). So what is stored for Vimeo is the id and, when the link has one, the hash.
- **Link forms.** YouTube's oEmbed answered 200 for `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/live/`, `m.youtube.com/watch?v=` and `music.youtube.com/watch?v=`; `youtube.com/embed/<id>` is a single video too. The 11-character id from `[A-Za-z0-9_-]` is a widely observed convention, not documented. Vimeo ids are numeric; `vimeo.com/showcase/<id>` is a playlist and `vimeo.com/channels/<name>` without a video id names no single video; `vimeo.com/channels/<name>/<id>` names one (research subagent, oEmbed probes and the cited pages).
- **The browser-test fixture refuses any other host.** `e2e/fixtures.ts#test` (built on `origin/feature/foundation/phase-sign-in`), fixture `pageWatch`, fails a test on any request whose host is not the app's own, on any console error it was not told to expect, and on any policy violation; it offers `expectConsoleError` but no way to expect a request to another host. A browser test that taps play needs a way to expect, and fake, the provider's frame.
- **No new dependency.** Parsing a link and building the embed address need only the platform's `URL`; the server, shared contracts and web app use the libraries `foundation` already installs.

## Impact analysis (brownfield only)
`foundation` is still being built; files marked *built* exist on `origin/feature/foundation/phase-sign-in`, files marked *planned* are created by a `foundation` phase not yet built.
- **Server.** `apps/api/src/app.ts#appRouteSets` (built) gains the library's route set; `apps/api/src/http/routes.ts#defineRoutes` (built) is used through its `.full` method, unchanged; a new module `apps/api/src/library/` needs its row in the `directions` table of `apps/api/test-support/source-rules.ts` (built) and its name in the `app.ts` and `server.ts` rows. `apps/api/src/access/actor.ts#Actor` (built) gives the caller's account, owner mark and organisation.
- **Database.** `apps/api/src/db/schema.ts` (built) gains the library's tables with `isolationPolicy`; a generated migration plus a hand-written grants migration in `apps/api/src/db/migrations/` (built pattern); `apps/api/src/db/schema-checks.expected.ts#expectedSchema` (built) lists the new tables and grants; `apps/api/test-support/factories.ts` (built) gains exercise factories. Existing tests that read the migration journal by position — `apps/api/src/db/migrations.test.ts#pairAt` (built) — and the check that `drizzle-kit generate` produces nothing new must keep passing.
- **Shared contracts.** A new schema file in `packages/shared/src/` re-exported from `packages/shared/src/index.ts` (built); `packages/shared/src/translations/nl.json` and `en.json` (built), checked by `translations.test.ts`.
- **Web app.** `apps/web/src/router.tsx#routes` (built) gains the library screens under the signed-in practitioner layout (planned, `foundation` `phase-sign-in` Task 19); the practitioner navigation `apps/web/src/ui/navigation-rail.tsx` (planned, `phase-people-and-teams` Task 11) gains a "Library" entry.
- **Page protection.** The content security policy `default-src 'self'; frame-ancestors 'none'` is set in `apps/web/vite.config.ts#webConfig` (built) and checked by `apps/web/vite-config.test.ts`, test "serves the preview, and only the preview, under the content security policy" (built); `e2e/fixtures.ts#test` (built), fixture `pageWatch`, fails any browser test on a policy violation and on any request to a host other than the app's own, and gains a way for a test to name a host it expects a request to; the host's proxy configuration `deploy/proxy/Caddyfile` (planned, `phase-hosting` design "Components and interfaces", Proxy, and Task 6) sets the same value. The policy's value changes in the preview server and in the proxy to add the two frame sources.
- **Description.** `.ndf/project/architecture.md` — Parts (the server's modules, and the line saying where access is decided), Where state lives, Deliberately absent ("no third-party host contacted by the web app"); `architecture/data-isolation.md` (written first by `foundation`) — Grants.
- **Records.** `Names searched:` `appRouteSets`, `defineRoutes`, `directions`, `source-rules.ts`, `schema.ts`, `isolationPolicy`, `schema-checks.expected.ts`, `expectedSchema`, `factories.ts`, `migrations.test.ts`, `pairAt`, `index.ts`, `nl.json`, `en.json`, `translations.test.ts`, `router.tsx`, `navigation-rail.tsx`, `vite.config.ts`, `webConfig`, `vite-config.test.ts`, `fixtures.ts`, `pageWatch`, `Actor`, `actor.ts`, `app.ts`, `server.ts`, `authorise.practitioner`, `PractitionerScope`, `inOrganisation`, `Caddyfile`. Entries in this feature's `decisions.md` and `open-questions.md` that name them: None.
- **Coverage gaps.** The host proxy's configuration (`deploy/proxy/Caddyfile`, planned) has no test of its content security policy value in `foundation`'s plans — the container check only counts each header — so this feature adds one. Every other touched file has its own tests in `foundation`.
