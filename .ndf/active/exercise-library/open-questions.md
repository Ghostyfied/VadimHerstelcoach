<!-- Append new entries at top. Newest first. -->

## [DEFERRED] What does a logged training show when the exercise behind it is changed later?

**Author:** /planning (ghosty session)
[affects: feature-schema-and-training]
The creator or the owner can change an exercise's name, instructions, how it is recorded and its video at any time (spec, requirement 6). Key rule 3 says a logged training keeps what was prescribed when it was done. Whether a schema line and a logged training copy the exercise's name and how it is recorded, or point at the exercise as it is now, is decided by `schema-and-training`, which builds the first thing that refers to an exercise. Nothing in this feature refers to an exercise from client data.

## Parked findings (planning-quality)

- [2026-12-16] MEDIUM — Undecided state combinations: removing a favourite from an archived exercise, archiving an archived exercise, restoring one that is not archived, and copying an original archived between opening the form and saving; success criterion 1 says every refusal answers its code (spec.md, Requirements 7, 8, 9, 13, 18, Success criteria first bullet)
- [2026-12-16] LOW — The roadmap's exercise-library entry still says "video link or upload" though decision [a] locked links only (.ndf/project/roadmap.md, Upcoming)
- [2026-12-16] LOW — decisions.md [2026-12-16][a] names execution-videos and schema-and-training in its body but carries no `[affects:]` line (decisions.md, [2026-12-16][a])
- [2026-12-16] LOW — The owner's right to change any exercise is a plain owner-mark check on a practitioner route (no fresh second step, not `authorise.ownerChange`), which the spec does not say; feature.md's entry criteria name "the owner check" where only the owner mark on `Actor` is needed (spec.md, Requirements 3 and 6, Impact analysis "Server"; feature.md, Entry criteria)
- [2026-12-16] LOW — "How the client records it" (repetitions, weight or seconds) could be misread against the schema line's "sets, repetitions or seconds, and weight"; one sentence in requirement 1 would head it off (spec.md, Requirement 1; decisions.md [a] (3))
- [2026-12-16] LOW — Requirement 16 says the screens "work on a phone and lay out wider on a PC", while conventions.md (Interface) says practitioner screens are designed for a PC and remain usable on a phone (spec.md, Requirement 16)
- [2026-12-16] LOW — Removing a favourite deletes a row of a table outside Key rule 3's record list; the design should say so on purpose, and add library, favourite and copy to the domain word list in conventions.md (spec.md, Requirement 13)
- [2026-12-16] MEDIUM — No test of the host proxy's content security policy value exists in foundation's plans (only the preview server's `vite-config.test.ts`; hosting Task 10's container check only counts headers), so the criterion "the content security policy test of the preview server and the host's proxy configuration" names a test this feature must add, and "Coverage gaps: None found" is not true for the Caddyfile (spec.md, Success criteria, policy-test bullet; Impact analysis "Page protection" and "Coverage gaps"; foundation phase-hosting/tasks.md, Task 6)
- [2026-12-16] LOW — Nothing says what the panel shows when the YouTube uploader has switched embedding off; an accepted-limitation line would settle it (spec.md, Requirement 14, Research findings "Unlisted videos")
- [2026-12-16] LOW — Requirement 2 and success criterion 2 give no format rule for a Vimeo privacy hash, which ends up in an iframe address; the design should restrict its characters or refuse an odd one, with a test (spec.md, Requirement 2, Success criteria second bullet)
