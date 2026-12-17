<!-- Resolved open questions, moved here from open-questions.md. Newest first. -->

## [RESOLVED] Three settings of the planned hosting that an upload or a player cannot live with [affects: feature-foundation]

**Author:** /planning (ghosty session)
From Research on 2026-12-11 (`spec.md`, Research findings). For the `hosting` phase of `foundation` to take into its plan before it is built, or for this feature to change once it is:
- the proxy's `read_body 30s` is a limit on a whole upload, for the whole server, and cuts off a phone's upload;
- the proxy's `Referrer-Policy: no-referrer` holds for every page; this feature sets the referrer on the player's frame itself, which was measured in Chromium only;
- the backup holds the database and no video file.
The server's own limit of 300 seconds on a whole request is this feature's to change (`apps/api/src/server.ts`).

**Resolved by:** [2026-12-16] — K1 correction: design.md, tasks.md, open-questions.md — the plan read against the `foundation` that was built. The `hosting` phase was built with all three settings as this entry feared; this feature changes them itself: the referrer on the player's frame (Task 13), the proxy's limits (Task 36), the video files in the backup and the restore (Tasks 37 and 38). The 300 seconds are Node's default, which `server.ts` does not set; Task 17 sets the limit.

## [RESOLVED] The plan is written against three phases of `foundation` that are not built yet [affects: feature-foundation]

**Author:** /planning (ghosty session)
On 2026-12-11 the `sign-in` phase had 7 of its 22 tasks done and the `people-and-teams` and `hosting` phases had none. This plan uses what their plans name and no code holds yet: the route kind for a signed-in user and the `Actor` it hands a handler, `authorise.practitioner`, the signed-in layout, the navigation rail, the factories for accounts and sessions, and the deployment files. To do before the task list is final, and again before the first task is built: merge `feature/foundation/integration`, read what was built, and correct this plan where the two differ.

**Resolved by:** [2026-12-16] — K1 correction: design.md, tasks.md, open-questions.md — the plan read against the `foundation` that was built; and [2026-12-16][a] — K2 correction: design.md, tasks.md — three choices the built code left to this plan.
