<!-- Append new entries at top. Newest first. -->

## [OPEN] Three behaviours tested only in their parts, not through the started server's route [affects: feature-exercise-library]

**Author:** /implement (ghosty session), the owner's choice at the feature's close
The whole-feature acceptance check (2026-12-17, `decisions.md`, entry [2026-12-17][ap]) found three behaviours of `spec.md`'s success criteria with no test through the route on the started server; the owner chose to record them rather than add a task. (1) Archive (requirement 5): no test archives and then unarchives an exercise that has a video; the unarchive tests use exercises without one (`exercises.change.int.test.ts`), and an archived exercise's video playing is shown separately (`video-file.int.test.ts`). (2) Upload limits (14): a file cut off halfway, a video or sound codec off the allowlist, and a frame rate over the limit are refused by real ffprobe and `checkProbe` (`video-converter.int.test.ts`) and by the rules' unit tests (`videos.rules.test.ts`), but `upload.int.test.ts` sends only a generic refused file and an over-wide picture through the upload request. (3) Upload limits (14): the refusal of an upload not from the app's own address is tested on a stream route built in the test (`http/cross-site-check.test.ts`), not on `PUT /api/exercises/:id/video-upload` of the started server. For a later change to this module: add those three integration cases.

## [OPEN] Signing in can fail with a server error when the clock steps back [affects: feature-foundation]

**Author:** /implement (ghosty session)
Found on 2026-12-17 in this feature's full runs, not in its code. Twice (Tasks 15 and 22) one browser test failed at the second step of signing in: the server answered 500 and the page stayed on `/sign-in/code`; both passed alone and in a full rerun. A read of foundation's code (no change made) found the likeliest cause: completing the second step reads the wall clock (`clock.ts`, `new Date()`) once at its start (`apps/api/src/accounts/sign-in.service.ts`, `completeSecondStep`) and again in `createSession` (`accounts/sessions.service.ts`), which throws a plain `Error` when the first reading is later than the second — so a step of the clock backwards between them, which this machine's WSL2 clock makes now and then, answers 500. `confirmSetup` (`second-step.service.ts`) has the same pattern. A second, less likely path: `recordFirst` in `completeSecondStep` is not guarded as `db/attempts.ts` says a caller should, so a pool timeout under load is also a 500. The browser tests drop the server's log (`e2e/playwright.config.ts` keeps stderr only), so the run left no record of either. A clock stepping back is rare on a server with a steady clock, but a user hitting it is refused sign-in for no reason of theirs. For the owner to have fixed in foundation (a hotfix, or the next foundation change): read the clock once per operation, guard `recordFirst`, and keep the server's log in the browser tests.

## [OPEN] Should the converter move into a sealed container of its own?

**Author:** /planning (ghosty session)
The owner chose on 2026-12-11 to run the converter inside the server "for now" (`decisions.md`, entry [2026-12-11][f]). The security review of the design named the alternative: a container with no secrets and no network that only sees one shared folder. For the owner to look at again before the app is used beyond the pilot's own team, or sooner if practitioners start uploading videos they did not film themselves.

## [OPEN] Does a client have to agree before a YouTube or Vimeo player loads? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
From Research on 2026-12-11 (`spec.md`, Research findings, "What a player needs from the page"; `docs/references/video-embeds.md`, Privacy). Dutch law asks consent before a tracking cookie is placed. The players' least-tracking modes, which this feature uses, do not promise that no cookie is set, and the viewer's address reaches the site when the player loads. In this feature only practitioners open an exercise, and their screens load the player when the exercise is opened, by the owner's ruling (`decisions.md`, entry [2026-12-11][a]); the security review notes that the same question holds for practitioners. The `schema-and-training` feature shows the same player to clients: before it does, the owner decides whether a client's page loads the player at once or shows "play video" first and loads it on the tap. The player is built to do either (`design.md`, Components and interfaces, Web app).

## [OPEN] May a client's browser fetch an instruction video? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
This feature serves an uploaded video to signed-in practitioners of the organisation only, because no client screen shows an exercise yet. The `schema-and-training` feature shows instructions and video in the client's training flow and must decide which clients may fetch which video: every client of the organisation, or only a client whose schema holds the exercise.

## [OPEN] May the measure of an exercise change once a schema uses it? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
An exercise's measure — repetitions, repetitions with weight, or time in seconds — can be edited freely in this feature, because nothing uses an exercise yet. Once a schema prescribes sets against it, changing the measure would change what those sets mean. For the `schema-and-training` feature to decide.

## [OPEN] Is 60 seconds still the right length for an uploaded instruction video after the pilot's first round?

**Author:** /planning (ghosty session)
The owner set 60 seconds "for now" (`decisions.md`, entry [2026-12-11][b]). For the owner to look at again after the first feedback round.
