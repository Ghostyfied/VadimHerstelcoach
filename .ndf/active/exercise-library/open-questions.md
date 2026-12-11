<!-- Append new entries at top. Newest first. -->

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

- [2026-12-11] MEDIUM — The upload route's exemption does not say that only the 100-kilobyte limit and the JSON rule are lifted: the route declares the content type it accepts and is still refused on a wrong type or a failed origin check, and the gap-filling test should show that too (spec.md, Impact analysis — "The route helper and the app", "Gaps in existing coverage", the foundation record [2026-12-08][g]; Requirements (P1), requirement 14)
- [2026-12-11] MEDIUM — The states of an uploaded video leave four cases open: which failures are refused at the door and which are conversion failures; whether the old video stays playable while a replacement is pending or fails; what a refused or broken-off upload means for an exercise that is being created; what happens to a conversion a server stop interrupts (spec.md, Requirements (P1), requirements 14, 15, 16, 18 and 20; Success criteria, "Upload limits (13, 14, 20)" and "Conversion (15, 16)")
- [2026-12-11] MEDIUM — Four requirements have no success criterion that would catch them going wrong: the web app not offering the changing actions to a practitioner who may not take them (3), the copy form opening filled (4), what a list row and an opened exercise show (9), the upload form at a phone's width (23) (spec.md, Success criteria, "Library (1, 6, 7, 9)", "Creating and changing (2, 3)", "Copy (4, 18)", "Shell (21, 22, 23)")
- [2026-12-11] LOW — "In the order of the names" fixes no tie-break for equal names and does not say whether capitals and accents count (spec.md, Requirements (P1), requirements 2 and 6; Success criteria, "Library (1, 6, 7, 9)")
- [2026-12-11] LOW — A favourite mark made before an exercise was archived cannot be removed while it is archived; the spec does not say whether that is meant (spec.md, Requirements (P1), requirements 5, 6 and 8)
- [2026-12-11] LOW — "Restore" names both un-archiving an exercise and the backup's restore (spec.md, Requirements (P1), requirements 3, 5 and 19; Success criteria, "Archive (5)" and "Storage (18, 19)")
- [2026-12-11] LOW — "7 of its 22 tasks done" for the `sign-in` phase names no source; on this branch all 22 read NOT STARTED (the count was read from the local branch `feature/foundation/phase-sign-in`) (open-questions.md, "The plan is written against three phases of `foundation` that are not built yet"; feature.md, Depends on)
- [2026-12-11] LOW — `[affects:]` tags missing on the entry "[2026-12-11] — This feature is planned from the `foundation` feature's integration branch" and on [2026-12-11][c]; entry [2026-12-11][a] names `schema-and-training` in its Impact without the tag (decisions.md)
