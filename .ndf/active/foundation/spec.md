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

5. A setup command, run once on the machine that hosts the app, creates the first organisation and its owner — name, email address, role label (one of the three in requirement 19), interface language — and sends the owner an invitation. The owner is a practitioner with the owner mark stored on their account. The command refuses to run when an organisation already exists.
6. A separate owner-recovery command, run on the same machine, sends the owner a fresh invitation if they never completed theirs — to a corrected email address if one is given — and otherwise resets the owner's second step, ends the owner's sessions and clears the count of failed sign-ins for the owner's address. It is the only way to do either, because nobody else can act for the owner.

**Accounts and invitations**

7. One email address is one account, with one role (practitioner or client), in one organisation; an email address is unique across all organisations, compared without regard to capitals. The database enforces this itself, so no code reads another organisation's accounts to check it, and the refusal says only that the address cannot be used. Nobody can register themself: no route creates an account without a signed-in practitioner or a setup command.
8. The account is created when the person is invited, in the state "invited". An invitation is a single-use link sent by email, valid for 7 days. Sending it again makes a new link and ends the earlier one, at any time, also after it expired.
9. Opening a valid invitation lets the person set their password; that uses the link up and makes the account "active". A client is then signed in. A practitioner must first set up the second step with an authenticator app, and is shown ten single-use recovery codes once, before reaching anything else; a practitioner who leaves before finishing is taken back to that setup at their next sign-in.
10. While an invitation is still open, the address it was sent to can be corrected by whoever may resend it; that ends the earlier link and sends a new one.
11. The owner can withdraw an open practitioner invitation. The account stays stored as "withdrawn" and cannot sign in. Inviting the same address again as a practitioner in the same organisation reopens that account; this is the one case in which an address that already has an account is accepted.

**Sign-in and sessions**

12. Sign-in asks for email address and password, and answers a wrong address and a wrong password with the same message. A practitioner is then asked, on a second screen, for a code from their authenticator app or a recovery code; a recovery code works once, and a wrong code says only that the code was not accepted.
13. After 5 failed attempts for one email address within 15 minutes, further attempts for that address are refused for 15 minutes. A wrong password, a wrong authenticator code and a wrong recovery code all count, and an address that has no account is treated exactly the same. A correct password or code is not counted. The count is cleared only when sign-in is complete — for a practitioner, after the second step, not after the password alone — by a completed password reset, and, for the owner's address, by the owner-recovery command. An attempt made while the address is blocked is refused without being counted, and the block applies to the second step as well. Attempts made at the same moment are counted as if made one after another. The count is kept per email address in a form that cannot be read back as an address, outside any organisation's data.
14. A client stays signed in on a device for 90 days from signing in, a practitioner for 30 days. Signing out ends that session. Deactivating an account ends all its sessions at once.
15. A forgotten password is reset through a single-use link sent by email, valid for one hour. The request screen answers the same whether or not the address is known. Setting a new password ends the account's other sessions. A practitioner still needs the second step afterwards. A reset link does nothing for an account that is deactivated, withdrawn or still invited. Using one reset link, or changing the password, ends the account's other reset links; asking again does not end a link already sent. A request for an address that was sent a reset link in the last 5 minutes sends nothing.
16. A signed-in user can change their own password by giving the current one, which ends their other sessions, and can choose Dutch or English as their interface language. Five wrong current passwords on one session end that session.
17. A password has at least 12 and at most 128 characters, is refused when it is on a list of very common passwords kept inside the app, and is stored only as a hash. Invitation, reset and session tokens, and recovery codes, are stored only as hashes.
18. The owner can reset another practitioner's second step; that practitioner's sessions end and they set it up again at their next sign-in, before reaching anything else. The owner's own second step is reset only by the owner-recovery command.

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
29. The routes about one client in this feature are: reading the client summary (open to the team and the client); and, for practitioners only, changing the team, resending the invitation and correcting its address. Each goes through the one shared access check; every owner-only route goes through the one shared owner check, as Key rule 2 requires. The owner's team changes from the team overview are separate, owner-only routes. Every route and its kind in the access matrix is listed in `design.md` (Components and interfaces), and each caller is answered as that matrix says: "not found" for something outside the caller's reach, "not allowed" for the wrong kind of caller within it.
30. The app's log is a table of the organisation that only the team-overview changes write to in this feature. Entries are never changed or removed. It has no screen in this feature.

