<!-- Append new entries at top. Newest first. -->

## [OPEN] Description statements corrected on the last check, not re-checked [affects: feature-schema-and-training]

**Author:** main agent (feature close)
**Question.** The close's third and last check of the system description found one statement wrong; it was corrected from the code and not checked again:
- `.ndf/project/architecture/data-isolation.md`, the known-limits sentence of rules 30, 32 and 33: rule 33 also misses an insert whose statement holds a semicolon, or whose values come from a callback with a body, before its update on a conflict (`apps/api/src/source-rules.test.ts`, rule 33's known-limit cases; `apps/api/test-support/source-rules.ts#checkTrainingTableUpdates`).
**Context.** Step 12 f-ter allows three rounds; a later close whose check covers this statement moves this entry to `open-questions-resolved.md`.
**Proposed answer.** Re-checked at the next close that touches `data-isolation.md`.

## [OPEN] Should the today screen's list of what changed be bounded? [affects: feature-schema-and-training]

**Author:** main agent (feature close)
**Question.** `GET /me/today` lists every schema version saved since the client last tapped "Got it" — and every version ever saved when the client has never tapped it (`apps/api/src/training/me.service.ts#today`, `schema-versions.data.ts#versionsSavedAfter` with `null`). Nothing caps the list. Should it be capped, or folded into one item ("Your schema was changed 12 times")?
**Context.** Parked by planning-quality on 2026-12-17 and left open by `decisions.md` [2026-12-17][n] ("the fix made each row cheap, not the list short"); raised again at the close's parked-findings sweep. A practitioner who saves a schema many times before the client first opens the app gives the client a long list; each row is small (no document is read), so it is a matter of the screen, not of load.
**Proposed answer.** Show the newest few (for example five) with a count of the rest, in the web screen; the server keeps answering all of them. A follow-up task, with the owner's say on the wording.

## [OPEN] Does the owner's privacy notice name YouTube and Vimeo? [affects: project]

**Author:** main agent (feature close)
**Question.** A client's tap on an exercise's linked video now loads the YouTube or Vimeo player in the client's browser (`decisions.md` [2026-12-17][a] (8)). The spec assumes the owner's privacy notice, which lives outside the app, names both providers; nothing records the owner confirming it. Does it?
**Context.** `spec.md`, Assumptions; parked by planning-quality on 2026-12-17. The app has no privacy notice of its own, so this is the owner's to check and, if needed, to update before clients use the training flow in the pilot.
**Proposed answer.** The owner checks the notice and, if it does not name them, adds both providers before the pilot; the answer is recorded here.

## [OPEN] Should the video file routes limit how long, or how many, streams one user holds? [affects: feature-exercise-library]

**Author:** main agent (feature close)
**Question.** With this feature, every signed-in client of an organisation may open its ready uploaded videos through `GET /me/exercises/:exerciseId/video-file`, beside the practitioners' route. Neither route has a whole-response deadline or a cap on one user's concurrent streams. Should one be added, or the risk accepted?
**Context.** Parked from the security review of the plan (Task 20) on 2026-12-17. Read at the close: `apps/api/src/server.ts` sets `requestTimeout` (30 minutes), which bounds receiving a request, not sending a response; `apps/api/src/http/create-app.ts` has a body deadline only; the proxy (`deploy/proxy/Caddyfile`) has `write_idle 1m`, so a stalled reader is cut after a minute, but no whole-response limit and no per-user cap. Range requests let a player fetch a file in parts.
**Proposed answer.** Accept as a known risk for the pilot (a small practice, signed-in users only) and record it in `.ndf/project/testing.md`'s Known testing gaps; revisit with a per-account stream cap in the library's file answer (`answerVideoFile`) if a practice grows.

## [OPEN] Should archiving an exercise say that clients can still play its video? [affects: feature-exercise-library]

**Author:** main agent (feature close)
**Question.** The owner chose that archiving an exercise does not stop clients playing its uploaded video (`decisions.md` [2026-12-17][c] (1)). The library's "Archive" action does not say so, so a practitioner may believe archiving withdraws the video. Should the action, or the archived exercise's page, say it?
**Context.** Parked from the plan's security review (Task 20) on 2026-12-17; a change to the library's screens and translations, outside this feature's tasks.
**Proposed answer.** Yes: one sentence on the archived exercise's page (`exercise.archived` in the translation files), such as "Clients can still play its video." A small follow-up task in the library.

## [OPEN] May a file that is not a test import a test file? [affects: feature-foundation]

**Author:** main agent (ghosty session)
**Question.** `apps/api/test-support/source-rules.ts` exempts `*.test.ts` files from almost every source rule (rule 30, the honest-record scan, included), and rule 1's direction check does not stop a file that is not a test from importing one; such a file's code would then run in the server unchecked. Should rule 1 report it?
**Context.** Raised by the security review of this feature's Task 4 (`decided-without-owner.md`, 6); a gap that was there before this feature. A test file that uses the test runner would fail loudly if the server loaded it; one that does not would not.
**Proposed answer.** Yes: one check in `checkDirections`, with a planted test — work for `foundation`'s hardening ("Hardening and wording left from `foundation`", `.ndf/project/project.md`).
