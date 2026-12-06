<!-- Append new entries at top. Newest first. -->

## [2026-12-06][f] — Design review: what was added, changed and accepted

**Author:** /planning (ghosty session)
**Decision.** After the five design reviews: (1) Route handlers open the organisation's transaction themselves and send email afterwards; there is no transaction middleware. (2) A practitioner's password-only session is a separate, short-lived kind that every route refuses by default. (3) The failed-attempt limit records an attempt before verifying, under a lock per address, outside any organisation's transaction, counts only failures, and is cleared only by a completed sign-in, a completed password reset, or the owner-recovery command for the owner's address. (4) The host commands, the migration and the backup run in a short-lived container of their own, which alone is given the owner role's secret; the restore runs in another, which alone is given the database superuser's secret. (5) Scopes carry the client's id, every reference to an account includes its organisation, column-level grants narrow what the application role may change, and a schema test fails on a table without isolation. (6) An owner-only change needs an authenticator code entered within the last 15 minutes (requirement 36). (7) A password is refused when it is on a list of common passwords kept inside the app or longer than 128 characters (requirement 17). (8) Two risks are accepted and recorded: an email address being unique across organisations lets a practitioner learn that an address has an account somewhere; and the owner-recovery command writes nothing to the app's log. (9) A check made on a signed-in session — the fresh code for an owner change, the current password when changing it — is counted on that session, which ends at the fifth wrong answer, and not on the address. (10) There is no limit per client address; at most four passwords are verified at a time. (11) Asking for a password reset again does not end a link already sent. (12) Key rule 1 in `CLAUDE.project.md` now also names the account an identity lookup returned as a source of the organisation, and says the database's superuser is used only when a database is first created or restored.
**Rationale.** (1) to (5) answer blocking and medium findings of the reviews; each is described in `cross-phase.md` (Design). (6) An owner session lasts 30 days and can add the owner to any client's team; a fresh code keeps a stolen or unattended owner session from doing that. (7) Clients have no second step, and OWASP's Authentication cheat sheet asks for common passwords to be blocked. (8) With one organisation the first reveals nothing, and it is listed for the multi-organisation work in `.ndf/project/project.md`; for the second, whoever can run a command on the host already controls the database and its log. (9) The per-address count can be filled by anyone from the public sign-in screen, which would block the owner's own changes. (10) Behind some container networks every client appears under one address, and a limit keyed on it would block everyone. (11) Otherwise anyone who knows an address could keep cancelling the link its user is holding. (12) Sign-in, invitations and resets bind the organisation of the account they found, which the rule did not yet say.
**Alternatives considered.** For (6): no step-up, accepting the risk — rejected because the cost to the owner is one code on rare actions. For (7): checking passwords against an online breach service — rejected because it would send data outside the app. For (8): accounts unique per organisation — rejected in entry [b].
**Impact.** `cross-phase.md` (Design); requirements 6, 13, 15 and 17 and the new requirement 36 in `cross-phase.md` (Spec); the access matrix and required tests in `.ndf/project/testing.md`; the error, transaction and clock rules in `.ndf/project/conventions.md`. Items (6) and (7) were put to the owner as the planner's choices, to stand unless objected to.
**Open questions created.** "Is one email address across all organisations still right once there are several?" in `.ndf/project/project.md`.

## [2026-12-06][e] — Signing in from a packaged app waits for the app-store feature

**Author:** ghosty
**Decision.** In this feature the server accepts a signed-in session only from the browser's cookie. The way a phone app sends its session is added by the app-store feature.
**Rationale.** Two design reviews disagreed. The simplicity and security reviews called the header path unused and half specified; the review that guards the plan pointed to the owner's wish for an app-store app and to the research finding that a cookie alone will not work there. The owner chose to wait: a way to sign in that nothing uses is a risk with no benefit yet, and adding it later is an addition, not a rewrite, because sessions are stored on the server.
**Alternatives considered.** Designing, building and testing the phone app's way of signing in now.
**Impact.** `cross-phase.md` (Design) (Approach options considered, Sessions); the spec's out-of-scope list and its assumption about the app-store app.
**Open questions created.** none

## [2026-12-06][d] — Design: how sign-in, isolation and sessions are built

**Author:** /planning (ghosty session)
**Decision.** (1) Sign-in is our own code on `@node-rs/argon2`, `otplib` and Node.js `crypto`, not the `better-auth` library. (2) Row-level security is enabled but not forced; the owner database role, which the policies do not bind, is used only by migrations, the host commands, the backup script and test factories, and the running server never has its credentials. (3) Identity lookups are four narrow database functions. (4) Failed sign-in attempts are counted per keyed hash of the email address in a table with no organisation; Key rule 1 in `CLAUDE.project.md` now names that table and the owner role's uses. (5) A session is an opaque token stored as a hash, carried in a cookie. The first draft also accepted it from a request header for the later app-store app; that was taken out after the design review (entry [e]). (6) Sign-in is two screens for a practitioner: the first answers a wrong address and a wrong password alike; the second asks for the code. Requirement 12 was reworded to say so. (7) An account becomes active when its password is set; a practitioner without a confirmed second step can only reach its setup.
**Rationale.** (1) Research found the library stores session tokens in plain text and cannot hash recovery codes, against requirement 17, and cannot apply requirement 13's limit. (2) and (3) Research showed that with `FORCE` the identity functions return nothing, and that the backup and the test factories need a role that sees all rows. (4) The counter must exist for addresses that have no account, so it cannot belong to an organisation. (5) The server must be able to end a session at sign-out and at deactivation, which a stored token allows. (6) A screen that asks for a code only after a correct password necessarily shows that the password was right; asking every user for a code, including clients who have none, would be worse. (7) It makes "left setup half-way" and "second step reset by the owner" one mechanism instead of two.
**Alternatives considered.** Given in `cross-phase.md` (Design), Approach options considered.
**Impact.** `cross-phase.md` (Design); requirements 5, 6, 9, 11 to 14, 16, 18 and 29 in `cross-phase.md` (Spec) were made exact in the same change; Key rule 1 in `CLAUDE.project.md`.
**Open questions created.** none

