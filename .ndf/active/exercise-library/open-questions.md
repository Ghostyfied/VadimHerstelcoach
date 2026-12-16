<!-- Append new entries at top. Newest first. -->

## [DEFERRED] May a client play an exercise's video?

**Author:** /planning (ghosty session)
[affects: feature-schema-and-training]
Decision [2026-12-16][a] (2) let the video play inside the app after a tap, decided with practitioners as the viewers. The player panel is a shared component and the page protection allows the two providers' frames for the whole app, so `schema-and-training` could show it to clients too; a client's tap would then have their browser contact YouTube or Vimeo, which can see the client's address and, for YouTube, set its own data in the frame. Showing the player to clients is an owner decision for `schema-and-training`, together with whether the privacy notice names YouTube and Vimeo; this feature shows it to practitioners only.

## [DEFERRED] What does a logged training show when the exercise behind it is changed later?

**Author:** /planning (ghosty session)
[affects: feature-schema-and-training]
The creator or the owner can change an exercise's name, instructions, how it is recorded and its video at any time (spec, requirement 6). Key rule 3 says a logged training keeps what was prescribed when it was done. Whether a schema line and a logged training copy the exercise's name and how it is recorded, or point at the exercise as it is now, is decided by `schema-and-training`, which builds the first thing that refers to an exercise. Nothing in this feature refers to an exercise from client data. Because this feature changes an exercise in place and keeps no history of earlier versions, Key rule 3 ("a logged training keeps what was prescribed when it was done") cannot be met by reading the exercise as it is now: whatever `schema-and-training` decides, a training already logged must not show a later name or way of recording.

## Parked findings (planning-quality)

- [2026-12-16] LOW — The roadmap's exercise-library entry still says "video link or upload" though decision [a] locked links only (.ndf/project/roadmap.md, Upcoming)
- [2026-12-16] LOW — decisions.md [2026-12-16][a] names execution-videos and schema-and-training in its body but carries no `[affects:]` line (decisions.md, [2026-12-16][a])
- [2026-12-16] LOW — The owner's right to change any exercise is a plain owner-mark check on a practitioner route (no fresh second step, not `authorise.ownerChange`), which the spec does not say; feature.md's entry criteria name "the owner check" where only the owner mark on `Actor` is needed (spec.md, Requirements 3 and 6, Impact analysis "Server"; feature.md, Entry criteria)
- [2026-12-16] LOW — "How the client records it" (repetitions, weight or seconds) could be misread against the schema line's "sets, repetitions or seconds, and weight"; one sentence in requirement 1 would head it off (spec.md, Requirement 1; decisions.md [a] (3))
- [2026-12-16] LOW — Requirement 16 says the screens "work on a phone and lay out wider on a PC", while conventions.md (Interface) says practitioner screens are designed for a PC and remain usable on a phone (spec.md, Requirement 16)
- [2026-12-16] MEDIUM — The frame's `allow` list differs: spec Requirement 14 and its component-test criterion name autoplay, fullscreen and picture-in-picture, the design's `VideoPanel` adds `encrypted-media`, and the probe tested only the three (spec.md, Requirement 14, Success criteria, Research findings; design.md, Components and interfaces, `VideoPanel`)
- [2026-12-16] LOW — The exercise screen does not say that edit, copy and favourite are hidden on an archived exercise, where `mayChange` stays true for restore (design.md, Components and interfaces, Screens)
- [2026-12-16] LOW — Proportionality's counts are stale: "4 screens" against 3 screen files and 5 routes, "3 configuration and test files" against 4 listed (design.md, Proportionality)
- [2026-12-16] LOW — The Data model cites testing.md "Test types"; the honest-record scan is under "Test taxonomy" (design.md, Data model, Grants)
- [2026-12-16] LOW — `LockedExercise` does not record its lock strength, so `changeGrant` accepts a row locked `for share`; race safety rests on the service passing `'update'` (design.md, Approach, Module contracts, #fm-race)
- [2026-12-16] LOW — The Lists success criterion says "Mine" holds the caller's own exercises and favourites without "unarchived", though Requirement 10 leaves archived ones out of both lists (spec.md, Success criteria)
