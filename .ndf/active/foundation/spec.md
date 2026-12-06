# Spec: foundation

## Problem

Nothing exists yet: no runnable application, no way to sign in, no organisation
with people in it, and no enforced rule about who may reach what. Every later
feature stores data about clients, so each one needs these in place first. If
the access rules were added after the first data-holding feature, they would
have to be retrofitted into code and tests that were written without them —
the one place where a mistake means a client or a colleague sees data they
should not.

## Requirements (P1)

**Project skeleton**

1. From a fresh checkout, the README's steps install the project, prepare the test databases and run it. The five verification commands in `CLAUDE.project.md` exist and pass.
2. One command starts the web app, the server, the database and a local mail viewer from Docker containers on a developer's machine. The server exposes a health check that reports whether it can reach the database.
3. The repository holds everything needed to host on a self-managed Ubuntu 24.04 machine: the container definitions, a production Compose file with a reverse proxy that serves HTTPS, an example environment file, a backup script and a restore script for the database, and a hosting guide a non-programmer can follow. Backups are written to the host's own disk; the guide says they may be copied only to storage inside the EU.
4. The project's own records are brought up to date: the fast-test command is set in `.claude/hooks/pre-commit-tests.sh`; the source directories are recorded in `.claude/hooks/hooks.config.sh`; the opening paragraph and the Verification note of `CLAUDE.project.md` describe the real project; the system map `.ndf/project/architecture.md` describes the parts this feature builds.

**First start**

5. A setup command, run once on the machine that hosts the app, creates the first organisation and its owner — name, email address, role label, interface language — and sends the owner an invitation. The owner is a practitioner with the owner mark stored on their account. The command refuses to run when an organisation already exists.
6. A separate owner-recovery command, run on the same machine, sends the owner a fresh invitation if they never completed theirs, and otherwise resets the owner's second step. It is the only way to do either, because nobody else can act for the owner.

**Accounts and invitations**

7. One email address is one account, with one role (practitioner or client), in one organisation; an email address is unique across all organisations, compared without regard to capitals. The database enforces this itself, so no code reads another organisation's accounts to check it, and the refusal says only that the address cannot be used. Nobody can register themself: no route creates an account without a signed-in practitioner or a setup command.
8. The account is created when the person is invited, in the state "invited". An invitation is a single-use link sent by email, valid for 7 days. Sending it again makes a new link and ends the earlier one, at any time, also after it expired.
9. Opening a valid invitation lets the person set their password. A practitioner then sets up the second step with an authenticator app and is shown ten single-use recovery codes once. After that the account is "active" and the person is signed in.
10. While an invitation is still open, the address it was sent to can be corrected by whoever may resend it; that ends the earlier link and sends a new one.
11. The owner can withdraw an open practitioner invitation. The account stays stored as "withdrawn" and cannot sign in. Inviting the same address again in the same organisation reopens that account.

**Sign-in and sessions**

12. Sign-in asks for email address and password. A practitioner must also enter a code from their authenticator app, or a recovery code; a recovery code works once. A failed attempt gives one message that does not say which part was wrong.
13. After 5 failed attempts for one email address within 15 minutes, further attempts for that address are refused for 15 minutes. A wrong password, a wrong authenticator code and a wrong recovery code all count, and an address that has no account is treated exactly the same. A successful sign-in clears the count.
14. A client stays signed in on a device for 90 days, a practitioner for 30 days. Signing out ends that session. Deactivating an account ends all its sessions at once.
15. A forgotten password is reset through a single-use link sent by email, valid for one hour. The request screen answers the same whether or not the address is known. Setting a new password ends the account's other sessions. A practitioner still needs the second step afterwards. A reset link does nothing for an account that is deactivated, withdrawn or still invited.
16. A signed-in user can change their own password by giving the current one, and can choose Dutch or English as their interface language.
17. A password has at least 12 characters and is stored only as a hash. Invitation, reset and session tokens, and recovery codes, are stored only as hashes.
18. The owner can reset a practitioner's second step; that practitioner sets it up again at their next sign-in, before reaching anything else.

**People**

19. The owner sees all practitioners of the organisation (name, role label, email address, state) and can invite a practitioner with a name, email address, role label (physio, strength trainer or technique analyst) and interface language. The owner can resend an open invitation.
20. The owner can deactivate and reactivate a practitioner. A deactivated practitioner cannot sign in and reaches nothing. The owner cannot deactivate themself.
21. A practitioner can create a client with a name, email address and interface language. The client receives an invitation, and the practitioner who created them becomes the first member of their treatment team. A team member can resend the client's invitation.
22. A practitioner sees a list of the clients whose treatment team they are on, and only those. A client summary — name, state, and the team's members with their role labels — can be read by the team's members and by the client themself, and by nobody else.
23. A member of a client's treatment team can add any active practitioner of the organisation to that team, and can remove a member as long as one active member remains.
24. Team membership is never deleted: a removal is recorded as an end date, so who was on a team, and when, stays known.

