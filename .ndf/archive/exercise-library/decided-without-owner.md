# Decided without the owner — exercise-library

Places where `/implement` would have stopped for the owner's choice and, under
the owner's standing instruction to make plan and execution decisions and write
them down, chose itself. Each names the choice, why, and what changing it later
takes. Newest first.

## 20. A stand-in for one `spawn` allowed in the converter's tests (2026-12-17, Task 22, recorded at the feature's close)

**Where it would have stopped:** Task 22's review ([x] (4), recorded as a K2 correction): `.ndf/project/testing.md` allowed a stand-in only for the file system and `randomUUID`; the converter's test of a pipe that fails needed one for `node:child_process`'s `spawn`.
**Chosen:** the same exception for one call of `spawn`, every other start passing through to the real program.
**Why:** a real ffmpeg cannot be made to break its pipe on cue, and the failure path is where a leaked process would hide.
**To change it later:** drop the `spawn` clause from `testing.md`'s rule and the converter's pipe-failure test with it.

## 19. A stand-in for one file-system call allowed in route, job and end-to-end tests too (2026-12-17, the feature's close)

**Where it would have stopped:** plan-guardian's check of the whole feature: `.ndf/project/testing.md` allowed the one-call stand-in only in the video store's own tests, while the route tests (run in process), job tests and end-to-end tests of Tasks 26, 28 and 30 used it for a full disk, a failed removal or rename, and a taken name (`decisions.md`, entries [ab], [ad], [af]); the rule was never widened to match.
**Chosen:** widen the rule to those tests, on the same conditions — one call, every other passing through, the outcome read back from the real disk — rather than rewrite the tests.
**Why:** the cases (a disk nearly full, a rename that fails) cannot be made real in a test, and the tests already met every condition of the rule.
**To change it later:** narrow `testing.md`'s rule back and give those tests another way to force the case.

## 18. The process and core-file limits set in Compose, not left to the host (2026-12-17, Task 35)

**Where it would have stopped:** Task 35's review ([ak] (4), recorded as a K2 correction): the design left the server's limits to the host; the build set 256 processes and no core files in `compose.yaml`, leaving only memory to the host's `SERVER_MEMORY_LIMIT`.
**Chosen:** the limits in `compose.yaml`, so every host has them without a step in the guide.
**Why:** a limit the owner must remember to set is a limit some host will not have.
**To change it later:** move them out of `compose.yaml` into the guide's host steps.

## 17. No core files from any service, and video files private to the server's user (2026-12-17, Task 39)

