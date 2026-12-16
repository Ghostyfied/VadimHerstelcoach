# Feature exercise-library: The organisation's shared exercise library

**Status:** IN PROGRESS
**Slug:** exercise-library
**Owner:** ghosty
**Depends on:** foundation (planned in parallel while foundation is being built; see Entry criteria)

**What this feature is:** Practitioners build one exercise library shared by the whole organisation — they create, find, favourite, copy and adapt exercises, each with how the client records it, instructions and an optional YouTube or Vimeo video that plays inside the app after a tap.

**Entry criteria:**
- `foundation` has shipped: signed-in practitioners, the owner mark and the owner check, the organisation's database context and its isolation checks, and the web app's shell with its translation files.
- The owner's Clarify answers are recorded in `decisions.md`.

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- `.ndf/project/architecture.md` and the pages this feature declares in `design.md` (Description) pass `sh .claude/ndf/architecture-check.sh`.

**Out of scope:**
- Uploading a video file for a library exercise: links only, until the `execution-videos` feature builds file storage.
- Using exercises in a schema, and clients seeing exercises: the `schema-and-training` feature.
- Private exercises, and exercise content shipped with the app.
- Deleting an exercise: exercises are archived, never deleted.