**The owner's team overview**

25. The owner has a team overview listing every client of the organisation with their name and the members of their treatment team, and nothing else about the client. A client whose team has no active practitioner is marked.
26. From the team overview the owner can add any active practitioner, themself included, to any client's team and remove any member, the last one included. Each such change and its entry in the app's log are written in one database transaction: either both happen or neither. The entry says who made the change, for which client, who was added or removed, and when.
27. The owner reaches a client's summary, and the client appears in the owner's own client list, only while the owner is on that client's team. Being the owner gives no access beyond the team overview.

**Access rules**

28. Every table that holds an organisation's data is isolated per organisation as Key rule 1 requires, and the application connects with a database role that those rules bind.
29. The routes about one client in this feature are: reading the client summary (open to the team and the client); and, for practitioners only, changing the team, resending the invitation and correcting its address. Each goes through the one shared access check; every owner-only route goes through the one shared owner check, as Key rule 2 requires. A request for something outside the caller's reach is answered as "not found".
30. The app's log is a table of the organisation that only the team-overview changes write to in this feature. Entries are never changed or removed. It has no screen in this feature.

**Interface shell**

31. Every text the interface shows comes from the Dutch and English translation files. Before sign-in the language follows the browser, with a switch on the page; after sign-in it follows the account.
32. After sign-in a practitioner lands on their client list. The owner also has the practitioners page and the team overview. A client lands on a home screen that greets them by name, shows their team, and offers the language choice, changing the password and signing out.
33. Client screens are built for a phone and laid out wider on a PC; practitioner screens are built for a PC and remain usable on a phone. The look follows `Herstelcoach-concept-v0.2.html`; its brand colours are placeholders and its font is served from the app itself, not from a third party.
34. The web app can be added to a phone's home screen. It caches nothing for offline use.

**Email**

35. Invitation and password-reset emails are built from fixed Dutch and English templates in the recipient's language. They contain the recipient's name, the link and fixed text only. Locally they are delivered to the mail viewer; the mail server is set through the environment file.

## Requirements (P2 — nice-to-have)

Out of scope for this feature:

- Changing one's own name, or one's email address once the invitation is accepted.
- Setting up the second step again from within the app while signed in. A practitioner with a new phone signs in with a recovery code and asks the owner to reset their second step; only that reset lets them connect the new phone.
- Signing out of all devices at once.
- Transferring the owner mark to another practitioner.
- Withdrawing a client's invitation.

## Out of scope

- Everything the roadmap assigns to later features. In particular the client list here has no filters, no signals, no "handled" and no trajectory, and a client's home screen shows no training.
- A screen for the app's log, the record export and the deletion-log entry (`reports-and-record`).
- Organisation settings for the payment provider and the intake questions (`payments`, `intake`).
- Creating a second organisation from the interface. The data model and the tests handle several organisations; only the setup command creates one.
- Choosing a real email service, a domain and a host. The feature delivers the files and the guide; the owner sets the host up later.
- Push notifications, offline use and notification emails, as in `.ndf/project/project.md`.

## Success criteria