## [2026-12-06][c] — The owner keeps the session lengths and the password minimum

**Author:** ghosty
**Decision.** A client stays signed in for 90 days, a practitioner for 30 days with the second step at each sign-in, and a password has at least 12 characters.
**Rationale.** Research found security guidance that asks for more: re-signing-in after 30 days for password-only accounts and more often for accounts with a second step, and 15 characters for passwords without a second step. The owner was shown the three numbers beside that guidance and kept all three, for the sake of frictionless logging; a client account opens only that client's own data.
**Alternatives considered.** 30 days for clients; 15 characters; a shorter practitioner session. The planner's lean was to keep all three and, if one were tightened, the password length.
**Impact.** The 90 days and 30 days in requirement 14 and the 12 characters in requirement 17 in `cross-phase.md` (Spec) stand. This supersedes nothing; it confirms the session lengths in the Clarify entry below. That entry's phrase "slow sign-in down" is made exact by entry [b]: a fixed 15-minute block after 5 failures.
**Open questions created.** none

## [2026-12-06][b] — Specify: how accounts, invitations and failed sign-ins behave

**Author:** /planning (ghosty session)
**Decision.** Four detail-level rules, chosen by the planner while specifying:
(1) An email address is unique across all organisations, and the database enforces it with a unique constraint; code never reads another organisation's accounts to check, and a refused invitation says only that the address cannot be used.
(2) An account is created at invitation, in the state "invited", and moves to "active", "withdrawn" or "deactivated"; a resend replaces the earlier link; an open invitation's address can be corrected; a withdrawn practitioner is reopened by inviting the same address again.
(3) After 5 failed sign-in attempts for one email address within 15 minutes, that address is refused for 15 minutes, whether or not it has an account, and wrong second-step and recovery codes count.
(4) The owner's own dead ends — an invitation that never arrived, a lost authenticator — are resolved by a separate owner-recovery command on the host.
**Rationale.** (1) Sign-in finds an account by email address alone, so two organisations cannot hold the same address; a constraint gives that without a cross-organisation lookup, which Key rule 1 does not allow. (2) "One email address is one account" would otherwise leave a mistyped or withdrawn address unusable for good. (3) A limit a test can assert, applied the same to unknown addresses so the response does not reveal which addresses exist. (4) The setup command refuses to run twice, and nobody else can act for the owner.
**Alternatives considered.** Accounts unique per organisation, with sign-in asking which organisation: more to build and a worse sign-in for a product with one organisation. A growing delay per attempt in place of a fixed block: harder to test and no safer at this scale. The fixed block lets someone lock a known address out for 15 minutes at a time; accepted for now and put to the security review of the design.
**Impact.** Requirements 6 to 13 in `cross-phase.md` (Spec).
**Open questions created.** none

## [2026-12-06][a] — The owner's team overview is part of this feature

**Author:** ghosty
**Decision.** The owner gets a team overview — every client's name and treatment team, nothing else — and can add or remove team members for any client from it; each change is recorded in the app's log. Recorded as S21 in `docs/01-product-definition.md` and as the second exception in principle 2 of `.ndf/project/project.md`.
**Rationale.** A practitioner can leave suddenly. Without the overview a client whose only practitioner has gone would have a record nobody can open, and under principle 2 the owner could neither see nor fix that.
**Alternatives considered.** Blocking the removal of a practitioner while any client has only them on the team: rejected by the owner, because a practitioner who is already gone cannot hand over.
**Impact.** Requirements 25 to 27 and 30 in `cross-phase.md` (Spec); Key rule 2 in `CLAUDE.project.md` counts the team overview as the third owner-only path; the app's log is created in this feature, not in `reports-and-record`.
**Open questions created.** none

## [2026-12-06] — Clarify: discretionary choices for accounts and sign-in

**Author:** /planning (ghosty session)
**Decision.** A client stays signed in on a device for 90 days and a practitioner for 30 days, with the second step asked at each new sign-in. A practitioner who loses their authenticator signs in with a recovery code shown at setup and has the owner reset their second step; the owner's own second step is reset by a command on the host. One email address is one account with one role in one organisation. While the app runs locally its emails are delivered to a mail viewer in the containers. Repeated wrong passwords slow sign-in down for that account.
**Rationale.** These were put to the owner as choices that stand unless objected to, and the owner answered the open decision without objecting to any of them. The long client session serves the first product goal, frictionless logging; the shorter practitioner session and the second step reflect that a practitioner account opens several people's data.
**Alternatives considered.** S6 in `docs/01-product-definition.md` words the second step as "asked on a new device". Asking it at each new sign-in is the stricter reading and is deliberate: with a 30-day session a practitioner meets it about once a month per device either way, and it avoids remembering devices. A password-less sign-in link for clients: rejected for now because the app sends no other email and a client would depend on email delivery to train.
**Impact.** Requirements 2, 6, 7, 12 to 18 and 35 in `cross-phase.md` (Spec).
**Open questions created.** none
