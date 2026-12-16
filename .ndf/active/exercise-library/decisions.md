<!-- Append new entries at top. Newest first. -->

## [2026-12-16][a] — K2 correction: design.md, tasks.md — three choices the built code left to this plan [affects: feature-foundation]

**Author:** /implement (ghosty session)
**Decision.** Made with no choice put to the owner, under their standing instruction to make plan and execution decisions and write them down (`decided-without-owner.md`, entries 1 to 3).
(1) The stream route reads the session again with a new function, `sessionStillUsable(ctx, actor, now)` in `apps/api/src/accounts/sessions.service.ts`: inside the organisation context it reads, through a new function of `sessions.data.ts` that takes no lock, the actor's session's end and expiry and the account's state, and applies `isUsable` of `access/session.rules.ts`. `library` may import `accounts`, and a new source rule in the shape of rule 22 holds that `sessionStillUsable` is all it takes from it. (`design.md`, Access and Source rules; Task 28.)
(2) The video store, the converter and the queue reach the library's handlers through its route sets, made by functions of the video parts: `exercisesRoutes(videoParts)` and `videoFileRoutes(videoParts)`. `app.ts` owns `ServerDependencies = RouteDependencies & { videoParts }`; `buildApp(deps: ServerDependencies)` keeps one argument; `appRouteSets` becomes `appRouteSets(videoParts)`; `testDependencies` gives parts that fail when called. `http`'s `RouteDependencies`, `SignedInDependencies` and `gated()` stay as they are. (`design.md`, Library, "How the video parts reach the handlers"; Tasks 24 and 29.)
(3) The store's `copy` writes the copy in an upload folder of its own and renames it into place, as an upload's conversion already does. (`design.md`, Library, `video-store.ts`; Task 20.)
**Rationale.** (1) No handler could re-check a session: the `Actor` carries no expiry, end or account state, and the one read of a session by id, `lockSession`, locks the row and returns neither; the sessions service is where foundation reads sessions for other parts, and `isUsable` is the rule the gate already applies, so the check cannot drift from it. The read takes no lock, so it cannot cross the accounts module's lock order (an account's row before its sessions); the source rule keeps the bare-id writes of `sessions.data.ts` out of `library`'s reach. (2) The source rules count a type-only import as an import: giving `SignedInDependencies` the video parts' types would have `http` import `library`, which imports `http`, and would hand the store and the converter to every route. A route set made by a function keeps the parts local to the one module that uses them; the parts on `buildApp`'s one argument, with a failing default in `testDependencies`, keep every test that never touches the library unchanged. (3) Foundation's `decisions.md`, entry [2026-12-14][r] (tagged for this feature), asks that a route writing a file write under a temporary name, since the server ends every connection 20 seconds into a stop; the upload and the conversion already did, the copy did not.
**Alternatives considered.** (1) Carrying the session's expiry and the account's state on `Actor` — it would go stale during a long upload, which is what the check is for. Reading the session inside `acceptUpload`'s transaction instead of just before it (simplicity review, LOW) — it would close the moment between the two; not taken, the moment is a few milliseconds long and the design's order (session, queue place, then the stored change) stays as reviewed. (2) Declaring the parts' types in `http`; one generic "extras" slot on the dependencies; `buildApp` taking the parts as a second argument, which every caller would have had to give (the first wording of this entry, changed after the simplicity review). (3) Accepting that a copy cut off part-way leaves a partial file in the organisation's folder, never served because no row holds it, like the whole file a failed removal leaves (#fm-orphan).
**Review.** simplicity-challenger, plan-guardian and planning-quality read this correction and the K1 entry below in one round. No finding above MEDIUM. Answered in one fix pass: the second argument of `buildApp` and the fate of `appRouteSets` (simplicity MEDIUM, planning-quality MEDIUM, plan-guardian LOW) — item (2) as now written; the data function and its lock (simplicity MEDIUM, plan-guardian MEDIUM) and the overstated source rule (simplicity LOW, plan-guardian MEDIUM) — item (1); rule 19 described so it would have admitted every owner check in `library/` (plan-guardian MEDIUM) — Task 4 and `design.md`, Source rules; the library's addresses missing from `e2e/protected-addresses.json`, which `router.test.tsx` pins (planning-quality MEDIUM) — Tasks 10 to 12 and `design.md`, Web app. Also answered: the stream route's method named, `fullStream`, with its source rule (plan-guardian LOW; Task 16); the new wiring in `## Description` (plan-guardian LOW); a copy cut off in Task 20's test plan (simplicity LOW, planning-quality LOW); `feature.md` and the spec's list of open questions (planning-quality LOW); a pointer to the archived foundation plan (planning-quality LOW). The route-set name follows the existing plural names (`clientsRoutes`): `exercisesRoutes` (plan-guardian LOW). simplicity-challenger and plan-guardian re-read the fix: every finding resolved, its LOW 4 accepted as recorded under Alternatives, no finding above LOW. Their two new LOWs were also answered: `app.ts`'s type is named `ServerDependencies`, since `http/create-app.ts` already exports an `AppDependencies` of another shape; and the K1 entry below no longer says `exerciseChange` "joins rule 19's owner checks". Task 28's test plan names the planted imports the new `accounts` rule must refuse (plan-guardian's note).
**Impact.** `design.md` (Module decomposition, Description, Access, Route helper, Library, Source rules, Web app); `tasks.md` (Tasks 1, 4, 5, 10, 11, 12, 16, 20, 24, 28, 29); `feature.md`; `spec.md` (Open questions).
**Open questions created.** none

## [2026-12-16] — K1 correction: design.md, tasks.md, open-questions.md — the plan read against the `foundation` that was built [affects: feature-foundation]

**Author:** /implement (ghosty session)
**Decision.** Task 1. `main`, which holds the shipped `foundation` (its integration branch was merged into `main` and removed on 2026-12-16), was merged into this branch; each contract of `design.md` #unbuilt-contracts was read in the built code. Where the plan described the built code wrongly, it was corrected in place:
- The section #unbuilt-contracts now lists the contracts as built, with their files and symbols; `architecture/access.md` exists.
- Source rules: `organisationIdOf` is already imported by five files outside `db`, so the rule is "within `library` only `video-store.ts`" (Task 20, `design.md`); `organisationIdOf` does not lower-case, so the store does (Task 20); no rule covers a `node:` import, so the `node:child_process` rule is new, in the shape of the rule on database libraries (Task 22); rule 19 is extended so that `library/` may name `authorise.exerciseChange` and no other owner check, and `ExerciseChangeScope` joins the list of scope classes (Task 4); `app.ts` and `server.ts` gain `library` among their imports (Task 5).
- Routes: no route takes options today; the stream option is a new field on the route's definition and registry entry (`design.md`, Route helper).
- The server: Node's limit on a whole request is its default of 300 seconds, not set in `server.ts` (Task 17); the server ends every connection 20 seconds into a stop, inside Docker's 30 (Task 24, `design.md`).
- The web app: the rail's entry is `{ to: '/library', label: 'rail.library' }` in `practitionerEntries`, the library's addresses sit in the `RequireRole audience="practitioner"` group, the rail's own test and `e2e/look.spec.ts`'s count of the owner's entries change (Task 10); `apiRequest` maps an error inline and gives up after 60 seconds, so the shared function is taken out of it and an upload is not held to that limit (Task 31, `design.md`); the page watch's tests are in `e2e/fixtures.spec.ts`, not `e2e/start-page.spec.ts`, which does not exist (Task 14).
- Deployment: the files are named (`deploy/compose.test.ts` holds the Caddyfile's tests; `deploy/HOSTING.md`; `deploy/scripts/backup.sh` and `restore.sh`; `deploy/backup-restore.test.ts`); there is no backup service — `cli` runs the backup — and the restore service's `/backups` is read-only (Tasks 15, 35 to 39, `design.md`, Deployment); the server image's base is Debian 12 without naming it (Task 35).
- Tests: the started servers get their settings from `test-servers.ts` and, for the browser tests, `localServerSettings`; `pnpm dev` reads the root `.env`, which each developer edits (Task 19).
- The open questions "The plan is written against three phases of `foundation` that are not built yet" and "Three settings of the planned hosting that an upload or a player cannot live with" are moved to `open-questions-resolved.md`: the second is answered by Tasks 13, 17 and 36 to 38, and the built hosting has all three settings as it feared. Three parked notes whose subject this removed are deleted, and one loses its clause about the moved question.
- Foundation's one entry tagged for this feature, [2026-12-14][r], is answered: see [2026-12-16][a], item (3).
**Rationale.** The plan was written before three of foundation's four phases were built (Task 1; `feature.md`, Entry criteria). Nothing here changes what the library does or what was decided; the choices the built code left open are in [2026-12-16][a].
**Alternatives considered.** none — a description of the built code.
**Impact.** `design.md`, `tasks.md` (Tasks 1, 4, 5, 10, 14, 15, 17, 19, 20, 22, 24, 28, 31, 35 to 39), `open-questions.md`, `open-questions-resolved.md` (new), `feature.md`, `spec.md`. No source or test file is changed. The review of this entry is recorded in [2026-12-16][a].
**Open questions created.** none

## [2026-12-11][i] — The owner: one flat task list, and no authenticator code for the owner's changes to an exercise [affects: feature-foundation]

**Author:** ghosty
**Decision.** Two rulings at the design's review.
(1) The feature is built from one flat task list on `feature/exercise-library`, not as three phases. Asked to choose between the two answers their reply had held, the owner chose "B — one flat task list".
(2) The owner changing a colleague's exercise is asked no fresh authenticator code, for any change: text, video or archiving. The owner wrote "Dont ask for a fresh authenticator code on changing videos" and, asked how far that goes, chose "No code for any change".
**Rationale.** The owner's choices. For (2) the owner had ranked ease of use high for the whole app (entry [2026-12-11][a]).
**Alternatives considered.** For (1): three phases, each planned just before it is built, which the planner recommended; three separate features. For (2): a fresh code before the owner changes a colleague's exercise, which the planner had chosen (entry [2026-12-11][e], item (1)) and the design's reviewers had supported; no code for video changes only.
**Impact.** Amends item (1) of [2026-12-11][e] and items (1), (10) and (11) of [2026-12-11][h]: `authorise.exerciseChange` stays in the `access` module and asks no code; the three stages of `design.md` are an order of tasks in one list, not phases. With (2) a stolen owner session can change or archive every exercise in the library (`design.md`, Failure modes, #fm-owner-session); the owner accepted that. It is the one exception to what foundation's plans say of the owner — "every change needs a fresh code" (`.ndf/active/foundation/phase-people-and-teams/design.md`, Failure modes, "A stolen owner session") — and `architecture/access.md` is to say so when this feature's close writes it. `spec.md`, requirement 3 and "Creating and changing (2, 3)"; `design.md`, Approach options considered, Components and interfaces (Access, Routes, Web app), Unbuilt contracts.
**Open questions created.** none

## [2026-12-11][h] — Design review: what was added and changed [affects: feature-foundation]

**Author:** /planning (ghosty session)
**Decision.** Changes the planner made to `design.md` and `spec.md` in answer to the design's five reviews, for the owner's review of the plan.
(1) An upload is checked before it is received: the web app asks first, through a small request of its own, and the upload route makes the same checks before it reads the body. The owner's fresh code is asked then, not after the file has travelled, and is not asked a second time when the file has arrived; the session is read again instead.
(2) Room is limited: 2 uploads received at a time, 1 for each account, 5 conversions waiting, and none taken that would leave less than 5 gigabytes free on the disk.
(3) A video is refused beyond 3840 by 2160 points, 240 frames a second or 14,520 frames, and when it is not of the MP4 or MOV family. Matroska files, which Research had on its list, are not accepted.
(4) "500 megabytes" is 524,288,000 bytes. A recording that reads up to 60.5 seconds counts as 60.
(5) The library has a small queue of its own; it does not use the one foundation's `sign-in` phase builds. A conversion that ends after 15 minutes does not make its video ready.
(6) A request on any other route has 30 seconds for its whole body, held by the server itself; Node's limit on a request is 30 minutes. In the proxy the 30-second whole-body limit becomes a limit between two reads under a 30-minute one, and body sizes are limited per path there for the first time.
(7) A video's answer is never kept by a browser (`Cache-Control: no-store`), as the proxy forces for every `/api` answer.
(8) Each backup run has a folder of video files beside its dump, sharing unchanged files with the previous run's, rotated with the dump.
(9) The player's frame carries a `sandbox` value, to be dropped for both sites if a real player does not work in it. The player can be told to load on a tap; the library's screens load it when the exercise is opened.
(10) Three stages — `library` with linked videos, `uploaded-video`, `video-hosting` — and no task is built before the whole `foundation` feature is.
(11) The scope `authorise.exerciseChange` returns carries the exercise's id; the owner's side of it is decided by foundation's `authorise.ownerChange`.
**Rationale.** (1) Every reviewer found that the first design received up to 500 megabytes before it decided whether the caller might change the exercise, and that an owner with a stale code would have sent the file twice. (2) and (3) The security review: nothing bounded uploads at once, the disk the database shares, or what a file's header may ask of the converter. (3) Matroska files state no frame count the cut-file check can use (the stack review; not measured). (5) Foundation's planned queue drops work without telling its caller and waits for running work at a stop (`.ndf/active/foundation/phase-sign-in/design.md`, Components and interfaces, Clock and queue). (6) Foundation chose a whole-body limit against a client that sends one byte at a time (`.ndf/active/foundation/decisions.md`, "[2026-12-10] — Hosting design: the planner's choices", item (8)); Caddy has no whole-body limit per path (`docs/references/caddy-request-limits.md`), so the server holds it for every route but the upload. (8) One rule of the newest 14 for dumps and videos alike, in place of a mirror that kept removed files. (10) Stage 1 changes the proxy's policy, which the `hosting` phase builds.
**Alternatives considered.** For (1): asking the code again when the file has arrived, which a 30-minute upload would fail. For (2): no limits, at the pilot's three practitioners. For (6): one 30-minute limit for every route. For (7): letting a browser keep a video privately, which needs the proxy changed for that path. For (8): one mirror of all files with a folder per run for removed ones. For (10): linked videos as a stage of their own.
**Impact.** Amends items (4) and (6) of [2026-12-11][e]: the queue is the library's own, and the Mocking departure stands. `spec.md`, requirements 4, 14, 16 and 19, the success criteria for them, and the Verification line; `design.md`, throughout. For `foundation`: the route helper, `create-app.ts`, `server.ts`, the proxy configuration, the backup and restore scripts and services, and the `access` module each gain what `design.md` (Components and interfaces) states.
**Open questions created.** none

## [2026-12-11][g] — The owner: a copied exercise has its own video file

**Author:** ghosty
**Decision.** Told that the reviewers disagreed on whether a copy should share its original's uploaded video or get a file of its own, the owner answered: "let a duplicate have its own savefile". An uploaded video belongs to exactly one exercise; "copy and adapt" copies a ready video's file.
**Rationale.** The owner's choice. It is also the simpler build: no table of videos, and no rule for deleting a file when its last user lets go. A converted video is at most about 24 megabytes (`spec.md`, Research findings).
**Alternatives considered.** A video row that several exercises point at, which the design first chose.
**Impact.** Amends item (7) of [2026-12-11][e]. `spec.md`, requirement 4; `design.md`, Data model and Routes (`videoOf`).
**Open questions created.** none

## [2026-12-11][f] — The owner: the converter runs inside the server, for now

**Author:** ghosty
**Decision.** Asked whether the program that converts uploaded videos should run sealed off in a container of its own or inside the app's server, with the sealed container recommended, the owner answered: "B for now" — inside the server, with limits on its time, its memory and what it accepts.
**Rationale.** The owner's choice, made knowing what was put to them: a converter that a crafted file took over could read the database password and the key that protects practitioners' sign-in codes, and so every client's data; such a file would have to be uploaded by a signed-in practitioner; and a sealed container is more to build and one more part to keep running.
**Alternatives considered.** A separate container with no secrets, no network and a memory limit, handed files through one shared folder: the security review's recommendation and the planner's.
**Impact.** `design.md`, Approach options considered ("Where the converter runs"), Components and interfaces (`video-converter.ts`), Failure modes (#fm-takeover). The risk is accepted, not removed.
**Open questions created.** "Should the converter move into a sealed container of its own?" in `open-questions.md`.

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
