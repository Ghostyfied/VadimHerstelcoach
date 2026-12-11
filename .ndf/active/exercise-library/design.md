# Design: exercise-library

How requirements 1 to 24 of `spec.md` are built. The feature is large and has
natural stages, so this file holds what every stage shares — the parts, their
contracts, the data model and how the stages fit together — and each stage's
own detail is written when that stage is planned (#stages). It builds on
contracts of the `foundation` feature that are planned and not built yet; each
is named where it is used, with the plan section that states it, and collected
under #unbuilt-contracts.

Words: an exercise is *archived* and *unarchived* (the spec's "restore an
exercise"); "restore" stays the backup's word. An *instruction video* is a video
of this feature, never a client's execution video.

## Approach options considered (M+ only)

**Where an uploaded video's file lives.**
- *Chosen: a directory on the app's own host, behind one storage module.* The server writes and reads files under one configured directory, apart per organisation; the deployment gives that directory a volume and the backup copies it. Key rule 5 already expects file storage on the host.
- *Rejected: in PostgreSQL, as large objects.* One `pg_dump` would then be consistent by itself, but each of the 14 kept dumps would hold every video, and the planned restore writes a dump's SQL to the container's temporary folder (Research findings, "The planned proxy and backup").
- *Rejected: an object-storage service inside the EU.* Another service, another secret and a monthly cost for a few gigabytes; the storage module's contract leaves it open for later.

**When and where a video is converted.**
- *Chosen: after the upload is answered, by a queue inside the server that starts ffmpeg as a separate program, one at a time.* Measured at 12 to 35 seconds a video (Research findings); the request does not wait, and a conversion a server stop interrupts is shown as failed after 15 minutes (requirement 16).
- *Rejected: inside the upload request.* The practitioner's phone would hold a request open for the upload and the conversion together, behind a proxy and a server that both limit a request's time.
- *Rejected: a second container that takes conversions from a table.* It survives a server stop, but it is a new service that must read every organisation's waiting videos — a new entry in Key rule 1 — for a library of a few hundred videos.

**How the file travels.**
- *Chosen: the file as the request's whole body, sent with `XMLHttpRequest`.* The server writes it to disk as it arrives and counts it; the browser reports progress (Research findings, "Receiving a large file").
- *Rejected: a multipart form.* Hono reads the whole form into memory first: 1,016 MB for a 200 MB file, measured.
- *Rejected: a resumable upload protocol.* It would let a broken upload continue, at the cost of a protocol, a dependency and stored partial uploads. A broken upload is sent again; the form keeps everything else.

**Whether a copy shares the original's uploaded video.**
- *Chosen: an uploaded video is a row of its own that exercises point at; a copy points at the same row.* Copying moves no file and works whatever state the video is in; the file is deleted when the last exercise lets go of it.
- *Rejected: the file belongs to one exercise and a copy duplicates it.* Deleting becomes trivial, but copying needs a file copy inside a request and a rule for a video that is not ready yet.

**Who decides "creator or owner".**
- *Chosen: a new check in the server's `access` module, which asks the owner for a fresh authenticator code when the owner changes a colleague's exercise.* The owner mark is read in one module only (foundation's source rule on `authorise.owner`), and a stolen owner session can still change nothing a practitioner's could not (foundation's `phase-people-and-teams/design.md`, Failure modes, "A stolen owner session").
- *Rejected: a rule beside the library's service that reads the owner mark.* Less code, and no code asked of the owner; but it is a second place that grants something for being the owner, and the first owner change that needs no fresh code.

## Approach

A new server module, `library`, holds exercises, favourites and instruction
videos as routes, services and data access, all practitioner routes that are
about no client (kind C in `.ndf/project/testing.md`). The "creator or owner"
check joins the `access` module. A linked video is an address parsed by one
shared function into a site and a video, stored on the exercise, and shown in a
frame whose address a second shared function builds; the web app's policy gains
the two player hosts. An uploaded video arrives as the body of one route that
the route helper marks as taking a stream, is written to an incoming folder,
checked with ffprobe inside the request, and converted with ffmpeg by an
in-process queue into the organisation's folder; a route answers parts of the
converted file to practitioners of that organisation. The web app gains the
library screens, a video field with a link input and two upload controls, and
the two players. The deployment gains ffmpeg in the server's image, a volume for
the video directory, the proxy's limits and policy, and the video files in the
backup and the restore.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `apps/api/src/library/` (new) — exercises, favourites, instruction videos: routes, services, rules, data access; the video store; the video converter.
  - `apps/api/src/access/authorise.ts` (modified; planned by `foundation`) — `authorise.exerciseChange` and its scope.
  - `apps/api/src/http/routes.ts`, `create-app.ts`, `cross-site-check.ts` (modified) — a route registered as taking a stream body.
  - `apps/api/src/db/schema.ts`, `migrations/`, `schema-checks.expected.ts` (modified) — three tables.
  - `apps/api/src/config.ts`, `server.ts`, `app.ts`, `./.env.example` (modified) — the video directory, the conversion programs, the request time limit, the route sets.
  - `apps/api/test-support/` (modified) — factories, sample videos made by a script, `source-rules.ts`.
  - `packages/shared/src/library.ts` (new), `errors.ts`, `index.ts`, the translation files (modified).
  - `apps/web/src/screens/library/` (new); `apps/web/src/ui/` (new: the two players, the video field); `apps/web/src/api/api-client.ts`, `router.tsx`, `vite.config.ts` (modified); the navigation rail and `SignedInLayout` (modified; planned by `foundation`).
  - `e2e/fixtures.ts` (modified), `e2e/library.spec.ts` (new).
  - `deploy/` (modified; planned by `foundation`) — the server image, the Compose files, the proxy configuration, the backup and restore scripts, the hosting guide.
- **Abstraction layers:** routes → services (rules in `*.rules.ts`) → data access, as `.ndf/project/conventions.md` requires. The video store and the video converter are adapters: the only code that touches the video directory and the only code that starts ffmpeg or ffprobe.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - Reading: route → `authorise.practitioner` → `inOrganisation(actor)` → service → data access.
  - Changing an exercise: route → `inOrganisation(actor)` → the exercise's creator is read → `authorise.exerciseChange` → service → data access.
  - A link: route → `parseVideoAddress` → the site and video stored on the exercise; the web app → `playerAddress` → the frame.
  - An upload: the stream-body route → `authorise.practitioner` → the store writes the body to the incoming folder, counting → the converter's `probe` → `inOrganisation`: `authorise.exerciseChange`, a video row *being prepared*, the exercise pointed at it, the earlier video released → answer → the queue: `convert` → the store moves the result into the organisation's folder → `inOrganisation`: the row *ready* (or *failed*) → the incoming file removed.
  - Playing: route → `authorise.practitioner` → `inOrganisation`: the video row read (not found for another organisation) → the store streams the asked part of the file.

## Stages {#stages}

Four stages, each a slice that works by itself and ships value. Whether they
become phases, one flat task list or separate features is the owner's choice at
the task stage; the contracts below hold either way.

1. **`library`** — requirements 1 to 9 and 21 to 24: the three tables without the video columns in use, every exercise route but the video ones, the screens, the navigation entry. Needs foundation's `sign-in` and `people-and-teams`.
2. **`linked-video`** — requirements 10 to 12, and 18 for links: the shared address functions, the link on an exercise, the player frame, the policy in the preview, the page watch's named hosts. Needs stage 1.
3. **`uploaded-video`** — requirements 13 to 18 and 20: the stream-body route, the store, the converter, the queue, the playing route, the video field and player. Needs stage 1, and ffmpeg on the machine that runs the tests.
4. **`video-hosting`** — requirement 19 and the host's side of 12 and 14: the image, the volume, the proxy, the backup and restore, the guide. Needs stages 2 and 3 and foundation's `hosting`.

## Proportionality (every design)

- **Surface area shipped:** about 90 files over the four stages: some 35 in `apps/api` (3 tables, 13 routes, 3 services, 2 adapters) with their tests, 30 in `apps/web` (4 screens, the video field, 2 players) with their tests, 3 in `packages/shared`, 2 browser-test files, and about 10 changed files in `deploy/`.
- **Failure mode prevented:** a practitioner changing a colleague's exercise; a client or another organisation's practitioner reading an exercise or a video file; a file that is not a video, or is far larger or longer than allowed, reaching the disk or the converter and staying there; an address a user typed becoming the address of a frame; a frame from any other website being allowed by the policy; a video that plays on the phone that filmed it and nowhere else; a server stop leaving a video "being prepared" for ever; a restored backup whose exercises point at video files that are gone.
- **Cost-vs-value justification:** stages 1 and 2 are a plain build of what the product definition asks, with one access check and two pure functions beyond routes and screens. Stage 3 is where the cost is — a stream route, two adapters, a queue and a state rule — and it is the cost of the owner's two confirmed premises: practitioners film with their own phones, and a video must then play everywhere (`decisions.md`, entry [2026-12-11][c]). Each piece answers a measured fact: the stream route answers the 1,016 MB a form costs in memory, the probe answers the cut file that claims its full length, the conversion answers HEVC not playing in the browsers' common set, the queue answers 12 to 35 seconds of work. No new package is installed; ffmpeg is a program of the operating system. Stage 4 changes files the `hosting` phase builds and adds no service.

## Description (every design)

- `architecture/library.md` (new) — the library module: exercises, favourites, instruction videos and their states, the conversion and its queue, the video store's layout, the player addresses.
- `architecture/data-isolation.md` — the three tables, their policies and grants; that a video file is reached only through a row of its organisation.
- `architecture/access.md` (declared by `foundation`'s `cross-phase.md`; not written yet) — `authorise.exerciseChange` and when it asks the owner for a fresh code.
- `architecture.md` (the map) — Parts: the Web app's library screens and the policy's two player hosts; the Server's stream-body route and the `library` entry linking its page; Shared contracts; Browser tests' named hosts; Deployment's video volume, ffmpeg and file backup. Where state lives: the video directory. Deliberately absent: "no third-party host contacted by the web app" becomes the two players' exception.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Access (`apps/api/src/access/authorise.ts`).** `authorise.exerciseChange(actor, exercise: { createdBy }, clock)` → `ExerciseChangeScope { practitionerId, asOwner }`, a scope class made unforgeable as the others are. A client: `NotAllowedError`. The creator: the scope, `asOwner` false. The owner on another's exercise: `SecondStepRequiredError` unless `isFresh(actor.secondStepAt, clock.now())`, then the scope with `asOwner` true. Any other practitioner: `NotAllowedError`. Every service function that changes an exercise or its video takes this scope; none takes a bare account id. Reading and favourites take `authorise.practitioner`'s `PractitionerScope` (foundation's `phase-people-and-teams/design.md`, Components and interfaces, Access).

**Route helper (`apps/api/src/http/routes.ts`).** A route can be registered with a stream body: `{ contentTypePrefix: 'video/', maxBytes }`. For such a route, and no other, `createApp` does not apply the 100-kilobyte limit and the cross-site check accepts a content type with that prefix in place of JSON; a declared length above `maxBytes` is refused before the body is read; the origin half of the cross-site check, the session and every later step are unchanged. The registry records the option, and a test reads the registry: exactly one route has it. The handler reads `c.req.raw.body` once, through the store.

**Shared (`packages/shared/src/library.ts`).**
- `measures`: `repetitions`, `weighted_repetitions`, `seconds`.
- `parseVideoAddress(text)` → `{ site: 'youtube', ref } | { site: 'vimeo', ref, key? } | null`. Pure. It parses the text as an address and accepts only `https`, only the hosts `www.youtube.com`, `youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`, `www.youtube-nocookie.com`, `vimeo.com`, `www.vimeo.com` and `player.vimeo.com`, and only the path forms of one video (Research findings, "Addresses of one video", and the embed forms of both sites). A YouTube `ref` is exactly 11 characters of `A–Z a–z 0–9 _ -`; a Vimeo `ref` is 1 to 12 digits; a Vimeo `key` is 1 to 32 characters of `a–z 0–9`. Everything else is `null`.
- `playerAddress(link)` → `https://www.youtube-nocookie.com/embed/<ref>` or `https://player.vimeo.com/video/<ref>?dnt=1` with `&h=<key>` for a key. Pure; it takes only a parsed link, whose parts can hold nothing but the characters above.
- The request and response schemas of the routes below, each an allow-list of fields, and three error codes: `video_too_long`, `video_too_large`, `not_a_video` — the three refusals requirement 14 says a practitioner must be told apart. A link that is not recognised is `invalid_input`; the form shows the link field's own text for it.

**Routes** (under `/api`; every route needs a full session and is kind C: a client gets `not_allowed`; an id of another organisation, or one that is not an exercise, is `not_found`):

| Route | Check | Answer |
|---|---|---|
| `GET /exercises?filter=all\|mine\|favourites\|archived&search=` | practitioner | `{ exercises: [{ id, name, measure, creatorName, video: 'none' \| 'link' \| 'upload', favourite, archived }] }` |
| `POST /exercises` `{ name, measure, instructions, videoAddress?, videoOf? }` | practitioner | 201 `{ id }` |
| `GET /exercises/:exerciseId` | practitioner | `{ id, name, measure, instructions, creatorName, createdAt, archived, favourite, canChange, video }` |
| `PUT /exercises/:exerciseId` `{ name, measure, instructions }` | exercise change | 204 |
| `POST /exercises/:exerciseId/archive`, `…/unarchive` | exercise change | 204 |
| `PUT`, `DELETE /exercises/:exerciseId/favourite` | practitioner | 204 |
| `PUT /exercises/:exerciseId/video-link` `{ address }` | exercise change | 204 |
| `PUT /exercises/:exerciseId/video-upload` (stream body) | exercise change | 202 `{ videoId }` |
| `DELETE /exercises/:exerciseId/video` | exercise change | 204 |
| `GET /instruction-videos/:videoId/file` | practitioner | the file or the asked part of it |

- `video` in an opened exercise is `null`, `{ kind: 'link', site, ref, key? }` or `{ kind: 'upload', id, state: 'being_prepared' | 'ready' | 'failed' }`; `state` is what the rule below gives at the time of the answer.
- `canChange` says whether this practitioner is the creator or the owner; the web app shows the changing actions by it and decides nothing itself. An owner's change may still be answered `second_step_required`.
- `videoOf` on `POST /exercises` names an exercise whose video the new one takes over as its own start (copy and adapt): a link is copied; an uploaded video's row is pointed at. The named exercise must be readable and not archived.
- An archived exercise answers `conflict` to a change, a favourite mark and `videoOf`; removing a favourite mark made earlier stays possible.
- The list is ordered by the name without regard to capitals, then by `id`.
- The file route answers `Accept-Ranges: bytes` always, one range with 206 and `Content-Range`, a range outside the file with 416, a request for several ranges with the whole file and 200, `Content-Type: video/mp4`, and `X-Content-Type-Options: nosniff`. It answers only for a video that is *ready*.

**Library services (`apps/api/src/library`).**
- `exercises.service`: `list(ctx, scope, { filter, search })`, `open(ctx, scope, id)`, `create(ctx, scope, input, clock)`, `change(ctx, changeScope, id, input)`, `archive`, `unarchive`, `markFavourite`, `unmarkFavourite`, `setVideoLink(ctx, changeScope, id, link)`, `removeVideo(ctx, changeScope, id)`.
- `instruction-videos.service`: `accept(ctx, changeScope, exerciseId, { uploadedAt })` → the new video's id, after releasing the exercise's earlier video; `finish(ctx, videoId, outcome)` — one conditional update from *being prepared*; `forPlaying(ctx, scope, videoId)` → the ready video or `NotFoundError`; `release(ctx, videoId)` → deletes the row when no exercise points at it, by one statement that checks and deletes together, and returns whether it did, so the caller removes the file only then and only after the transaction.
- `videos.rules.ts`: `stateOf(video, now)` → `being_prepared | ready | failed`: a stored *being prepared* older than 15 minutes is `failed`. `checkProbe(probe)` → `ok | not_a_video | video_too_long`: the conditions of `docs/references/ffmpeg.md` ("Reading a file before converting"), with a length of at most 60.5 seconds counted as 60.
- `video-store.ts` — the only file that touches the video directory: `receive(stream, maxBytes, signal)` → an incoming file's handle, or `video_too_large`, removing what it wrote on any failure or abort; `place(incoming, organisation, videoId)`; `open(organisation, videoId, range?)` → size and stream; `remove(organisation, videoId)`; `clearIncoming()` at start. Every path is made from the configured directory, the organisation's id and the video's id, all UUIDs the server made; no path holds text from a request.
- `video-converter.ts` — the only file that starts a program: `probe(path)` and `convert(inputPath, outputPath, { hdr })`, running ffprobe and ffmpeg with fixed argument lists (no shell), the options of `docs/references/ffmpeg.md`, a limit of 10 minutes on a run, and nothing from a request in an argument. Tests of routes and services use a stand-in converter; the converter's own tests run the real programs on sample files made by a script.
- The queue: one conversion at a time, at most 20 waiting; a video that finds the queue full is finished as *failed* at once. A queued conversion carries the `OrganisationRef` of the request that accepted the upload and opens its own `inOrganisation` with it when it ends, as the request would. It is an instance of the queue foundation's `sign-in` phase builds (`phase-sign-in/design.md`, Components and interfaces, Clock and queue), and `server.ts` drains it at a stop as it does the other.

**Settings.** `VIDEO_DIR` (required; an absolute path the server can write), `FFMPEG_PATH` and `FFPROBE_PATH` (default: the names, found on the path). At its start the server checks that the directory is writable and that both programs answer their version, and stops with the setting's name otherwise. `server.ts` sets Node's limit on a whole request to 30 minutes.

**Web app.**
- Addresses: `/library` (list, filters, search), `/library/new` (with `?copy=<id>`), `/library/:exerciseId`, `/library/:exerciseId/edit`; practitioners only, by the guard foundation builds; the navigation rail gains the library entry for every practitioner.
- The exercise form saves the exercise first and sends a chosen file after, to the saved exercise's upload route, through `apiUpload(path, file, onProgress)` in `api-client.ts` — `XMLHttpRequest`, the file as the body, its own type as the content type, the same error handling as `apiRequest`.
- The video field: a link input, a control that films (`accept="video/*"` with `capture`) and a control that chooses a video (`accept="video/*"`), the progress of an upload, the reason of a refusal, a retry.
- `LinkedVideoPlayer`: a frame whose `src` is `playerAddress(link)`, with `referrerpolicy="strict-origin-when-cross-origin"`, `allow="fullscreen; picture-in-picture; encrypted-media"`, a `title` from the translation files, and no `sandbox`. `UploadedVideoPlayer`: a `video` element with `controls`, `playsinline`, `preload="metadata"` and the file route as its `src`; while *being prepared* it asks the exercise again every 5 seconds.
- Changing actions run through foundation's `useOwnerChange`, so an owner asked for a fresh code gets the dialog and the action runs once more.
- The policy in `apps/web/vite.config.ts` becomes `default-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'`.

**Browser tests (`e2e/fixtures.ts`).** `pageWatch.answersItself(host)`: a request to a host a test named this way is not a problem; a named host that received no request is one, as an expected console error that did not appear is.

**Deployment (stage 4; files the `hosting` phase builds).** The server image installs Debian's `ffmpeg` package. A volume holds `VIDEO_DIR`, mounted in the server and, read-only, where the backup runs. The proxy's policy gains the two `frame-src` hosts; its 30-second limit on a whole body becomes a limit on the time between two reads, with a body-size limit of 100 kilobytes kept for every path but the upload route, which gets 500 megabytes. The backup copies new video files into a mirror in the backup folder after the dump is written, and moves a file that has gone from the store into a folder named after that run, removed when the run's dump is rotated out; the restore brings back the mirror and those folders. The backup round-trip test covers a video file.

## Data model

Three tables, each with `organisation_id`, `isolationPolicy` and foreign keys that include the organisation, as the schema checks require:

- `exercises` — `id` (uuid); `name` (text, 1 to 100 characters); `measure` (text, one of the three); `instructions` (text, null when none, at most 2,000 characters); `created_by` (an account of the organisation); `created_at`; `archived_at` (null unless archived); `video_site` (null, `youtube` or `vimeo`), `video_ref`, `video_key`; `instruction_video_id` (null, or a row of `instruction_videos`). Checks: the three link columns agree with one another; a link and an uploaded video are never both set. Grants: select, insert, and update of every column but `id`, `organisation_id`, `created_by` and `created_at`; no delete.
- `exercise_favourites` — `exercise_id`, `practitioner_account_id`, `created_at`; one row per pair. Grants: select, insert, delete.
- `instruction_videos` — `id` (uuid); `state` (`being_prepared`, `ready` or `failed`); `uploaded_by`; `uploaded_at`. Grants: select, insert, update of `state`, delete.

Times are written from the injected clock. A video's file is `<VIDEO_DIR>/<organisation id>/<video id>.mp4`; an incoming upload is `<VIDEO_DIR>/incoming/<random uuid>`. No column holds a path or a file name a user sent.

## External-system contracts (only when integrating new external systems)

- **YouTube's and Vimeo's players.** The address forms, the player addresses, the id rules, the referrer requirement and the frame's attributes: `docs/references/video-embeds.md`, with each site's page or the probe named there. The server never calls either site.
- **ffmpeg and ffprobe**, as programs: the argument lists, the observed exits and outputs, and the version they were observed on (5.1.9 of Debian 12): `docs/references/ffmpeg.md`.
- **Caddy's limits on a request's body** (stage 4): `read_body`, `read_body_idle` and `request_body` as its documentation describes them (caddyserver.com/docs/caddyfile/options, …/directives/request_body); the proxy passes a body on as it arrives.

## Verification ground truth

- **The look of the library screens (requirement 23).** Reference: `Herstelcoach-concept-v0.2.html`, its library page and its new-exercise dialog, re-opened in Chromium at 1280 and 390 pixels wide when the check runs (the rendered-output check of `.ndf/project/testing.md`, proven). Binding, by presence and arrangement — their colours and sizes are the tokens and components foundation's checks already read, and no further value is pinned here: exercises shown as cards in a grid that becomes one column on a phone; on a card the name, a line saying whose it is, the measure, a mark for a video, and a star at the top right for a favourite; above the grid one row with the filters as a segmented control, the search field and the primary button for a new exercise; the form's fields in the order name, measure, instructions, video. Incidental, and not built: the concept's two tabs, its share switches and "Praktijk" source, its counts and "in n schema's", the tips on a card, and its drawn thumbnail. The check belongs to the task that builds the library page.
- **A linked video under the policy.** Real substrate: the built web app in the preview, under the policy text above, with the test answering the player host. Observable: the frame's document loads, no violation is reported, and the answered request's referrer is the app's origin.
- **An uploaded video, end to end.** Real substrate: the started server with a temporary video directory and the real ffmpeg. Observable: the upload answers 202; the exercise's video becomes *ready*; the stored file reads back with ffprobe as H.264 with AAC, upright, within the picture limit; a request for a part of the file answers 206 with exactly those bytes; the incoming folder is empty.
- **Real phones and real players** are the owner's check on the spec's Verification line; nothing here stands in for it.
- `VERIFY-AT-IMPLEMENT` — *the ffprobe and ffmpeg argument lists behave on the ffmpeg of the machine that runs the tests as they did on Debian 12's 5.1.9.* Not probed: no ffmpeg is installed on the planning machine and installing one needs the owner. Constrains `apps/api/src/library/video-converter.ts` and `videos.rules.ts` (`checkProbe`).
- `VERIFY-AT-IMPLEMENT` — *what an iPhone's and an Android phone's browser hand the two upload controls is what Research read in documentation.* Not probed: it needs the phones. Constrains the video field in `apps/web/src/screens/library/` and `checkProbe`'s list of accepted files.

## Unbuilt contracts this design uses {#unbuilt-contracts}

`VERIFY-AT-IMPLEMENT` for each, because the code does not exist to read; the entry criteria in `feature.md` keep any task from starting before it does, and the first task of each stage reads the built code against this list.

- The route kind for a full session and the `Actor` it hands a handler, with the owner mark and `secondStepAt` (`phase-sign-in/design.md`, Components and interfaces, Session resolution and the gate). Constrains every route file of `library` and `routes.ts`.
- `authorise.practitioner`, `PractitionerScope`, `isFresh`, and how a scope class is made unforgeable (`phase-people-and-teams/design.md`, Components and interfaces, Access). Constrains `access/authorise.ts` and every library service.
- The in-process queue and the clock (`phase-sign-in/design.md`, Clock and queue). Constrains the conversion queue.
- `SignedInLayout`, the navigation rail, the guards and `useOwnerChange` (`phase-people-and-teams/design.md`, Components and interfaces, Web app). Constrains `apps/web/src/screens/library/` and `router.tsx`.
- `makeAccount`, `signInAs` (`phase-sign-in/design.md`, Test support). Constrains every integration test of the feature.
- The deployment files, the backup and restore scripts and the backup round-trip test (`phase-hosting/design.md`). Constrains stage 4.

## Failure modes

- **A file that is not a video, or a cut one.** {#fm-not-a-video} The probe allows only the MP4, MOV and Matroska families, requires a real video stream and counts the packets; the upload is refused in the request and the incoming file removed.
- **A body larger than it declared, or with no declared length.** {#fm-too-large} The store counts as it writes and stops at the limit; what it wrote is removed.
- **An upload broken off.** {#fm-broken-off} The abort reaches the store, which removes the partial file; nothing was stored in the database yet.
- **The server stops during a conversion.** {#fm-stopped} The row stays *being prepared*; `stateOf` shows it as failed after 15 minutes; the incoming folder is emptied at the next start. No start-up pass reads the database across organisations.
- **A conversion fails or runs too long.** {#fm-conversion} The run is ended at 10 minutes; the row becomes *failed*; the log gets the video's id and a short reason code, never the program's output.
- **Two changes release the same video at once.** {#fm-release} The delete checks and deletes in one statement; the file is removed only by the caller whose statement deleted the row, after its transaction.
- **A file is left with no row** — the removal after the transaction failed. {#fm-orphan} It is never served, because playing starts from a row; it stays on disk and in the backup's mirror until removed by hand. Accepted at this scale and logged.
- **The disk is full.** {#fm-disk} The write fails, the incoming file is removed, the request is answered as an unexpected error.
- **A linked video cannot be shown** — removed, private, or its owner forbids other websites. {#fm-player} The site's own player says so inside the frame; the exercise and its link are kept.
- **A site changes what its player needs.** {#fm-site-change} Links stop playing until the frame or the policy is changed; uploaded videos are unaffected. The owner's check is the only test of the real players.
- **An address made to look like a video's** — another host with "youtube.com" in its path, a `javascript:` address, an id with other characters. {#fm-address} `parseVideoAddress` returns `null`; only the parsed parts are stored, and `playerAddress` can build nothing but the two hosts' addresses.
- **A stolen owner session.** {#fm-owner-session} It can read the library, change the owner's own exercises as any practitioner's session could, and change no colleague's without a fresh code.
- **A slow or stalled upload.** {#fm-slow-client} Only a request with a full session is read past its headers; Node ends a request at 30 minutes, and the proxy ends one that sends nothing between two reads.
- **A restore older than a video.** {#fm-restore} An exercise in the restored database points at a video whose file is in the mirror or in a run's folder, both of which the restore brings back; a file newer than the dump stays, unused.

## Open questions (linked from open-questions.md)

- `.ndf/active/exercise-library/open-questions.md`: "The plan is written against three phases of `foundation` that are not built yet"; "Three settings of the planned hosting that an upload or a player cannot live with"; "Does a client have to agree before a YouTube or Vimeo player loads?"; "May a client's browser fetch an instruction video?".
