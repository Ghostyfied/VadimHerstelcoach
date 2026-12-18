# Feature chat: One chat per client with the treatment team, the inactivity reminder, and online hours

**Status:** NOT STARTED
**Slug:** chat
**Owner:** ghosty
**Depends on:** foundation, exercise-library (both shipped and on `main`); schema-and-training and client-overview (planned, not built — this feature adds a kind of open item to `client-overview`'s mechanism, sends the reminder only while its "nothing logged" signal is on, and adds the Chat tab beside `schema-and-training`'s today screen, so it is built only once both have shipped and are merged into `main`)

**What this feature is:** A client and every practitioner on their treatment team share one conversation, each message showing who wrote it, their role and when; a client's message is an open item for the team until someone marks the client handled; a team member sends a reminder message, prepared in the client's language and editable before sending, to a client who has logged nothing for their inactivity days, which marks the client "reminded" until they log again; and each practitioner sets their online hours, which the client sees in the chat as information only.

**Entry criteria:**
- `foundation` has shipped: clients, treatment teams with role labels, the shared access function for (user, client), the organisation's database context with its isolation checks, the practitioner's own settings page, and the web app's shell with its translation files.
- `schema-and-training` has shipped and is merged into `main`: the client's today screen, logged trainings and the client's own access check (`authorise.clientSelf`).
- `client-overview` has shipped and is merged into `main`: open items as a union by kind with its provider shape, "handled", the "nothing logged" signal, the client list's rows, the client's page and the activity feed.
- The owner's Clarify answers are recorded in `decisions.md`.

**Exit criteria:**
- Every success criterion in `spec.md` is met.
- The verification commands in `CLAUDE.project.md` pass.
- `.ndf/project/architecture.md` and the pages this feature declares in `design.md` (Description) pass `sh .claude/ndf/architecture-check.sh`.

**Out of scope:**
- Quick replies (`decisions.md` [2026-12-18][a] (1)).
- Changing or deleting a sent message (`decisions.md` [2026-12-18][a] (5); Key rule 3).
- Pictures, files or videos in the chat; execution videos are `execution-videos`.
- Push notifications, notification emails, an automatic reply outside online hours, and any promise of when a reply comes (product definition, decision 17 and Out of scope for V1).
- Internal notes between practitioners: `reports-and-record`.
