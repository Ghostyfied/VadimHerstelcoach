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