**Interface shell**

31. Every text the interface shows comes from the Dutch and English translation files. Before sign-in the language follows the browser, with a switch on the page; after sign-in it follows the account.
32. After sign-in a practitioner lands on their client list. The owner also has the practitioners page and the team overview. A client lands on a home screen that greets them by name, shows their team, and offers the language choice, changing the password and signing out.
33. Client screens are built for a phone and laid out wider on a PC; practitioner screens are built for a PC and remain usable on a phone. The look follows `Herstelcoach-concept-v0.2.html`; its brand colours are placeholders and its font is served from the app itself, not from a third party.
34. The web app can be added to a phone's home screen. It caches nothing for offline use.

**Email**

35. Invitation and password-reset emails are built from fixed Dutch and English templates in the recipient's language. They contain the recipient's name, the link and fixed text only. Locally they are delivered to the mail viewer; the mail server is set through the environment file.

**Owner actions**

36. An owner-only change — to a practitioner, to a practitioner's second step, or to a team from the team overview — asks the owner for a fresh authenticator code when they last entered one more than 15 minutes ago. Only an authenticator code counts, not a recovery code, and five wrong codes end the session. Reading the practitioners page and the team overview does not ask for one.

## Requirements (P2 — nice-to-have)

Out of scope for this feature:

- Changing one's own name, or one's email address once the invitation is accepted.
- Setting up the second step again from within the app while signed in. A practitioner with a new phone signs in with a recovery code and asks the owner to reset their second step; only that reset lets them connect the new phone.
- Signing out of all devices at once.
- Transferring the owner mark to another practitioner.
- Withdrawing a client's invitation.
- Signing in from a packaged app. The server accepts a session only from the browser; the way a phone app sends its session is added by the app-store feature (`decisions.md`, entry [e]).

## Out of scope

- Everything the roadmap assigns to later features. In particular the client list here has no filters, no signals, no "handled" and no trajectory, and a client's home screen shows no training.
- A screen for the app's log, the record export and the deletion-log entry (`reports-and-record`).
- Organisation settings for the payment provider and the intake questions (`payments`, `intake`).
- Creating a second organisation from the interface. The data model and the tests handle several organisations; only the setup command creates one.
- Choosing a real email service, a domain and a host. The feature delivers the files and the guide; the owner sets the host up later.
- Push notifications, offline use and notification emails, as in `.ndf/project/project.md`.

## Success criteria

