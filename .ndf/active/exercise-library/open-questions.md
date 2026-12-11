<!-- Append new entries at top. Newest first. -->

## [OPEN] Should the converter move into a sealed container of its own?

**Author:** /planning (ghosty session)
The owner chose on 2026-12-11 to run the converter inside the server "for now" (`decisions.md`, entry [2026-12-11][f]). The security review of the design named the alternative: a container with no secrets and no network that only sees one shared folder. For the owner to look at again before the app is used beyond the pilot's own team, or sooner if practitioners start uploading videos they did not film themselves.

## [OPEN] Does a client have to agree before a YouTube or Vimeo player loads? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
From Research on 2026-12-11 (`spec.md`, Research findings, "What a player needs from the page"; `docs/references/video-embeds.md`, Privacy). Dutch law asks consent before a tracking cookie is placed. The players' least-tracking modes, which this feature uses, do not promise that no cookie is set, and the viewer's address reaches the site when the player loads. In this feature only practitioners open an exercise, and their screens load the player when the exercise is opened, by the owner's ruling (`decisions.md`, entry [2026-12-11][a]); the security review notes that the same question holds for practitioners. The `schema-and-training` feature shows the same player to clients: before it does, the owner decides whether a client's page loads the player at once or shows "play video" first and loads it on the tap. The player is built to do either (`design.md`, Components and interfaces, Web app).

## [OPEN] Three settings of the planned hosting that an upload or a player cannot live with [affects: feature-foundation]

**Author:** /planning (ghosty session)
From Research on 2026-12-11 (`spec.md`, Research findings). For the `hosting` phase of `foundation` to take into its plan before it is built, or for this feature to change once it is:
- the proxy's `read_body 30s` is a limit on a whole upload, for the whole server, and cuts off a phone's upload;
- the proxy's `Referrer-Policy: no-referrer` holds for every page; this feature sets the referrer on the player's frame itself, which was measured in Chromium only;
- the backup holds the database and no video file.
The server's own limit of 300 seconds on a whole request is this feature's to change (`apps/api/src/server.ts`).

## [OPEN] The plan is written against three phases of `foundation` that are not built yet [affects: feature-foundation]

**Author:** /planning (ghosty session)
On 2026-12-11 the `sign-in` phase had 7 of its 22 tasks done and the `people-and-teams` and `hosting` phases had none. This plan uses what their plans name and no code holds yet: the route kind for a signed-in user and the `Actor` it hands a handler, `authorise.practitioner`, the signed-in layout, the navigation rail, the factories for accounts and sessions, and the deployment files. To do before the task list is final, and again before the first task is built: merge `feature/foundation/integration`, read what was built, and correct this plan where the two differ.

## [OPEN] May a client's browser fetch an instruction video? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
This feature serves an uploaded video to signed-in practitioners of the organisation only, because no client screen shows an exercise yet. The `schema-and-training` feature shows instructions and video in the client's training flow and must decide which clients may fetch which video: every client of the organisation, or only a client whose schema holds the exercise.

## [OPEN] May the measure of an exercise change once a schema uses it? [affects: feature-schema-and-training]

**Author:** /planning (ghosty session)
An exercise's measure — repetitions, repetitions with weight, or time in seconds — can be edited freely in this feature, because nothing uses an exercise yet. Once a schema prescribes sets against it, changing the measure would change what those sets mean. For the `schema-and-training` feature to decide.

## [OPEN] Is 60 seconds still the right length for an uploaded instruction video after the pilot's first round?

**Author:** /planning (ghosty session)
The owner set 60 seconds "for now" (`decisions.md`, entry [2026-12-11][b]). For the owner to look at again after the first feedback round.

## Parked findings (planning-quality)

