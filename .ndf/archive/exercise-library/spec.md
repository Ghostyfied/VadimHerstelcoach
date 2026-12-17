# Spec: exercise-library

Written as a delta: what this feature adds to, and changes in, the app the
`foundation` feature builds. The governing scope is section 4 of
`docs/01-product-definition.md` (Practitioner side, the exercise library line)
with answers S12, S14 and S17; `Herstelcoach-concept-v0.2.html` is the reference
for look and feel only.

## Problem

The app has nowhere to keep exercises. Without a library the `schema-and-training`
feature has nothing to put into a workout, and each practitioner would describe
the same exercise again for every client. The team wants one library for the
organisation: every practitioner finds and reuses what a colleague made, each
keeps their own short list through "mine" and favourites, and an exercise can
show how it is done with a video — one that already exists on YouTube or Vimeo,
or one the practitioner films with their own phone.

## Requirements (P1)

**The library and its exercises**

1. **One library per organisation, for practitioners.** Every practitioner of the organisation can read every exercise in its library. There are no private exercises. A client cannot read the library or anything in it: the server refuses a client on every route of this feature. The library starts empty, and no exercise ships with the app.
2. **Creating an exercise.** Any practitioner can create an exercise with:
   - a name, required, 1 to 100 characters;
   - a measure, required — what the client will fill in: repetitions, repetitions with weight, or time in seconds;
   - instructions, optional, at most 2,000 characters, line breaks kept (one tip per line); left empty, they stay empty;
   - an optional video: a link (requirements 10 to 12) or an uploaded file (requirements 13 to 20), never both.

   The exercise stores who created it and when. Two exercises may have the same name.
