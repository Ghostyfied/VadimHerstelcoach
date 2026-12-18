# Feature client-overview: The practitioners' client list, signals, activity feed and trajectories

**Status:** SHIPPED (2026-12-18)
**Slug:** client-overview
**Owner:** ghosty
**Depends on:** foundation, exercise-library (both shipped and on `main`); schema-and-training (planned, not built — this feature reads its trainings and changes its training routes, so it is built only once `schema-and-training` has shipped and is merged into `main`)

**What this feature is:** Practitioners work from a client list that shows, per client, what is new since the team last marked the client "handled" and which clients need attention — nothing logged for a number of days, more pain reported, a trajectory past its end date — and open a client's page with the signals and an activity feed; a team member starts, changes and ends the client's trajectory, and a client logs trainings only while a trajectory runs, keeping read-only access to their own history otherwise.

**Entry criteria:**
- `foundation` has shipped: clients, treatment teams, the shared access function for (user, client), the owner check, the organisation's database context with its isolation checks, the audit log, and the web app's shell with its translation files.
- `schema-and-training` has shipped and is merged into `main`: schemas, logged trainings with effort and pain per exercise, the client's today screen and the training flow.
- The owner's Clarify answers are recorded in `decisions.md`.

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- `.ndf/project/architecture.md` and the pages this feature declares in `design.md` (Description) pass `sh .claude/ndf/architecture-check.sh`.

**Out of scope:**
- Chat messages, execution videos and notes as open items; each joins when its feature is built (`chat`, `execution-videos`, `reports-and-record`).
- The inactivity reminder message and the "reminded" mark: `chat`.
- Session reports on the client's page: `reports-and-record`.
- A trajectory's price, package label and payment mode: `payments`.
- Creating a trajectory from an intake submission: `intake`.
- Progress charts and goals: `progress-and-goals`.