- [2026-12-11] LOW — "In the order of the names" fixes no tie-break for equal names and does not say whether capitals and accents count (spec.md, Requirements (P1), requirements 2 and 6; Success criteria, "Library (1, 6, 7, 9)")
- [2026-12-11] LOW — A favourite mark made before an exercise was archived cannot be removed while it is archived; the spec does not say whether that is meant (spec.md, Requirements (P1), requirements 5, 6 and 8)
- [2026-12-11] LOW — "Restore" names both un-archiving an exercise and the backup's restore (spec.md, Requirements (P1), requirements 3, 5 and 19; Success criteria, "Archive (5)" and "Storage (18, 19)")
- [2026-12-11] LOW — "7 of its 22 tasks done" for the `sign-in` phase names no source; on this branch all 22 read NOT STARTED (the count was read from the local branch `feature/foundation/phase-sign-in`) (open-questions.md, "The plan is written against three phases of `foundation` that are not built yet"; feature.md, Depends on)
- [2026-12-11] LOW — `[affects:]` tags missing on the entry "[2026-12-11] — This feature is planned from the `foundation` feature's integration branch" and on [2026-12-11][c]; entry [2026-12-11][a] names `schema-and-training` in its Impact without the tag (decisions.md)
- [2026-12-11] MEDIUM — Requirement 11 says "both sites refuse to play without" the referrer; the finding supports it for YouTube from documentation only (error 153, not measured on a player) and for Vimeo only for a video limited to certain websites (spec.md, Requirements (P1), requirement 11; Research findings, "What a player needs from the page"; docs/references/video-embeds.md; open-questions.md, "Three settings of the planned hosting that an upload or a player cannot live with", second bullet)
- [2026-12-11] MEDIUM — Two findings name no checkable source: "Caddy's documentation" without its pages (the per-path `request_body`, the unbuffered pass-through), and "WebKit's source and a bug report" without naming them (spec.md, Research findings, "The planned proxy and backup" and "What phones record"; docs/references/ffmpeg.md, "What phones record")
- [2026-12-11] LOW — The Caddy finding offers `read_body_idle` without the reason foundation chose the total limit — "an idle-time limit, which a client sending one byte at a time defeats" (spec.md, Research findings, "The planned proxy and backup"; open-questions.md, "Three settings of the planned hosting that an upload or a player cannot live with")
- [2026-12-11] LOW — Requirement 10's "any of the forms those sites hand out" is wider than the forms the finding lists; a pasted embed address was not probed (spec.md, Requirements (P1), requirement 10; Research findings, "Addresses of one video")
- [2026-12-11] LOW — Requirement 15 says the format plays in a PC's current browsers while the Assumptions except Firefox without the operating system's H.264 decoder (spec.md, Requirements (P1), requirement 15; Assumptions)
- [2026-12-11] LOW — "200 MB would refuse 4K recordings in H.264 and at 60 frames" leaves out Samsung's 4K HEVC at about 263 MB a minute (spec.md, Research findings, "What phones record")
- [2026-12-11] LOW — The boundary of "at most 60 seconds" for a recording that reads 60.0x seconds, and whether 500 megabytes is MB or MiB, are not stated (spec.md, Requirements (P1), requirement 14; Success criteria, "Upload limits (13, 14, 20)")
- [2026-12-11] LOW — The notes on running ffmpeg on files from users are in the reference note and not in the spec's findings; the design must read the note (docs/references/ffmpeg.md, "Running it on files from users"; spec.md, Research findings, "Telling a video from something else")
- [2026-12-11] LOW — What a list row, a copy and the "has a video" mark do with a video that is being prepared or could not be used is not stated (spec.md, Requirements (P1), requirements 4, 9 and 16)
- [2026-12-11] LOW — The heading "Three settings … that an upload or a player cannot live with" overstates its referrer bullet (open-questions.md)
- [2026-12-11] MEDIUM — The finding behind requirement 13's two controls — that one control cannot offer both filming and choosing on current Android — is written down nowhere: Research read it in a vendor's blog post of July 2025 (blog.addpipe.com/html-file-input-accept-video-camera-option-is-missing-android-14-15/) and did not measure it on a device (spec.md, Requirements (P1), requirement 13; Research findings, "What phones record"; docs/references/ffmpeg.md)
- [2026-12-11] MEDIUM — Requirement 16's "saved, read and changed in the meantime", and the exercise being kept when a conversion fails, have no test (spec.md, Requirements (P1), requirement 16; Success criteria, "Conversion (15, 16)" and "Creating and changing (2, 3)")
- [2026-12-11] LOW — No test shows a list row without a player, which requirement 11 asks (spec.md, Requirements (P1), requirement 11; Success criteria, "Library (1, 6, 7, 9)")
- [2026-12-11] LOW — The proxy's policy text has no automated pin; it rests on the owner repeating check (b) behind the host's proxy (spec.md, Requirements (P1), requirement 12; Success criteria, "Policy (12)")
- [2026-12-11] LOW — `library`'s row in the table of import directions omits `http` (the route helper) and the clock (design.md, Components and interfaces, Source rules)
- [2026-12-11] LOW — Entry [h] says it amends items (4) and (6) of [e] and changes neither text; item (7) of [e] is amended only through [g]'s Impact line (decisions.md, entries [2026-12-11][e], [g], [h])
- [2026-12-11] LOW — The spec's Impact analysis does not list the 30-second limit on a small body or `apps/api/src/errors.ts` among the existing files it changes; the open question "Three settings of the planned hosting…" is answered by the design and still reads as open (spec.md, Impact analysis; open-questions.md)
- [2026-12-11] LOW — Requirement 4 and "Copy (4, 18)" name only "not ready yet" as a reason a video is not copied; the design adds a failed copy, a source file gone meanwhile and the 5-gigabyte floor (spec.md, Requirements (P1), requirement 4; Success criteria, "Copy (4, 18)"; design.md, Routes, the `videoOf` bullet; Failure modes, #fm-copy)
- [2026-12-11] LOW — The error class that ends a slow small body is "of the server's own" while Module decomposition says `errors.ts` gains three classes; whether it is a fourth class there is not said (design.md, Module decomposition, Modules; Components and interfaces, Route helper)
- [2026-12-11] LOW — Who reads the session again before an upload is stored is said three ways: "the storing step", "the stream route", and `acceptUpload` listing only the archived check (design.md, Components and interfaces, Access and Library; Failure modes, #fm-session)
