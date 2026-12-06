<!-- Append new entries at top. Newest first. -->

## [OPEN] Who runs the container check, and how?

**Author:** /planning (ghosty session)
Cloud sessions have the Docker client but no Docker daemon, so the container check and the feature's close-level verification cannot run there. The owner has Docker Desktop on their own machine. Either the owner runs the check by following the hosting guide and reports the result, or a session with access to that machine runs it. Until one of those happens, requirements 2 and 3 are built but unverified, and the feature cannot close.

## [DEFERRED] Which email service sends the emails on the real host?

**Author:** /planning (ghosty session)
The feature sends invitations and password resets through a mail server set in the environment file, and delivers to a local mail viewer during development. The real service is chosen when the owner sets up the host. It must keep the recipient's name and address inside the EU (principle 5).

## Parked findings (planning-quality)

- [2026-12-06] MEDIUM — The Research findings do not say whether the dump-and-restore probe ran with or without FORCE ROW LEVEL SECURITY, nor that choosing FORCE would break testing.md's premise that factories insert through the owner role and the SECURITY DEFINER identity lookups (spec.md, Research findings, "Isolation in the database" and "Project structure"; .ndf/project/testing.md, Test data conventions and Test infrastructure setup)
- [2026-12-06] LOW — In the better-auth finding, the global session lifetime is not labelled against requirement 14, the fixed database handle not against Key rule 1 or requirement 28, the invitation limitation not against requirements 5 and 7, and the second bullet names no module (spec.md, Research findings, "Sign-in building blocks")
- [2026-12-06] LOW — The Containers and Capacitor lines of the Research findings name no documentation page; the PostgreSQL logging line bears on Key rule 5 (spec.md, Research findings, "What the documentation says")
- [2026-12-06] LOW — The block length reads as fixed ("refused for 15 minutes", "a fixed 15-minute block") in the spec and decisions while the design's window slides from the earliest of the five failures; say which, so the boundary test knows where to measure from (spec.md, requirement 13 and the Sign-in criterion; decisions.md, entries [b] and [c]; design.md, Sign-in)
- [2026-12-06] LOW — `appendAuditEntry(ownerScope, …)` in the Audit log paragraph names its parameter like the read-only scope although it takes an `OwnerChangeScope` (design.md, Components and interfaces, Audit log)
- [2026-12-06] LOW — Requirement 13 is not scoped to sign-in: read literally, "a wrong authenticator code counts" includes the re-confirmation route, which the design and decisions [f] (9) deliberately count on the session instead (spec.md, requirement 13)
- [2026-12-06] LOW — The "no more than four passwords are checked at the same time" criterion has no matching requirement text (spec.md, Sign-in criterion)
- [2026-12-06] LOW — decisions.md entry [f] Impact omits requirement 16, which now carries the five-wrong-current-passwords rule (decisions.md, entry [2026-12-06][f])
- [2026-12-06] LOW — A request refused by the cap on simultaneous verifications has already recorded an attempt; the design does not say that row is removed (design.md, Sign-in)
- [2026-12-06] LOW — Key rule 2 says "the one shared owner check" while the design has `authorise.owner` and `authorise.ownerChange`, the second being the same check plus the fresh code (CLAUDE.project.md, Key rule 2; design.md, `authorise`)
- [2026-12-06] LOW — The failure-modes line "a correct password does not clear it" holds for practitioners only; a client's correct password completes sign-in and clears the count (design.md, Failure modes)
- [2026-12-06] LOW — "An owner who signed in with a recovery code must have their second step reset by owner-recovery" overstates it: one who still has the authenticator can re-confirm (design.md, Owner actions)
- [2026-12-06] LOW — The record-first step should take its lock in a separate statement inside the transaction; as one SQL statement the lock would follow the statement's snapshot and a waiting request would miss the first request's row (design.md, Sign-in)
- [2026-12-06] LOW — The access matrix's kind D caller 14 ("a route that changes something" with a stale code) does not name the re-confirmation route's exemption that the design makes, and the People criterion says "every route refuses a second-step session and a setup session" without "that is not public"; a reader of either alone would write a failing test (.ndf/project/testing.md, Access matrix, kind D; spec.md, People criterion)
- [2026-12-06] MEDIUM — The description of the `cli` service lags the move of the backup into it: "a service that exists only for them and the migration" and "used for migration and the two commands" contradict the backup bullet and the failure mode; and nothing says the PostgreSQL 16 client tools the backup needs are in the `node:24-slim` image, nor names the restore service's image (design.md, Host commands, Deployment files, Failure modes, Dependencies)
- [2026-12-06] MEDIUM — The restore service is missing from the production Compose file's service list and its profile is unspecified; without a profile it would start on every `docker compose up`, and a restore overwrites the live database (design.md, Deployment files, Roles, Failure modes)
- [2026-12-06] MEDIUM — The "alone / only" claims about who holds the owner role's and the superuser's secrets are not literally true: the database container's init script holds the role secrets and the superuser's, and the restore script, which creates the two roles, needs their passwords too; word the invariant as "the server's service is never given them" or list the real holders (design.md, Host commands and Failure modes; decisions.md, entry [f] items (4) and (12))
- [2026-12-06] LOW — The design names no error code for a wrong answer on the signed-in session checks (wrong code at re-confirmation, wrong current password); `sign_in_failed` (401) might make the web app treat the user as signed out (design.md, Checks made on a signed-in session and Error envelope)
- [2026-12-06] LOW — conventions.md says "Services throw typed errors" while the two signed-in session checks return an outcome and let the route throw; note the exception in one of the two (.ndf/project/conventions.md, Error handling; design.md, Checks made on a signed-in session)
