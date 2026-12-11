<!-- Append new entries at top. Newest first. -->

## [2026-12-11][e] — Research and Design: the planner's choices [affects: feature-foundation]

**Author:** /planning (ghosty session)
**Decision.** Choices made in Research and in `design.md`, for the owner's review of the plan.
(1) The owner changing a colleague's exercise is asked for a fresh authenticator code, through a new check in the `access` module, `authorise.exerciseChange`; a practitioner changing their own exercise is not.
(2) An upload is at most 500 megabytes.
(3) Every upload is converted to MP4 with H.264 video and AAC sound, the picture's shorter side at most 720 pixels, at most 30 frames a second and about 3 megabits a second.
(4) The conversion runs after the upload is answered, one at a time, inside the server; a video still being prepared 15 minutes after its upload is shown as one that could not be used.
(5) The file travels as the request's whole body, not as a form.
(6) Video files are kept in a directory on the host. The tests of the store use a temporary directory, not an in-memory stand-in; the converter has a stand-in.
(7) A copy points at the same uploaded video as its original; the file is deleted when no exercise points at it.
(8) Three error codes are added: `video_too_long`, `video_too_large`, `not_a_video`.
(9) ffmpeg comes from Debian's package in the server's image.
(10) An exercise is "archived" and "unarchived"; "restore" stays the backup's word. `.ndf/project/conventions.md` (Naming) gains: exercise library, measure, favourite, instruction video, video link, unarchive.
**Rationale.** (1) Foundation's design has a stolen owner session change nothing without a fresh code (`.ndf/active/foundation/phase-people-and-teams/design.md`, Failure modes, "A stolen owner session"), and its source rules keep the owner check inside `access`; an edit has no history to undo it from. (2) to (5) rest on measurements: `spec.md`, Research findings, "What phones record", "The format", "How long a conversion takes, and what it produces", "Receiving a large file". (6) `.ndf/project/testing.md` (Mocking conventions) asks an in-memory stand-in for file storage; ffprobe and ffmpeg read a file by its path, so the store's files must be real ones. (8) Requirement 14 has a refusal say which limit was passed; `.ndf/project/conventions.md` (Error handling) adds a code only for a case the user must be told apart. (9) The distribution's package gets its security fixes with the image's other packages; it adds 467 MB to the image, measured.
**Alternatives considered.** For (1): a rule beside the library's service that reads the owner mark and asks no code. For (2): 200 megabytes, which refuses 60 seconds of 4K in several of the forms phones record. For (4): converting inside the upload request; a second container taking conversions from a table. For (5): a multipart form; a resumable upload protocol. For (6): files inside PostgreSQL; an object-storage service. For (7): one file per exercise, duplicated by a copy. For (9): a single prebuilt ffmpeg program copied into the image, which is far smaller and comes from a third party.
**Impact.** `spec.md`, requirements 3, 14, 15, 16 and 20; `design.md`, throughout. (1) adds a function to foundation's `access` module and uses its `useOwnerChange`. (6) departs from the Mocking conventions for this one adapter.
**Open questions created.** none

## [2026-12-11][d] — Clarify: the planner's choices for what the library does

**Author:** /planning (ghosty session)
**Decision.** Choices the owner left to the planner in Clarify. The owner saw (1), (2) and (5) in the planner's reading of the feature and raised no objection; the others are the planner's own and are in `spec.md` for the owner's review of the plan.
(1) An exercise is archived, never deleted, and an archived exercise can be restored. The planner told the owner so on 2026-12-11 in place of asking whether an unused exercise may be deleted.
(2) "Mine" is the exercises the practitioner created. Favourites are a separate personal mark and a separate filter.
(3) Any exercise that is not archived can be marked as favourite, the practitioner's own included.
(4) "Copy and adapt" opens the new-exercise form filled with the original's content. Nothing is stored until the practitioner saves, and the saved exercise is theirs and independent of the original.
(5) An exercise holds a name, a measure (repetitions, repetitions with weight, or time in seconds), instructions and an optional video. Instructions may be left empty, and the app writes no text in their place.
(6) Changes to the library are not written to the audit log.
**Rationale.** (1) Whether an exercise is in use can only be told once schemas exist, which is the next feature's work; Key rule 3 in `CLAUDE.project.md` and "Archive, do not delete" in `.ndf/project/conventions.md` already name library exercises among what is archived. (2) `docs/01-product-definition.md`, decision 22: "personal 'mine' view is a filter"; section 4 lists favourites beside it. (4) A copy the app named itself would put a text into content that the translation files do not hold (Key rule 6). (5) Key rule 4: a value nobody entered stays empty. (6) Principle 2 and Key rule 2 name what the audit log records: owner exports, deletions on request and the owner's team changes.
**Alternatives considered.** For (1): deleting an exercise nothing uses, which `docs/01-product-definition.md` answer S12 leaves room for ("an exercise used in a schema or a log cannot be deleted, only archived"). For (2): the concept file's "Mijn oefeningen" tab, which holds what the practitioner made together with their favourites. For (3): no favourite mark on one's own exercises, as in the concept file. For (4): storing the copy at once under the original's name with "(eigen versie)" added, as the concept file does.
**Impact.** `spec.md`, requirements 2 to 9.
**Open questions created.** "May the measure of an exercise change once a schema uses it?" in `open-questions.md`.

