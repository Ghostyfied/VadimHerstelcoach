# Design: exercise-library

How requirements 1 to 24 of `spec.md` are built. The feature is large and is
built in three stages (#stages) from one task list, `tasks.md`. This file holds
the parts, their contracts and the data model for all three. It builds on contracts of the `foundation` feature that
are planned and not built yet; each is named where it is used, with the plan
section that states it, and collected under #unbuilt-contracts.

Words: an exercise is *archived* and *unarchived* (the spec's "restore an
exercise"); "restore" stays the backup's word. An *instruction video* is a video
of this feature, never a client's execution video. A megabyte here is 1,048,576
bytes: 500 megabytes is 524,288,000 bytes and 100 kilobytes is 102,400.

## Approach options considered (M+ only)

**Where an uploaded video's file lives.**
- *Chosen: a directory on the app's own host, behind one storage module.* The server writes and reads files under one configured directory, apart per organisation; the deployment gives that directory a volume and the backup copies it. Key rule 5 already expects file storage on the host.
- *Rejected: in PostgreSQL, as large objects.* One `pg_dump` would then be consistent by itself, but each of the 14 kept dumps would hold every video, and the planned restore writes a dump's SQL to the container's temporary folder (Research findings, "The planned proxy and backup").
- *Rejected: an object-storage service inside the EU.* Another service, another secret and a monthly cost for a few gigabytes; the storage module's contract leaves it open for later.

**Where the converter runs.**
- *Chosen, by the owner's ruling for now: inside the server, started as a separate program with limits* (`decisions.md`, entry [2026-12-11][f]). ffprobe and ffmpeg run as child programs of the server with an empty environment, a folder of their own, fixed arguments, limits on time, processor threads and input, and the server's container limited in memory.
- *Not chosen now: a sealed container of its own* with no secrets and no network, handed files through one shared folder. It confines a converter that a crafted file took over; inside the server such a converter can read what the server can. The security review recommended it; the owner accepted the risk for now, and `open-questions.md` keeps it open ("Should the converter move into a sealed container of its own?").

**When a video is converted.**
- *Chosen: after the upload is answered, one at a time, by a small queue of the library's own.* Measured at 12 to 35 seconds a video (Research findings); the request does not wait, and a conversion that has not ended after 15 minutes counts as failed (requirement 16).
- *Rejected: inside the upload request.* The practitioner's phone would hold a request open for the upload and the conversion together, behind a proxy and a server that both limit a request's time.
- *Rejected: the queue foundation's `sign-in` phase builds.* Its plan drops work past its size without telling the caller and waits for running work at a stop; a conversion needs to know it was refused and must be ended at a stop.

**How the file travels.**
- *Chosen: the file as the request's whole body, sent with `XMLHttpRequest`, after a small JSON request that asks whether the upload would be accepted.* The server writes the body to disk as it arrives and counts it; the browser reports progress (Research findings, "Receiving a large file"); every refusal that can be known beforehand is answered before a byte of the file is sent.
- *Rejected: a multipart form.* Hono reads the whole form into memory first: 1,016 MB for a 200 MB file, measured.
- *Rejected: a resumable upload protocol.* It would let a broken upload continue, at the cost of a protocol, a dependency and stored partial uploads. A broken upload is sent again; the form keeps everything else.

**Whether a copy shares the original's uploaded video.**
- *Chosen, by the owner's ruling: a copy has its own file* (`decisions.md`, entry [2026-12-11][g]). An uploaded video belongs to exactly one exercise; copying an exercise copies its ready video's file, which is at most about 24 MB.
- *Rejected: a video row of its own that several exercises point at.* Copying would move no file, but it needs a third table, a delete-when-unused statement with its race, and a file that can be left behind when the last pointer goes.

**Who decides "creator or owner".**
- *Chosen: a new check in the server's `access` module, which asks the owner no authenticator code* (the owner's ruling, `decisions.md`, entry [2026-12-11][i]). The owner mark is read in one module only (foundation's source rule on `authorise.owner`), and the one place that grants something for being the owner outside the owner's own routes is beside the others.
- *Rejected: a rule beside the library's service that reads the owner mark.* Less code, but a second place that grants something for being the owner.
- *Not chosen, by the owner's ruling: asking the owner for a fresh authenticator code before changing a colleague's exercise,* as foundation asks before the owner's changes to people and teams. It keeps a stolen owner session from changing colleagues' exercises; the owner chose not to be asked.

## Approach

A new server module, `library`, holds exercises and favourites as routes,
services and data access, all practitioner routes about no client (kind C in
`.ndf/project/testing.md`). The "creator or owner" check joins the `access`
module. A linked video is an address parsed by one shared function into a site
and a video, stored on the exercise, and shown in a frame whose address a second
shared function builds; the web app's policy gains the two player hosts. An
uploaded video belongs to one exercise. The web app first asks whether the
upload would be accepted, then sends the file as the body of one route that the
route helper marks as taking a stream. The server checks again, writes the body
to a folder of its own, reads it with ffprobe inside the request, and converts
it with ffmpeg from a queue into the organisation's folder; a route answers
parts of the converted file to practitioners of that organisation. The web app
gains the library screens, a video field with a link input and two upload
controls, and the two players. The deployment gains ffmpeg in the server's
image, a volume for the video directory, the proxy's limits, and the video files
in the backup and the restore.

## Module decomposition (M+ required; S collapses to one sentence)

- **Modules:**
  - `apps/api/src/library/` (new) — exercises and favourites: routes, services, rules, data access; the video store; the video converter; the conversion queue.
  - `apps/api/src/access/authorise.ts` (modified; planned by `foundation`) — `authorise.exerciseChange` and its scope.
  - `apps/api/src/http/routes.ts`, `create-app.ts`, `cross-site-check.ts` (modified) — a route registered as taking a stream body; a limit on the time a small body may take.
  - `apps/api/src/errors.ts` (modified) — three error classes and their statuses.
  - `apps/api/src/db/schema.ts`, `migrations/`, `schema-checks.expected.ts` (modified) — two tables.
  - `apps/api/src/config.ts`, `server.ts`, `app.ts`, `./.env.example` (modified) — the video directory, the conversion programs, the request time limit, the route sets, the queue ended at a stop.
  - `apps/api/test-support/` (modified) — factories, a script that makes sample videos, `source-rules.ts`.
  - `packages/shared/src/library.ts` (new), `errors.ts`, `index.ts`, the translation files (modified).
  - `apps/web/src/screens/library/` (new); `apps/web/src/ui/` (new: the two players, the video field); `apps/web/src/api/api-client.ts`, `router.tsx`, `vite.config.ts` (modified); the navigation rail and `SignedInLayout` (modified; planned by `foundation`).
  - `e2e/fixtures.ts` (modified), `e2e/library.spec.ts` (new).
  - `deploy/` (modified; planned by `foundation`) — the proxy configuration, the server image, the Compose files, the backup and restore scripts, the hosting guide, the tests of those files.
  - Documents: `./README.md` (install ffmpeg; the video directory), `CLAUDE.project.md` (Required tooling: ffmpeg), `.ndf/project/testing.md` (the store's tests use a temporary directory; real phones and real players under Known testing gaps; the library path among the browser tests' critical paths).
- **Abstraction layers:** routes → services (rules in `*.rules.ts`) → data access, as `.ndf/project/conventions.md` requires. The video store and the video converter are adapters: the only code that touches the video directory and the only code that starts a program.
- **Module contracts:** under *Components and interfaces*.
- **Data flows:**
  - Reading: route → `authorise.practitioner` → `inOrganisation(actor)` → service → data access.
  - Changing an exercise: route → `inOrganisation(actor)` → the exercise is read → `authorise.exerciseChange` → service → data access.
  - A link: route → `parseVideoAddress` → the site and video stored on the exercise; the web app → `playerAddress` → the frame.
  - An upload: the check route (JSON) → the same checks as below, nothing stored → the web app sends the file → the stream route → `authorise.practitioner` → a short `inOrganisation`: the exercise read, not archived, `authorise.exerciseChange` → room for one more upload and enough free disk → only now the body is read: the store writes it into a folder of its own, counting → the converter's `probe` → a place in the queue is reserved; with none left the upload is discarded and answered `conflict`, and nothing has changed → `inOrganisation`: the exercise locked and checked again, its video set to a new id, *being prepared* → the earlier video's file removed → the reserved place is given its job → answer 202 → the queue: `convert` inside the upload's folder → the store moves the result into the organisation's folder → `inOrganisation`: the video marked *ready* if the exercise still has this video and 15 minutes have not passed; otherwise the moved file is removed → the upload's folder removed.
  - Playing: route → `authorise.practitioner` → `inOrganisation`: the exercise read, its video *ready* (not found for another organisation) → the store streams the asked part of the file.

## Stages {#stages}

Three stages, each a slice that can be built, tested and reviewed by itself.
By the owner's ruling they are not phases: they are the order of the tasks in
one flat task list (`decisions.md`, entry [2026-12-11][i]).

1. **`library`** — requirements 1 to 12, 18 for links, and 21 to 24 for what exists by then: the two tables, every exercise route but the upload ones, the shared address functions, the screens, the navigation entry, the player frame, the policy in the preview and in the proxy, the page watch's named hosts. A practitioner can use the whole library with linked videos after it.
2. **`uploaded-video`** — requirements 13 to 18 and 20, and the upload parts of 23 and 24: the stream-body route and its check route, the store, the converter, the queue, the playing route, the video field and the player. Needs stage 1 and ffmpeg on the machine that runs the tests. It runs on a developer's machine after it; on a host only after stage 3.
3. **`video-hosting`** — requirement 19 and the host's side of 14: ffmpeg in the image, the volume, the proxy's limits, the backup and restore of video files, the guide, the owner's check behind the proxy. Needs stage 2.

All three need the whole `foundation` feature built and merged (`feature.md`, Entry criteria): stage 1 changes the proxy's policy, which the `hosting` phase builds.

## Proportionality (every design)

- **Surface area shipped:** about 80 files over the three stages: some 30 in `apps/api` (2 tables, 13 routes, 1 service, 2 adapters, the queue) with their tests, 30 in `apps/web` (4 screens, the video field, 2 players) with their tests, 3 in `packages/shared`, 2 browser-test files, and about 10 changed files in `deploy/`.
- **Failure mode prevented:** a practitioner changing a colleague's exercise; a client or another organisation's practitioner reading an exercise or a video file; a file that is not a video, or is far larger, longer or denser than allowed, reaching the disk or the converter and staying there; uploads filling the disk the database shares; an address a user typed becoming the address of a frame; a frame from any other website being allowed by the policy; a video that plays on the phone that filmed it and nowhere else; a server stop leaving a video "being prepared" for ever; a restored backup whose exercises point at video files that are gone.
- **Cost-vs-value justification:** stage 1 is a plain build of what the product definition asks, with one access check and two pure functions beyond routes and screens. Stage 2 is where the cost is — a stream route, two adapters, a queue and a state rule — and it is the cost of the owner's two confirmed premises: practitioners film with their own phones, and a video must then play everywhere (`decisions.md`, entry [2026-12-11][c]). Each piece answers a measured fact: the stream route answers the 1,016 MB a form costs in memory, the probe answers the cut file that claims its full length, the conversion answers HEVC not playing in the browsers' common set, the queue answers 12 to 35 seconds of work. The limits on uploads at once, on waiting conversions and on free disk are each one comparison, against a full disk stopping the database. No new package is installed; ffmpeg is a program of the operating system. Stage 3 changes files the `hosting` phase builds and adds no service.

## Description (every design)

- `architecture/library.md` (new) — the library module: exercises, favourites, an exercise's video and its states, the conversion and its queue, the video store's layout, the player addresses, the limits on uploads.
- `architecture/data-isolation.md` — the two tables, their policies and grants; that a video file is reached only through an exercise of its organisation; that a conversion started by a request keeps that request's organisation.
- `architecture/access.md` (declared by `foundation`'s `cross-phase.md`; not written yet) — `authorise.exerciseChange`: who may change an exercise, and that it is the one owner right that asks no fresh code.
- `architecture.md` (the map) — Parts: the Web app's library screens and the policy's two player hosts; the Server's stream-body route, its time limit on a small body, and the `library` entry linking its page; Shared contracts; Browser tests' named hosts; Deployment's video volume, ffmpeg and file backup. Where state lives: the video directory. Deliberately absent: "no third-party host contacted by the web app" becomes the two players' exception.

## Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Access (`apps/api/src/access/authorise.ts`).** `authorise.exerciseChange(actor, exercise)` → `ExerciseChangeScope { exerciseId, practitionerId, asOwner }`, a scope class made unforgeable as the others are. `exercise` is the row the library's data access read inside the caller's transaction; the scope carries its id, and every service function that changes an exercise or its video takes the scope and no separate id. A client: `NotAllowedError`. The creator: the scope, `asOwner` false. The owner on another's exercise: the scope with `asOwner` true, with no authenticator code asked (`decisions.md`, entry [2026-12-11][i]). Any other practitioner: `NotAllowedError`. A change written under a scope with `asOwner` true leaves one log line — the exercise's id, the route's pattern and the acting account's id, no text of the exercise — so that an owner's change to a colleague's exercise can be traced. The stream route makes the scope once, before the body is read, and hands that same scope to the step that stores the upload minutes later: who created an exercise never changes (the table grants no update of it), so the scope stays true, and the storing step checks again only what can have changed — that the exercise is not archived, and the session. Reading and favourites take `authorise.practitioner`'s `PractitionerScope` (foundation's `phase-people-and-teams/design.md`, Components and interfaces, Access).

**Route helper (`apps/api/src/http/routes.ts`, `create-app.ts`).**
- A route can be registered with a stream body: `{ contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] }, maxBytes }`. For a request whose method and path pattern match such a route, and for no other, `createApp` does not apply the 100-kilobyte limit, and the cross-site check accepts those content types in place of JSON. The origin half of the cross-site check, the session and every later step are unchanged. The registry records the option; tests read it: exactly one route has it, and every other registered route that takes a body refuses one over 100 kilobytes and one that is not JSON.
- The handler of a stream route receives the body unread. It reads it once, through the store, and only after its checks; a request it refuses before reading is answered with `Connection: close`.
- A request on any route without the option whose body has not arrived completely within 30 seconds is ended by the server. The time runs from the request's start to the end of its body as Node reports it on the incoming request, not to the end of the handler: a request whose body arrived in time is never cut off while its handler works. At 30 seconds the request is answered `invalid_input` with a fixed text and `Connection: close`, through an error class of the server's own as the body limit does. The check sits before the body limit, which itself reads a body that declares no length; under a test's in-process request, which has no incoming request to time, it does nothing, and a test on the started server sends a slow body. This holds the limit the hosting design chose for the proxy (foundation's `decisions.md`, "[2026-12-10] — Hosting design: the planner's choices", item (8)) on every route but the upload, now that the proxy and Node no longer hold it for all.

**Shared (`packages/shared/src/library.ts`).**
- `measures`: `repetitions`, `weighted_repetitions`, `seconds`.
- `videoLinkSchema`: `{ site: 'youtube', ref }` with `ref` exactly 11 characters of `A–Z a–z 0–9 _ -`, or `{ site: 'vimeo', ref, key? }` with `ref` 1 to 12 digits and `key` 1 to 32 characters of `a–z 0–9`. The same patterns are check constraints on the table, and every answer that carries a link is parsed with this schema by the web app.
- `parseVideoAddress(text)` → a `videoLinkSchema` value or `null`. Pure. It parses the text as an address and accepts only `https`, only the hosts `www.youtube.com`, `youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`, `www.youtube-nocookie.com`, `vimeo.com`, `www.vimeo.com` and `player.vimeo.com`, and only the path forms of one video (Research findings, "Addresses of one video", and the players' own addresses).
- `playerAddress(link)` → `https://www.youtube-nocookie.com/embed/<ref>` or `https://player.vimeo.com/video/<ref>?dnt=1` with `&h=<key>` for a key. Pure; it parses its argument with `videoLinkSchema` first and builds the address from a fixed origin.
- The request and response schemas of the routes below, each an allow-list of fields.
- Three error codes, with a class in `apps/api/src/errors.ts` and a text in both translation files each: `video_too_long` (status 422), `video_too_large` (413), `not_a_video` (415) — the refusals requirement 14 says a practitioner must be told apart. A link that is not recognised is `invalid_input`; the form shows the link field's own text for it.

**Routes** (under `/api`; every route needs a full session and is kind C: a client gets `not_allowed`; an id of another organisation, or one that is not an exercise, is `not_found`):

| Route | Check | Answer |
|---|---|---|
| `GET /exercises?filter=all\|mine\|favourites\|archived&search=` | practitioner | `{ exercises: [{ id, name, measure, creatorName, video: 'none' \| 'link' \| 'upload', favourite, archived }] }` |
| `POST /exercises` `{ name, measure, instructions, videoAddress?, videoOf? }` | practitioner | 201 `{ id, videoCopied }` |
| `GET /exercises/:exerciseId` | practitioner | `{ id, name, measure, instructions, creatorName, createdAt, archived, favourite, canChange, video }` |
| `PUT /exercises/:exerciseId` `{ name, measure, instructions }` | exercise change | 204 |
| `POST /exercises/:exerciseId/archive`, `…/unarchive` | exercise change | 204 |
| `PUT`, `DELETE /exercises/:exerciseId/favourite` | practitioner | 204 |
| `PUT /exercises/:exerciseId/video-link` `{ address }` | exercise change | 204 |
| `POST /exercises/:exerciseId/video-upload/check` `{ bytes, contentType }` | exercise change | 204 |
| `PUT /exercises/:exerciseId/video-upload` (stream body) | exercise change | 202 |
| `DELETE /exercises/:exerciseId/video` | exercise change | 204 |
| `GET /exercises/:exerciseId/video-file` | practitioner | the file or the asked part of it |

- `video` in an opened exercise is `null`, `{ kind: 'link', site, ref, key? }` or `{ kind: 'upload', state: 'being_prepared' | 'ready' | 'failed' }`; `state` is what the rule below gives at the time of the answer. In a list, `video` is `'upload'` for an uploaded video in any state.
- `canChange` says whether this practitioner is the creator or the owner; the web app shows the changing actions by it and decides nothing itself.
- `videoAddress` and `videoOf` are never sent together (`invalid_input`). `videoOf` names an exercise whose video the new one starts with (copy and adapt): a link is copied; an uploaded video that is *ready* has its file copied to a new video of the new exercise; one that is not ready is not copied, and `videoCopied` is false so the form can say so. The order is: the named exercise is read; its file is copied under a new video id, which no row holds yet; then the new exercise is inserted with that video, *ready*. If the copy fails, the source's file has gone meanwhile, or the copy would leave less than 5 gigabytes free, the new exercise is inserted without a video and `videoCopied` is false. If the insert fails, the copy is removed. The named exercise must be readable and not archived.
- An archived exercise answers `conflict` to a change, a favourite mark and `videoOf`; removing a favourite mark made earlier stays possible.
- The list is ordered by the name without regard to capitals, then by `id`. `search` is at most 100 characters and is matched as plain text: `%` and `_` in it are escaped.
- The check route and the stream route make the same decisions in the same order, and the stream route makes them before it reads the body: the exercise exists, is not archived, and the caller may change it; the content type is one the route declares; `bytes` — for the stream route the declared length, which it requires (`invalid_input` without one) — is at most 500 megabytes (`video_too_large`); fewer than 2 uploads are being received on the server and none by this account, and fewer than 5 conversions are waiting (`conflict`, for which the form has its own text: try again in a few minutes); and the file system that holds the video directory would keep 5 gigabytes free after this upload (`conflict`, and a log line). The check route stores nothing and reserves nothing.
- The file route answers only for a video that is *ready*. Always: `Content-Type: video/mp4`, `Content-Length`, `Accept-Ranges: bytes`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store`. One range: 206 with `Content-Range` and the part's length. A range outside the file: 416 with `Content-Range: bytes */<size>`. A header that asks for several ranges or is not a valid range: the whole file with 200. When the client goes away the file's stream is closed.

**Library (`apps/api/src/library`).**
- `exercises.service`: `list(ctx, scope, { filter, search })`, `open(ctx, scope, id)`, `create(ctx, scope, input, clock)`, `change(ctx, changeScope, input)`, `archive`, `unarchive`, `markFavourite`, `unmarkFavourite`, `setVideoLink(ctx, changeScope, link)`, `removeVideo(ctx, changeScope)`, `acceptUpload(ctx, changeScope, { videoId, uploadedAt })`, `finishUpload(ctx, { exerciseId, videoId, outcome, now })`. Each function that replaces or removes a video returns the id of the uploaded video it let go of, and the route removes that file after the transaction. `acceptUpload` locks the scope's exercise row `for update` in its own transaction, so two uploads to one exercise follow one another, and answers `conflict` when the exercise was archived meanwhile. `finishUpload` is one conditional update: this exercise, still this `videoId`, still *being prepared*, and `uploadedAt` no more than 15 minutes before `now`; it returns whether it changed a row.
- `exercises.data.ts` reads the creator's name by joining `accounts`, also for a deactivated account.
- `videos.rules.ts`: `stateOf(exercise, now)` → `being_prepared | ready | failed`: a stored *being prepared* older than 15 minutes is `failed`, which is the same line `finishUpload` draws. `needsToneMapping(probe)` → whether the video stream's transfer characteristic is one of the two HDR ones (`arib-std-b67`, `smpte2084`), which is the `hdr` a conversion is started with. `checkProbe(probe)` → `ok | not_a_video | video_too_long | video_too_large`, from the conditions of `docs/references/ffmpeg.md` ("Reading a file before converting") and these ceilings: the MP4 and MOV family only; at most 8 streams; one real video stream, whose frame count the file states and the packet count confirms — a file that states none is `not_a_video`; a length of more than 60.5 seconds is `video_too_long` (a recording stopped at 60 seconds reads slightly over); a picture of more than 3840 by 2160 points either way round, more than 240 frames a second, or more than 14,520 frames is `video_too_large`.
- `video-store.ts` — the only file that touches the video directory: `receive(stream, maxBytes, signal)` → an upload folder `incoming/<random uuid>/` holding the file, created so that an existing name fails, or `video_too_large`, removing what it wrote on any failure or abort, and aborting itself when no byte has arrived for 60 seconds, so a stalled upload does not hold its place until Node's 30 minutes; `place(upload, organisation, videoId)` — a rename within the one file system; `copy(organisation, fromVideoId, toVideoId)`; `open(organisation, videoId, range?)` → size and stream, for a regular file only, never following a link; `remove(organisation, videoId)`; `discard(upload)`; `freeBytes()` — the blocks available to an unprivileged user; `clearIncoming()` at start. It takes the organisation as an `OrganisationRef` and reads its id, in lower case, with `organisationIdOf`. Every path is made from the configured directory, that id and a video id the server made; no path holds text from a request.
- `video-converter.ts` — the only file in `apps/api/src` that imports `node:child_process`: `probe(path)` and `convert(inputPath, outputPath, { hdr })`. Each starts its program from an absolute path with an argument array (no shell; the reference note's command lines without their shell quoting), an empty environment, the upload's folder as working directory, both whitelists (`-protocol_whitelist file`, `-format_whitelist mov`), `-nostdin`, its output ignored, a priority lowered as far as the operating system applies it to the program's threads, and a kill at its limit: 30 seconds for a probe, 10 minutes for a conversion, which also runs with 2 threads for decoding, for encoding and for the filters alike. `convert` writes inside the upload's folder. Nothing from a request is in an argument. Tests of routes and services use a stand-in converter; the converter's own tests run the real programs on sample files made by a script, and fail with a message that names ffmpeg when it is not installed — they are never skipped.
- `conversion-queue.ts`: one conversion at a time, at most 5 waiting. `reserve()` answers a place or nothing; a place is given its job with `start(job)` or handed back with `release()`, so a full queue is known before the exercise is touched, and a place that the storing step did not use is free again. `waiting()` counts reserved and waiting places. `stop()` takes no more work, kills the running program and forgets the waiting jobs. The two counts of uploads being received are held in the same way: a place is taken in the same step that counts, with nothing awaited between, and handed back when the request ends, however it ends. A job carries the `OrganisationRef` of the request that accepted the upload and opens its own `inOrganisation` with it when it ends. `server.ts` calls `stop()` at a stop, before the pool closes; the videos it leaves read as failed after their 15 minutes.

**Source rules (`apps/api/test-support/source-rules.ts`).** `library` joins the table of allowed import directions, importing `db`, `access` and the three shared files. Only `library/video-converter.ts` imports `node:child_process`. Only `library/video-store.ts` imports `node:fs` within `library`, and it alone outside `db` imports `organisationIdOf`. `authorise.exerciseChange` is called only in `library`. No test is needed for "no code deletes an exercise" beyond the schema checks: their list grants no delete on `exercises`.

**Settings.** From stage 2 on: `VIDEO_DIR` (required; an absolute path the server can write), `FFMPEG_PATH` and `FFPROBE_PATH` (required; absolute paths). At its start the server checks that the directory is writable and that both programs answer their version, and stops with the setting's name otherwise. `server.ts` sets Node's limit on a whole request to 30 minutes; a 500-megabyte upload slower than about 2.3 megabits a second does not fit and is refused by that limit, which the form's text for a broken upload covers.

**Web app.**
- Addresses: `/library` (list, filters, search), `/library/new` (with `?copy=<id>`), `/library/:exerciseId`, `/library/:exerciseId/edit`; practitioners only, by the guard foundation builds; the navigation rail gains the library entry for every practitioner.
- A name and instructions are shown as text, never as markup.
- The exercise form saves the exercise first. For a chosen file it then compares the file's size with the limit, calls the check route, and only after a 204 sends the file with `apiUpload(path, file, onProgress)` in `api-client.ts`: `XMLHttpRequest`, the file as the body, its own type as the content type when that names a video and `application/octet-stream` otherwise. `apiUpload` and `apiRequest` share one function that reads an answer and maps its error code, so the two cannot drift; an upload that ends without an answer is `unreachable`, shown as "did not arrive".
- The video field: a link input, a control that films (`accept="video/*"` with `capture`) and a control that chooses a video (`accept="video/*"`), the progress of an upload, the reason of a refusal, a retry.
- `LinkedVideoPlayer`: a frame whose `src` is `playerAddress(link)`, with `referrerpolicy="strict-origin-when-cross-origin"`, `allow="fullscreen; picture-in-picture; encrypted-media"`, `sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"` and a `title` from the translation files. A video that asks for a password inside the player is not supported. It takes `load: 'open' | 'tap'`: with `'tap'` it shows a play control and places the frame only when that is tapped. The library's screens use `'open'`: the owner chose playing inside the app knowing that the site is contacted when the exercise is shown (`decisions.md`, entry [2026-12-11][a]), and loading without a tap is the planner's reading of that (entry [2026-12-11][h], item (9)); `'tap'` is there for the page a client sees (`open-questions.md`, "Does a client have to agree before a YouTube or Vimeo player loads?").
- `UploadedVideoPlayer`: a `video` element with `controls`, `playsinline`, `preload="metadata"` and the file route as its `src`. While the video is *being prepared* the exercise's screen asks for the exercise again every 5 seconds, and stops when the state is another one or the screen is left.
- The policy in `apps/web/vite.config.ts` becomes `default-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'`.

**Browser tests (`e2e/fixtures.ts`).** `pageWatch.answersItself(host)`: a request to a host a test named this way is not a problem; a named host that received no request is one, as an expected console error that did not appear is. The test of a linked video reads the referrer of the request it answers with `request.headerValue('referer')`.

**Deployment (files the `hosting` phase builds).**
- Stage 1: the proxy's policy gains the two `frame-src` hosts, and the proxy sends a `Permissions-Policy` that names the two player hosts for `fullscreen`, `picture-in-picture` and `encrypted-media` and nobody for the features it lists besides — a feature the header does not give a host, the frame's `allow` cannot give it either. The preview sends no such header, so only the owner's check behind the proxy shows a wrong value.
- Stage 3, the proxy (`docs/references/caddy-request-limits.md`): the limit on a whole body, `read_body 30s`, becomes a limit between two reads, `read_body_idle`, with a whole-body limit of 30 minutes kept above it; a new `request_body` limit of `100KiB` on every request but a `PUT` on the upload route's path, and of `500MiB` on that one — two limits whose matchers exclude each other, since a request that matched both would be held to the smaller; no change to how a body is passed on, which is as it arrives. The limit on writing an answer must let a video part through to a slow phone.
- Stage 3, the image and the services: the server image installs the `ffmpeg` package of the Debian release the image is pinned to; the conversion's argument lists are checked on that package's version (#verify). One volume holds `VIDEO_DIR`, mounted in the server, read-only where the backup runs and writable where the restore runs. The server's container gets a memory limit. The hosting guide says that the video directory shares the host's disk with the database, and what the 5-gigabyte floor is for.
- Stage 3, the backup: each run writes, beside its dump, a folder of that run holding every organisation's video files — never `incoming/` — in which a file that was already in the previous completed run's folder is a hard link to it, made with the image's own `cp`. The files are copied before the dump is taken and once more after it, so a video that became ready meanwhile is included. A run's folder is rotated out with its dump, so the newest 14 hold for videos as for dumps; the folders are written with the dumps' own permissions, and the guide's rules for keeping a backup elsewhere cover them. The restore copies a run's folder back into the video directory — regular files named `<organisation id>/<video id>.mp4` only, following no link — and lists every exercise whose ready video has no file. The backup round-trip test covers a video file, and one removed between the two copies.

## Data model

Two tables, each with `organisation_id`, `isolationPolicy` and foreign keys that include the organisation, as the schema checks require:

- `exercises` — `id` (uuid); `name` (text, 1 to 100 characters); `measure` (text, one of the three); `instructions` (text, null when none, at most 2,000 characters); `created_by` (an account of the organisation); `created_at`; `archived_at` (null unless archived); `video_site` (null, `youtube` or `vimeo`), `video_ref`, `video_key`, each checked against the pattern of `videoLinkSchema`; `video_id` (uuid, null without an uploaded video), `video_state` (`being_prepared`, `ready` or `failed`), `video_uploaded_at`. Checks: the three link columns agree with one another, the three upload columns agree with one another, and a link and an uploaded video are never both set. `video_id` is unique. Grants: select, insert, and update of every column but `id`, `organisation_id`, `created_by` and `created_at`; no delete.
- `exercise_favourites` — `exercise_id`, `practitioner_account_id`, `created_at`; one row per pair. Grants: select, insert, delete.

Times are written from the injected clock. A video's file is `<VIDEO_DIR>/<organisation id>/<video id>.mp4`; an upload being received or converted is in `<VIDEO_DIR>/incoming/<random uuid>/`. No column holds a path or a file name a user sent.

## External-system contracts (only when integrating new external systems)

- **YouTube's and Vimeo's players.** The address forms, the player addresses, the id rules, the referrer requirement and the frame's attributes: `docs/references/video-embeds.md`, with each site's page or the probe named there. The server never calls either site.
- **ffmpeg and ffprobe**, as programs: the argument lists, the observed exits and outputs, and the version they were observed on (5.1.9 of Debian 12): `docs/references/ffmpeg.md`.
- **Caddy's limits on a request's body** (stage 3): `read_body`, `read_body_idle`, `request_body` with a path matcher and `max_size`, and `reverse_proxy` passing a body on unless `request_buffers` is set: `docs/references/caddy-request-limits.md`, with the documentation pages read.

## Verification ground truth {#verify}

- **The look of the library screens (requirement 23).** Reference: `Herstelcoach-concept-v0.2.html`, its library page and its new-exercise dialog, re-opened in Chromium at 1280 and 390 pixels wide when the check runs (the rendered-output check of `.ndf/project/testing.md`, proven). Binding, by presence and arrangement — their colours and sizes are the tokens and components foundation's checks already read, and no further value is pinned here: exercises shown as cards in a grid that becomes one column on a phone; on a card the name, a line saying whose it is, the measure, a mark for a video, and a star at the top right for a favourite; above the grid one row with the filters as a segmented control, the search field and the primary button for a new exercise; the form's fields in the order name, measure, instructions, video. Incidental, and not built: the concept's two tabs, its share switches and "Praktijk" source, its counts and "in n schema's", the tips on a card, and its drawn thumbnail. The check belongs to the task that builds the library page.
- **A linked video under the policy.** Real substrate: the built web app in the preview, under the policy text above, with the test answering the player host. Observable: the frame's document loads, no violation is reported, and the answered request's referrer is the app's origin.
- **An uploaded video, end to end.** Real substrate: the started server with a temporary video directory and the real ffmpeg. Observable: the check route answers 204 and the upload 202; the exercise's video becomes *ready*; the stored file reads back with ffprobe as H.264 with AAC, upright, within the picture limit; a request for a part of the file answers 206 with exactly those bytes and their length; the incoming folder is empty. The browser test plays the same file in a `video` element, which also shows that the browser sends the session with a request for a part.
- **Real phones, real players and the real proxy** are the owner's check on the spec's Verification line, done on a developer's machine and once more behind the host's proxy; nothing here stands in for it. It is also the only check of a tone-mapped HDR picture's look, of the frame's `sandbox` value against the real players, and of moving in a video on an iPhone when no part of it is kept by the browser.
- `VERIFY-AT-IMPLEMENT` — *the ffprobe and ffmpeg argument lists behave on the ffmpeg of the machine that runs the tests, and on the one in the server's image, as they did on Debian 12's 5.1.9.* Not probed: no ffmpeg is installed on the planning machine and installing one needs the owner; the image does not exist yet. Constrains `apps/api/src/library/video-converter.ts`, `videos.rules.ts` (`checkProbe`) and `deploy/server.Dockerfile`.
- `VERIFY-AT-IMPLEMENT` — *what an iPhone's and an Android phone's browser hand the two upload controls is what Research read in documentation, and a phone's recording states its frame count.* Not probed: it needs the phones. Constrains the video field in `apps/web/src/screens/library/` and `checkProbe`.
- `VERIFY-AT-IMPLEMENT` — *both real players work inside the frame's `sandbox` value.* Not probed: the tests never contact the sites. If one does not, the value is dropped for both and the reason recorded in `decisions.md`. Constrains `LinkedVideoPlayer`.
- `VERIFY-AT-IMPLEMENT` — *Caddy accepts the proxy's new limits as its documentation describes them.* Not probed: no proxy configuration exists yet. Checked by `caddy validate` in the image's build and by the container check; if `read_body_idle` cannot be used, the whole-body limit of 30 minutes stands alone. Constrains `deploy/proxy/Caddyfile`.

## Unbuilt contracts this design uses {#unbuilt-contracts}

`VERIFY-AT-IMPLEMENT` for each, because the code does not exist to read; the entry criteria in `feature.md` keep any task from starting before it does, and the first task of each stage reads the built code against this list.

- The route kind for a full session and the `Actor` it hands a handler, with the owner mark (`phase-sign-in/design.md`, Components and interfaces, Session resolution and the gate). Constrains every route file of `library` and `routes.ts`.
- A way to read again, inside a transaction, that the session which began a request is still usable and its account active — the stream route does so before it stores an upload that took minutes to arrive. `phase-sign-in/design.md` has `isUsable(session, account, now)`; what a handler can call is to be read from the built code. Constrains the stream route.
- `authorise.practitioner`, `PractitionerScope`, and how a scope class is made unforgeable (`phase-people-and-teams/design.md`, Components and interfaces, Access). Constrains `access/authorise.ts` and the library's service.
- The clock (`phase-sign-in/design.md`, Clock and queue). Constrains `videos.rules.ts` and the service.
- `SignedInLayout`, the navigation rail and the guards (`phase-people-and-teams/design.md`, Components and interfaces, Web app). Constrains `apps/web/src/screens/library/` and `router.tsx`.
- `makeAccount`, `signInAs` (`phase-sign-in/design.md`, Test support). Constrains every integration test of the feature.
- The deployment files, the proxy's headers — `Cache-Control: no-store` forced on every `/api` answer, the policy, `Referrer-Policy` — the 30-second grace at a stop, the backup and restore scripts and services, and the tests of those files (`phase-hosting/design.md`). Constrains stage 1's proxy change and stage 3.

## Failure modes

- **A file that is not a video, or a cut one.** {#fm-not-a-video} The probe allows only the MP4 and MOV family, requires a real video stream and compares the stated frames with the counted packets; the upload is refused in the request and its folder removed.
- **A video made to exhaust the converter** — a huge picture, a huge frame rate, many streams. {#fm-dense} `checkProbe`'s ceilings refuse it before any conversion; a conversion runs with 2 threads, a lowered priority and a 10-minute limit, in a container limited in memory.
- **A crafted file takes over the converter.** {#fm-takeover} It then runs as the server does and can read what the server can. Accepted by the owner for now (`decisions.md`, entry [2026-12-11][f]); narrowed by the whitelists, the empty environment, the limits above, and each upload's own folder.
- **A body larger than it declared.** {#fm-too-large} The store counts as it writes and stops at the limit; what it wrote is removed. A body with no declared length is refused before it is read.
- **An upload for an exercise the caller may not change.** {#fm-not-allowed} Refused by the check route, and again by the stream route before the body is read; nothing is written. A test shows the incoming folder empty after each refusal.
- **Uploads fill the disk.** {#fm-disk} At most 2 are received at once and 5 wait, and none is accepted that would leave less than 5 gigabytes free, so the database on the same disk keeps room. If a write still fails, the upload's folder is removed and the request answered as an unexpected error.
- **An upload broken off.** {#fm-broken-off} The abort reaches the store, which removes the upload's folder; nothing was stored in the database yet.
- **The session ends while a file travels.** {#fm-session} The stream route reads the session again before it stores the upload, and discards the upload when it is no longer usable.
- **The server stops during a conversion.** {#fm-stopped} The queue's `stop()` kills the program. The exercise's video stays *being prepared* in the table and reads as failed after 15 minutes; the incoming folder is emptied at the next start. No start-up pass reads the database across organisations.
- **A conversion fails, runs too long, or ends after 15 minutes.** {#fm-conversion} The program is killed at 10 minutes. `finishUpload` marks a failure; it refuses to mark *ready* after 15 minutes, and the file just placed is then removed, so a video shown as "could not be used" never turns ready. The log gets the exercise's id and a short reason code, never the program's output.
- **A video is replaced or removed while it is being converted.** {#fm-replaced} `finishUpload` finds another video id, or none, changes nothing, and the file just placed is removed.
- **A copy's file and its exercise part ways.** {#fm-copy} The file is copied before the exercise that owns it is inserted, under an id no row holds, so a *ready* video always has its file; a failed insert removes the copy, and a failed or refused copy gives an exercise without a video and tells the form.
- **A file is left with no exercise** — the removal after a transaction, or after a failed insert, itself failed. {#fm-orphan} It is never served, because playing starts from an exercise's row; it stays on disk and in the backup until removed by hand. Accepted at this scale and logged.
- **A linked video cannot be shown** — removed, private, or its owner forbids other websites. {#fm-player} The site's own player says so inside the frame; the exercise and its link are kept.
- **A site changes what its player needs.** {#fm-site-change} Links stop playing until the frame or the policy is changed; uploaded videos are unaffected. The owner's check is the only test of the real players.
- **An address made to look like a video's** — another host with "youtube.com" in its path, a `javascript:` address, an id with other characters. {#fm-address} `parseVideoAddress` returns `null`; only parsed parts are stored, the table's checks hold the same patterns, and `playerAddress` parses its argument again and can build nothing but the two hosts' addresses.
- **A stolen owner session.** {#fm-owner-session} It can read the library and change or archive every exercise in it, a colleague's included, because the owner is asked no fresh code here. An edit has no earlier version to go back to, and a replaced or removed video's file is deleted at once — it can be had back only from a backup; an archived exercise can be unarchived. Each such change leaves a log line. Accepted by the owner (`decisions.md`, entry [2026-12-11][i]).
- **A slow or stalled request.** {#fm-slow-client} On every route but the upload the server ends a body that takes more than 30 seconds. An upload is read only after its checks; the store ends one that sends nothing for 60 seconds, the proxy does the same between two reads, and Node ends any at 30 minutes.
- **A restore older than a video.** {#fm-restore} A run's folder holds the files of the rows in that run's dump, except one that became ready and was removed between the run's two copies; the restore lists any exercise left without its file. A file newer than the dump is not brought back.

## Open questions (linked from open-questions.md)

- `.ndf/active/exercise-library/open-questions.md`: "Should the converter move into a sealed container of its own?"; "The plan is written against three phases of `foundation` that are not built yet"; "Three settings of the planned hosting that an upload or a player cannot live with"; "Does a client have to agree before a YouTube or Vimeo player loads?"; "May a client's browser fetch an instruction video?".
