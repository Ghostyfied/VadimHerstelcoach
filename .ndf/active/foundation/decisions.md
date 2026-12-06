<!-- Append new entries at top. Newest first. -->

## [2026-12-06][b] — Specify: how accounts, invitations and failed sign-ins behave

**Author:** /planning (ghosty session)
**Decision.** Four detail-level rules, chosen by the planner while specifying:
(1) An email address is unique across all organisations, and the database enforces it with a unique constraint; code never reads another organisation's accounts to check, and a refused invitation says only that the address cannot be used.
(2) An account is created at invitation, in the state "invited", and moves to "active", "withdrawn" or "deactivated"; a resend replaces the earlier link; an open invitation's address can be corrected; a withdrawn practitioner is reopened by inviting the same address again.
(3) After 5 failed sign-in attempts for one email address within 15 minutes, that address is refused for 15 minutes, whether or not it has an account, and wrong second-step and recovery codes count.
(4) The owner's own dead ends — an invitation that never arrived, a lost authenticator — are resolved by a separate owner-recovery command on the host.
**Rationale.** (1) Sign-in finds an account by email address alone, so two organisations cannot hold the same address; a constraint gives that without a cross-organisation lookup, which Key rule 1 does not allow. (2) "One email address is one account" would otherwise leave a mistyped or withdrawn address unusable for good. (3) A limit a test can assert, applied the same to unknown addresses so the response does not reveal which addresses exist. (4) The setup command refuses to run twice, and nobody else can act for the owner.
**Alternatives considered.** Accounts unique per organisation, with sign-in asking which organisation: more to build and a worse sign-in for a product with one organisation. A growing delay per attempt in place of a fixed block: harder to test and no safer at this scale. The fixed block lets someone lock a known address out for 15 minutes at a time; accepted for now and put to the security review of the design.
**Impact.** Requirements 6 to 13 in `spec.md`.
**Open questions created.** none

## [2026-12-06][a] — The owner's team overview is part of this feature

**Author:** ghosty
**Decision.** The owner gets a team overview — every client's name and treatment team, nothing else — and can add or remove team members for any client from it; each change is recorded in the app's log. Recorded as S21 in `docs/01-product-definition.md` and as the second exception in principle 2 of `.ndf/project/project.md`.
**Rationale.** A practitioner can leave suddenly. Without the overview a client whose only practitioner has gone would have a record nobody can open, and under principle 2 the owner could neither see nor fix that.
**Alternatives considered.** Blocking the removal of a practitioner while any client has only them on the team: rejected by the owner, because a practitioner who is already gone cannot hand over.
**Impact.** Requirements 25 to 27 and 30 in `spec.md`; Key rule 2 in `CLAUDE.project.md` counts the team overview as the third owner-only path; the app's log is created in this feature, not in `reports-and-record`.
**Open questions created.** none

## [2026-12-06] — Clarify: discretionary choices for accounts and sign-in

**Author:** /planning (ghosty session)
**Decision.** A client stays signed in on a device for 90 days and a practitioner for 30 days, with the second step asked at each new sign-in. A practitioner who loses their authenticator signs in with a recovery code shown at setup and has the owner reset their second step; the owner's own second step is reset by a command on the host. One email address is one account with one role in one organisation. While the app runs locally its emails are delivered to a mail viewer in the containers. Repeated wrong passwords slow sign-in down for that account.
**Rationale.** These were put to the owner as choices that stand unless objected to, and the owner answered the open decision without objecting to any of them. The long client session serves the first product goal, frictionless logging; the shorter practitioner session and the second step reflect that a practitioner account opens several people's data.
**Alternatives considered.** S6 in `docs/01-product-definition.md` words the second step as "asked on a new device". Asking it at each new sign-in is the stricter reading and is deliberate: with a 30-day session a practitioner meets it about once a month per device either way, and it avoids remembering devices. A password-less sign-in link for clients: rejected for now because the app sends no other email and a client would depend on email delivery to train.
**Impact.** Requirements 12 to 18 in `spec.md`.
**Open questions created.** none
