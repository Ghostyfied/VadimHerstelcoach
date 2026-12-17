# Current state: exercise-library

Written at the feature's close, 2026-12-17. The feature was built from one flat task list of 39
tasks on `feature/exercise-library`, in three stages that are an order of tasks, not phases
(`decisions.md`, entry [2026-12-11][i]); it builds on the whole `foundation` feature, which Task 1
read in the built code before anything else was built (entries [2026-12-16] and [2026-12-16][a]).

## What was built

- **`library`** (Tasks 1–15): the tables `exercises` and `exercise_favourites` (migrations `0008`
  and `0009`); the server module `apps/api/src/library/` with every exercise route but the upload
  ones — list with filters and search, open, create and "copy and adapt", change, archive and
  unarchive, favourites, a video link; `authorise.exerciseChange` in `access`; the shared contracts
  in `packages/shared/src/library.ts`, with `parseVideoAddress` and `playerAddress`; the screens
  under `apps/web/src/screens/library/`, the rail's entry and the YouTube or Vimeo player in a
  frame; the policy's two player hosts with `base-uri` and `form-action`, in the preview and the
  proxy, and the proxy's `Permissions-Policy`; the page watch's named hosts in the browser tests.
- **`uploaded-video`** (Tasks 16–34): a route that takes a stream body, and a 30-second limit on
  every other body; the three error codes; the video settings and the start check; the video store,
  the probe's rules, the converter (ffprobe and ffmpeg as programs, with a codec allowlist), the
  conversion queue; the check route and the upload route with their shared admission; copying an
  uploaded video; the file route with ranges; `apiUpload`, the upload controls, the player of an
  uploaded video and its states; an end-to-end test on real ffmpeg and a browser test that uploads
  and plays.
- **`video-hosting`** (Tasks 35–39): ffmpeg in the server image, the `videos` volume, the server's
  init process and its memory and process limits, no core files from any service; the proxy's limits
  for an upload (500 MiB on the upload's path, 100 KiB elsewhere, a minimum rate on a slow body);
  the video files in each backup run, hard-linked between runs, and in the restore; the hosting
  guide's video steps, and the container check run from a fresh clone.

The feature's evidence is the whole suite, the browser tests, the container check and its
independent re-run (entry [2026-12-17][ao]) and the whole-feature acceptance check (entry
[2026-12-17][ap]); what that check found untested through the started server is the open question
"Three behaviours tested only in their parts, not through the started server's route". What only
real phones, the real players and a real host show is the owner's check (`.ndf/project/testing.md`,
Known testing gaps).

## Key decisions

Stated in the system description with their `Decided:` lines; the ones to know first:
- The owner changes a colleague's exercise with no fresh authenticator code — the one owner right
  that asks none — and each such change leaves a log line ([2026-12-11][i], [2026-12-16][g]).
- A linked video plays inside the app, in the site's own player, so the web app contacts YouTube or
  Vimeo when a linked exercise opens ([2026-12-11][a]); a client's page and its consent are open.
- Every upload is converted to one MP4 (H.264, AAC, at most 720 points on the shorter side) by
  ffmpeg running inside the server, a risk the owner accepted for now ([2026-12-11][f]); only the
  decoders of H.264, HEVC and AAC can be reached ([2026-12-17][w]).
- An upload is refused before its body is read whenever it can be; the room on the disk, the
  uploads at once and the conversions waiting are bounded ([2026-12-11][h], [2026-12-17][ac]).
- A copy of an exercise has its own video file ([2026-12-11][g], [2026-12-17][ab]).
- Video files live on the host's disk, beside the database, behind one store; each backup run holds
  them beside its dump ([2026-12-17][u], [2026-12-17][am], [2026-12-17][an]).

## Locked interfaces

Read them from the system description: `.ndf/project/architecture.md` and the pages `library.md`
(new), `access.md`, `accounts.md` and `data-isolation.md`. In short: the library's routes under
`/api/exercises` and their shared schemas; `authorise.exerciseChange` and `ExerciseChangeScope`;
`sessionStillUsable`, all the library takes of `accounts`; `fullStream` and the stream body in the
route helper; `bodyDeadline`; `VideoParts` (`library/exercises.routes.ts`) and `ServerDependencies` (`app.ts`); `VIDEO_DIR`,
`FFMPEG_PATH` and `FFPROBE_PATH`; the layout of the video directory and of a backup run's video
folder; `apiUpload` and `useLoaded`'s quiet load in the web app; the page watch's
`answerWithEmptyPage`.

## Conventions established

- In `.ndf/project/conventions.md`: the library's domain words — exercise library, measure,
  favourite, instruction video, video link, unarchive ([2026-12-11][e]).
- In `.ndf/project/testing.md`: a stand-in for one call of Node's file system, `randomUUID` or
  `spawn`, only to force a case the real one cannot be made to produce, in the store's and the
  converter's own tests and in the route, job and end-to-end tests that reach them ([2026-12-17][u],
  [2026-12-17][x], [2026-12-17][aq]); the converter's tests run the real programs and are never skipped; the library
  path and the upload are critical paths of the browser tests, with one upload per account.
- In the source rules: within `library/` only `video-store.ts` touches the file system, only
  `video-converter.ts` starts a program, and the library takes `sessionStillUsable` alone of
  `accounts` (rules 27 to 29).
- A component the library needed is built in its own files and moves to `apps/web/src/ui/` when a
  second screen needs it ([2026-12-16][j]).

## Lessons learned

- A plan written against unbuilt code must be read against the built code before the first task;
  Task 1 corrected the source rules, the routes, the server's limits, the web app's and the
  deployment's contracts in the design before anything was built.
- An ffmpeg behaviour the plan assumed did not hold (tags cannot tell a tone-mapped output); a test
  must measure what it claims, here a decoded frame's brightness ([2026-12-17][w]).
- A codec allowlist given to ffprobe refuses a whole file for one off-list stream (cover art, a later
  sound): measure the real tools on real-shaped samples before writing the rule.
- The proxy's run-time limits are only shown by a running proxy: text tests pin the configuration,
  and the container check is what measures it ([2026-12-17][al], [2026-12-17][ao]).
- Hono's matcher and Caddy's `path` matcher disagree on case; a proxy limit meant for one route must
  match exactly what the server routes ([2026-12-17][al]).
- A guide step that can destroy the only copy of something checks first and says what it printed
  when it worked ([2026-12-17][ao]).