- **Skeleton (1, 4).** On a fresh checkout the README's steps end with `pnpm test`, `pnpm test:fast`, `pnpm lint`, `pnpm typecheck` and `pnpm e2e` all passing. The pre-commit script runs `pnpm test:fast`. `NDF_SOURCE_ROOTS` names the project's top-level source directories, and a write to one of them outside a feature branch is refused by the framework's write gate. `CLAUDE.project.md` no longer says that no code exists. `sh .claude/ndf/architecture-check.sh` reports nothing.
- **Containers and hosting files (2, 3).** The extended container check under Verification passes on a machine with a Docker daemon. The health check reports the database as unreachable when it is. Without a daemon, two things are still tested: both Compose files are valid, and a backup taken with the backup script and restored with the restore script into an empty database reproduces every row. The hosting guide names every step the check performs.
- **First start (5, 6).** After the setup command the owner's invitation is in the mail viewer and the owner's account carries the owner mark and a role label; running the command again changes nothing and says why. The owner-recovery command sends a new invitation to an owner who has not completed theirs, and for an active owner clears the second step so that it must be set up again at the next sign-in.
- **Accounts (7).** Inviting an address that already has an account — other than a withdrawn practitioner of the caller's own organisation — is refused with the same response whether that account is in the caller's organisation or another one, and nothing in the response or the database log shows which. The test for it uses two organisations. No route exists that creates an account for a caller who is not signed in.
- **Invitations (8–11).** A browser test follows an invitation link, sets a password, completes the second step with a generated code, sees the recovery codes once, and ends signed in. Tests show: a used link, a link older than 7 days and a link replaced by a resend are all refused; correcting the address ends the old link; a withdrawn practitioner cannot sign in and is reopened by a new invitation to the same address.
- **Sign-in (12, 13, 18).** Tests show: a practitioner cannot sign in without the second step; a recovery code works once; a wrong email address and a wrong password give the same response; the sixth attempt within 15 minutes is refused for a known and for an unknown address alike, also when the first five failed on the authenticator code, and is accepted again after 15 minutes; a correct password alone does not clear the count for a practitioner, a completed sign-in and a completed password reset do; attempts made while blocked do not lengthen the block; twenty attempts sent at the same moment record no more than five; no more than four passwords are checked at the same time; after the owner's reset the practitioner must set the second step up again before any other page answers.
- **Sessions and passwords (14–17).** Tests show: a session ends at sign-out, at deactivation, and after its 30 or 90 days; the reset request answers the same for a known and an unknown address; the reset link works once and for one hour, ends the other sessions, and does nothing for a deactivated, withdrawn or invited account; asking for a reset again does not end a link already sent, using one ends the others, and a second request within 5 minutes sends no email; changing the password requires the current one, and the fifth wrong one ends the session; an 11-character password, a 129-character password and a password from the common list are refused; changing the language changes the language of the next page and of the next email. A test over the database shows that passwords, tokens and recovery codes are stored as hashes and that no plain value is stored beside them.
- **Owner actions (36).** An owner-only change made more than 15 minutes after the owner's last accepted code is refused until an authenticator code is entered, and goes through afterwards; a recovery code is not accepted for it, and the fifth wrong code ends the session; reading the practitioners page and the team overview is not refused.
- **People (19–24).** Tests show each action for the caller who may do it and its refusal for callers who may not, following the access matrix in `.ndf/project/testing.md`: kind A for the client summary; kind B for changing the team, resending the invitation and correcting its address; kind C for the client list; kind D for the practitioners page and the team overview; the account routes and the second-step and setup routes as that matrix lists them. Every route refuses a second-step session and a setup session except the routes `design.md` lists for each. A removed team member no longer reaches the client, and their membership remains stored with its end date. A team member cannot remove the last active member, also when two members try to remove each other at the same moment.
- **Team overview (25–27).** The overview's response holds only client names, team members and the "no active practitioner" mark. Each owner change writes exactly one log entry. A change that fails writes no entry, and a log entry that cannot be written undoes the change. The owner is answered "not found" on the summary of a client whose team they are not on; after adding themself the summary answers and the client is in their list.
- **Isolation and the log (28–30).** For every data-access module, a test with two organisations proves that the second organisation's rows can be neither read nor changed. A test proves the application's database role is bound by the isolation rules and cannot change or remove a log entry. The identity lookups return one row for their exact key and nothing otherwise. The table of failed sign-in attempts holds only a keyed hash and a time. Nothing but the team-overview changes writes to the log. The schema checks in `design.md` (Data model) pass, and the server's container is given no owner-role secret.
- **Languages (31, 35).** The Dutch and English translation files have identical keys; no test renders a missing key; each email is produced in both languages and contains no text beyond template, name and link.
- **Shell (32–34).** Browser tests at a phone and a desktop width show each role landing on its own start page, and the pages a role may not use are refused by the server. The rendered-output check compares the sign-in page and each role's start page with the concept file on the elements the design marks as binding — font, colours, button, panel and heading everywhere, and the top bar and navigation rail on the practitioner's pages; their layout is not compared, because the concept has no such screens. The app is installable and registers no offline cache. No request leaves the app for a third-party host.

