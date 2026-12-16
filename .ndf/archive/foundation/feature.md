# Feature foundation: Project skeleton, accounts, treatment teams and access rules

**Status:** SHIPPED (2026-12-16)
**Slug:** foundation
**Owner:** ghosty
**Depends on:** none

**What this feature is:** The runnable base of Herstelcoach — the project and its containers, sign-in, the organisation with its practitioners and clients, treatment teams, and the access rules every later feature inherits.

**Entry criteria:**
- The foundation documents are established: `.ndf/project/project.md`, `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`.
- The owner has agreed the build order in `.ndf/project/roadmap.md`, with this feature first.

**Exit criteria:**
- Every success criterion in `cross-phase.md` (Spec) is met.
- The verification commands in `CLAUDE.project.md` exist and pass from a fresh checkout by following the README.
- The container check in `.ndf/project/testing.md` (Verification recipes), extended with the first-start path as the Verification line in `cross-phase.md` (Spec) describes, has been run once on a machine with a Docker daemon and is marked `proven` there.
- `.ndf/project/architecture.md` exists and passes `sh .claude/ndf/architecture-check.sh`.

**Out of scope:**
- Everything the roadmap assigns to the ten later features: the exercise library, schemas and training, the client list's filters, signals and "handled", trajectories, chat, reports and notes, export, the owner's view of the log, goals, videos, the agenda, intake, payments.
- Setting up the real host, its domain and a real email service: the owner does that later.
- Self-registration, more than one organisation in the interface, and role-specific permissions beyond the owner mark.
