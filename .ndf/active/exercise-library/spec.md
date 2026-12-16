# Spec: exercise-library

## Problem
Practitioners have no place in the app to keep the exercises they prescribe. Without a shared library, every schema (the next feature, `schema-and-training`) would have to describe each exercise from scratch, colleagues could not reuse each other's exercises, and the instructions and videos a client trains from would live outside the app. The version-one scope asks for one organisation-wide library with a "mine" filter, favourites, copy and adapt, and an optional video; it starts empty.

## Requirements (P1)

**What an exercise is**
1. An exercise belongs to one organisation and has: a name (required, at most 120 characters after trimming); how the client records it — exactly one of repetitions, weight (kg) or seconds (required); instructions (optional, at most 4,000 characters, shown line by line); and an optional video link. It also records who created it and when, when it was last changed, whether and when it was archived, and, for a copy, which exercise it was copied from.
2. A video link is accepted only when it names one YouTube or one Vimeo video; any other address, or an address that names no single video, is refused with `invalid_input`. What is stored is the provider and the video's identity, not the text pasted, and the link the app later shows is built from those parts.

**Who reaches the library**
3. Only a signed-in practitioner with a full session reaches the library's routes, the owner included; a client, a limited session or no session is refused as every other practitioner route refuses them. The library holds no client data, so the team rule (Key rule 2) does not apply to it.
4. Every practitioner of the organisation sees every exercise of the organisation; no exercise is private.

**Creating and changing**
5. Any practitioner can create an exercise; they become its creator.
6. Only the exercise's creator and the owner can change it; anyone else is refused with `not_allowed`. A change can set every field of requirement 1 except the creator, the creation time and what it was copied from.
7. "Copy and adapt": any practitioner can copy an exercise that is not archived. The screen opens the create form filled with the original's fields; saving makes a new exercise whose creator is the practitioner and which records the original it was copied from. The original is not changed.
8. Only the creator and the owner can archive an exercise or restore an archived one; anyone else is refused with `not_allowed`. Nothing deletes an exercise (Key rule 3).
9. An archived exercise cannot be changed, copied or made a favourite (`conflict`); it stays readable.

**Finding exercises**
10. The library screen has two lists: "Mine" — the exercises the practitioner created plus their favourites — and "Organisation" — every exercise. Both leave out archived exercises and are sorted by name. A third view, "Archived", lists the organisation's archived exercises.
11. A search box narrows the shown list to exercises whose name or instructions contain the typed text, ignoring upper and lower case.
12. Each exercise in a list shows its name, how it is recorded, its creator's name, whether it has a video, and whether it is a favourite; a copy also shows the name of the exercise it was copied from.
13. A practitioner can mark any exercise that is not archived as a favourite and remove that mark. Favourites are each practitioner's own; nobody else sees them.

**Video**
14. An exercise with a video shows, in its place, a panel with a play control and a line naming the provider (YouTube or Vimeo). The provider's player is loaded only after the practitioner taps that control; before the tap the page makes no request to YouTube or Vimeo.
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
- An integration test creates, changes, copies, archives and restores exercises through the HTTP API as creator, as owner and as another practitioner, and each refusal of requirements 6, 8 and 9 answers its code. (Req. 1, 5–9)
- An integration test answers `invalid_input` to a set of non-YouTube, non-Vimeo and no-single-video addresses and stores provider and identity for each accepted YouTube and Vimeo form. (Req. 2)
- A client session, a limited session and no session are refused on every library route. (Req. 3)
- Lists: "Mine" holds exactly the caller's own exercises and favourites, "Organisation" every unarchived exercise, "Archived" the archived ones; search narrows by name and instructions regardless of case; a favourite is invisible to another practitioner. (Req. 4, 10–13)
- A component test shows no player before the tap and the player after it, with the provider line. A browser test opens an exercise with a video under the app's content security policy, taps play, and sees the frame requested from the provider's embedding address with no policy violation; with no tap, no request goes to YouTube or Vimeo. (Req. 14, 15)
- The content security policy test of the preview server and the host's proxy configuration expects the old value plus the frame sources for the two embedding addresses, and nothing else changed. (Req. 15)
- The library screens render at phone and PC width; the translation-file test passes with the new keys in both files. (Req. 16–18)
- The schema checks pass with the new tables listed, and each data module's isolation test passes. (Req. 19)

