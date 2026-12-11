# Feature exercise-library: The organisation's shared exercise library, with instruction videos

**Status:** IN PROGRESS
**Slug:** exercise-library
**Owner:** ghosty
**Depends on:** foundation (in progress: its `skeleton` phase has shipped; this feature is planned against the plans of its `sign-in`, `people-and-teams` and `hosting` phases, and is built after them)

**What this feature is:** One library of exercises per organisation that every practitioner can read, search, mark as favourite and copy, that only an exercise's creator and the owner can change or archive, and in which an exercise can carry an instruction video: a YouTube or Vimeo link, or a file uploaded from a phone or a PC, both played inside the app.

**Entry criteria:**
- The plan is approved by the owner.
- Before any task is built: foundation's `sign-in` and `people-and-teams` phases have shipped and are merged into this feature's branch, and the plan has been checked against what they built (`open-questions.md`, "The plan is written against three phases of `foundation` that are not built yet").
- Before a task that changes the deployment files is built: foundation's `hosting` phase has shipped and is merged into this feature's branch.

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- The check on the `**Verification:**` line of `spec.md` — uploaded videos from the owner's own phones, and a real YouTube and a real Vimeo link — has been done by the owner, and its outcome is recorded.
- `sh .claude/ndf/architecture-check.sh` reports nothing for the map and the pages this feature changed.

**Out of scope:**
- Putting an exercise into a client's schema, and showing an exercise or its video to a client: the `schema-and-training` feature.
- A client's own execution videos: the `execution-videos` feature.
- Deleting an exercise; private exercises; exercises shipped with the app; translation fields for an exercise's text.