**Verification:** real-system exercise — the container check recipe in `.ndf/project/testing.md` (Verification recipes), in the extended form that recipe gains with this feature: after the containers report healthy, run the setup command, open the owner's invitation in the mail viewer, set the password and the second step, and sign in. Run once, by hand, on a machine with a Docker daemon.

## Open questions (linked from open-questions.md)

See `.ndf/active/foundation/open-questions.md`:

- Who runs the container check, and how — the owner on their own machine, or a session with access to it.
- Which email service sends the emails on the real host.

## Assumptions (M+ only)

Load-bearing: if one of these is wrong, the approach changes.

- **Isolation in the database works through the chosen data-access library.** Row-level security keyed on a per-transaction setting must hold when requests share a pool of database connections, without one request's organisation leaking into another. Confirmed by the Research probe.
- **Sign-in, the second step, invitations and password reset can be built to these requirements** with an established library or with a small amount of our own code, without weakening Key rule 1's identity lookups. Research found the library examined cannot; the design builds on our own code.
- **The session mechanism chosen now still works for the later app-store app**, which uses the same API. Research found a cookie alone will not. The owner ruled that the way a packaged app sends its session is added by the app-store feature; what this feature keeps is a session the server stores and can end (`decisions.md`, entry [e]).
- **The build environment can run Node.js 24.** Confirmed by the Research probe; its default is Node.js 22.
- **The owner can run Docker on their own machine** for the container check.
- **Lists stay small.** With at most 3 practitioners and about 10 clients, no list in this feature needs paging or search.

Decisions from Clarify:

- *Locked (the owner):* the owner's team overview and its log (S21 in `docs/01-product-definition.md`); the second step for practitioners (S6); one owner with the rights in S5; Docker containers for an Ubuntu 24.04 host (S20).
- *Discretionary:* session lengths, recovery codes, the owner's reset, one email address per account, the local mail viewer and limiting repeated wrong passwords stood without objection when put to the owner, who later confirmed the 90 days, the 30 days and the 12 characters against the guidance Research found; the exact limit and the remaining details in requirements 6 to 18 are the planner's. All are recorded in `.ndf/active/foundation/decisions.md`.
- *Deferred:* the email service for the real host, and who runs the container check — both in `open-questions.md`.

## Research findings (when Research ran)

Taken on 2026-12-06 against Node.js 24.23.0, PostgreSQL 16.15 and the package
versions named in each line. "Probe" means run this session in a throwaway
directory or database outside the repository, removed or dropped afterwards.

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

## Impact analysis (brownfield only)

No application code exists. The feature changes these existing files:

- `.claude/hooks/pre-commit-tests.sh` — its `FAST_TESTS` array is set (requirement 4).
- `.claude/hooks/hooks.config.sh` — `NDF_SOURCE_ROOTS` is set to the project's top-level source directories (requirement 4).
- `CLAUDE.project.md` — the opening paragraph and the Verification note (requirement 4); Key rule 1 gained the failed-attempt table and the owner role's uses with the design.
- `.ndf/project/testing.md` — the access matrix gained the account, second-step and setup routes and the schema checks with the design; the container check recipe gains the first-start steps, and a recipe's `unproven` marker changes when a task runs it.
- `.ndf/project/conventions.md` — the domain word list gains this feature's words (done with this spec); the error set, the transaction rule and the clock rule were made exact with the design.

No existing test covers any of them. `Names searched:` `pre-commit-tests.sh`, `hooks.config.sh`, `CLAUDE.project.md`, `testing.md`, `conventions.md` — None: the feature has no earlier decisions or open questions.
