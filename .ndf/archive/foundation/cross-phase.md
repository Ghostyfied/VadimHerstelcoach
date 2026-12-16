# Cross-phase: foundation

This file holds the cross-phase contract for this phased feature — whole-feature scope, acceptance criteria, shared interfaces, and architectural decisions that govern multiple phases. Per-phase scope and design detail live under each phase's subfolder (`spec.md` and `design.md`); tasks live at the phase's `tasks.md`. There is no feature-level `tasks.md` for phased features.

## Spec

### Problem

Nothing exists yet: no runnable application, no way to sign in, no organisation
with people in it, and no enforced rule about who may reach what. Every later
feature stores data about clients, so each one needs these in place first. If
the access rules were added after the first data-holding feature, they would
have to be retrofitted into code and tests that were written without them —
the one place where a mistake means a client or a colleague sees data they
should not.

### Requirements (P1)

**Project skeleton**

1. From a fresh checkout, the README's steps install the project, prepare the test databases and run it. The five verification commands in `CLAUDE.project.md` exist and pass.
2. One command starts the web app, the server, the database and a local mail viewer from Docker containers on a developer's machine. The server exposes a health check that reports whether it can reach the database.
3. The repository holds everything needed to host on a self-managed Ubuntu 24.04 machine: the container definitions, a production Compose file with a reverse proxy that serves HTTPS, an example environment file, a backup script and a restore script for the database, and a hosting guide a non-programmer can follow. Backups are written to the host's own disk; the guide says they may be copied only to storage inside the EU.
4. The project's own records are brought up to date: the fast-test command is set in `.claude/hooks/pre-commit-tests.sh`; the source directories are recorded in `.claude/hooks/hooks.config.sh`; the opening paragraph and the Verification note of `CLAUDE.project.md` describe the real project; the system map `.ndf/project/architecture.md` describes the parts this feature builds.

**First start**

5. A setup command, run once on the machine that hosts the app, creates the first organisation and its owner — name, email address, role label (one of the three in requirement 19), interface language — and sends the owner an invitation. The owner is a practitioner with the owner mark stored on their account. The command refuses to run when an organisation already exists.
6. A separate owner-recovery command, run on the same machine, sends the owner a fresh invitation if they never completed theirs — to a corrected email address if one is given — and otherwise resets the owner's second step, ends the owner's sessions and clears the count of failed sign-ins for the owner's address. It is the only way to do either, because nobody else can act for the owner.

**Accounts and invitations**

7. One email address is one account, with one role (practitioner or client), in one organisation; an email address is unique across all organisations, compared without regard to capitals. The database enforces this itself, so no code reads another organisation's accounts to check it, and the refusal says only that the address cannot be used. Nobody can register themself: no route creates an account without a signed-in practitioner or a setup command.
8. The account is created when the person is invited, in the state "invited". An invitation is a single-use link sent by email, valid for 7 days. Sending it again makes a new link and ends the earlier one, at any time, also after it expired.
9. Opening a valid invitation lets the person set their password; that uses the link up and makes the account "active". A client is then signed in. A practitioner must first set up the second step with an authenticator app, and is shown ten single-use recovery codes once, before reaching anything else; a practitioner who leaves before finishing is sent, at their next sign-in, a single-use link to that setup by email, valid for one hour, and reaches the setup only through it (`decisions.md`, entry [2026-12-07][b]).
10. While an invitation is still open, the address it was sent to can be corrected by whoever may resend it; that ends the earlier link and sends a new one.
11. The owner can withdraw an open practitioner invitation. The account stays stored as "withdrawn" and cannot sign in. Inviting the same address again as a practitioner in the same organisation reopens that account; this is the one case in which an address that already has an account is accepted.

**Sign-in and sessions**

