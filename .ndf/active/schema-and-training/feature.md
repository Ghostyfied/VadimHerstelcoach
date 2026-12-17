# Feature schema-and-training: The client's schema, the today screen and logging a training

**Status:** IN PROGRESS
**Slug:** schema-and-training
**Owner:** ghosty
**Depends on:** foundation, exercise-library (both planned; this feature is planned in parallel while they are built — see Entry criteria)

**What this feature is:** A practitioner on a client's treatment team builds that client's schema — named workouts on weekdays, made of blocks of library exercises with sets, repetitions or seconds, and weight — and the client reaches the day's workout from a today screen, trains through it and logs it with "done", every set stored and the prescription kept as it was.

**Entry criteria:**
- `foundation` has shipped: signed-in clients and practitioners, the shared access function for (user, client), the organisation's database context with its isolation checks, the organisation's time-zone setting, and the web app's shell with its translation files.
- `exercise-library` has shipped: the organisation's exercises with how each is recorded, the exercise list practitioners pick from, and the video panel.
- The owner's Clarify answers are recorded in `decisions.md`.

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- `.ndf/project/architecture.md` and the pages this feature declares in `design.md` (Description) pass `sh .claude/ndf/architecture-check.sh`.

**Out of scope:**
- Practitioners seeing a client's logged trainings, open items and "handled", the signals ("nothing logged", "more pain"), and the activity feed: `client-overview`.
- Progress charts and tables: `progress-and-goals`.
- A client uploading a video of their execution: `execution-videos`.
- Training days in the client's agenda: `agenda`.
- Clients planning extra trainings, swapping exercises or changing weights in their schema (version-one out of scope).
