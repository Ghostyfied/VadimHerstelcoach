<!-- Append new entries at top. Newest first. -->

## [OPEN] Who runs the container check, and how?

**Author:** /planning (ghosty session)
Cloud sessions have the Docker client but no Docker daemon, so the container check and the feature's close-level verification cannot run there. The owner has Docker Desktop on their own machine. Either the owner runs the check by following the hosting guide and reports the result, or a session with access to that machine runs it. Until one of those happens, requirements 2 and 3 are built but unverified, and the feature cannot close.

## [DEFERRED] Which email service sends the emails on the real host?

**Author:** /planning (ghosty session)
The feature sends invitations and password resets through a mail server set in the environment file, and delivers to a local mail viewer during development. The real service is chosen when the owner sets up the host. It must keep the recipient's name and address inside the EU (principle 5).

## Parked findings (planning-quality)

- [2026-12-06] MEDIUM — The failed sign-in count per email address (requirement 13) is read before an organisation is known, and Key rule 1's list of such lookups does not name it; the spec does not say where the counter lives or that the identity-lookup test covers it (spec.md, requirement 13 and the Sign-in and Isolation criteria; decisions.md, entry [2026-12-06][b]; CLAUDE.project.md, Key rule 1; .ndf/project/testing.md, Other required tests)
- [2026-12-06] MEDIUM — The owner can still hit a dead end with a mistyped invitation address: the owner-recovery command sends "a fresh invitation" but the spec does not say it can take a corrected address (spec.md, requirements 5, 6 and 10 and the First start criterion; decisions.md, entry [2026-12-06][b])
- [2026-12-06] MEDIUM — When the single-use invitation link is used up is undefined for a practitioner who sets a password and leaves before finishing the second step: the link's validity, the account's state and what sign-in then does (spec.md, requirements 8, 9, 12 and 18 and the Invitations criterion)
- [2026-12-06] MEDIUM — The mapping of routes to access-matrix kinds is incomplete: creating a client (kind C) and the owner's invite, withdraw, deactivate, reactivate and second-step reset (kind D) are not mapped, and requirement 29 does not say the owner's team-change route (kind D) is separate from the team member's (kind B) (spec.md, requirements 18 to 21, 23, 26 and 29 and the People and Team overview criteria; .ndf/project/testing.md, Access matrix)
- [2026-12-06] MEDIUM — The Clarify entry in decisions.md still says wrong passwords "slow sign-in down" while entry [b] replaces that with a fixed block without saying it supersedes the wording; its Impact line omits requirements 2, 6, 7 and 35; the spec's Discretionary line says the limit stood without objection although the 5-in-15-minutes mechanism is the planner's own (decisions.md, the Clarify entry and entry [2026-12-06][b]; spec.md, Decisions from Clarify)
- [2026-12-06] LOW — Requirement 29 says "not found" for everything outside the caller's reach, while the matrix answers a wrong kind of caller within their own reach with "not allowed"; cite the matrix in the requirement (spec.md, requirement 29)
- [2026-12-06] LOW — Reopening a withdrawn address is a different response from the refusal in requirement 7, so the Accounts criterion's "same response" holds for non-withdrawn accounts only; requirement 11 should say a reopened account keeps its role (spec.md, requirements 7 and 11 and the Accounts criterion)
- [2026-12-06] LOW — Small criterion gaps: nothing asserts that a successful sign-in clears the failed count (requirement 13) or tests the health check's database report (requirement 2); requirement 16 does not say whether changing a password ends other sessions; requirement 14 does not say whether the 30 and 90 days run from sign-in or last use; requirement 18 does not say whether the owner can reset their own second step in the app (spec.md)
- [2026-12-06] LOW — The setup and owner-recovery commands read and write accounts and organisations outside Key rule 1's lookup list; the design should say how they connect (spec.md, requirements 5 and 6)
- [2026-12-06] LOW — Testing backup and restore without Docker means the scripts must work against any PostgreSQL connection string, not only inside the Compose stack; note for the design (spec.md, Containers and hosting files criterion)
- [2026-12-06] LOW — Requirement 5 collects a role label for the owner without saying it is one of the three values in requirement 19 (spec.md, requirements 5 and 19)