## [2026-12-11][c] — The owner confirms the four assumptions the plan leans on

**Author:** ghosty
**Decision.** Asked in Clarify which of four assumptions would be wrong for the team, the owner answered: "All assumptions are correct."
(1) The `foundation` feature ships as planned, and this plan is checked against what was built before its task list is final.
(2) A change to an exercise shows for every practitioner who marked it as favourite or uses it in a schema from then on; trainings already logged keep what was prescribed at the time; whoever wants their own version uses "copy and adapt".
(3) The library holds a few hundred exercises at most during the pilot, of which perhaps half have an uploaded video.
(4) Practitioners film with their own phones, both iPhone and Android, and a video must then play on any phone or PC, so the app converts every upload to one common format.
**Rationale.** These are the premises that, if wrong, change the approach: (3) decides whether storing videos on the app's own host fits the pilot's cost ceiling in `.ndf/project/project.md` (Definition of done, point 5); (4) is the reason for the conversion, the largest piece of work in the feature.
**Alternatives considered.** none
**Impact.** `spec.md`, Assumptions, and requirements 3, 14 and 15.
**Open questions created.** none

## [2026-12-11][b] — The owner: an uploaded instruction video is at most 60 seconds

**Author:** ghosty
**Decision.** Asked for the longest instruction video a practitioner should be able to upload, with 2 minutes suggested, the owner answered: "60 seconds for now is fine".
**Rationale.** The owner's choice. It is the same length `docs/01-product-definition.md` (section 4, Client side) gives a client's execution video. A longer explanation can be a YouTube or Vimeo link.
**Alternatives considered.** 2 minutes, the planner's suggestion.
**Impact.** `spec.md`, requirement 14.
**Open questions created.** "Is 60 seconds still the right length for an uploaded instruction video after the pilot's first round?" in `open-questions.md`.

## [2026-12-11][a] — The owner: a linked video plays inside the app [affects: feature-foundation]

**Author:** ghosty
**Decision.** A YouTube or Vimeo video linked to an exercise plays on the exercise's own screen, in that site's player placed in the page. It does not open on the other site in a new tab. The owner, asked as a decision with the new tab recommended: "It should be playable in the app. User functionality and quality of life is high prio for the whole app."
**Rationale.** The owner's choice: staying in the app while watching ranks above the web app contacting no other website.
**Alternatives considered.** Opening the video on YouTube or Vimeo in a new tab, which would have kept the web app's content security policy as it is.
**Impact.** The web app's content security policy gains one exception, for the two sites' players and nothing else. It is stated today in `apps/web/vite.config.ts#webConfig`, pinned by `apps/web/vite-config.test.ts`, and planned for the proxy in foundation's `cross-phase.md` (Design, Deployment files). The browser tests' rule against a request to another host (`e2e/fixtures.ts`) and the map's line "no third-party host contacted by the web app" (`.ndf/project/architecture.md`, Deliberately absent) change with it. When the player is placed in a page a client sees, the client's browser contacts the video's site too; that page is the `schema-and-training` feature's.
**Open questions created.** none

## [2026-12-11] — This feature is planned from the `foundation` feature's integration branch

**Author:** /planning (ghosty session)
**Decision.** `feature/exercise-library` was cut from `origin/feature/foundation/integration`, not from `main`. The feature is planned now, in parallel with the building of `foundation`, and built after the phases it depends on have shipped.
**Rationale.** Read on 2026-12-11: `origin/main` holds none of `.ndf/project/project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md` or `.ndf/project/architecture.md`, and no code; they were written on the `foundation` feature's branches, which reach `main` when that feature closes. Writing them a second time on a branch from `main` would make two versions that collide at the merge. The integration branch holds them, the shipped `skeleton` phase and the plans of the three phases still to build.
**Alternatives considered.** Waiting until `foundation` has merged into `main` and planning then, which the planner named to the owner as the alternative.
**Impact.** This branch merges `feature/foundation/integration` again each time a phase ships there, and reaches `main` only after `foundation` has. `feature.md`, Entry criteria.
**Open questions created.** "The plan is written against three phases of `foundation` that are not built yet" in `open-questions.md`.
