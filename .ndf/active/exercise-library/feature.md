# Feature exercise-library: The organisation's shared exercise library, with instruction videos

**Status:** IN PROGRESS
**Slug:** exercise-library
**Owner:** ghosty
**Depends on:** foundation (in progress when this was planned: its `skeleton` phase had shipped; this feature was planned against the plans of its `sign-in`, `people-and-teams` and `hosting` phases, and is built after all of them; `foundation` shipped on 2026-12-16 and its plan is archived under `.ndf/archive/foundation/`)

**What this feature is:** One library of exercises per organisation that every practitioner can read, search, mark as favourite and copy, that only an exercise's creator and the owner can change or archive, and in which an exercise can carry an instruction video: a YouTube or Vimeo link, or a file uploaded from a phone or a PC, both played inside the app.

**Entry criteria:**
- The plan is approved by the owner.
- Before any task is built: the `foundation` feature is complete — all four phases — and merged into this feature's branch, and the plan has been checked against what it built (`open-questions-resolved.md`, "The plan is written against three phases of `foundation` that are not built yet"; done by Task 1 on 2026-12-16).
- Before Task 19 is built — its start check asks every server the tests start whether ffmpeg and ffprobe answer: both are installed on the machine that runs the tests, which the owner does or allows (done on 2026-12-17, `decisions.md`, entry [2026-12-17][t]).

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- The check on the `**Verification:**` line of `spec.md` — uploaded videos from the owner's own phones, and a real YouTube and a real Vimeo link — has been done by the owner, and its outcome is recorded.
- `sh .claude/ndf/architecture-check.sh` reports nothing for the map and the pages this feature changed.

**Out of scope:**
- Putting an exercise into a client's schema, and showing an exercise or its video to a client: the `schema-and-training` feature.
- A client's own execution videos: the `execution-videos` feature.
- Deleting an exercise; private exercises; exercises shipped with the app; translation fields for an exercise's text.