**Verification:** real-system exercise — the running app, signed in as a practitioner, plays an unlisted YouTube video and an unlisted Vimeo video inside the exercise's panel after a tap, under the page protection the host's proxy sets.

## Open questions (linked from open-questions.md)
- [DEFERRED] What a logged training shows when the exercise behind it is changed later (`open-questions.md`).

## Assumptions (M+ only)
- The library stays small — at most a few hundred exercises per organisation — so one list with search and no paging is enough. Wrong if the team imports a large exercise set; paging would then be added.
- YouTube and Vimeo both let an unlisted video play in an embedded player on another site. Research checks this; if one does not, the owner chooses again for that provider.
- Only practitioners use the library in this feature; clients meet an exercise through their schema in `schema-and-training`.
- `foundation` ships what the library builds on, as planned: signed-in practitioner routes, the owner mark, the practitioner navigation, and the host's proxy with its content security policy.

## Impact analysis (brownfield only)
`foundation` is still being built; files marked *built* exist on `origin/feature/foundation/phase-sign-in`, files marked *planned* are created by a `foundation` phase not yet built.
- **Server.** `apps/api/src/app.ts#appRouteSets` (built) gains the library's route set; `apps/api/src/http/routes.ts#defineRoutes` (built) is used through its `.full` method, unchanged; a new module `apps/api/src/library/` needs its row in the `directions` table of `apps/api/test-support/source-rules.ts` (built) and its name in the `app.ts` and `server.ts` rows. `apps/api/src/access/actor.ts#Actor` (built) gives the caller's account, owner mark and organisation.
- **Database.** `apps/api/src/db/schema.ts` (built) gains the library's tables with `isolationPolicy`; a generated migration plus a hand-written grants migration in `apps/api/src/db/migrations/` (built pattern); `apps/api/src/db/schema-checks.expected.ts#expectedSchema` (built) lists the new tables and grants; `apps/api/test-support/factories.ts` (built) gains exercise factories. Existing tests that read the migration journal by position — `apps/api/src/db/migrations.test.ts#pairAt` (built) — and the check that `drizzle-kit generate` produces nothing new must keep passing.
- **Shared contracts.** A new schema file in `packages/shared/src/` re-exported from `packages/shared/src/index.ts` (built); `packages/shared/src/translations/nl.json` and `en.json` (built), checked by `translations.test.ts`.
- **Web app.** `apps/web/src/router.tsx#routes` (built) gains the library screens under the signed-in practitioner layout (planned, `foundation` `phase-sign-in` Task 19); the practitioner navigation `apps/web/src/ui/navigation-rail.tsx` (planned, `phase-people-and-teams` Task 11) gains a "Library" entry.
- **Page protection.** The content security policy `default-src 'self'; frame-ancestors 'none'` is set in `apps/web/vite.config.ts#webConfig` (built) and checked by `apps/web/vite-config.test.ts`, test "serves the preview, and only the preview, under the content security policy" (built); `e2e/fixtures.ts` (built) fails any browser test on a policy violation; the host's proxy configuration in `deploy/` (planned, `phase-hosting` design "Components and interfaces", Proxy, and Task 6) sets the same value. Each changes to add the two frame sources.
- **Description.** `.ndf/project/architecture.md` — Parts (the server's modules), Where state lives, Deliberately absent ("no third-party host contacted by the web app").
- **Records.** `Names searched:` `appRouteSets`, `defineRoutes`, `directions`, `source-rules.ts`, `schema.ts`, `isolationPolicy`, `schema-checks.expected.ts`, `expectedSchema`, `factories.ts`, `migrations.test.ts`, `pairAt`, `index.ts`, `nl.json`, `en.json`, `translations.test.ts`, `router.tsx`, `navigation-rail.tsx`, `vite.config.ts`, `webConfig`, `vite-config.test.ts`, `fixtures.ts`, `Actor`, `actor.ts`, `app.ts`, `server.ts`. Entries in this feature's `decisions.md` and `open-questions.md` that name them: None.
- **Coverage gaps.** None found: each touched file has its own tests in `foundation`.