3. **Who may change an exercise.** Only the practitioner who created an exercise and the owner can change it: its name, measure, instructions and video, and archiving or unarchiving it. The server refuses every other practitioner with "not allowed", and the web app does not offer them the actions. A change shows for every practitioner from then on. The owner is asked no authenticator code for it (`decisions.md`, entry [2026-12-11][i]). When the creator's account is deactivated the exercise stays in the library, and the owner is the only one who can change it.
4. **Copy and adapt.** Any practitioner can start a new exercise from any exercise that is not archived, their own included. The new-exercise form opens filled with the original's name, measure, instructions and video. Nothing is stored until the practitioner saves. The saved exercise is theirs, and a later change to either one does not change the other: a linked video is copied as a link, and an uploaded video gets a file of its own (`decisions.md`, entry [2026-12-11][g]). An uploaded video that is not ready yet is not copied, nor one whose file cannot be copied — the copy fails, the original's file has gone meanwhile, or the copy would leave the disk with less than 5 gigabytes free (`design.md`, Routes, `videoOf`) — and the form says so.
5. **Archiving.** The creator or the owner can archive an exercise and unarchive it ("restore" is the backup's word, `design.md`, Words). No route, screen or command deletes an exercise. An archived exercise can be read and unarchived, and a favourite mark made on it earlier removed, and nothing else: it cannot be edited, marked as favourite or copied. It keeps its video and its favourite marks.
6. **Filters.** The library has four filters:
   - *All* — every exercise that is not archived;
   - *Mine* — those the practitioner created;
   - *Favourites* — those the practitioner marked;
   - *Archived* — every archived exercise, readable by every practitioner.

   *Mine* and *Favourites* leave archived exercises out. A list is in the order of the names, without regard to capitals; two exercises of one name come in the same order on every read (`design.md`, Routes).
7. **Search.** Within the chosen filter the practitioner can search on text in an exercise's name or instructions, without regard to capitals.
8. **Favourites.** A practitioner can mark any exercise that is not archived as favourite, their own included, and remove the mark. The mark is personal: no other practitioner sees it. A favourite is not a copy; it is the exercise itself.
9. **What an exercise shows.** In a list: its name, its measure, its creator's name, whether it has a video, and whether the practitioner marked it. Opened: all of that, the instructions, the video in its player, and the actions the practitioner may take.

**A linked video**

10. **Accepted links.** A practitioner who may change an exercise can give it the address of one video on YouTube or Vimeo, in the forms Research found those sites hand out for one video, or the address of the site's own player for one video (Research findings, "Addresses of one video"; `design.md`, Shared, `parseVideoAddress`). The server accepts an address only when it recognises it as exactly that, and stores which site and which video — for an unlisted Vimeo video also the key its address carries. The server never contacts either site: whether the video exists and may be shown elsewhere is seen in the player. Any other address is refused as invalid input, and the form says that the link is not recognised and keeps what was typed.
11. **Played inside the app.** A linked video plays on the exercise's own screen, in the site's own player placed in the page (`decisions.md`, entry [2026-12-11][a]). The player's address is built by the app from the stored site and video, never from text a user typed; it is the site's address for a player that tracks least — YouTube's privacy-enhanced host, and Vimeo's player with its do-not-track setting. The frame tells the site which website it is shown on, and nothing more of the page's address, because YouTube's documentation says its player refuses to play without it and Vimeo refuses a video its owner limited to certain websites without it — read in the sites' documentation, not measured on a real player, which is the owner's check on the Verification line (Research findings, "What a player needs from the page"). The player is placed only on the screen of an opened exercise, never in a list.
12. **One exception to the web app's policy.** The web app's content security policy allows a frame from the two player hosts, `https://www.youtube-nocookie.com` and `https://player.vimeo.com`, and allows nothing else from another website. Every other part of the policy stays as it is, wherever the policy is stated: the preview the browser tests use, and the proxy on the host — except that it also gains `base-uri 'self'` and `form-action 'self'`, which only restrict, added at Task 15's security review (`decisions.md`, entry [2026-12-16][o]).

**An uploaded video**

13. **Uploading.** A practitioner who may change an exercise can give it a video file from a phone or a PC. The form has two controls, one that films on the spot on a phone and one that chooses an existing video.
14. **Limits, checked at the door.** An uploaded video is at most 60 seconds long (`decisions.md`, entry [2026-12-11][b]) — a recording that reads up to 60.5 seconds counts as 60, since one stopped at 60 seconds reads slightly over — and at most 500 megabytes, a megabyte being 1,048,576 bytes (Research findings, "What phones record"; `decisions.md`, entry [2026-12-11][h], item (4)). It must be a video in the MP4 or MOV family of files, which is what phones record, its picture in H.264 or HEVC and its sound, if any, in AAC — what phones record, and all the server lets its converter decode (`decisions.md`, entry [2026-12-17][w]) — with a picture of at most 3840 by 2160 points and at most 240 frames a second. The server enforces these inside the upload request, whatever the web app checked first: the size while the bytes arrive, and the kind of file, its length and its picture by reading the file once it has arrived, without trusting the length its header claims. A refusal says which limit was passed — too long, too large, or not a video — and the form keeps what was entered. Before it sends a file the web app asks the server whether the upload would be accepted, and the server decides the same things again before it reads a byte of the file: that the practitioner may change this exercise, the declared size, and that there is room — at most two uploads are received at a time, one for each practitioner, at most five videos wait to be converted, and no upload is taken that would leave the disk nearly full. Without room the form says to try again in a few minutes. The upload route is exempt from two rules that hold for every other route — the 100-kilobyte limit on a request's body and the JSON content type — and from nothing else: it accepts only a content type that names a video, and the check that a request comes from the app's own address holds for it as for every route.
15. **Conversion.** The app converts every accepted upload to one format that plays in the current browsers on an iPhone, an Android phone and a PC (Research findings, "The format"; save Firefox on a PC without the operating system's own H.264 decoder, as Assumptions accepts): an MP4 file with H.264 video and AAC stereo sound, the picture upright, its shorter side at most 720 pixels, at most 30 frames a second and about 3 megabits a second, in standard colours also when the phone recorded in HDR, and arranged so that it starts playing before it has loaded completely. A picture smaller than that is not enlarged, and a video without sound stays without. Only the converted file is kept; the file as uploaded is removed when the conversion ends, whether it succeeded or failed.
16. **While a video is being converted.** The conversion runs after the upload request has been answered, one video at a time, inside the server (Research findings, "How long a conversion takes"; `decisions.md`, entry [2026-12-11][f]). An uploaded video is in one of three states: *being prepared*, *ready*, or *could not be used*. Until it is ready the exercise says that the video is being prepared, the screen of the opened exercise shows it as soon as it is ready without the practitioner doing anything, and the exercise itself can be saved, read and changed in the meantime. A conversion that fails, and one that has not ended 15 minutes after the upload — because the server was stopped, for example — leave the video as *could not be used*: the exercise says so and offers uploading again, and the exercise is kept. A video shown as *could not be used* never turns *ready* later. When the server starts it removes every uploaded file an interrupted conversion left behind.
17. **Playing.** An uploaded video plays inside the app on the exercise's screen, and the viewer can pause it and move forward and back in it. The server gives a video file only to a signed-in practitioner of the organisation the video belongs to; anyone else gets no part of it.
18. **Removing and replacing.** A practitioner who may change an exercise can remove its video or replace it, by a link or by another upload. A replacement takes the earlier video's place at the moment it is accepted — for an upload, when it has passed the checks of requirement 14 — and not before: a refused upload leaves the earlier video where it was. A stored file that no exercise uses any more is deleted from storage. An exercise that was copied earlier keeps its video when the original's is removed or replaced, and the other way round.
19. **Where the files are.** Video files are stored on the app's own host (Key rule 5 in `CLAUDE.project.md`), apart per organisation. Each backup run holds them beside its database copy, under the same rule of the newest 14, and the restore brings them back together with the database they belong to and names any exercise whose video file is missing.
20. **An upload that does not arrive.** An exercise is saved before its video is uploaded: the form saves the name, measure and instructions first and sends the file for the saved exercise after. An upload that is broken off, or refused, therefore leaves the exercise as it was — a new one saved without a video — and leaves no file behind. The form shows how far the upload is, says when it did not arrive, keeps what the practitioner entered and offers a retry.

**The shell**

21. **Navigation.** Every practitioner has a library entry in the navigation ("Bibliotheek" in Dutch, "Library" in English). A client has none.
22. **Two languages.** Every text of these screens comes from the Dutch and English translation files (Key rule 6). An exercise's name and instructions are stored once, as written, with no translation field.
23. **Phone and PC.** The screens are built for a PC and remain usable on a phone. Creating an exercise and uploading its video from a phone is a main path, not an afterthought: the form and the upload work at a phone's width. The look follows the library screen and the new-exercise dialog of the concept file, as far as the Design marks them binding.
24. **Isolation.** Every table of this feature holds an organisation's data under Key rule 1: a non-null organisation, the isolation policy, and a test per data-access module proving that a second organisation's rows can be neither read nor changed. The same holds for a video file: no request reaches a file of another organisation.

## Requirements (P2 — nice-to-have)

Out of scope for this feature:

- A copy showing which exercise it was made from.
- A still picture of an uploaded video in the list.
- Counts on the filters, and "in n schemas" on an exercise.
- Categories, muscle groups or tags.

## Out of scope

- Adding an exercise to a client's schema, and showing an exercise or its video to a client (`schema-and-training`). No client can fetch a video in this feature (`open-questions.md`, "May a client's browser fetch an instruction video?").
- A client's execution videos, their review and their removal after 6 months (`execution-videos`). The upload built here is for instruction videos; whether that feature reuses it is its own design's choice.
- Deleting an exercise (`decisions.md`, entry [2026-12-11][d]).
- Private exercises, a switch that shares or hides one's exercises, and a "practice" source of exercises: `docs/01-product-definition.md`, answer S12, dropped these from the concept.
- Exercises or instruction texts shipped with the app, and translation fields (answers S11 and S17).
- Video sites other than YouTube and Vimeo; any file that is not a video; cutting or editing a video in the app.
- Entries in the audit log for library changes.
- Splitting a long list over pages: the library holds a few hundred exercises (Assumptions).

## Success criteria

- **Library (1, 6, 7, 9).** Integration tests show two practitioners of one organisation reading the same exercises; each filter returning exactly its exercises in name order; the search finding text in a name and in instructions whatever its capitals; and a client refused on every route of the feature. Component tests show a list row with its name, measure, creator's name, video mark and favourite mark, and an opened exercise with its instructions and its player.
- **Creating and changing (2, 3).** Integration tests show an exercise stored with its creator and time; each field's limits refused as invalid input; a practitioner who is neither creator nor owner refused with "not allowed" on every changing route; the owner changing a colleague's exercise, also when the owner's last authenticator code is old; and an exercise whose creator is deactivated still listed and changeable by the owner alone. A component test shows the changing actions offered to the creator and to the owner and to no other practitioner.
- **Copy (4, 18).** A component test shows the copy form opening filled with the original's name, measure, instructions and video, and saying so when an uploaded video was not copied. Integration tests show that opening it stores nothing, that the saved copy belongs to the copier, that a ready uploaded video is copied into a file of the copy's own and one that is not ready is not copied, and that changing or removing the video of either leaves the other as it was.
- **Archive (5).** A test shows an archived exercise absent from *All*, *Mine* and *Favourites*, present under *Archived*, refused for edit, favourite and copy, and back as it was — with its video and favourite marks — once it is unarchived. The source rules or a test show that no code deletes a row from the exercises table. As built, unarchiving an exercise with a video is shown only in parts (`open-questions.md`, "Three behaviours tested only in their parts").
- **Favourites (8).** A test shows a mark seen by its practitioner and by no other, on an own and on a colleague's exercise.
- **Link (10, 11).** Unit tests show every accepted form of a YouTube and a Vimeo address stored as site and video, and a list of refused addresses — another site, a channel or playlist page, an address with a script or another scheme, an address that only contains "youtube.com" in its path — each refused. Component tests show the form saying that a refused link is not recognised and keeping what was typed, and the player's frame built only from the stored site and video, at the least-tracking address of its site, carrying the setting that sends the site the page's origin and no more.
- **Policy (12).** The test of the web app's settings pins the new policy text. A browser test opens an exercise with a linked video under that policy: the test names the player's host to the page watch and answers the request for the player's address itself with a stand-in page, so nothing reaches YouTube or Vimeo; the frame loads and no policy violation is raised, the request the test answers carries the app's origin as its referrer and nothing more of the page's address, and a frame from any other website is still refused. The existing browser test of a request to another host (`e2e/fixtures.spec.ts`) still fails on a host no test named. That a real player plays is shown by the owner's check on the Verification line below, not by this test.
- **Upload limits (13, 14, 20).** Integration tests on the started server show each of these refused inside the upload request with its own reason and with no file left in storage: a video over 60 seconds, a body over 500 megabytes (by its declared length; a body that declares no length is refused before it is read — `decisions.md`, entry [2026-12-17][ap]), a picture renamed to a video's name, a video file cut off halfway whose header still claims its full length, a video or sound in a codec off the allowlist, a video with a picture or a frame rate over the limit, and a body whose content type the route does not declare. They show the question the web app asks first, and the upload itself before any byte is read, each refusing with nothing written: a practitioner who may not change the exercise, an archived exercise, a third upload while two are being received, a sixth video waiting, and a disk that would be left nearly full. They show the same upload refused when it does not come from the app's own address, a broken-off upload leaving no file, a refused upload leaving the exercise's earlier video in place, and every other route still bound by the 100-kilobyte limit and the JSON rule. Component tests of the form show two upload controls, one that films and one that chooses an existing video, both limited to videos; the progress of an upload; and, for an upload that was refused or did not arrive, the reason shown, the entered values kept and a retry offered, with the exercise already saved. As built, the cut-off file, the codec off the allowlist, the frame rate over the limit and the upload from another address are shown below the upload request, not through it (`open-questions.md`, "Three behaviours tested only in their parts").
- **Conversion (15, 16).** An integration test converts sample videos made for the test in the forms phones record — a rotated HEVC `.mov`, a 10-bit HDR-tagged one, an H.264 `.mp4`, one without sound — and shows each stored as requirement 15 describes, upright, within the picture limit, and the uploaded original gone. Tests show the three states: *being prepared* while the conversion runs, *ready* after it, and *could not be used* after a failed conversion and, with the clock moved, 15 minutes after an upload whose conversion never ended; a conversion that ends after those 15 minutes leaving the video as it was shown and no file behind; a video replaced while it was being converted leaving no file behind; and the files an interrupted conversion left removed at the server's start. Component tests show the opened exercise saying that its video is being prepared, showing the video once it is ready without any action by the practitioner, and saying that it could not be used with an offer to upload again. No sample comes from a real phone; that is the owner's check on the Verification line.
- **Playing (17, 24).** Integration tests show a practitioner fetching a part of a video file from the middle, a signed-out caller and a client refused, and a practitioner of a second organisation getting nothing of the first organisation's file. A component test shows the video placed in the page with the browser's own controls, which pause it and move in it, and set to play inside the page on a phone.
- **Storage (18, 19).** A test shows a video's file deleted when its exercise's video is removed or replaced, and a copy's file untouched by that. The backup round-trip test shows the video files back after a restore, a file shared between two runs kept when the older run is rotated out, and the restore naming an exercise whose file is missing.
- **Shell (21, 22, 23).** A browser test, at a phone's and a desktop's width, shows a practitioner reaching the library from the navigation, creating an exercise with a link, finding it under *Mine*, marking it and finding it under *Favourites*, and uploading a short sample video from the form and seeing it play once it is ready; a component test shows a client's navigation without the library entry, and the guard not showing a client the library's pages; the translation test shows every new key in both files; the rendered-output check compares the library screen with the concept file on the elements the Design marks binding.
- **Isolation (24).** Each data-access module of the feature has the two-organisation test, and the schema checks pass with the new tables listed.

**Verification:** human judgement — in the running app the owner (a) films one video with an iPhone and one with an Android phone, each under 60 seconds, and uploads each from the phone to an exercise, and (b) gives one exercise the address of a real YouTube video and another that of a real Vimeo video. One of the two phone videos is filmed from the form's own film control, the other chosen from the phone's videos. The owner then opens all four exercises on an iPhone, an Android phone and a PC: each video plays inside the app with picture and sound, and each uploaded one can be paused and moved forward and back. The reference is what the owner sees and hears: the automated tests cannot show that a real phone's file plays on a real phone, and they never contact YouTube or Vimeo, so they cannot show that a real player plays under the app's policy. Once the app runs behind the host's proxy, the whole check is done once more there, because the proxy states the policy a second time and sets its own limits on an upload and its own headers on a video's answer.

## Open questions (linked from open-questions.md)

- `.ndf/active/exercise-library/open-questions.md`: "Should the converter move into a sealed container of its own?"; "May a client's browser fetch an instruction video?"; "May the measure of an exercise change once a schema uses it?"; "Is 60 seconds still the right length for an uploaded instruction video after the pilot's first round?"; "Does a client have to agree before a YouTube or Vimeo player loads?"; "Three behaviours tested only in their parts, not through the started server's route".
- Resolved on 2026-12-16 (`open-questions-resolved.md`): "The plan is written against three phases of `foundation` that are not built yet"; "Three settings of the planned hosting that an upload or a player cannot live with".

## Assumptions (M+ only)

Confirmed by the owner on 2026-12-11 (`decisions.md`, entry [2026-12-11][c]):

- **The `foundation` feature ships as planned.** If a phase builds something else than its plan says, the parts of this plan that use it are corrected before the task list is final.
- **A change to an exercise shows for everyone.** If practitioners turn out to need their own wording of a shared exercise more often than "copy and adapt" serves, the rule of requirement 3 is the one to revisit.
- **A few hundred exercises at most, perhaps half with an uploaded video.** If the library grows into the thousands, the list needs pages and the storage needs a plan of its own.
- **Practitioners film with their own phones, iPhone and Android.** If the team only ever links existing videos, requirements 13 to 20 are more than is needed.

The planner's own, as Research left them (Research findings):

- **The host converts a 60-second video in a time the 15 minutes of requirement 16 leave ample room for.** Measured at 12 to 35 seconds on two fast processor cores; not measured on a small hosted machine. If the host needs minutes, the wait is still covered; if it needs more than 15, the limit moves.
- **Real phone files behave as the samples made for the measurements did.** No real phone file was converted. If one is refused or converts wrongly, the owner's check on the Verification line shows it.
- **ffmpeg is installed where the tests run and in the server's image.** It is not on the machine this plan was written on (`which ffmpeg ffprobe` found neither on 2026-12-11), and installing it there needs the owner. The tasks from the one that adds the server's start check on (Task 19) cannot be built before it is.
- **Firefox on a PC without the operating system's own H.264 decoder does not play the format.** Accepted: every phone and the other PC browsers do.

## Research findings (when Research ran)

Taken on 2026-12-11, on the branch `feature/exercise-library` at the commit `[plan][specify] exercise-library`, against hono 4.13.23, @hono/node-server 2.1.11, Node.js 24.23.0, Playwright 1.63.0 with Chromium 153.0.8010.12, and ffmpeg 5.1.9-0+deb12u1 in a `node:24-slim` container (Debian 12). The commands, the full tables and the web sources are in `docs/references/ffmpeg.md`, `docs/references/hono-uploads-and-ranges.md` and `docs/references/video-embeds.md`.

**What phones record** (documentation; no phone was used)
- An iPhone records `.mov` with HEVC video by default, 30 frames a second, stored on its side with a rotation, in HDR on supported models. Per minute, by the phone's settings text as secondary sources quote it: HEVC 1080p about 60 MB, 4K at 30 frames about 170 MB, 4K at 60 frames about 400 MB; H.264 1080p about 130 MB, 4K at 30 frames about 350 MB. Samsung documents HEVC HDR at about 90 MB a minute for 1080p and about 263 MB for 4K. A limit of 500 MB admits every one of these for 60 seconds; 200 MB would refuse 4K recordings in H.264, at 60 frames, and Samsung's 4K HEVC HDR.
- What iOS Safari hands a page from the photo library or from its own camera option was read in WebKit's source and bug reports, not on a device; Research did not name the files or the reports, and neither does `docs/references/ffmpeg.md`. The owner's check on real phones (Verification line) is what shows it.
- That one file input cannot offer both filming and choosing a video on current Android (14 and 15), which is why requirement 13 has two controls, was read in a vendor's blog post of July 2025 (blog.addpipe.com/html-file-input-accept-video-camera-option-is-missing-android-14-15/), not measured on a device; the owner's check films with one control and chooses with the other.

**The format**
- MP4 with H.264 (High profile, 8-bit) and AAC sound is listed as supported by every current browser on the target devices (caniuse, MDN). Firefox uses the operating system's decoders for it, so a Linux or Windows PC without them does not play it (Mozilla's support page).
- An iPhone plays a video inside the page only with the `playsinline` attribute, and needs the server to answer requests for a part of the file (Apple's Safari documentation).
- Chromium 153, the browser tests' browser, answered "probably" to `canPlayType` for H.264 with AAC in MP4, and "" for HEVC (probe).

**How long a conversion takes, and what it produces** (measured, two processor cores of an Intel Core Ultra 7 366H, inputs made with ffmpeg itself)
- 60 seconds of 1080p HEVC, rotated: 12 to 14 seconds, 9.4 MB out. 60 seconds of 4K 10-bit HEVC with HDR tags, tone-mapped: 33 to 35 seconds, 6.0 MB out, 541 MB of memory at the peak. 60 seconds of 1080p H.264: 12 seconds, 10.1 MB out. A noisy picture: 17 seconds, 19.9 MB. The cap of 3 megabits a second bounds an output at about 24 MB; 150 videos are about 2.3 GB at 15 MB each and at most about 3.6 GB.
- Every output read back as H.264 High, 8-bit, at most 30 frames a second, AAC stereo, upright, with its index before its data.
- Debian 12's ffmpeg package has the encoders, the HEVC decoder and the tone-mapping filters the conversion uses; it adds 467 MB to the image.
- Not measured: a small hosted machine; a real phone's file; whether a tone-mapped picture looks right (the sample only carried HDR tags).

**Telling a video from something else** (measured)
- ffprobe without a list of allowed formats reads a JPEG renamed to `.mp4` as a video stream; with the list `mov,matroska` it refuses that, a GIF, an MP3 with a cover picture and an HLS playlist.
- An MP4 cut to half its bytes still reports its full 60 seconds in its header; counting its packets shows 882 of 1800. Without the option that stops at the first error, the conversion turns it into a 29-second video and reports success.
- The conversion refuses a file with sound only.

**Receiving a large file** (installed source and probes)
- A request's body reaches a handler as a stream from the socket: 200 MB written to disk raised the server's memory from 72 to 140 MB. Reading the same file as a multipart form raised it by 1,016 MB, because the form is read into memory whole. Only a request whose body is the file itself can be written to disk as it arrives.
- Middleware added for every route runs before a route's own, so a larger limit on one route still got the global refusal; `except` from `hono/combine` let one route through and kept the others limited. Hono's body limit compares a declared length or buffers a body without one; it does not count a stream, so the handler counts.
- A browser sends the file's own type as the content type (`video/mp4`, `video/quicktime`, `video/3gpp`), and none for a file of unknown type. `fetch` reports no upload progress; `XMLHttpRequest` does.
- A broken-off upload reached the handler as an abort within 2 milliseconds, and the part already written stayed on disk until the handler removed it.
- Node's limit on a whole request is 300 seconds by default, body included; `apps/api/src/server.ts` sets none. At 500 MB that is passed below about 13 megabits a second.

**Answering with part of a file** (installed source and probe)
- hono has no code for a request for part of a file. @hono/node-server's `serveStatic` answers one range correctly and has gaps: no `Accept-Ranges` on a whole-file answer, no `ETag`, and a request for several ranges gets the whole file marked as partial. A handler can answer a range itself by streaming that part of the file.

**Addresses of one video** (the sites' oEmbed addresses, called without a key)
- YouTube answered for `watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, and the `m.` and `music.` hosts, with extra query values; its documentation gives the id as exactly 11 characters. Vimeo answered for `vimeo.com/<number>`, `vimeo.com/<number>/<key>` (an unlisted video), `player.vimeo.com/video/<number>` and `vimeo.com/channels/<name>/<number>`.

**What a player needs from the page**
- YouTube's terms require an embedding page to send the HTTP `Referer`; without it the player refuses with error 153. Vimeo refuses a video limited to certain websites the same way. The planned proxy sends `Referrer-Policy: no-referrer` for every page (foundation's `cross-phase.md`, Design, Deployment files).
- Measured in Chromium 153: under a page-wide `no-referrer`, a frame carrying `referrerpolicy="strict-origin-when-cross-origin"` sent the other host the page's origin and nothing else of its address; the same frame without the attribute sent nothing. Under `frame-src` naming one host, a frame from another host was refused and reported as a violation. Not measured: Safari, Firefox, a real player.
- YouTube's privacy-enhanced host keeps a view out of recommendations and advertising profiles; it does not promise "no cookies". Vimeo's do-not-track setting leaves four security cookies. Either way the viewer's address reaches the site when the player loads.

**The browser tests' watch** (probe)
- Playwright's `request` event fires for a request the test itself answers, a frame's document included. The page watch in `e2e/fixtures.ts` would therefore record a stand-in player's host as another host.

**The planned proxy and backup** (Caddy's documentation; foundation's `phase-hosting/design.md`)
- Caddy's `read_body` is a limit on a whole upload and holds for the whole server; the planned 30 seconds would need about 130 megabits a second for 500 MB. `read_body_idle` limits the time between two reads instead. `request_body` limits a body's size and can be set per path. The proxy passes a request's body on as it arrives unless told to buffer it. Read in Caddy's documentation, not run: the pages and what each says are in `docs/references/caddy-request-limits.md`.
- The planned backup is one `pg_dump` file per run, newest 14 kept; it holds no file from outside the database.

## Impact analysis (brownfield only)

**Existing files and why.** Found by searching `apps/`, `e2e/` and `packages/` on 2026-12-11 for the symbols and pinned values named here.

- The route helper and the app — `apps/api/src/http/routes.ts` (`defineRoutes`, `RouteSet`, `RouteDefinition`) and `apps/api/src/http/create-app.ts` (`createApp`, `maxBodyBytes`). Every request passes the 100-kilobyte body limit, and every request that is not a GET or HEAD must have the JSON content type (`apps/api/src/http/cross-site-check.ts`, `crossSiteCheck`). A video upload is neither small nor JSON, so the route helper gains a declared option for such a route: it lifts those two rules for that route and no other, names the content types the route accepts instead, and leaves the check on where a request comes from in force.
- `apps/api/src/app.ts` (`buildApp`) lists the route sets; the library's join it. `apps/api/test-support/test-server.entry.ts` builds the same app for tests.
- `apps/api/src/db/schema.ts` (`isolationPolicy`), `apps/api/src/db/migrations/` and `apps/api/src/db/schema-checks.expected.ts` (`expectedSchema`): the new tables, their policies, their grants and their entries in the schema checks' lists.
- `apps/api/src/config.ts`, `./.env.example` and `apps/api/src/server.ts`: where the video files are kept and how the conversion tool is found are new settings; `server.ts` starts the server with Node's default limit of 300 seconds on a whole request, which a large upload on a slow connection passes (Research findings, "Receiving a large file").
- `apps/api/src/http/create-app.ts` and `apps/api/src/errors.ts`: a small body that has not arrived 30 seconds after its request began is refused, with an error class of its own, so that raising Node's limit for an upload does not let a slow body hold every other route.
- `apps/api/test-support/source-rules.ts` and `apps/api/src/source-rules.test.ts`: the new module joins the list of allowed import directions.
- `apps/api/test-support/factories.ts`: factories for an exercise, a favourite and a video.
- `packages/shared/src/index.ts`, `packages/shared/src/errors.ts` and `packages/shared/src/translations/en.json` and `nl.json`: the request and response schemas, any new error code, and the texts.
- `apps/web/src/router.tsx`: the library's routes. `apps/web/vite.config.ts` (`webConfig`): the content security policy of the preview.
- `e2e/fixtures.ts` (`pageWatch`): every browser test fails on a policy violation and on a request to another host than the app's own. The watch records every request the page makes, by its host, so it would also fail a test that answers the player's address itself. The watch therefore changes: one test can name a host whose requests it answers itself, as it can already name a console error it expects. A request to any host a test did not name fails the test as before, and so does a named host that received no request.
- Planned by `foundation` and built before this feature's code (it shipped on 2026-12-16), and changed by this feature: the navigation rail and `SignedInLayout` (`phase-people-and-teams/design.md`, Components and interfaces, Web app) gain the library entry; `authorise` (`phase-people-and-teams/design.md`, Components and interfaces, Access) has `authorise.practitioner` and no check for "creator or owner"; the deployment files (`phase-hosting/design.md`) need the conversion tool in the server image, a place for video files, the files in the backup and the restore, the proxy's new policy, and a proxy limit on a request's body that an upload can pass.

**Existing tests that cover the affected code.** `apps/api/src/http/create-app.test.ts`, `cross-site-check.test.ts` and `routes.test.ts`, and `apps/api/src/server.int.test.ts` (the body limit and the JSON rule on the started server); `apps/api/test-support/hono-routes.ts` (counts the handlers on a path); `apps/api/src/db/schema-checks.int.test.ts` and `migrations.test.ts`; `apps/api/src/config.test.ts` and `env-example.test.ts`; `apps/api/src/source-rules.test.ts`; `apps/web/vite-config.test.ts` (pins the policy text); `apps/web/src/styles/style-sheets.test.ts` ("name no address on another host, in a style sheet or in the page"); `e2e/fixtures.spec.ts` (the request to another host) and `e2e/built-files.spec.ts`; `packages/shared/src/translations.test.ts`.

**Documents and configuration.** `./README.md` (the tools to install); `CLAUDE.project.md` (Required tooling); `.ndf/project/testing.md` (a recipe for a check that plays a video, if one is established); `.ndf/project/conventions.md` (Naming: the domain words this feature adds); `.ndf/project/architecture.md` (Parts; Where state lives; Deliberately absent, which says "no third-party host contacted by the web app").

**Gaps in existing coverage.** The body limit and the JSON rule are tested as holding for every route; no test yet shows a route that is exempt from them while every other route stays bound, and that the exempt route is still refused on a content type it did not declare and on a request from another address. Those tests come before the helper is changed.

**Names searched:** `defineRoutes`, `RouteSet`, `RouteDefinition`, `createApp`, `maxBodyBytes`, `crossSiteCheck`, `buildApp`, `isolationPolicy`, `expectedSchema`, `webConfig`, `pageWatch`, `apps/api/src/http/routes.ts`, `apps/api/src/http/create-app.ts`, `apps/api/src/http/cross-site-check.ts`, `apps/api/src/app.ts`, `apps/api/src/db/schema.ts`, `apps/api/src/db/schema-checks.expected.ts`, `apps/api/src/config.ts`, `apps/api/src/server.ts`, `apps/api/test-support/source-rules.ts`, `apps/api/test-support/factories.ts`, `apps/api/test-support/test-server.entry.ts`, `packages/shared/src/index.ts`, `packages/shared/src/errors.ts`, `apps/web/src/router.tsx`, `apps/web/vite.config.ts`, `e2e/fixtures.ts`; added by the design: `apiRequest`, `apps/web/src/api/api-client.ts`, `apps/api/src/errors.ts`, `organisationIdOf`, `./.env.example`, `./README.md`.

This feature's own `decisions.md` and `open-questions.md` hold only entries this planning run wrote: `None`.

Records of the `foundation` feature that name the same code, read because this plan changes what they describe:
- `.ndf/archive/foundation/decisions.md`, "[2026-12-08][g] — Task 10: what the cross-site request check and the body limit hold a request to": "A later route that takes another content type, such as a video upload, is refused until the phase that adds it gives the route helper a declared option for it; the content type stays checked." This plan keeps to it, the checked content type included: requirement 14 and the first bullet above.
- `.ndf/archive/foundation/decisions.md`, "[2026-12-10] — Hosting design: the planner's choices", item (8): "The proxy limits a request's body to 30 seconds in total; the feature that adds video uploads revisits it." This plan revisits it: the limit on a whole body becomes a limit on the time between two reads, with the size limited per path, and the reason the hosting design gave for the whole-body limit — a client that sends one byte at a time — is answered another way (`design.md`, Failure modes, #fm-slow-client).
- `.ndf/archive/foundation/cross-phase.md` (Design, Deployment files): the proxy sets "a content security policy of `default-src 'self'` with `frame-ancestors 'none'`". Requirement 12 changes that text by the owner's decision (`decisions.md`, entry [2026-12-11][a]), and adds `base-uri` and `form-action` ([2026-12-16][o]).

## Brownfield notes (only when modifying an existing system)

- Three layers in the server, called downwards only: routes, services, data access; a rule that decides something is a pure function in a `*.rules.ts` file (`.ndf/project/conventions.md`, Server structure).
- A handler opens its organisation's transaction once, through `inOrganisation`; no rule reads the time from SQL, and times a rule reads come from the injected clock.
- Errors are thrown from the one small set; a new code is added only for a case the user must be told apart, in the four places the shared error codes live.
- Grants are written by hand in a migration, and the schema checks fail on a table, a grant or a function that is not on their lists.
- A request for something of another organisation is answered "not found"; "not allowed" is for a refusal inside the user's own reach.
- In the web app: no text between tags that is not a translation key, colours and sizes only from the tokens, every request through `apiRequest`, and a faked answer in a test must parse with its shared schema.
- The browser tests run once per task that changes a screen, never per fix round, and start the app's own server.
- A name the concept file uses that the product definition dropped is not built (`.ndf/project/conventions.md`, Interface).