12. Sign-in asks for email address and password, and answers a wrong address and a wrong password with the same message. A practitioner with a confirmed second step is then asked, on a second screen, for a code from their authenticator app or a recovery code; a recovery code works once, and a wrong code says only that the code was not accepted.
13. After 5 failed attempts for one email address within 15 minutes, further attempts for that address are refused until 15 minutes after the first of those five. A wrong password, a wrong authenticator code and a wrong recovery code all count, and an address that has no account is treated exactly the same. A correct password or code is not counted. A wrong code typed while a second step is being set up is not counted either: whoever is setting it up has just been shown the secret the codes are made from (the owner's ruling; `decisions.md`, entry [2026-12-12][e]). The count is cleared only when sign-in is complete — for a practitioner, after the second step, not after the password alone — by a completed password reset, and, for the owner's address, by the owner-recovery command. An attempt made while the address is blocked is refused without being counted, and the block applies to the second step as well. Attempts made at the same moment are counted as if made one after another. The count is kept per email address in a form that cannot be read back as an address, outside any organisation's data.
14. A client stays signed in on a device for 90 days from signing in, a practitioner for 30 days. Signing out ends that session. Deactivating an account ends all its sessions at once.
15. A forgotten password is reset through a single-use link sent by email, valid for one hour. The request screen answers the same whether or not the address is known. Setting a new password ends the account's other sessions. A practitioner still needs the second step afterwards. A reset link does nothing for an account that is deactivated, withdrawn or still invited. Using one reset link, or changing the password, ends the account's other reset links; asking again does not end a link already sent. A request for an address that was sent a reset link in the last 5 minutes sends nothing.
16. A signed-in user can change their own password by giving the current one, which ends their other sessions, and can choose Dutch or English as their interface language. Five wrong current passwords on one session end that session.
17. A password has at least 12 and at most 128 characters, is refused when it is on a list of very common passwords kept inside the app, and is stored only as a hash. Invitation, reset and session tokens, and recovery codes, are stored only as hashes.
18. The owner can reset another practitioner's second step; that practitioner's sessions end, and at their next sign-in they are sent the same emailed setup link as in requirement 9, and set it up again through it before reaching anything else. The owner's own second step is reset only by the owner-recovery command.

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
29. The routes about one client in this feature are: reading the client summary (open to the team and the client); and, for practitioners only, changing the team, resending the invitation and correcting its address. Each goes through the one shared access check; every owner-only route goes through the one shared owner check, as Key rule 2 requires. The owner's team changes from the team overview are separate, owner-only routes. Every route and its kind in the access matrix is listed under Design below (Components and interfaces), and each caller is answered as that matrix says: "not found" for something outside the caller's reach, "not allowed" for the wrong kind of caller within it.
30. The app's log is a table of the organisation that only the team-overview changes write to in this feature. Entries are never changed or removed. It has no screen in this feature.

**Interface shell**

31. Every text the interface shows comes from the Dutch and English translation files. Before sign-in the language follows the browser, with a switch on the page; after sign-in it follows the account.
32. After sign-in a practitioner lands on their client list. The owner also has the practitioners page and the team overview. A client lands on a home screen that greets them by name, shows their team, and offers the language choice, changing the password and signing out.
33. Client screens are built for a phone and laid out wider on a PC; practitioner screens are built for a PC and remain usable on a phone. The look follows `Herstelcoach-concept-v0.2.html`; its brand colours are placeholders and its font is served from the app itself, not from a third party.
34. The web app can be added to a phone's home screen. It caches nothing for offline use.

**Email**

35. Invitation, password-reset and second-step setup emails are built from fixed Dutch and English templates in the recipient's language. They contain the recipient's name (or the recipient's address, where the name shows nothing), the link and fixed text only. Locally they are delivered to the mail viewer; the mail server is set through the environment file.

**Owner actions**

36. An owner-only change — to a practitioner, to a practitioner's second step, or to a team from the team overview — asks the owner for a fresh authenticator code when they last entered one more than 15 minutes ago. Only an authenticator code counts, not a recovery code, and five wrong codes end the session. Reading the practitioners page and the team overview does not ask for one.

### Requirements (P2 — nice-to-have)

Out of scope for this feature:

- Changing one's own name, or one's email address once the invitation is accepted.
- Setting up the second step again from within the app while signed in. A practitioner with a new phone signs in with a recovery code and asks the owner to reset their second step; only that reset lets them connect the new phone.
- Signing out of all devices at once.
- Transferring the owner mark to another practitioner.
- Withdrawing a client's invitation.
- Signing in from a packaged app. The server accepts a session only from the browser; the way a phone app sends its session is added by the app-store feature (`decisions.md`, entry [2026-12-06][e]).

### Out of scope

- Everything the roadmap assigns to later features. In particular the client list here has no filters, no signals, no "handled" and no trajectory, and a client's home screen shows no training.
- A screen for the app's log, the record export and the deletion-log entry (`reports-and-record`).
- Organisation settings for the payment provider and the intake questions (`payments`, `intake`).
- Creating a second organisation from the interface. The data model and the tests handle several organisations; only the setup command creates one.
- Choosing a real email service, a domain and a host. The feature delivers the files and the guide; the owner sets the host up later.
- Push notifications, offline use and notification emails, as in `.ndf/project/project.md`.

### Success criteria

- **Skeleton (1, 4).** On a fresh checkout the README's steps end with `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` all passing. The pre-commit script runs `pnpm test:fast`. `NDF_SOURCE_ROOTS` names the project's top-level source directories, and a write to one of them outside a feature branch is refused by the framework's write gate. `CLAUDE.project.md` no longer says that no code exists. `sh .claude/ndf/architecture-check.sh` reports nothing.
- **Containers and hosting files (2, 3).** The extended container check under Verification passes on a machine with a Docker daemon. The health check reports the database as unreachable when it is. Without a daemon, two things are still tested: both Compose files are valid, and a backup taken with the backup script and restored with the restore script into an empty database reproduces every row, apart from the ending of sessions and open links that the restore makes. The hosting guide names every step the check performs.
- **First start (5, 6).** After the setup command the owner's invitation is in the mail viewer and the owner's account carries the owner mark and a role label; running the command again changes nothing and says why. The owner-recovery command sends a new invitation to an owner who has not completed theirs, and for an active owner clears the second step so that it must be set up again at the next sign-in.
- **Accounts (7).** Inviting an address that already has an account — other than a withdrawn practitioner of the caller's own organisation — is refused with the same response whether that account is in the caller's organisation or another one, and nothing in the response or the database log shows which. The test for it uses two organisations. No route exists that creates an account for a caller who is not signed in.
- **Invitations (8–11).** A browser test follows an invitation link, sets a password, completes the second step with a generated code, sees the recovery codes once, and ends signed in. Tests show: a used link, a link older than 7 days and a link replaced by a resend are all refused; correcting the address ends the old link; a withdrawn practitioner cannot sign in and is reopened by a new invitation to the same address.
- **Sign-in (12, 13, 18).** Tests show: a practitioner cannot sign in without the second step; a recovery code works once; a wrong email address and a wrong password give the same response; the sixth attempt within 15 minutes is refused for a known and for an unknown address alike, also when the first five failed on the authenticator code, and is accepted again after 15 minutes; a correct password alone does not clear the count for a practitioner, a completed sign-in and a completed password reset do; attempts made while blocked do not lengthen the block; twenty attempts sent at the same moment record no more than five; no more than four passwords are checked at the same time; after the owner's reset the practitioner's correct password sends a setup link instead of opening the setup, and the practitioner must set the second step up again through that link before any other page answers.
- **Sessions and passwords (14–17).** Tests show: a session ends at sign-out, at deactivation, and after its 30 or 90 days; the reset request answers the same for a known and an unknown address; the reset link works once and for one hour, ends the other sessions, and does nothing for a deactivated, withdrawn or invited account; asking for a reset again does not end a link already sent, using one ends the others, and a second request within 5 minutes sends no email; changing the password requires the current one, and the fifth wrong one ends the session; an 11-character password, a 129-character password and a password from the common list are refused; changing the language changes the language of the next page and of the next email. A test over the database shows that passwords, tokens and recovery codes are stored as hashes and that no plain value is stored beside them.
- **Owner actions (36).** An owner-only change made more than 15 minutes after the owner's last accepted code is refused until an authenticator code is entered, and goes through afterwards; a recovery code is not accepted for it, and the fifth wrong code ends the session; reading the practitioners page and the team overview is not refused.
- **People (19–24).** Tests show each action for the caller who may do it and its refusal for callers who may not, following the access matrix in `.ndf/project/testing.md`: kind A for the client summary; kind B for changing the team, resending the invitation and correcting its address; kind C for the client list; kind D for the practitioners page and the team overview; the account routes and the second-step and setup routes as that matrix lists them. Every route refuses a second-step session and a setup session except the routes the Design section lists for each. A removed team member no longer reaches the client, and their membership remains stored with its end date. A team member cannot remove the last active member, also when the two members of a team each remove themself at the same moment; when two members try to remove each other at the same moment, one removal happens and the second request is answered `not_found` (`decisions.md`, entry [2026-12-14][f]).
- **Team overview (25–27).** The overview's response holds only client names, team members and the "no active practitioner" mark. Each owner change writes exactly one log entry. A change that fails writes no entry, and a log entry that cannot be written undoes the change. The owner is answered "not found" on the summary of a client whose team they are not on; after adding themself the summary answers and the client is in their list.
- **Isolation and the log (28–30).** For every data-access module, a test with two organisations proves that the second organisation's rows can be neither read nor changed. A test proves the application's database role is bound by the isolation rules and cannot change or remove a log entry. The identity lookups return one row for their exact key and nothing otherwise. The table of failed sign-in attempts holds only a keyed hash and a time. Nothing but the team-overview changes writes to the log. The schema checks under Design (Data model) pass, and the server's container is given no owner-role secret.
- **Languages (31, 35).** The Dutch and English translation files have identical keys; no test renders a missing key; each email is produced in both languages and contains no text beyond template, name and link.
- **Shell (32–34).** Browser tests at a phone and a desktop width show each role landing on its own start page, and the pages a role may not use are refused by the server. The rendered-output check compares the sign-in page and each role's start page with the concept file on the elements the design marks as binding — font, colours, button, panel and heading everywhere, and the top bar and navigation rail on the practitioner's pages; their layout is not compared, because the concept has no such screens. The app is installable and registers no offline cache. No request leaves the app for a third-party host.

**Verification:** real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), in the extended form that recipe gains with this feature: after the containers report healthy, run the setup command, open the owner's invitation in the mail viewer, set the password and the second step, and sign in. Run once, by hand, on a machine with a Docker daemon.

### Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`:

- Which email service sends the emails on the real host.

Who runs the container check was settled while planning `hosting`: the session that builds that phase on the owner's computer (`decisions.md`, entry [2026-12-10]).

### Assumptions (M+ only)

Load-bearing: if one of these is wrong, the approach changes.

- **Isolation in the database works through the chosen data-access library.** Row-level security keyed on a per-transaction setting must hold when requests share a pool of database connections, without one request's organisation leaking into another. Confirmed by the Research probe.
- **Sign-in, the second step, invitations and password reset can be built to these requirements** with an established library or with a small amount of our own code, without weakening Key rule 1's identity lookups. Research found the library examined cannot; the design builds on our own code.
- **The session mechanism chosen now still works for the later app-store app**, which uses the same API. Research found a cookie alone will not. The owner ruled that the way a packaged app sends its session is added by the app-store feature; what this feature keeps is a session the server stores and can end (`decisions.md`, entry [2026-12-06][e]).
- **The build environment can run Node.js 24.** Confirmed by the Research probe; its default is Node.js 22.
- **The owner can run Docker on their own machine** for the container check.
- **Lists stay small.** With at most 3 practitioners and about 10 clients, no list in this feature needs paging or search.

Decisions from Clarify:

- *Locked (the owner):* the owner's team overview and its log (S21 in `docs/01-product-definition.md`); the second step for practitioners (S6); one owner with the rights in S5; Docker containers for an Ubuntu 24.04 host (S20).
- *Discretionary:* session lengths, recovery codes, the owner's reset, one email address per account, the local mail viewer and limiting repeated wrong passwords stood without objection when put to the owner, who later confirmed the 90 days, the 30 days and the 12 characters against the guidance Research found; the exact limit and the remaining details in requirements 6 to 18 are the planner's. All are recorded in `.ndf/active/foundation/decisions.md`.
- *Deferred:* the email service for the real host, in `open-questions.md`. Who runs the container check, deferred here, was settled while planning `hosting` (`decisions.md`, entry [2026-12-10]).

### Research findings (when Research ran)

Taken on 2026-12-06 against Node.js 24.23.0, PostgreSQL 16.15 and the package
versions named in each line. "Probe" means run this session in a throwaway
directory or database outside the repository, removed or dropped afterwards.

By phase: the findings on containers, Compose, the proxy, backup and installing bear on `hosting`; those on sign-in building blocks, sessions, passwords, the second step and links on `sign-in`; the rest on every phase.

**Environment**

- Node.js 24.23.0 downloads from nodejs.org and runs in the build environment, whose default is Node.js 22.23.5; `nvm` is present. (Probe: downloaded the linux-x64 archive and ran `node -v`.)
- PostgreSQL 16.15 is installed and starts with `pg_ctlcluster 16 main start`. The Docker client is installed and no daemon runs. (Probe.)
- `docker compose config -q` (Compose 5.7.1) validates a Compose file without a daemon: it caught an unknown key, an undefined service and a missing required variable. (Probe by the structure research.)

**Isolation in the database**

- With drizzle-orm 0.45.4 and pg 8.23.1, a policy `organisation_id = nullif(current_setting('app.organisation_id', true), '')::uuid` with the same `WITH CHECK`, and `select set_config('app.organisation_id', $1, true)` as the first statement inside `db.transaction`, kept two organisations apart across 200 interleaved transactions on a 2-connection pool: 0 leaks, and the setting read `''` on every pooled connection afterwards. Outside a transaction the application role read 0 rows and its insert was refused. Inserting a row for the other organisation and moving an own row to it were refused; updating and deleting the other organisation's rows affected 0 rows. (Probe.)
- `FORCE ROW LEVEL SECURITY` binds the table owner too: the owner's insert without the setting was refused. Without `FORCE` the owner role reads and writes all rows. (Probe.)
- A plain `SET` of the setting leaked into the next transaction on the same connection; the transaction-local form did not. (Probe by the pitfalls research.)
- drizzle-kit 0.31.11 `generate` emits `ENABLE ROW LEVEL SECURITY` and `CREATE POLICY … TO <role>` from `pgPolicy`, `pgRole(...).existing()` and `.enableRLS()`. It emits no grants, no `FORCE` and no role creation. Grants written in a custom migration and applied by drizzle's migrator as owner left the application role unable to delete, and unable to update an audit-log row. (Probe by the structure research.)
- A `SECURITY DEFINER` SQL function owned by the owner role, with `SET search_path = pg_catalog, pg_temp`, `LIMIT 1` and execute revoked from PUBLIC, returned one row for the exact email address of either organisation to the application role with no organisation set, and nothing for `%`, an unknown address or null; a shadowing temporary table changed nothing. With `FORCE` on the table the function returned nothing. (Probe by the structure research.)
- A duplicate email address raises the same unique-violation error (23505) whether the existing row is in the caller's organisation or another, and the error shows no key value to the application role. (Probes by both researches.)
- Unique and foreign-key checks, and `TRUNCATE`, are not subject to policies. (PostgreSQL 16 documentation, "Row Security Policies".)

**Sign-in building blocks**

- better-auth 1.7.29 stores session tokens in plain text with no option to hash them (`createSession` and `findSession` in its `db/internal-adapter`; probe: the client's token equals the stored one), and its recovery codes can be stored plain or encrypted but not hashed (`plugins/two-factor/backup-codes`). Both conflict with requirement 17.
- In the same version: a correct password answers differently from a wrong one before the second step (probe; conflicts with requirement 12); session lifetime is one global setting; the rate limiter counts per IP address and path, and the two-factor lockout per account, so unknown addresses are not counted (conflicts with requirement 13); its Drizzle adapter takes one fixed database handle with no per-request context, so its tables cannot sit behind the per-transaction setting. Its organisation invitations need a signed-in user. (Source read by the sign-in research.)
- `@node-rs/argon2` 2.2.2 hashes and verifies on Node.js 24; Node.js 24 also has a built-in `crypto.argon2` (added in 24.7.0) that returns raw bytes. `otplib` 13.6.0 produces codes another implementation accepts. (Probe and Node.js 24 documentation, by the sign-in research.)

**Project structure**

- TypeScript 7.0.2's `tsc` is a native binary. A root `tsconfig.json` with `files: []` and `references`, each package `noEmit` without `composite`, type-checks the whole workspace with `tsc -b` and writes only a build-info file. (Probe.)
- The shared package can be consumed as source — `exports` pointing at `./src/index.ts`, `.ts` import extensions, `erasableSyntaxOnly` — by `tsc`, Vitest 5.1.2, `vite build` (Vite 8.4.1) and plain `node` running the server's TypeScript entry file. Node.js refuses to strip types from files under `node_modules`, so the server's container image must keep the workspace layout. (Probe.)
- Vitest 5.1.2 `test.projects` separates a unit project (node), a web project (jsdom) and an integration project with its own `globalSetup`; running only the first two started no database setup. `VITEST_POOL_ID` runs from 1 to the worker count and is reused across files. Cloning a migrated template database three times took 57 ms. (Probe.)
- Hono 4.13.23 catches a handler's error inside its compose step and sets `c.error`, so a middleware's `await next()` resolves: a middleware that wraps the request in a transaction committed a throwing handler's insert, and rolled it back only when it threw after `next()` on seeing `c.error`. A streamed response body ran after the commit, and a database handle kept from an ended transaction read another organisation's row during that organisation's transaction. `app.request()` runs the app without a server. (Probe and Hono source `compose`.)
- An owner-role `pg_dump` restored into an empty database reproduced rows, policies, grants and functions; a dump as the application role failed. The roles must exist before a restore (not probed). Scripts that read only the standard connection variables work against a plain PostgreSQL. (Probe.)
- i18next 27.2.11 `createInstance()` with `initAsync: false` rendered both languages synchronously in Node.js from shared JSON files; `saveMissing` with a throwing `missingKeyHandler` threw on a missing key in Node.js and in a React render. (Probe.)

**What the documentation says, as read by the pitfalls research**

- Sessions: OWASP's Session Management cheat sheet asks for a `__Host-` prefixed, `Secure`, `HttpOnly`, `SameSite` cookie, a new token at sign-in and again after the second step, and only a hash of the token stored. Hono's CSRF middleware does not check JSON requests. NIST SP 800-63B-4 asks for re-authentication after 30 days for password-only sessions and more often for sessions with a second step; the page was read only in part. The owner was told and kept 90 days for clients and 30 for practitioners (`decisions.md`, "The owner keeps the session lengths and the password minimum").
- Passwords: OWASP and NIST call passwords under 15 characters weak when there is no second step, which is the client's case. The owner was told and kept 12 characters (same decision).
- Second step: OWASP's Multifactor cheat sheet and RFC 6238 ask for the secret to be encrypted with a key kept outside the database, a code to be refused once it has been accepted, one time step of drift either way, and failures to count toward the limit.
- Links: OWASP's Forgot Password cheat sheet asks for random tokens stored as hashes with an expiry, links built from a configured address and never from the request's host, the same message and timing for unknown addresses, and that a reset keeps working while sign-in is blocked.
- Later app-store app: Capacitor 9 serves the app from `capacitor://localhost` or `https://localhost`, and iOS blocks third-party cookies by default, so a cookie alone will not carry a session from that app to the API.
- Installing: Chrome needs HTTPS and a manifest with a name, 192 and 512 pixel icons, a start address and a display mode, and no service worker (MDN, web.dev). iOS has no requirements; an installed app there keeps its own storage, and links in emails open the browser, so an invitation is completed in the browser and the person signs in again in the installed app (firt.dev, a third-party page).
- Containers: the official `postgres:16` image keeps its data at `/var/lib/postgresql/data` and reads a password from a file; Compose can pass secrets as files and order start-up on health and on a one-shot service finishing; Caddy obtains certificates for a domain name; for a local address it serves HTTPS with a certificate of its own that browsers do not trust, unless the site address is written with `http://` (Caddy documentation, "Automatic HTTPS", read by the library review of the design — an earlier reading here said it serves none). The image's first-start phase answers only on a local socket, so a health check must ask over the network address (the image's entrypoint script, same review). PostgreSQL logs a failing statement without its values by default.
- Passwords, read on 2026-12-06: OWASP's Password Storage cheat sheet gives "a minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism" for Argon2id; its Authentication cheat sheet says to block common and previously breached passwords and to allow at least 64 characters.
- drizzle-orm 0.45.4 puts the failing statement and its parameter values into its error message (probe: the refused inserts in the isolation probe printed them).

**Not verified**

- Whether the Caddy configuration is valid: running a downloaded Caddy was not possible in the build environment.
- That the transaction-local setting is safe behind a connection pooler in transaction mode; none is planned.
- How a Capacitor web view treats `SameSite` cookies beyond the documented iOS block.

### Impact analysis (brownfield only)

No application code exists. The feature changes these existing files:

- `.claude/hooks/pre-commit-tests.sh` — its `FAST_TESTS` array is set (requirement 4).
- `.claude/hooks/hooks.config.sh` — `NDF_SOURCE_ROOTS` is set to the project's top-level source directories (requirement 4).
- `CLAUDE.project.md` — the opening paragraph and the Verification note (requirement 4); Key rule 1 gained the failed-attempt table and the owner role's uses with the design.
- `.ndf/project/testing.md` — the access matrix gained the account, second-step and setup routes and the schema checks with the design; the container check recipe gains the first-start steps, and a recipe's `unproven` marker changes when a task runs it.
- `.ndf/project/conventions.md` — the domain word list gains this feature's words (done with this spec); the error set, the transaction rule and the clock rule were made exact with the design.

No existing test covers any of them. `Names searched:` `pre-commit-tests.sh`, `hooks.config.sh`, `CLAUDE.project.md`, `testing.md`, `conventions.md` — None: the feature has no earlier decisions or open questions.

## Design

What the four phases share: the architecture, the module map, the data model,
the contracts between modules, and every decision that bears on security.
Screen-by-screen and endpoint-by-endpoint detail belongs to each phase's own
design.

### Approach options considered (M+ only)

**Sign-in.**
*Chosen: our own code on small, focused libraries.* The spec's rules are unusual enough (invitation-only accounts, a second step for one role only, hashed session tokens and recovery codes, a limit that treats unknown addresses like known ones) that they would be our code in any case; writing them directly keeps each rule in one tested place.
*Rejected: the `better-auth` library.* Research found it stores session tokens in plain text and cannot hash recovery codes (requirement 17), cannot apply the limit of requirement 13, and needs its tables outside the per-organisation database context. Meeting the spec would mean forking it or wrapping most of it.

**Isolation.**
*Chosen: row-level security in PostgreSQL plus a restricted application role, with identity lookups as narrow database functions.* Key rule 1 requires it, and the research probe showed it holds under shared connections.
*Rejected: filtering by organisation in application code only.* One forgotten filter would leak across organisations, and nothing below the code would stop it.
*Rejected: `FORCE ROW LEVEL SECURITY` on every table.* It also binds the owner role; research showed the identity functions then return nothing, and the test factories and the backup rely on the owner role seeing all rows.

**Sessions.**
*Chosen: an opaque random token, stored only as a hash, carried in a cookie.* The server can end it at any time, which requirement 14 needs.
*Rejected: a signed token the server does not store (a JWT).* It cannot be ended at sign-out or at deactivation without a server-side list.
*Rejected for now: also accepting the token from a request header, for the later app-store app.* Two design reviews called it unused and half specified, one argued for keeping it, and the owner ruled that it waits for the app-store feature (`decisions.md`, entry [2026-12-06][e]). The stored, endable session is what keeps that feature an addition and not a rewrite.

**Transactions.**
*Chosen: each route handler opens the organisation's transaction itself, through one helper, and sends email after the helper has returned.* A thrown error rolls back by ordinary means, and "after the commit" is simply the next line.
*Rejected: a middleware that wraps every request in a transaction.* Research showed that in Hono a failing handler's writes are then committed unless the middleware inspects `c.error`; it also leaves a route no point after the commit at which to send an email.

**Serving.**
*Chosen: one reverse proxy (Caddy) that serves the built web files and forwards `/api` to the server*, so web app and API share one origin and the cookie needs no cross-site handling.
*Rejected: the server also serving the web files.* It ties static file serving and HTTPS to the application process for no gain.

### Approach

A pnpm workspace with three packages. `apps/api` is a Hono server that owns every rule: a route for a signed-in user opens one database transaction bound to that user's organisation, and reaches client data only through an authorisation step that hands out a scope the data-access functions require. `apps/web` is a React single-page app that renders what the API returns and decides nothing. `packages/shared` holds the request and response schemas and the translation files both sides use. PostgreSQL enforces organisation isolation itself; the server connects with a role those rules bind. Docker Compose packages the three plus a proxy; the same files run locally and on the host.

**Phases.** The feature is built in four phases, each a slice that runs and is tested on its own. The requirement numbers say where each requirement is mainly built; a phase's own spec is exact about it.
- `skeleton` — the workspace, the tooling and the five commands; the database roles, the isolation pattern and the schema checks, proven on the first table, `organisations` (`decisions.md`, entry [2026-12-06][g]); the server's request handling — errors, the request log, the body limit, the cross-site request check, its settings and the route helper — with the health check as its one route; the web app's shell in two languages; the project's own records (requirements 1, 4, 28, 31 and the parts of 2 and 33 that need no account).
- `sign-in` — the setup and owner-recovery commands, accounts and invitations, sign-in with the second step, sessions, password reset and change, the limits, the emails (requirements 5 to 18, 35, and the re-confirmation of 36). The routes and screens that act on someone else's account — requirements 8, 10, 11 and 18, and deactivation in 14 — are built with `people-and-teams`; this phase builds the services beneath them that the host commands need (`decisions.md`, entry [2026-12-07]).
- `people-and-teams` — practitioners, clients, treatment teams, the owner's team overview and the app's log, the screens each role lands on (requirements 19 to 27, 29, 30, 32, 33, and the owner-change rule of 36), and the routes and screens that act on someone else's account (requirements 8, 10, 11 and 18, and deactivation in 14).
- `hosting` — the containers and Compose files, the proxy, backup and restore, the hosting guide, installability, and the extended container check (requirements 2, 3, 34 and the close-level verification).

### Module decomposition (M+ required; S collapses to one sentence)

- **Modules:** all new.
  - `packages/shared` — Zod schemas for every request, response and the error envelope; the Dutch and English translation files; the translation setup both sides use. Exports schemas, inferred types, the two language resources and `createTranslator(language)`. Depends on Zod and i18next only.
  - `apps/api/src/db` — the Drizzle schema, migrations (including policies, grants and the identity functions), the application pool, `inOrganisation`, the identity lookups, and the failed-attempt store. Depends on nothing else in the server.
  - `apps/api/src/http` — the building blocks of the Hono app: the middleware chain (request id, the `no-store` header and logging, body limit, the cross-site request check, session resolution with its session-kind gate), the single `onError`, the helper with which a routes file declares its routes and the session kind each accepts, and the health route. Depends on `db`, `access` and, for the mailer's type in the handlers' dependencies, `mail`; it imports neither `accounts` nor `people`.
  - `apps/api/src/errors.ts`, `apps/api/src/config.ts`, `apps/api/src/log.ts` and, from the `sign-in` phase, `apps/api/src/clock.ts` and `apps/api/src/background.ts` — the typed errors, the server's settings, the log function, the injected clock and the queue for work after a response. They belong to no module, import none, and any module may import them; the one exception is `background.ts`, which imports `log.ts` (`decisions.md`, entry [2026-12-10][p]).
  - `apps/api/src/app.ts` — the composition root: it builds the app from `http` and mounts the routes that `accounts` and `people` export. Nothing imports it except the server's entry file and the tests.
  - `apps/api/src/access` — the authorisation module: `Actor`, `authorise` and the scope classes, and the one query that says who is an active member of whose team; since `sign-in` also the rules on a session's use and lifetime (`session.rules.ts`) and the token helpers (`tokens.ts`), which `http` and `accounts` both need. Depends on `db`.
  - `apps/api/src/accounts` — accounts and their states, invitations, sign-in, the second step, sessions, password reset. Owns the tables `accounts`, `invitations`, `password_resets`, `second_step_links`, `sessions`, `recovery_codes`. Depends on `db`, `access`, `mail`, and on `http` for the route helper.
  - `apps/api/src/people` — practitioners, clients, treatment teams, the owner's team overview. Owns the table `team_memberships` for writing. Depends on `db`, `access`, `audit`, on `http` for the route helper, and on `accounts` (to create an invited account and its invitation); `accounts` never depends on `people`.
  - `apps/api/src/audit` — the audit log (the app's log): one function that appends an entry. Depends on `db` and `access`.
  - `apps/api/src/mail` — the mailer interface and its implementations. The wording of the three emails comes from the shared translation files (Key rule 6). Depends on `packages/shared`.
  - `apps/api/src/cli` — the setup and owner-recovery commands and the migration runner. The only module that may use the owner database role.
  - `apps/api/test-support` — factories and database helpers for tests; uses the owner role to insert, and is not part of the server.
  - `apps/web/src` — the app shell (layout, navigation, language, session state), one folder per screen under `screens/` (the sign-in screens, clients, practitioners, the team overview, client home, settings; `screens/team/` holds what two of them share), the API client, the style tokens, and the web manifest with its icons (requirement 34: a name, 192 and 512 pixel icons, a start address and a display mode; no service worker).
  - `e2e` — the Playwright tests for the critical paths.
  - `deploy` — container definitions, Compose files, proxy configuration, environment example, backup and restore scripts, the hosting guide.
- **Abstraction layers:** in `accounts` and `people`: routes (`*.routes.ts`) → services (`*.service.ts`) with pure rules in `*.rules.ts` → data access (`*.data.ts`), called downwards only, as `.ndf/project/conventions.md` (Server structure) requires. `access` has the same shape: `access.rules.ts` and `membership.data.ts`. `http`, `audit`, `mail` and `db` are infrastructure. A test over the server's imports enforces the module directions listed above, that only `cli` imports the owner pool, that no routes or services file imports the application pool directly, that an `OrganisationRef` is made only in the `db` files allowed to, and that the organisation setting is written only in `db`. Test files beside the source are exempt from the directions and from the last two of these.
- **Module contracts:** given under *Components and interfaces*.
- **Data flows:**
  - A signed-in request: cookie → session resolution (identity function) → `Actor` → route reads and validates input → `inOrganisation` opens the transaction → `authorise` → a refused input is answered here, only to a caller `authorise` allowed (an owner route's helper has answered a caller who is not the owner before the handler reads anything; `phase-people-and-teams/design.md`, Answers for refused actions) → service → data access → the transaction commits → the route sends any email → response built from a shared schema.
  - A public request (sign-in, accepting an invitation, password reset): input → identity function by exact key → `inOrganisation` for the organisation that lookup returned → service.
  - A host command: runs in its own short-lived container as the owner role and calls two service functions that only `cli` can call, and after their transaction the service's two helpers that send the invitation and clear the owner's failed attempts.

### Proportionality (every design)

- **Surface area shipped:** about 100 to 130 files: roughly 50 in `apps/api` (9 tables, about 30 routes), 35 in `apps/web` (12 screens), 6 in `packages/shared`, 8 browser tests, 12 deployment files, and the root configuration.
- **Failure mode prevented:** a person reading or changing data that is not theirs to reach — another organisation's, another team's client's, or a record nobody may alter. Concretely: a later feature's route that forgets a check must still be unable to return another organisation's rows (the database refuses), and cannot call a data function about a client without a scope that only the access step hands out.
- **Cost-vs-value justification:** the feature is large because it carries the cost of every later feature's safety once. The alternative — a thin sign-in now and access rules added per feature — spends less here and puts the highest-consequence code into ten places written at ten different times. Three parts are larger than a minimal sign-in would need and are kept on purpose: the two-role database setup with identity functions (it is what makes Key rule 1 true rather than conventional), the scopes and the schema checks (they turn "remember to check" into a failing test or a type error), and the hosting files (the owner asked for everything needed to host, and a backup that has never been restored is not a backup). Three safeguards were added after review and are small for what they prevent: a fresh code for owner changes (one column and one check, against a stolen owner session adding itself to every team), the common-password list (one file and one comparison, for clients who have no second step), and a cap on simultaneous password checks (one counter, against the server being kept busy hashing). Accepting sessions from a request header was left out as not yet earning its place.

### Description (every design)

The project holds no code yet, so this stage writes the system map itself.

- `architecture.md` (new, written with this design) — the map: one part per module, how they connect, where state lives, deployment, what is deliberately absent. The close brings it in line with the shipped code.
- `architecture/data-isolation.md` (new) — the cross-cutting isolation contract: the roles, the policy shape, `inOrganisation`, the identity functions, the failed-attempt store, the schema checks.
- `architecture/access.md` (new) — the authorisation module: the actor, the scopes, session kinds, the owner-only paths, the "not found" rule.
- `architecture/accounts.md` (new) — account states, the session model, the second step, the token rules.

The close writes the three pages from the shipped code; a part with less to say stays in its map entry. The `people-and-teams` phase added a fourth, `architecture/people.md` (declared in that phase's `design.md`).

### Components and interfaces
<!-- The interface contract here is also carried under "## Module decomposition → Module contracts" above; a signature/contract change must update BOTH sections. -->

**Database access (`apps/api/src/db`).**
- `inOrganisation(source, fn)` opens a transaction on the application pool, runs `select set_config('app.organisation_id', <id>, true)` as its first statement, and calls `fn(ctx)`. It commits when `fn` resolves and rolls back when it throws. `source` is an `Actor`, a pending session or the result of an identity lookup — never a bare id — so a signed-in route cannot name an organisation other than its caller's. Each carries it as a property named `organisation`, holding an `OrganisationRef` — a value that only the `db` module makes; tests obtain one through `apps/api/test-support`. A route calls it once; nothing else opens a transaction on organisation data. A handler that never calls it has no `ctx` and can reach no data function.
- `ctx.tx` is the Drizzle transaction handle. Reading it after the transaction has ended throws; research showed a kept handle can otherwise read another organisation's rows.
- Identity lookups run on the pool, outside any organisation: `identity.accountByEmail`, `identity.sessionByTokenHash`, `identity.invitationByTokenHash`, `identity.passwordResetByTokenHash`, `identity.secondStepLinkByTokenHash`. Each wraps one database function that returns at most one row for the exact key, and only the columns its caller needs: the session lookup returns the actor's fields and the session's kind, expiry, end and the time a second-step code was last accepted on it; each lookup returns its row whatever its state, and the caller judges that with the injected clock (`phase-sign-in/design.md`, Database); only the account lookup returns the password hash, and no lookup returns the encrypted second-step secret, which a service reads inside the organisation's context (`phase-sign-in/design.md`, Database).
- `attempts` — the failed-attempt store (see *Sign-in*). It runs on the pool in its own short transactions, never inside an organisation's, so a failed request cannot roll its record back.
- Every rule about time takes the current time from an injected clock, including the time step of an authenticator code and the time recorded for a failed attempt. No SQL calls `now()` to decide a rule; expiry is compared in code or with a time passed as a parameter. Tests move the clock.

**Session resolution and the session-kind gate (`apps/api/src/http`).** The middleware reads the token from the cookie, hashes it and calls `identity.sessionByTokenHash`. A session that is ended, expired, or belongs to an account that is not active yields nothing. It then applies one default-deny rule: a route receives an `Actor` only for a `full` session, unless the route is registered as accepting another kind. Resolution is a handler on every path; the rule is applied where the route helper wraps a route's own handler, before that handler runs, so a route still cannot be registered without it (`decisions.md`, entry [2026-12-10][p]).
- `full` — lasts 30 or 90 days from sign-in (requirement 14).
- `second_step` — created after a correct password for a practitioner with a confirmed second step; lasts 10 minutes; accepted only by the second-step route and sign-out.
- `setup` — created for a practitioner who has no confirmed second step, only when they accept their invitation or open a second-step setup link; lasts 30 minutes; accepted only by the setup routes and sign-out. A correct password for such a practitioner creates no session: it sends that link (`decisions.md`, entry [2026-12-07][b]).
- Moving from `second_step` or `setup` to `full` ends the old session and issues a new token. When that happened by an authenticator code, the new session records the time; when it happened by a recovery code, it does not.
- `Actor` is a class whose instances only this middleware creates. `authorise` accepts only an actor from a `full` session.
- The cookie: named with Hono's `host` prefix option, `Secure`, `HttpOnly`, `SameSite=Lax`, path `/`, with a lifetime matching the session.
- Public routes are not gated by a session cookie, so someone holding a `second_step` session can still start sign-in again; a public handler is handed no session, and sign-in reads the request's only to end the session it names (`phase-sign-in/design.md`, Session resolution and the gate). One thing reaches them all the same: resolution runs before the route is known, so a request that carries a well-formed cookie costs one lookup on any path, and when that lookup fails the request is answered `unexpected` on any route, a public one included.
- A test calls every registered route that is not public with a `second_step` and with a `setup` session and expects a refusal everywhere except the routes listed above.

**The cross-site request check (`apps/api/src/http`).** Every request that is not a GET or HEAD — public routes included — is refused unless its content type is `application/json` and its `Origin` equals the configured public address, or, when `Origin` is absent, `Sec-Fetch-Site` is `same-origin`. `Origin: null` never matches. Hono's own CSRF middleware is not used because it does not check JSON requests. The server sends no cross-origin headers.

**Configured public address.** One setting, `PUBLIC_BASE_URL`, is the only source for the links in emails and for the origin comparison above. Nothing is derived from the request's `Host` or forwarded headers.

**`authorise` (`apps/api/src/access`).** The one place access is decided. Each function returns a scope or throws a typed error.
- `authorise.client(ctx, actor, clientId)` → `ClientScope` carrying `clientId` and `viewer` (`team` or `self`). Succeeds for an active team member and for the client themself; anything else throws "not found".
- `authorise.clientAsPractitioner(ctx, actor, clientId)` → `ClientTeamScope`. It calls the same membership check and adds one rule: the client themself gets "not allowed".
- `authorise.practitioner(actor)` → `PractitionerScope`; a client gets "not allowed".
- `authorise.owner(actor)` → `OwnerScope`, for reading; any other signed-in user gets "not allowed".
- `authorise.ownerChange(actor, clock)` → `OwnerChangeScope`, for changing: the same check, plus a fresh second step (see *Owner actions*). Every owner-only service that writes, and `appendAuditEntry`, takes an `OwnerChangeScope`, so a route cannot change something on a scope meant for reading.
- The membership rule lives once, in `membership.data.ts`: "is this practitioner an active member of this client's team", and "the clients of this practitioner". The client list uses the second; no other module writes a team condition.
- A scope is a class that only `access` can construct. A data function about one client takes the client id from the scope, or from a value made from one (a locked client row, or a client just created) — never from a separate argument — so a route cannot authorise one client and act on another. The exceptions are named: the owner's team change from the team overview, which reaches a client without team membership, takes the owner's team target, the `OwnerChangeScope` together with the client's id, and locking the client's row checks that the id is a client of the organisation; the membership check itself; and the account services that serve either role, which take an account id that comes only from a scope or from the check that an id is a practitioner of the organisation (`phase-people-and-teams/design.md`, Access). A test over the source fails on a type cast to a scope class and on a scope constructed outside `access`. Being the owner does not satisfy `authorise.client`.

**Owner actions (requirement 36).** A `full` session stores when an authenticator code was last accepted on it. An owner-only route that changes something is refused with `second_step_required` when that was more than 15 minutes ago, or never; the web app then asks for a code, posts it to the re-confirmation route, and repeats the request. Only an authenticator code counts, not a recovery code: an owner who signed in with a recovery code gives an authenticator code at re-confirmation before changing anything, or, without their authenticator, has their second step reset by `owner-recovery`. Reading the practitioners page and the team overview does not require a fresh code. The re-confirmation route is the one owner-only route that is not a GET and still uses `authorise.owner`: it is how a fresh code is given, so it cannot require one, and it writes only to the owner's own session. A test calls every other owner-only route that is not a GET with a stale session and expects `second_step_required`; the re-confirmation route has tests of its own — a correct code makes the session fresh, a wrong code counts toward the fifth, a recovery code is refused and counted like one, without being used up, and a caller who is not the owner is "not allowed".

**Checks made on a signed-in session.** The re-confirmation route checks an authenticator code, and the change-password route checks the current password. Neither uses the per-address limit, because anyone can fill that from the public sign-in screen and would then block the owner. Each wrong answer is counted on the session itself — one count for both checks, raised by one atomic update under a lock on the session row — and the fifth ends the session; only a correct authenticator code sets the count back to zero, so a correct current password cannot be used to keep guessing codes. A wrong answer is not an error inside the transaction: the service records it — and ends the session at the fifth — and returns the outcome; `inOrganisation` commits; the route then throws the error. The route still opens one transaction, and nothing is rolled back that should stay. An authenticator code is consumed by the same conditional update as at sign-in.

**Sign-in (`apps/api/src/accounts`).**
- The address is trimmed and lower-cased. `address_hash` is an HMAC of it under a key of its own.
- Before verifying anything, one short transaction on the pool, at the default isolation level, takes a transaction-scoped advisory lock for the address hash in a statement of its own — the `sign-in` phase's research measured that a lock taken inside the same statement as the count lets concurrent requests past the limit — then removes every attempt in the table that is 15 minutes old or older, counts the remaining ones for this address, and — if there are fewer than 5 — records this attempt. With 5 or more the request is refused as `too_many_attempts` and nothing is recorded, so a block cannot be extended by hammering.
- The password is then verified, outside any transaction. An unknown address, and an account that is not active, are verified against a fixed dummy hash with the same parameters and answered exactly as a wrong password.
- When the password turns out correct, the row this request recorded is removed, so only failures stay counted. A client then gets a `full` session, and the address's remaining attempts are removed. A practitioner with a confirmed second step gets a `second_step` session, and the address's earlier failures stay. A practitioner without one gets no session: a second-step setup link is emailed (`decisions.md`, entry [2026-12-07][b]), and the address's earlier failures stay.
- At most 4 password verifications run at a time; a request that would be the fifth waits briefly and is then refused. This bounds how busy anyone can keep the server hashing, without trusting any address a request claims to come from.
- The second-step route runs the same record-first step for the account's address before checking the code, and removes its own row when the code is correct, so wrong codes count toward the same limit and the block applies to it too. An address's attempts are removed only when a `full` session is created, when a password reset completes, and by the owner-recovery command for the owner's address.
- An authenticator code is accepted through one conditional update (`… where second_step_last_counter < <step> returning`), and a recovery code through one (`… where used_at is null returning`), so the same code cannot be accepted twice by two requests at once.
- Second-step setup is refused when the account already has a confirmed second step.

**Links (`apps/api/src/accounts`).** Invitation, reset and second-step setup tokens are 32 random bytes, stored as SHA-256 hashes. The link is `PUBLIC_BASE_URL` plus a page path with the token in the URL fragment; the page posts the token to the API, so it reaches no proxy log and no referrer. Looking at an invitation never uses it up. Using a link is one conditional update in the same transaction as the password change, and for an invitation also requires the account to be `invited`. Resending and correcting an address require the same. A reset link works only for an `active` account. Using one, or changing the password, ends the account's other reset links and its other sessions; a new request does not end earlier links, so nobody can cancel the link a user is holding by asking for another. A request for an address that was sent a reset link in the last 5 minutes sends nothing and changes nothing. A second-step setup link lasts one hour, works only for an `active` practitioner without a confirmed second step, and gives a `setup` session; using one ends the account's other setup links; a sign-in within 5 minutes of the last one sends none, and a later one makes a new link that ends the earlier ones — unlike a reset link, which a stranger can ask for, a setup link is made only after a correct password, so nobody without the password can cancel the one a person is holding; someone with the password can, once in 5 minutes, which the owner's ruling accepted (`decisions.md`, entry [2026-12-12][a]). A password reset or change ends the account's open setup links with its reset links.

**Emails.** A service returns the message to send; the route sends it after `inOrganisation` has returned. For an invitation the route awaits the send and reports `emailSent: true` or `false` in an otherwise successful response; the web app then offers "resend". For a password-reset request the route answers first and does everything else afterwards in the background — the lookup, the 5-minute check, the new link and the send — and a failure is only logged, so the response's content and timing do not depend on whether the address is known; this background work runs through a small queue the server drains before it stops. A second-step setup link is sent in the background too after a correct password: the link itself is made inside the sign-in's transaction, and only the send is queued. Emails are plain text.

**Mailer (`apps/api/src/mail`).** `send({ to, toName, template, language, link })`. Implementations chosen by configuration: SMTP (the mail viewer locally, a real service on the host); a file-backed fake for tests, which the browser tests read links from. The server and the host commands refuse to start with the fake in production, which the required setting `APP_ENV` declares; in production an SMTP connection must use TLS (`decisions.md`, entry [2026-12-07][c]).

**Audit log (`apps/api/src/audit`).** `appendAuditEntry(ownerChangeScope, ctx, entry, now)` inserts one row, taking the actor and the organisation from the scope and the time from the injected clock. `entry` is `{ action, clientId, subjectId }` for the two actions this feature defines, `team_member_added` and `team_member_removed`, whose fields are the same; the feature that adds an action with other fields makes it a union keyed by `action` (`decisions.md`, entry [2026-12-14][h]). It is called only from the owner's team change, inside the same transaction as the change.

**Team changes (`apps/api/src/people`).** Both the member's and the owner's team change first lock the client's account row (`select … for update`), then check and write — the writes take only the value the lock returns, so two requests cannot each remove the other's last colleague.

**Error envelope (`packages/shared`).** `{ error: { code, message } }` as a Zod schema. Codes: the five in `.ndf/project/conventions.md` (`not_signed_in` 401, `not_found` 404, `not_allowed` 403, `invalid_input` 400, `conflict` 409) and eight this feature adds because the user must be told them apart: `sign_in_failed` (401), `too_many_attempts` (429), `link_invalid` (400), `email_unavailable` (409), `second_step_required` (403), `code_not_accepted` (400), `current_password_wrong` (400), `password_too_common` (400) — the last three added with the `sign-in` phase (`decisions.md`, entry [2026-12-07][a]). An error that is none of these is answered with the generic `unexpected` (500), which the shared schema also lists. Errors are thrown, never returned as a response by a handler, and mapped in one `app.onError`; the request id handler puts the id header on every answer, the error answers included, after the handler has answered.

**Logging (`apps/api/src/http`).** One line per request: method, route pattern, status, duration, and a request id the server generates itself. Never a path with its query, a header or a body. An error is logged by its class and code; a database error's message is never logged, because the research probe showed Drizzle's error message carries the statement and its parameter values.

**Limits (`apps/api/src/http`).** A body limit on every route; a password longer than 128 characters is refused as invalid input. There is no limit per client address: behind some container networks every client appears under one address, and a limit keyed on it would then block everyone. The cap on simultaneous password verifications above is the protection instead; requests for a password reset take no such slot, and what bounds them is the size of the queue their work runs on (`decisions.md`, entry [2026-12-12][g], point (4)).

**Routes and their access-matrix kind** (kinds as in `.ndf/project/testing.md`, Access matrix):

| Routes | Kind |
|---|---|
| sign in; inspect and accept an invitation; open a second-step setup link; request and complete a password reset; health | public |
| second step | a `second_step` session only |
| start and confirm second-step setup | a `setup` session only |
| sign out; read the kind of the current session | any session, of any kind |
| current user; change language; change password | account route: any `full` session |
| read a client's summary | A |
| add or remove a team member as a member; resend a client's invitation; correct its address | B |
| list my clients; create a client; list active practitioners (id, name and role label only) | C |
| list, invite, resend, correct address, withdraw, deactivate, reactivate a practitioner; reset a practitioner's second step; team overview; add or remove a team member as owner; re-confirm the second step | D |

The owner's team-change routes are separate from the team member's: the first take an `OwnerChangeScope` and the client's id and write the audit entry; the second take a `ClientTeamScope`, so an owner who is not on the team is answered "not found" there. The health route answers only whether the server and its database are up.

**Web app.** An API client that parses every response with the shared schema and maps an error code to a translated message; a session provider that loads the current user once; route guards that only choose what to show (the server refuses regardless). No screen sets HTML from a string. The API client sends the JSON content type on every request that is not a GET, also when it has no body, so the cross-site check accepts it. The authenticator setup code is drawn onto a canvas, and the build inlines no assets, because the content security policy allows no `data:` addresses and is not to be loosened for it. Screens: sign-in, second step, accept invitation, second-step setup with recovery codes, open a setup link, forgot and reset password, client list, client summary with team, practitioners (owner), team overview (owner), client home, settings.

**Host commands (`apps/api/src/cli`).** `setup` (organisation name; owner name, email address, role label, language) and `owner-recovery` (optionally a corrected email address). They call `createOrganisationWithOwner` and `recoverOwner` in `accounts`, which take a `HostContext` that only `cli` can create around the owner pool. They run with `docker compose run --rm cli …`, a service that exists for them, the migration and the backup; of the services that run the application's code, it alone is given the owner role's secret; the restore service, which runs only the restore script, is given it too. `owner-recovery` sends a new invitation when the owner has not set a password yet — to the corrected address if one is given — and otherwise clears the owner's second step, ends their sessions and removes the failed attempts for their address. The command prints what it did; it writes nothing to the app's log, because whoever can run it already controls the database.

**Deployment files (`deploy`).**
- A production Compose file: the database (`postgres:16`, a data volume, no published port); an init script that creates the two roles from secrets files; the one-shot `cli` service on the owner role, used for migration and the two commands; the server (no published port, no owner secret); the proxy (`caddy:2`, ports 80 and 443, a volume for its certificates). The `cli` service has no profile, so the server can wait for its migration run; the hosting guide gives the two commands with the option that runs them without a terminal. The server starts after the migration has completed, and the migration after the database answers on its network address — the image's first-start phase answers only on a local socket.
- The proxy configuration uses separate `handle` blocks: `/api/*` is forwarded to the server with the path unchanged, and everything else is served from the built files with a fallback to the app's entry page. It sets the response headers: a content security policy of `default-src 'self'` with `frame-ancestors 'none'`, strict transport security, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api`. The headers on `/api` are set in the deferred form so the proxy's value wins over anything the server sends. No trusted proxies are configured.
- A local override: the site address is written with `http://`, because Caddy otherwise serves a local address over HTTPS with a certificate browsers do not trust; the mail viewer (`axllent/mailpit`) is added, reachable from the machine itself only.
- Secrets are files outside the repository, listed in `.gitignore`, never build arguments.
- The backup and restore scripts read only the standard PostgreSQL connection variables and a backup directory, so the same scripts run inside the Compose stack and against any PostgreSQL in a test. On the host each runs in a short-lived container started with `docker compose run`: the backup in the `cli` service, as the owner role, writing a file readable by its owner only; the restore in a service of its own, which `docker compose up` never starts, into the empty database the init script makes on a new data volume, where the two roles already exist; it refuses a database that holds tables or a missing role, and it runs as the owner role (`phase-hosting/design.md`, Restore). Afterwards it ends all sessions and open links, since a restored database would otherwise bring old ones back to life. The hosting guide tells how to encrypt a backup before it is copied off the host, and that it may be copied only to storage inside the EU.

**Shared test and setup contracts.** Used by every later feature:
- `pnpm db:test:setup` creates the two roles and migrates four databases for the test workers and one for the browser tests, and makes the backup test's two databases and three check roles (`phase-hosting/design.md`, Tests that run without Docker) (`.ndf/project/testing.md`, Test infrastructure setup); there is no template database (`decisions.md`, entry [2026-12-06][g]). Every test run brings its databases up to the latest migration first. Worker databases are named from Vitest's pool id, which research found reliable in the installed version but undocumented; a worker without a database fails at its start with a clear message.
- `apps/api/test-support` provides the factories (inserting through the owner role), helpers that return an application-role database and the `inOrganisation` source for an organisation, and helpers that sign in as each kind of caller in the access matrix, including an owner whose last code is fresh and one whose last code is stale.
- `pnpm test:coverage` produces the coverage report testing.md asks for.
- `NDF_SOURCE_ROOTS` is `apps|packages|e2e|deploy`, recorded in `.claude/hooks/hooks.config.sh` with this design.
- The README carries the fresh-checkout steps.

**Dependencies, each with its reason.**
- Server: `hono` and `@hono/node-server` (the HTTP framework and its Node.js adapter); `drizzle-orm`, `drizzle-kit`, `pg` (the stack's data access and its driver); `zod`; `@node-rs/argon2` (password hashing — chosen over Node.js's built-in Argon2 because it produces and verifies the standard self-describing hash string, which the built-in leaves us to encode); `otplib` (authenticator codes, with the replay and drift options the design needs); `nodemailer` (SMTP); `i18next`.
- Web: `react`, `react-dom`, `react-router` (screens and their data loading, so no separate data-fetching library), `react-i18next`, `qrcode` (drawing the authenticator setup code in the browser), `@fontsource-variable/figtree` (the concept's font, served by the app itself).
- Tooling: `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `@testing-library/react`, `jsdom`, `@playwright/test`, `@biomejs/biome`.
- Container images: `node:24-slim`, `postgres:16`, `caddy:2`, `axllent/mailpit`.
- One data file: the common-password list, kept in `apps/api/src/accounts` — the entries of 12 or more characters from one public list, compared without regard to capitals. The `sign-in` phase chose SecLists' `xato-net-10-million-passwords-1000000.txt`, published in a repository under the MIT License, whose notice the app carries; whether that licence covers the data was not verified, and the owner chose to go ahead (`decisions.md`, entry [2026-12-07][c]).

### Data model

Every table except `sign_in_attempts` belongs to one organisation: `organisations` by its own `id`, every other by `organisation_id uuid not null`. Each has row-level security enabled, not forced, with the isolation policy from the research probe (`USING` and `WITH CHECK` on the organisation column equalling `nullif(current_setting('app.organisation_id', true), '')::uuid`). Ids are random UUIDs. Times are `timestamptz`.

- `organisations` — `id`, `name`, `time_zone` (default `Europe/Amsterdam`).
- `accounts` — `email` (stored trimmed and lower-cased, with a check that it equals its lower-cased form; one unique index across all organisations), `name` (at most 100 characters, not blank, no control character, line separator or character that turns the direction of text), `role` (`practitioner` | `client`), `is_owner`, `role_label` (`physio` | `strength_trainer` | `technique_analyst`; required for a practitioner, absent for a client), `language` (`nl` | `en`), `state` (`invited` | `active` | `withdrawn` | `deactivated`), `password_hash`, `second_step_secret` (encrypted), `second_step_key_id`, `second_step_confirmed_at`, `second_step_last_counter`. The secret and its key id are set together or not at all; a confirmation and a last accepted step each need a secret, and the step is not negative (`decisions.md`, entry [2026-12-11][g]). One owner per organisation by a partial unique index; `is_owner` only on practitioners by a check. Unique on (`organisation_id`, `id`) and on (`organisation_id`, `id`, `role`), so other tables can reference an account together with its organisation, and where needed its role.
- `invitations` — `account_id`, `token_hash` (unique), `expires_at`, `used_at`, `ended_at`.
- `password_resets` — `account_id`, `token_hash` (unique), `created_at`, `expires_at`, `used_at`, `ended_at`.
- `second_step_links` — `account_id`, `token_hash` (unique), `created_at`, `expires_at`, `used_at`, `ended_at`.
- `sessions` — `account_id`, `token_hash` (unique), `kind` (`full` | `second_step` | `setup`), `expires_at`, `ended_at`, `second_step_at`, `failed_checks`.
- `recovery_codes` — `account_id`, `code_hash`, `used_at`. A code is 16 random characters (80 bits), stored as a SHA-256 hash.
- `team_memberships` — `client_account_id`, `client_role` (always `client`), `practitioner_account_id`, `practitioner_role` (always `practitioner`), `started_at`, `ended_at`, `added_by`, `ended_by`. The two role columns have that value as their default and a check that holds them to it; they exist so the references below can include the role. `ended_at` and `ended_by` are both set or both null, and an end is not before its start; a trigger refuses any update of a membership that has ended. One open membership per pair by a partial unique index. Rows are never deleted.
- `audit_log` — `action`, `actor_account_id`, `client_account_id` (nullable), `subject_account_id` (nullable), `created_at` (written by the server from its clock; the column has no default). The two nullable columns and the open `action` leave room for the export and deletion entries `reports-and-record` adds.
- `sign_in_attempts` — `id`, `address_hash`, `failed_at`, with an index on (`address_hash`, `failed_at`) for the count and one on (`failed_at`) for the removal of old rows. No organisation: it holds a keyed hash of an email address and a time, for known and unknown addresses alike, and nothing that names a person or an organisation.

**References.** Every reference to an account is a composite foreign key that includes `organisation_id`, so a row cannot point into another organisation — foreign-key checks are not subject to the policies. A membership's client reference also includes the role `client` and its practitioner reference the role `practitioner`, through the two role columns. Foreign keys are named in the schema where the generated name would pass PostgreSQL's 63-character limit.

**Roles.** Three database roles. The image's superuser is used only to create databases and roles: by the init script, when a data volume is new, and by the local setup on a developer's machine, which also makes the backup test's databases and check roles (`phase-hosting/design.md`, Tests that run without Docker). The restore runs as the owner role (`phase-hosting/design.md`). The owner role, `herstelcoach_owner` (`NOSUPERUSER`, `NOBYPASSRLS`), owns the tables and the identity functions. The application role, `herstelcoach_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`), owns nothing and is not a member of the owner role. The names are the same on every machine, because the policies name the application role (`decisions.md`, entry [2026-12-06][g]).

**Grants to the application role.** `SELECT` on every table. `INSERT` on every table except `organisations`. `UPDATE` per column: on `team_memberships` only `ended_at` and `ended_by`; on `accounts` every column except `id`, `organisation_id`, `role` and `is_owner`; on `invitations`, `password_resets`, `second_step_links`, `sessions` and `recovery_codes` only their `used_at`, `ended_at`, `second_step_at` and `failed_checks` columns; none on `audit_log` or `organisations`. `DELETE` only on `recovery_codes` and `sign_in_attempts`, neither of which is part of a client's record. `TRUNCATE` on nothing. `EXECUTE` on the five identity functions, revoked from `PUBLIC`. The identity functions have a fixed `search_path` of `pg_catalog, pg_temp` and name their tables with the schema. Tables, keys, checks and policies are defined in the Drizzle schema, which is the one source for them; grants, revokes, the identity functions, the trigger on `team_memberships`, and any index the schema cannot express are hand-written migrations.

**Schema checks.** One test reads the database's catalogue for the `public` schema, which holds every table of the application, and fails unless: every table has row-level security enabled and exactly one policy, for the application role alone, whose `USING` and `WITH CHECK` are both the isolation expression above on the table's organisation column, except the one named exception `sign_in_attempts`; every foreign key between organisation tables includes `organisation_id`; the application role's grants — `SELECT`, `INSERT`, `UPDATE` per column, `DELETE`, `TRUNCATE` — are exactly those listed here; every function in `public` is on a list kept beside the test, which says for each whether it is `SECURITY DEFINER` and who may execute it; the schema holds no view; and the application role has none of the rights the Roles paragraph denies it. The `skeleton` phase's design lists the rules in full. The server makes the same check of its own role on every new database connection and stops when it fails, so a role created wrongly on the host is caught there too. A later feature that adds a table, a grant or an identity lookup that Key rule 1 names extends that list in the same change.

**Account states.** `invited` → `active` when the password is set through the invitation; `invited` → `withdrawn` by the owner (practitioners only) and back to `invited` by a new invitation to the same address in the same organisation, keeping its role; `active` ↔ `deactivated` by the owner. A practitioner who is `active` without a confirmed second step can obtain only a `setup` session, and only by accepting their invitation or opening a second-step setup link.

**Second-step secrets.** Encrypted with AES-256-GCM under a key from a secrets file, with a random nonce and the account id as associated data, so a secret cannot be copied to another account; the nonce is 12 bytes and the tag 16, stated explicitly when decrypting; `second_step_key_id` names the key so it can be replaced later. The key for `address_hash` is a separate secret.

### External-system contracts (only when integrating new external systems)

- **Authenticator apps (RFC 6238).** 6 digits, 30-second steps, SHA-1; a code is accepted for the current step and one either side, and refused if its step is not later than the last accepted one. Contract source: RFC 6238 sections 5 and 6, as read by the pitfalls research. `otplib` 13.6 exposes these as `epochTolerance` (in seconds) and `afterTimeStep`, and returns the accepted `timeStep` (its "Getting started" and "Advanced usage" guides, read by the library review). The RFC's appendix test vectors are the tests' ground truth.
- **Password hashing.** Argon2id with 19456 KiB of memory, 2 passes and 1 degree of parallelism — the first configuration in OWASP's Password Storage cheat sheet ("minimum configuration of 19 MiB of memory, an iteration count of 2, and 1 degree of parallelism"), read on 2026-12-06. These are also `@node-rs/argon2` 2.2.2's defaults (its type declarations, read by the library review).
- **Common passwords.** OWASP's Authentication cheat sheet says to block common passwords and to allow at least 64 characters, read on 2026-12-06. The list ships inside the app; no password is sent anywhere.
- **SMTP.** The mailer speaks SMTP to whatever the environment names. Checked against the mail viewer in the container check; no provider-specific API is used.

### Verification ground truth

**The look (requirement 33).** Reference: `Herstelcoach-concept-v0.2.html`, re-opened in Chromium at the same width at verify time. Readings taken on 2026-12-06 by opening the file in Chromium through Playwright and reading computed styles, at 1280 and 390 pixels wide; they are evidence of what the reference shows, and the reference stays the ground truth.

Binding — reproduce:
- Text: the Figtree family, 15px on a 22.5px line; ink colour `rgb(28, 33, 38)` on a white page.
- The brand colour as a token, `rgb(15, 95, 102)` in the reference, used for the top bar and the primary button; the value is a placeholder, the token is binding.
- A top bar in the brand colour, 60px tall at 1280 wide.
- Practitioner navigation: a white rail 84px wide down the left side at 1280 wide; at 390 wide it becomes a horizontal bar across the top of the content.
- A primary button: brand background, white text, weight 600, 13px, corner radius 9px. A secondary button: white with a 1px `rgb(231, 233, 236)` border, same radius.
- A panel: corner radius 16px, padding 18px by 20px.
- A page heading: 22px, weight 600.

Incidental — ignore:
- The concept's switch between "Fysio" and "Cliënt", its guide banner, its version label and its example names and numbers.
- Every screen the concept shows that this feature does not build, and the phone frame drawn around the client view.
- The concept loads its font from a third party; the app serves the same family itself (requirement 33).

The concept has no sign-in screen and no client home screen as this feature defines it. The rendered-output check therefore compares the tokens above on those screens — font, colours, button, panel, heading — and on the practitioner screens also the top bar and the rail. Their layout is this feature's own and is judged by the browser tests.

**The extended container check (the spec's Verification line).** Real substrate: the Compose stack on a machine with a Docker daemon, on a local address. Observable behaviour: every container healthy; the health route reports the database reachable; after `setup`, one email to the owner's address is in the mail viewer; its link opens the invitation screen; the second-step setup screen shows its code — the one place the content security policy could hide something the browser tests, which run without the proxy, would not notice; after setting a password and confirming a code the owner lands on the client list. Precondition that cannot be met in a cloud session: a Docker daemon; the `hosting` phase is built in a session on the owner's computer, which has one, and runs the check there (`decisions.md`, entry [2026-12-10]). Constrains: `deploy/` and the task that runs the check. Not covered by it: HTTPS on a real domain name, which can only be seen when the owner sets up the host; the hosting guide carries that step and `.ndf/project/testing.md` lists the gap.

**Cookie on a local address.** Probe, 2026-12-06: Chromium kept and returned a `__Host-` prefixed `Secure` cookie set over `http://localhost` and `http://127.0.0.1`. The local stack and the browser tests therefore use the same cookie as production. Other browsers on a local address are not verified; the hosting guide says to use a Chromium-based browser for a local run.

### Failure modes

- **A route forgets the access step.** It has no scope, so it cannot call a data function about a client; and the database returns only its own organisation's rows regardless.
- **A later table is added without isolation.** The schema checks fail.
- **Someone builds SQL from input.** Row-level security guards against a forgotten filter, not against arbitrary SQL: the application role can set the organisation setting itself. No query is built by joining strings; every value is a parameter. This is stated here because the rest of the design may read as if the database alone were enough.
- **A handler fails after writing.** It throws inside `inOrganisation`, which rolls back.
- **A database handle outlives its request.** Reading `ctx.tx` after the transaction ended throws.
- **A practitioner holds only a password-level session.** The session-kind gate refuses it on every route but the second-step routes. A practitioner without a confirmed second step gets no session from a password, only an emailed setup link.
- **Email cannot be sent.** The account and invitation are committed; the response says `emailSent: false` and the screen offers "resend".
- **Two requests use the same link, code or recovery code at once.** Each is consumed by one conditional update; the second request finds no row.
- **Someone guesses codes or passwords.** The record-first limit counts every kind of failure per address, serialised by a lock, and a practitioner's correct password alone does not clear it (a client's completes sign-in, which does). It lets anyone block a known address for 15 minutes at a time; a password reset still works during a block and clears it. Guessing one password across many addresses is not limited per address; the common-password list and the cap on simultaneous verifications are what stand against it, which is accepted at this scale and noted for when the host is set up.
- **Two team members remove each other at once.** The team change locks the client's row first.
- **A stolen owner session.** It can read what the owner can read, but an owner-only change needs a code from the authenticator, and five wrong codes end the session.
- **The key that encrypts authenticator secrets is lost.** No data is lost; every practitioner's second step must be reset (by the owner, and the owner's by `owner-recovery`). The hosting guide says to keep a copy of the key off the host.
- **The owner role's credentials leak.** They bypass isolation. They are kept in a secrets file on the host and given only to the database service, whose init script creates the role, to the short-lived `cli` container, in which the commands, the migration and the backup run, and to the short-lived restore container; the superuser's secret is kept the same way and given only to the database service. A test over the Compose configuration fails if the server's service is given either secret.
- **An address that exists elsewhere.** Because an email address is unique across organisations, a practitioner inviting it learns that it has an account somewhere. With one organisation this reveals nothing; it is an accepted cost of that choice, to be revisited before a second organisation exists (`decisions.md`, entry [2026-12-06][f]).
- **A scheduled job needs to visit every organisation.** No job exists in this feature. The first feature that adds one needs a way to list organisations before any is known; that is a new entry in Key rule 1 and on the schema checks' list, decided by that feature.

### Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`: which email service the real host uses. Who runs the container check is settled (`decisions.md`, entry [2026-12-10]).