**Where it would have stopped:** security-reviewer's review of the hosting guide ([ao] (3)): the plan set a core-file limit of 0 on the server only and named no modes for video files; the fix set it on every service — the database and the proxy included, which foundation built — and wrote video files 0600 in folders 0700.
**Chosen:** both, as small changes inside Task 39 rather than a new task.
**Why:** a guide step that sets the host's `core_pattern` to a plain file would otherwise let the database or the proxy write its memory to disk; and the backup and the restore already wrote 0600/0700, so live files at 0644 were the odd ones out.
**To change it later:** remove the `ulimits` blocks from the other services in `deploy/compose.yaml` and `compose.local.yaml` (and `compose.test.ts`'s rule), or the modes in `video-store.ts`.

## 16. The close's check for open amendments read the remote branches last fetched (2026-12-17, the feature's close)

**Where it would have stopped:** the feature's close fetches `origin` first to look for amendment branches there, and halts when the fetch fails; it failed, as no SSH key was loaded in the agent's shell.
**Chosen:** the check ran on what was there — no `amendments/` folder on this branch, no local `feature/exercise-library-amendment-*` branch, and none among the remote branches last fetched (`origin/main` of 2026-12-16 and foundation's phase branches) — and passed.
**Why:** only the owner pushes on this project, and no amendment was ever opened for this feature, so a branch on `origin` the agent cannot see would be the owner's own; stopping the close for a fetch only the owner can make costs more than a check the owner can repeat.
**To change it later:** after `ssh-add`, run `git fetch --prune origin && git branch -r --list 'origin/feature/exercise-library-amendment-*'` before merging; anything it lists must be merged or discarded first.

## 15. A restore without its video folder refuses unless told otherwise (2026-12-17, Task 37's close)

**Where it would have stopped:** planning-quality's close-out check of Task 37: Task 38's restore criteria did not say which video folder a restore copies, nor what it does when that folder is absent — the usual case on the hosting guide's own path, whose encrypted off-host copy held only the dump.
**Chosen:** the restore copies the folder beside the dump it is given (`<stamp>.videos`); when that folder is absent it refuses before changing anything and says why, unless the owner tells it to restore without the videos, in which case it restores the database and lists every ready video as missing. Task 39's guide gains the off-host copy of the video folder, so the refusal is the exception.
**Why:** a restore that silently brings back a library whose every uploaded video is gone is the surprise to avoid; one that can never run without the videos would leave an owner who lost them unable to recover the rest.
**To change it later:** make the missing folder a warning rather than a refusal in `deploy/scripts/restore.sh` (Task 38), with its tests.
**Updated at Task 38's close:** as built, a restore of the videos also refuses a video directory holding anything but `incoming/`. Without the videos the restore writes nothing there, so that refusal is skipped: an owner who lost the database but kept the `videos` volume restores with `--without-videos` and keeps it, and the list names only the ready videos that really have no file the server would serve (the owner ranks usability high). A kept volume's files are trusted as they are, so the guide (Task 39) keeps this path for a volume the owner trusts and, after a server was taken over, has them restore with the videos into a new, empty volume. To make `--without-videos` also demand an empty directory, put the check back outside the `with_videos` branch in `restore.sh`.

## 14. Closing the page during an upload asks first; leaving within the app does not (2026-12-17, Task 32)

**Where it would have stopped:** simplicity-challenger and plan-guardian on Task 32: the form asks the browser to confirm a reload or a closed tab while an upload is under way, which no criterion asked for; moving within the app — the form's Cancel, the back button — leaves without asking, and the upload goes on unseen: it holds one of the server's two receiving places until it ends, and if it fails no one is told, leaving a saved exercise without its video.
**Chosen:** keep the browser's question for a reload or a closed tab, which would lose the file; leave moving within the app unguarded; the upload carries on and its end opens no page.
**Why:** a closed tab is the likeliest way a practitioner loses a minute-long upload from a phone, and the browser's own question costs nothing; a question on every in-app move would be clumsy. A conversion that fails after the server accepted the upload is seen on the exercise's page as *could not be used* (Task 33); an upload that broke off or was refused after the person moved away leaves the exercise as it was, with no word of it — that is the part accepted here. The owner ranks usability high.
**To change it later:** drop the `beforeunload` effect in `exercise-form.tsx`; or guard in-app moves with React Router's blocker, or stop the upload on leaving by giving `apiUpload` a signal (decisions.md, entry [2026-12-17][ag] item (1)).

## 13. A slow upload may hold one of the server's two places for up to 30 minutes (2026-12-17, Task 27)

**Where it would have stopped:** security-reviewer's medium on Task 27: a practitioner who sends an upload a byte at a time keeps the store's 60-second idle limit from ending it, and holds one of the server's 2 receiving places until Node ends the request at 30 minutes; two such accounts — of any organisations — block every upload on the server meanwhile. Nothing is read or changed across organisations; only uploads wait.
**Chosen:** accept it, and have Task 28 log a place held past 10 minutes once, with the account's id, so such an account can be found and dealt with. Since Task 36 the proxy ends a body that falls a minute behind 1,024 bytes a second (`read_body_idle 1m 1024`, measured), so a byte-at-a-time upload now holds its place for about a minute; one sent just above that rate — about 1.8 megabytes over 30 minutes — still can, and that is what stays accepted (`decisions.md`, entry [2026-12-17][al]).
**Why:** a speed below which an upload is ended would have to be about 285 KB a second to end a 500-megabyte upload within 30 minutes, which cuts off honest uploads from a phone on a slow connection; places per organisation still let two organisations block a third. The accounts are the practice's own practitioners, signed in, and the log names them.
**To change it later:** raise the rate in the proxy's `read_body_idle 1m 1024` (`deploy/proxy/Caddyfile`), which ends any slower body, honest ones too; or end an upload whose average speed after its first minute is below a set rate, in `video-store.ts`'s `receive` beside the idle limit, or give each organisation one place of the two; the speed is Task 20's store and Task 28's route, with the check route unchanged; places per organisation are `receivingPlaces` and `decide` in `upload-admission.ts` (Task 27), which the check route reads too. The 10-minute line will also name honest uploads from a slow phone; it is a lead to look into, not a verdict.

## 12. The converter decodes only H.264, HEVC and AAC (2026-12-17, Task 22)

**Where it would have stopped:** Task 22 was to take the decision whether a codec allowlist applies; its implementer halted the task on the plan (a test that could not work) and recommended one. Applying it changes the converter's command line, the design, the spec's requirement 14 and Task 21's rules — a design-shaped correction.
**Chosen:** `allowedCodecs` — H.264, HEVC, AAC — written once in `videos.rules.ts`, passed as `-codec_whitelist` on every ffprobe and ffmpeg run, which they enforce when they open a decoder; `checkProbe` refusing as `not_a_video` a first video stream or first sound off the list; ffprobe itself refusing a file any of whose streams has a decoder off the list (cover art, a later non-AAC sound), which a data track — an iPhone's file carries some — is not. AV1 is left out: ffmpeg decodes it under another name, so listing it would admit a file the converter cannot open. The `not_a_video` text now asks for a video a phone's camera filmed, MP4 or MOV.
**Why:** the picture size and rate the rules read come from the file and bound nothing against a crafted one, and the risk that a crafted file takes over the converter is accepted (`decisions.md`, entry [2026-12-11][f]); reaching only the decoders phones record by is the cheapest narrowing of it. The cost: a phone file in another codec is refused, which the owner's phone check at the close (Task 32) shows.
**To change it later:** widen or drop `allowedCodecs` and the `not_a_video` text; `design.md` (Library, #fm-dense, #fm-takeover, #verify), `spec.md` (requirement 14; Upload limits), Tasks 22 and 32; the tests of a refused codec.

## 11. The video store's tests may stand in for one call of Node's file system or `randomUUID` (2026-12-17, Task 20)

**Where it would have stopped:** the rule written in `testing.md` at Task 20 says the store is never faked in its own tests, and tests the review asked for cannot be made with the real calls: a copy whose read fails part-way, a copy whose original's stream cannot be made, `incoming/` on another device than the video directory, and an upload folder's name already taken. The database's like exception was the owner's ruling (foundation [2026-12-11][j]).
**Chosen:** an exception of its own, written into `testing.md` (Mocking conventions): a stand-in for one call of Node's file system or `randomUUID`, faking only the value or error that forces the case, the rest passing through, the outcome read back from the real disk where the case changes it, and named in the test.
**Why:** each case guards a real one — a cut-off copy must leave nothing in an organisation's folder, a rename must not cross file systems, an upload must never reuse a folder — and forcing it through one faked call keeps everything else real.
**To change it later:** drop the exception from `testing.md` and the tests that use a stand-in from `video-store.test.ts` (each names what it imitates); those behaviours are then held by construction only.

## 10. The start check's code goes to the store and the converter; the local stack stays down until Task 35, shown by Task 39 (2026-12-17, Task 19)

**Where it would have stopped:** plan-guardian found Task 19's start check at odds with the design — the directory probe in `server.ts` though only `video-store.ts` may touch the video directory, and `answersVersion` in `video-converter.ts` beside the `probe` and `convert` Task 22 will build there — and the owner's local stack (`pnpm stack:up`) refusing to start from Task 19 until the image gains ffmpeg and a video volume. Correcting the design and Tasks 20 and 22 is a design-shaped plan change.
**Chosen:** Task 20 moves the probe into the store (`checkWritable()`), its folder inside `incoming/`, which the store empties at every start; Task 22 starts all three programs through one function of the converter for what they share, with a limit that cannot be outwaited. The local stack is unusable from Task 19 until Task 35 gives its image ffmpeg and its server the settings — about sixteen tasks; Task 39's container check shows it starting again, and the README says so meanwhile.
**Why:** both keep the design's one-file rules, which guard the video files and the programs, instead of making exceptions; moving the image's tasks forward to keep the stack up would reorder sixteen tasks for a stack no task uses before then.
**To change it later:** leave the probe in `server.ts` and name it in `design.md` (Library) as the one exception; drop the shared-function criterion of Task 22.

## 9. The page's policy gains `base-uri` and `form-action`, and the proxy turns off the browser's advertising features (2026-12-16, Task 15)

**Where it would have stopped:** security-reviewer's notes on Task 15 change a policy text the design pins exactly (`design.md`, Web app; Task 13's criterion), a design-shaped correction of the plan.
**Chosen:** both policies — the preview's and the proxy's — gain `base-uri 'self'; form-action 'self'`, which `default-src` does not cover; the proxy's `Permissions-Policy` also turns off, for the page and the players, those of `browsing-topics`, `attribution-reporting`, `join-ad-interest-group` and `run-ad-auction` the installed Chromium still recognises — `browsing-topics` alone, by Task 15's probe (`decisions.md`, entry [2026-12-16][o]). The hosting guide says what opening a video tells YouTube or Vimeo.
**Why:** the two directives are defence in depth against markup injected into the page, now that a frame of another site is on it, and cost nothing, since no page sets a `<base>` or posts a form to another address. A player has no need of the advertising features, and the owner should read in the guide what the players learn before relying on it.
**To change it later:** drop the two directives from `apps/web/vite.config.ts`, the Caddyfile and their tests, and from `design.md`; drop `browsing-topics` from the Caddyfile and its test.

## 8. The copy form shows the original's video and lets it be left out (2026-12-16, Task 12)

**Where it would have stopped:** plan-guardian raised a TENSION — Task 12's copy form shows nothing of the original's video and always sends `videoOf`, so a practitioner cannot see that a video comes along or decline it, while `spec.md` (Success criteria, Copy) has the copy form open "filled with the original's name, measure, instructions and video", and Task 13's rule that a blank field sends no address does not say what a copy's field holds.
**Chosen:** the copy form shows the original's video. Task 13: the link is in the field; left as it is the save sends `videoOf`, changed it sends `videoAddress`, emptied it sends neither. Task 32: an uploaded video is named in the field with a way to leave it out. The "video was not copied" notice shows only when `videoOf` was sent.
**Why:** it is what the spec asks, and the owner ranks usability high: seeing what the copy will hold, and being able to drop a video that does not fit, is the point of "copy and adapt".
**To change it later:** have the copy form always send `videoOf` and show no video, and drop the criteria in Tasks 13 and 32 and the spec's word "video" in its Copy criterion.

## 7. A second fix round on the library page (2026-12-16, Task 10)

**Where it would have stopped:** simplicity-challenger and plan-guardian each flagged again after the first fix: the search field took its value from the router's state, which arrives in a transition, so a fast second keystroke could be lost. The workflow halts for the owner when a reviewer flags again after its one fix.
**Chosen:** a second fix: the filter and search are page state seeded from the address, the address follows them, and one effect asks the server. A unit test of two quick keystrokes failed on the old code (the field showed only the second key) and passes now; a browser test types in the middle of the search.
**Why:** both reviewers named the same cause and the same remedy, and the test showed the fault; a stop would only have asked the owner to approve it.
**To change it later:** nothing to undo; this is the state the reviewers asked for.

## 6. The library page keeps its filter and search in its address (2026-12-16, Task 10)

**Where it would have stopped:** plan-guardian raised a TENSION — the plan's `/library` with no view state in the address, as no other screen keeps, against a practitioner losing the chosen filter and search each time they open an exercise and come back.
**Chosen:** keep them in the address (`/library?filter=…&search=…`, replaced, not added to the history); an unknown filter reads as `all`; the request to the server is unchanged.
**Why:** the owner ranks usability high; going back from an exercise to the list they came from is the common path, and the cost is a few lines.
**To change it later:** read the filter and search from component state again in `library-page.tsx`, and drop the tests of the address.

## 5. The `favourites` filter stays Task 8's (2026-12-16, Task 6)

**Where it would have stopped:** simplicity-challenger raised a TENSION — the filter is one more case in the data access, now that Task 6 reads the mark, against the plan that gives it to Task 8 with criteria of its own.
**Chosen:** keep it in Task 8; Task 6's route refuses `filter=favourites` as `invalid_input` until then.
**Why:** Task 8 carries the filter's own criteria (archived exercises left out, a mark kept through archiving); building it in Task 6 would ship it without them.
**To change it later:** nothing to undo; Task 8 removes the refusal (its criterion). Lifted in Task 8 (`decisions.md`, entry [2026-12-16][h], item (3)).

## 4. Where a new exercise's organisation comes from (2026-12-16, Task 5)

**Where it would have stopped:** simplicity-challenger raised a TENSION — the plan's rule that within `library` only `video-store.ts` imports `organisationIdOf` (`design.md`, Source rules; Task 20) against the simpler insert that rule forbids.
**Chosen:** keep the insert as built: the organisation is read from the creator's account in a subselect; a creator of another organisation gives none, which the isolation policy refuses (tested). The plan's rule stands.
**Why:** it works and is tested, and the rule exists to keep every path to a video file in one module; loosening it for an insert would weaken the rule that guards the files, to save one subselect.
**To change it later:** use `organisationIdOf(scope.organisation)` in `insertExercise` and narrow the rule in `design.md` (Source rules) and Task 20 to "within `library` only `video-store.ts` builds a path".

## 3. A copied video is written under a temporary name (2026-12-16, Task 1)

**Where it would have stopped:** a design-shaped correction to the video store (`decisions.md`, entry [2026-12-16][a], item (3)).
**Chosen:** `copy` writes into an upload folder of its own and renames the file into place.
**Why:** foundation's note for this feature ([2026-12-14][r]) asks it; a stop cuts connections at 20 seconds.
**To change it later:** let `copy` write straight to the target name; a cut copy then leaves an unserved file (#fm-orphan).

## 2. The video parts reach the handlers through the library's route set (2026-12-16, Task 1)

**Where it would have stopped:** a design-shaped correction (entry [2026-12-16][a], item (2)).
**Chosen:** `exercisesRoutes(videoParts)` (and `videoFileRoutes(videoParts)`), `appRouteSets(videoParts)`, and `buildApp(deps: ServerDependencies)` with the parts on its one argument; `testDependencies` gives parts that fail when called; `http`'s dependencies are unchanged.
**Why:** giving the shared handler dependencies the parts' types would make `http` import `library`, which the source rules count even for a type-only import, and would hand the store and the converter to every route; one argument with a failing default keeps every test that never touches the library unchanged (simplicity review of the correction).
**To change it later:** before Task 24 is built, change Task 24's criteria and `design.md`; afterwards, move the parts into `SignedInDependencies` with types declared in `http`.

## 1. A new function reads the session again before an upload is stored (2026-12-16, Task 1)

**Where it would have stopped:** a design-shaped correction (entry [2026-12-16][a], item (1)).
**Chosen:** `sessionStillUsable(ctx, actor, now)` in `apps/api/src/accounts/sessions.service.ts`, applying the gate's own `isUsable` to a read that takes no lock; a source rule lets `library` take only that from `accounts`.
**Why:** nothing a handler could call existed; the sessions service is where other parts read sessions; no lock keeps clear of the accounts module's lock order.
**To change it later:** before Task 28 is built, name another module in Task 28 and `design.md`.