- **Skeleton (1, 4).** On a fresh checkout the README's steps end with `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` all passing. The pre-commit script runs `pnpm test:fast`. `NDF_SOURCE_ROOTS` names the project's top-level source directories, and a write to one of them outside a feature branch is refused by the framework's write gate. `CLAUDE.project.md` no longer says that no code exists. `sh .claude/ndf/architecture-check.sh` reports nothing.
- **Containers and hosting files (2, 3).** The extended container check under Verification passes on a machine with a Docker daemon. Without a daemon, two things are still tested: both Compose files are valid, and a backup taken with the backup script and restored with the restore script into an empty database reproduces every row. The hosting guide names every step the check performs.
- **First start (5, 6).** After the setup command the owner's invitation is in the mail viewer and the owner's account carries the owner mark and a role label; running the command again changes nothing and says why. The owner-recovery command sends a new invitation to an owner who has not completed theirs, and for an active owner clears the second step so that it must be set up again at the next sign-in.
- **Accounts (7).** Inviting an address that already has an account is refused with the same response whether that account is in the caller's organisation or another one, and nothing in the response or the database log shows which. The test for it uses two organisations. No route exists that creates an account for a caller who is not signed in.
- **Invitations (8–11).** A browser test follows an invitation link, sets a password, completes the second step with a generated code, sees the recovery codes once, and ends signed in. Tests show: a used link, a link older than 7 days and a link replaced by a resend are all refused; correcting the address ends the old link; a withdrawn practitioner cannot sign in and is reopened by a new invitation to the same address.
- **Sign-in (12, 13, 18).** Tests show: a practitioner cannot sign in without the second step; a recovery code works once; a wrong email address and a wrong password give the same response; the sixth attempt within 15 minutes is refused for a known and for an unknown address alike, also when the first five failed on the authenticator code, and is accepted again after 15 minutes; after the owner's reset the practitioner must set the second step up again before any other page answers.
- **Sessions and passwords (14–17).** Tests show: a session ends at sign-out, at deactivation, and after its 30 or 90 days; the reset request answers the same for a known and an unknown address; the reset link works once and for one hour, ends the other sessions, and does nothing for a deactivated, withdrawn or invited account; changing the password requires the current one; an 11-character password is refused; changing the language changes the language of the next page and of the next email. A test over the database shows that passwords, tokens and recovery codes are stored as hashes and that no plain value is stored beside them.
- **People (19–24).** Tests show each action for the caller who may do it and its refusal for callers who may not, following the access matrix in `.ndf/project/testing.md`: kind A for the client summary; kind B for changing the team, resending the invitation and correcting its address; kind C for the client list; kind D for the practitioners page and the team overview. A removed team member no longer reaches the client, and their membership remains stored with its end date. A team member cannot remove the last active member.
- **Team overview (25–27).** The overview's response holds only client names, team members and the "no active practitioner" mark. Each owner change writes exactly one log entry. A change that fails writes no entry, and a log entry that cannot be written undoes the change. The owner is answered "not found" on the summary of a client whose team they are not on; after adding themself the summary answers and the client is in their list.
- **Isolation and the log (28–30).** For every data-access module, a test with two organisations proves that the second organisation's rows can be neither read nor changed. A test proves the application's database role is bound by the isolation rules and cannot change or remove a log entry. The identity lookups return one row for their exact key and nothing otherwise. Nothing but the team-overview changes writes to the log.
- **Languages (31, 35).** The Dutch and English translation files have identical keys; no test renders a missing key; each email is produced in both languages and contains no text beyond template, name and link.
- **Shell (32–34).** Browser tests at a phone and a desktop width show each role landing on its own start page, and the pages a role may not use are refused by the server. The sign-in page and each role's start page are compared with the concept file by the rendered-output check, against the element checklist the design records. The app is installable and registers no offline cache. No request leaves the app for a third-party host.

**Verification:** real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), in the extended form that recipe gains with this feature: after the containers report healthy, run the setup command, open the owner's invitation in the mail viewer, set the password and the second step, and sign in. Run once, by hand, on a machine with a Docker daemon.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`:

- Who runs the container check, and how — the owner on their own machine, or a session with access to it.
- Which email service sends the emails on the real host.

## Assumptions (M+ only)

Load-bearing: if one of these is wrong, the approach changes.

- **Isolation in the database works through the chosen data-access library.** Row-level security keyed on a per-transaction setting must hold when requests share a pool of database connections, without one request's organisation leaking into another. Research probes this before the design relies on it.
- **Sign-in, the second step, invitations and password reset can be built to these requirements** with an established library or with a small amount of our own code, without weakening Key rule 1's identity lookups. Research compares the two.
- **The session mechanism chosen now still works for the later app-store app**, which uses the same API.
- **The build environment can run Node.js 24.** It has Node.js 22 today.
- **The owner can run Docker on their own machine** for the container check.
- **Lists stay small.** With at most 3 practitioners and about 10 clients, no list in this feature needs paging or search.

Decisions from Clarify:

- *Locked (the owner):* the owner's team overview and its log (S21 in `docs/01-product-definition.md`); the second step for practitioners (S6); one owner with the rights in S5; Docker containers for an Ubuntu 24.04 host (S20).
- *Discretionary:* session lengths, recovery codes, the owner's reset, one email address per account, the local mail viewer and the limit on failed sign-ins stood without objection when put to the owner; the remaining details in requirements 7 to 18 are the planner's. All are recorded in `.ndf/active/foundation/decisions.md`.
- *Deferred:* the email service for the real host, and who runs the container check — both in `open-questions.md`.

## Impact analysis (brownfield only)

No application code exists. The feature changes these existing files:

- `.claude/hooks/pre-commit-tests.sh` — its `FAST_TESTS` array is set (requirement 4).
- `.claude/hooks/hooks.config.sh` — `NDF_SOURCE_ROOTS` is set to the project's top-level source directories (requirement 4).
- `CLAUDE.project.md` — the opening paragraph and the Verification note (requirement 4).
- `.ndf/project/testing.md` — the container check recipe gains the first-start steps, and a recipe's `unproven` marker changes when a task runs it.
- `.ndf/project/conventions.md` — the domain word list gains this feature's words (done with this spec).

No existing test covers any of them. `Names searched:` `pre-commit-tests.sh`, `hooks.config.sh`, `CLAUDE.project.md`, `testing.md`, `conventions.md` — None: the feature has no earlier decisions or open questions.
