# Spec: foundation — phase sign-in

The second of the feature's four phases. The whole feature's requirements,
numbered 1 to 36, are in `cross-phase.md` (Spec); this phase's own requirements
are numbered A1 to A24 and each says which of those it serves. Where the two
differ, `cross-phase.md` governs. This phase builds on the `skeleton` phase
(`phase-skeleton/spec.md` and `design.md`), which was being built when this
plan was written.

## Problem

After the skeleton, the app runs but nobody can use it: there is no account,
no way to sign in, and no way for the first person — the owner — to get in at
all. Every later step about practitioners, clients and their data needs a
signed-in person whose organisation the server knows, so sign-in comes next.
It is also where most of the feature's security rules live: passwords, the
authenticator code, links sent by email, sessions and the limit on guessing.
A mistake here lets someone into an account that is not theirs, so this phase
builds those rules on their own, with their tests, before anything depends on
them.

## Requirements (P1)

**Tables and isolation** — serves requirements 7, 17 and 28.

- **A1.** The tables `accounts`, `invitations`, `password_resets`, `second_step_links`, `sessions`, `recovery_codes` and `sign_in_attempts` exist as `cross-phase.md` (Design, Data model) defines them — their columns, checks, unique indexes and composite foreign keys that include `organisation_id`. Each table but `sign_in_attempts` holds `organisation_id` and carries the isolation policy on it, written with the skeleton's policy helper. The application role's grants on them are exactly those of `cross-phase.md` (Design, Data model, Grants to the application role).
- **A2.** The schema checks' expected description is extended with these tables, `sign_in_attempts` as the one named exception, the grants, and the five identity functions as the only `SECURITY DEFINER` functions; the checks pass.
- **A3.** The five identity lookups of `cross-phase.md` (Design, Components and interfaces, Database access) exist as database functions with a fixed search path, executable by the application role and, besides their owner (the owner role), by nobody else. Each returns at most one row for its exact key and only the columns its caller needs. Each result carries the account's organisation as an `organisation` property holding an `OrganisationRef`, made in the one file of the server allowed to.
- **A4.** Every data-access module of this phase has a test with two organisations proving that the second organisation's rows can be neither read nor changed (Key rule 1).
- **A5.** Every rule about time takes the current time from an injected clock; no SQL statement decides a rule with `now()`.

**The two host commands** — serves requirements 5 and 6.

- **A6.** A setup command, run on the machine that hosts the app, creates the first organisation and its owner — organisation name; owner's name, email address, role label and interface language — and sends the owner an invitation. The owner is a practitioner with the owner mark. The command refuses to run, and changes nothing, when an organisation already exists, and says why. It connects as the owner database role; the running server never does.
- **A7.** An owner-recovery command, run on the same machine: for an owner who has not set a password, it sends a new invitation — to a corrected email address if one is given — and ends the earlier link; for an owner who has, it resets the owner's second step, ends all the owner's sessions and removes the failed sign-in attempts for the owner's address, after which the owner's next correct password sends a setup link (A24); a corrected address is refused for an owner who has set a password. It prints what it did, never a link or token, and writes nothing to the app's audit log.

**Accounts and invitations** — serves requirements 7 to 10.

- **A8.** An account is created in the state "invited", together with an invitation: a single-use link, valid for 7 days, sent by email. One email address is one account across all organisations, compared without regard to capitals and enforced by the database. When the address already has an account, the refusal is `email_unavailable` and is the same whichever organisation holds it.
- **A9.** A new invitation for the same account — sending it again, or to a corrected address — makes a new link and ends the earlier one, at any time, also after it expired. Correcting the address is possible only while the account is "invited".
- **A10.** Looking at an invitation through its link shows the person's name and language and does not use the link up. Accepting it sets the password, uses the link up and makes the account "active", in one transaction. A client is then signed in. A practitioner is given a setup session (A12) and must set up the second step before reaching anything else; a practitioner who leaves before finishing receives a setup link at their next sign-in (A24). A used, expired, ended or unknown link is answered `link_invalid`.

**The second step** — serves requirements 9, 12 and 18.

- **A11.** Second-step setup, open only to a setup session: the server makes a secret, stores it encrypted, and returns what the authenticator app needs — as a code to scan and as text to type in. Confirming it with one correct authenticator code records the second step as confirmed, shows ten single-use recovery codes once — any codes the account had before stop working — and turns the setup session into a full session with a new token that records the time this authenticator code was accepted. Setup is refused when the account already has a confirmed second step.
- **A12.** A practitioner with a confirmed second step who gives a correct password gets a second-step session. A setup session is given only when a practitioner accepts their invitation or opens a setup link (A24); a correct password for a practitioner without a confirmed second step creates no session (`decisions.md`, entry [2026-12-07][b]). Each kind is accepted only by its own routes and by sign-out, and lasts 10 and 30 minutes respectively (`cross-phase.md`, Design, Session resolution and the session-kind gate).
- **A13.** On the second screen a practitioner gives a code from the authenticator app or a recovery code. A correct one ends the second-step session and creates a full session with a new token; when the code was an authenticator code, the new session records the time it was accepted, and when it was a recovery code, it records none. An authenticator code is accepted once only, within one time step either side; a recovery code works once. A wrong one says only that the code was not accepted; the design names the error code that carries this, since the shared set has none that tells it apart from a wrong password.
- **A14.** The service that resets a practitioner's second step — clearing the secret, removing their recovery codes, ending all their sessions and their open setup links, so that their next correct password sends a setup link (A24) — exists and is used by the owner-recovery command. The owner's route for resetting another practitioner's second step is built in the `people-and-teams` phase (`decisions.md`, entry [2026-12-07]).

**Sign-in, sessions and the limit** — serves requirements 12 to 14.

- **A15.** Sign-in asks for email address and password and answers a wrong address, a wrong password, and an account that is invited, withdrawn or deactivated the same way, `sign_in_failed`. A client with a correct password gets a full session.
- **A16.** After 5 failed attempts for one email address within 15 minutes, further attempts for that address are refused as `too_many_attempts`, for a known and an unknown address alike, on both screens: the sign-in screen and the second screen. A wrong password, authenticator code and recovery code each count; a correct one does not, and an attempt made while blocked is not counted. A wrong code while the second step is being set up is not counted either, because whoever holds a setup session is shown the secret the code is made from. The count is cleared only when a full session is created, when a password reset completes, and, for the owner's address, by the owner-recovery command. Attempts at the same moment are counted one after another. The count is kept per keyed hash of the address in the table that holds no organisation's data. At most 4 passwords are checked at the same time.
- **A17.** A full session lasts 90 days for a client and 30 for a practitioner, counted from sign-in. Signing out ends the session it is sent from. A session of an account that is no longer active is not accepted, and the service that deactivates an account ends all its sessions (its route comes with `people-and-teams`). The session travels only in the cookie `cross-phase.md` (Design, Session resolution) defines; only its hash is stored.
- **A18.** The route helper gains one method for each session kind, as the skeleton's design foresees. A route registered for a full session receives the signed-in person; every route that is not public refuses a second-step and a setup session except the routes this phase registers for them. A signed-in owner can re-confirm with an authenticator code (requirement 36): a correct code records the time on the session and is consumed as at sign-in, so the same code is not accepted twice; a recovery code is refused, counted as a wrong answer and not used up; a caller who is not the owner is answered `not_allowed`. A wrong code is counted on the session itself, in the one count this route shares with a wrong current password (A20): the count is raised atomically, the fifth wrong answer ends the session, and only a correct authenticator code sets the count back to zero (`decisions.md`, entry [2026-12-07][c]).

**Passwords and reset** — serves requirements 15 to 17.

- **A19.** A forgotten password is reset through a single-use link sent by email, valid for one hour. The request is answered the same, and as fast, whether the address is known or not; a request for an address that was sent a link in the last 5 minutes sends nothing. A link works only for an active account. Using it sets the password, clears the address's failed attempts, ends the account's other reset links, its open second-step setup links and all its sessions; a practitioner still gives the second step at the next sign-in. Asking again does not end a link already sent.
- **A20.** A signed-in person can see who they are, choose Dutch or English — which changes the language of the next page and of the next email — and change their password by giving the current one, which ends their other sessions, their open reset links and their open second-step setup links. A wrong current password is counted on the session in the count A18 describes: the fifth wrong answer ends the session, and a correct current password leaves the count as it is. After sign-in the web app shows every text in the account's language, whatever the browser prefers, until the person signs out.
- **A21.** A password has at least 12 and at most 128 characters and is refused when it is on the list of common passwords kept inside the app. Passwords are stored only as Argon2id hashes; invitation, reset and session tokens and recovery codes only as SHA-256 hashes; the second-step secret only encrypted. No plain value is stored beside them, and none appears in a log line.

**Emails and screens** — serves requirements 31, 33 and 35.

- **A22.** The invitation, password-reset and second-step setup emails are built from fixed Dutch and English texts in the translation files, in the recipient's language, and contain only the recipient's name, the link and fixed text, as plain text. A link is built from `PUBLIC_BASE_URL`, with the token after `#`. An email is sent only after the transaction that caused it has committed; when sending fails, the invitation or link stays and the host commands say the email was not sent; reporting it to an inviting practitioner comes with the invitation routes in `people-and-teams`. The mail server is a setting; in tests, and in development when no mail server is set, emails go to a file-backed fake that the server and the host commands refuse to use in production.
- **A23.** The web app has these screens, in both languages, in the look the skeleton built: sign-in; second step; accept invitation; second-step setup with the code to scan, the text key and the recovery codes; the page that opens a setup link; a message after sign-in saying a setup link was sent; forgot password; reset password; settings (language and password); and a signed-in page that greets the person by name and offers settings and sign-out. The sign-in screen replaces the skeleton's start page. A signed-in person is sent to the signed-in page, a practitioner in setup to setup, and a person who is not signed in to sign-in. Every form keeps what was typed when saving fails.

**Second-step setup links** — serves requirements 9 and 18, as the owner ruled (`decisions.md`, entry [2026-12-07][b]).

- **A24.** When a practitioner without a confirmed second step gives a correct password, no session is created: a single-use setup link, valid for one hour, is emailed to them, unless one was sent in the last 5 minutes, and the sign-in screen says a link was sent. A new link ends the account's earlier setup links, so one at a time can be opened (the owner's ruling, `decisions.md`, entry [2026-12-12][a]). Opening the link gives a setup session; a link is consumed by one conditional update, works only for an active practitioner without a confirmed second step, and its use ends the account's other setup links. A used, expired, ended or unknown link is answered `link_invalid`. The attempt that sent the link is not counted as a failure, and does not clear the address's earlier failures.

## Requirements (P2 — nice-to-have)

None beyond the feature's own P2 list in `cross-phase.md`.

## Out of scope

Built by a later phase, and deliberately absent here (`decisions.md`, entry [2026-12-07]):

- Every route and screen that acts on someone else's account: inviting a practitioner or creating a client; resending or correcting another person's invitation; withdrawing and reopening an invitation; deactivating and reactivating; resetting another practitioner's second step. The services the host commands need are built here (A7, A9, A14, A17). (`people-and-teams`)
- `authorise.client`, `authorise.clientAsPractitioner`, `authorise.practitioner`, `authorise.ownerChange`, the scopes they return, and the rule that an owner change needs a fresh code. This phase builds the signed-in person and `authorise.owner`, which the re-confirmation route needs. (`people-and-teams`)
- The screen that asks the owner for a fresh code before an owner change. (`people-and-teams`)
- Each role's real start page; the signed-in page of A23 is replaced. (`people-and-teams`)
- The local mail viewer and the containers. (`hosting`)

## Success criteria

- **A1–A3.** The schema checks pass with the extended description. For each identity function, a test as the application role with no organisation set gets one row for its exact key from either of two organisations, and nothing for another key, a pattern such as `%`, an empty value or null; the application role cannot read the six organisation tables outside `inOrganisation` (`sign_in_attempts` holds no organisation's data and is reached only through the failed-attempt store); and the database's record of privileges shows that the application role may execute the functions and that no other role was granted that.
- **A4.** For each data-access module of this phase, a test with two organisations shows the second organisation's rows neither read nor changed.
- **A5.** Every time rule in this phase is tested on both sides of its boundary by moving the clock, with no test sleeping.
- **A6, A7.** After the setup command, the owner's account carries the owner mark and the role label, and one invitation email to the owner is in the email fake; running it again changes nothing and exits with a message. The owner-recovery command sends a new invitation to an owner without a password — to the corrected address when given, ending the earlier link — and, for an active owner, clears the second step so that the owner's next correct password sends a setup link, ends the owner's sessions and clears the owner's failed attempts; a corrected address for an active owner is refused. A test over the server's source shows that only `cli` uses the owner role.
- **A8, A9.** Inviting an address that already has an account is refused with the same response whether that account is in the caller's organisation or another; the test uses two organisations. A new invitation ends the earlier link, also after expiry; a corrected address is refused once the account is active.
- **A10.** A browser test follows an invitation link from the email fake, sets a password, sets up the second step with a code generated from the shown key, sees the ten recovery codes once, and ends on the signed-in page. Tests show a used link, a link older than 7 days and an ended link answered `link_invalid`; looking at an invitation does not use it up; a client who accepts is signed in.
- **A11–A13.** Tests show: setup refused for a confirmed second step; a code accepted for the current time step and one either side and refused for two steps away; the same code refused a second time, also when two requests send it at once; a recovery code accepted once; a second-step session expired after 10 minutes and a setup session after 30; a promotion issuing a new token and ending the old session; the new session recording the code's time after an authenticator code and no time after a recovery code; after a new setup, the codes from before refused.
- **A14.** The second-step reset leaves the practitioner with no confirmed second step, no recovery code that works, and no session, and their next correct password sends a setup link and creates no session (unless a link of that account was made in the 5 minutes before: then none is sent, as at any sign-in).
- **A15, A16.** Tests show: the same response for a wrong address, a wrong password and an account that is not active, and the same time spent checking the password; the sixth attempt within 15 minutes refused for a known and an unknown address, also when the first five failed on the code; a wrong code at the setup confirmation counting no attempt; accepted again after 15 minutes; a correct password alone not clearing the count for a practitioner, a full sign-in and a completed reset clearing it; attempts while blocked not lengthening the block; twenty attempts at once recording no more than five; no more than four password checks running at once.
- **A17, A18.** Tests show: a session ended at sign-out, by the deactivation service, and after its 30 or 90 days; the cookie's name and attributes; a list of every registered route that is not public, each called with a second-step and a setup session, refusing except the routes registered for that kind; the re-confirmation route's cases — a correct code making the session fresh and refused when sent again, a recovery code refused, counted and not used up, a wrong code counted and the fifth ending the session, a correct code setting the count back to zero, a caller who is not the owner answered `not_allowed`. A test over the database shows that no plain token is stored.
- **A19, A20.** Tests show: the reset request answering the same for a known and an unknown address; the link working once and for one hour, ending the other sessions and links, an open second-step setup link among them, and doing nothing for an invited, withdrawn or deactivated account; a second request within 5 minutes sending no email, and asking again leaving the first link working; changing the password requiring the current one, ending the other sessions, the open reset links and the open second-step setup links; three wrong current passwords and two wrong re-confirmation codes on one session ending it at the fifth; changing the language changing the next page's and the next email's language; after sign-in a browser that prefers English showing a Dutch account's screens in Dutch.
- **A21.** An 11-character, a 129-character and a common password are refused, and a 12-character uncommon one accepted. A test over the database shows passwords, tokens and recovery codes stored as hashes and the second-step secret not readable as the secret. Integration tests capture the log and fail if a password, a token, a code or an email address appears in it.
- **A22.** Each email is produced in both languages and contains nothing beyond its fixed text, the name (or the recipient's address, where the name shows nothing) and the link; the link starts with `PUBLIC_BASE_URL` and holds the token only after `#`. A failed send leaves the invitation or link stored and the command reports it as not sent. The server and the host commands refuse to start in production with the email fake.
- **A24.** Tests show: a correct password for a practitioner without a confirmed second step creating no session and putting one setup link in the email fake; a second sign-in within 5 minutes sending none; the link working once and for one hour, giving a setup session, ending the other setup links; a new link ending the earlier ones, and doing nothing for a practitioner whose second step is confirmed or whose account is not active; the address's failed attempts unchanged by the sign-in that sent it.
- **A23.** Browser tests at phone and desktop width: sign-in with the second step and sign-out for a practitioner; sign-in for a client; a forgotten password reset from the email fake; settings changing language and password; a practitioner without a second step receiving a setup link at sign-in, opening it from the email fake and setting up the second step; each screen in both languages with no text equal to a translation key; a person who is not signed in sent to sign-in from every other screen. Every form, given a failing save, keeps what was typed.

**Verification:** none — every criterion above is covered by the suite or the browser tests, which run the real server, database and browser; the email's real delivery and the containers are checked in the `hosting` phase's container check (`cross-phase.md`, Spec, Verification).

## Open questions (linked from open-questions.md)

None of this phase's own. The feature's question "Which email service sends the emails on the real host?" is untouched: this phase sends through whatever mail server is set.

## Assumptions (M+ only)

Load-bearing for this phase. Research checked the second, third and fourth; see Research findings.

- **The skeleton ships as planned** — `inOrganisation` with an `OrganisationRef` source, the route helper and registry, the error set, the source rules, test support and the web shell. This plan is written against the skeleton's plan, which was being built; before the task list is finished it is checked against what has been built (the pre-Tasks checkpoint).
- **The authenticator library behaves as the feature's research read it** — accepting one time step either side and refusing a step not later than the last accepted one.
- **The record-first limit holds under simultaneous requests** with a transaction-scoped lock per address on the pool, and the password check stays outside the transaction.
- **Hashing a password takes a fraction of a second** with the chosen settings, so tests that sign in many times stay fast enough to run on every task.

Decisions from Clarify, all discretionary (the planner's), recorded in `decisions.md`, entry [2026-12-07]:

- Routes and screens that act on someone else's account move to `people-and-teams`; the services the host commands need stay here. Told to the owner before planning, without objection.
- After sign-in everyone lands on one plain signed-in page until `people-and-teams` builds each role's start page.
- In development without a mail server, emails go to the file-backed fake, and the README says where to find them.

## Research findings (when Research ran)

Taken on 2026-12-07 with Node.js 24.23.0 and PostgreSQL 16.15, in throwaway
directories and databases outside the repository, dropped afterwards. The
feature's findings in `cross-phase.md` (Spec, Research findings) were taken the
day before against the same Node.js, PostgreSQL and package versions; those
this phase relies on are on sign-in building blocks, sessions, passwords, the
second step and links. Where a finding below covers the same ground, it was
taken again today and agrees, except where marked.

**Installed together without a problem:** otplib 13.6.0, @node-rs/argon2 2.2.2, hono 4.13.23, pg 8.23.1, typescript 7.0.2, @hono/node-server 2.1.11, nodemailer 10.6.4 (which ships its own type declarations), qrcode 1.5.4 with @types/qrcode 1.5.6.

**Authenticator codes — otplib 13.6.0** (type declarations of `otplib` and `@otplib/totp`, and a run).
- `generateSecret({ length: 20 })` returns a 32-character base32 secret of 20 bytes; `generateURI({ issuer, label, secret })` returns the `otpauth://totp/…` address the authenticator app scans; `generate({ secret, epoch })` and `verify({ secret, token, epoch, epochTolerance: 30, afterTimeStep })` take the time as `epoch`, in seconds, and did not call `Date.now` when it was given.
- The five SHA-1 test values of RFC 6238, Appendix B, came out as published (8 digits); with 6 digits they are their last six.
- With `epochTolerance: 30`, codes one step either side were accepted and codes two steps away refused. An accepted code returns its `timeStep`. With `afterTimeStep` set to that step, the same code was refused and the next step's code accepted.
- A code of the wrong length or with a non-digit throws (`TokenLengthError`, `TokenFormatError`) instead of returning a refusal; an `afterTimeStep` beyond the current step plus the window throws `AfterTimeStepRangeExceededError`.

**Password hashing — @node-rs/argon2 2.2.2** (type declarations, and a run on 4 processors).
- Its defaults are Argon2id, 19456 KiB, 2 passes, parallelism 1; the stored string starts `$argon2id$v=19$m=19456,t=2,p=1$`.
- A hash took 9.1 ms and a verification 8.4 ms (medians of 10).
- The asynchronous calls run off the main thread: during 4 simultaneous hashes a 1 ms timer never waited more than 1.9 ms.
- `verify` rejects a malformed stored string with code `InvalidArg` and returns `false` for a wrong password.
- Under TypeScript 7 with `isolatedModules`, the library's `Algorithm.Argon2id` does not compile (TS2748, an ambient `const enum`); leaving the algorithm out uses Argon2id by default.

**The failed-attempt limit** (PostgreSQL 16, `pg` pool of 10, a role without superuser rights owning the table; 20 simultaneous calls for one address, 5 runs each).
- With `select pg_advisory_xact_lock($1)` as its own statement, then the clean-up, the count and the insert, every run allowed and recorded exactly 5.
- With the lock and the count in one statement — a CTE, or one `select` — runs recorded 12 to 14. A lock taken inside a statement does not hold back that statement's own reading of the table. This settles the feature's parked note on the lock.
- The lock key was the first 8 bytes of the address hash read as a signed 64-bit number; `pg` accepted it as a `BigInt` parameter. Rows older than 15 minutes, compared with a time passed as a parameter, were removed as intended.

**The session cookie — hono 4.13.23** (`hono/cookie`, and a run).
- `setCookie(c, 'session', value, { prefix: 'host', httpOnly: true, sameSite: 'Lax', maxAge })` wrote `__Host-session=…; Max-Age=…; Path=/; HttpOnly; Secure; SameSite=Lax`; the prefix forces `Path=/` and `Secure` and removes any domain, whatever else is passed.
- `getCookie(c, 'session', 'host')` reads it back; without `'host'` it does not. `deleteCookie` reaches it only when given the same prefix.

**The code to scan — qrcode 1.5.4** (installed source, and a run). `toCanvas` draws straight onto the canvas it is given — no `data:` address and no image element; the browser build needs nothing from Node.js. The package is CommonJS with a `browser` field and no `exports`.

**Email — nodemailer 10.6.4** (against an in-process SMTP server). `sendMail({ from, to, subject, text })` sent a single-part `text/plain` message with no HTML. With nothing listening it failed in a few milliseconds (`ESOCKET`); against a server that never answered, `connectionTimeout: 2000` failed it after 2007 ms (`ETIMEDOUT`).

**Encryption — Node.js 24 `crypto`.** AES-256-GCM with a 12-byte nonce, a 16-byte tag and the account id as associated data round-tripped a 20-byte secret, stored as 48 bytes; decrypting with another account id, or a changed ciphertext, threw "Unsupported state or unable to authenticate data". HMAC-SHA256 of an address under a 32-byte key gives 32 bytes.

**The common-password list** (downloads pinned to SecLists commit `ceb2223e60b15733ce9c91f05338f934cc73ded2`, counted after lower-casing and removing duplicates).
- `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` in SecLists: 999,999 entries, of which 46,146 distinct ones have 12 or more characters — 674,833 bytes as one per line. The file the feature's research named, `10-million-password-list-top-1000000.txt`, no longer exists under that name.
- The other candidates gave fewer: `Pwdb_top-1000000.txt` 29,954 and the NCSC's "100k most used passwords" 1,197, whose licence for this use could not be established.
- SecLists' `LICENSE` is the MIT License, "Copyright (c) 2018 Daniel Miessler"; it allows copying and distributing on condition that "the above copyright notice and this permission notice shall be included in all copies or substantial portions". Not verified: whether that licence covers every data file in the repository, and the original publisher's public-domain statement, which was found only quoted second-hand.

**Not verified.** A real authenticator app scanning a code drawn by the app; how long a password check takes on the host.

## Impact analysis (brownfield only)

No application code exists on this branch: the skeleton phase was being built when this plan was written, so the files below are those its plan creates, and the plan is checked against them before tasks are written.

This phase changes these files of the skeleton's plan:
- `apps/api/src/db/schema.ts` and `apps/api/src/db/migrations/` — the seven tables, the policies on the six that hold an organisation's data, the grants, the identity functions.
- `apps/api/src/db/schema-checks.expected.ts` — the extended expected description.
- `apps/api/src/db/organisation-ref.ts` — the identity-lookup file joins the list of files allowed to make an `OrganisationRef`; enforced by `apps/api/test-support/source-rules.ts`.
- `apps/api/src/http/routes.ts` and `apps/api/src/http/create-app.ts` — the session kinds, session resolution and the gate.
- `apps/api/src/config.ts` and `.env.example` — new settings: the encryption key for second-step secrets, the key for hashing addresses, the mail settings.
- `apps/api/src/app.ts` — the account routes mounted.
- `apps/api/test-support/factories.ts` and `databases.ts` — factories for the new tables, helpers that sign in as a caller.
- `packages/shared/src/translations/nl.json` and `en.json` — the screens' and emails' texts.
- `apps/web/src/router.tsx` and `apps/web/src/screens/start/` — the start page is replaced by sign-in; the skeleton's browser tests that open the start page (`e2e/start-page.spec.ts`, `e2e/look.spec.ts`, `e2e/language.spec.ts`, `e2e/built-files.spec.ts`) move to the sign-in screen, and the tests of the browser-test fixture itself, which `e2e/start-page.spec.ts` holds, move to `e2e/fixtures.spec.ts`.
- `README.md` — where emails land in development, the new settings, and the setup and owner-recovery commands; four clarifications of the fresh-checkout steps (`decisions.md`, entry [2026-12-13][f]).

New modules: `apps/api/src/accounts/`, `apps/api/src/access/`, `apps/api/src/mail/`, and the commands in `apps/api/src/cli/`. No existing test covers any of it.

`Names searched:` `schema.ts`, `schema-checks.expected.ts`, `organisation-ref.ts`, `mintOrganisationRef`, `routes.ts`, `defineRoutes`, `create-app.ts`, `config.ts`, `loadConfig`, `.env.example`, `app.ts`, `factories.ts`, `databases.ts`, `source-rules.ts`, `nl.json`, `en.json`, `router.tsx`, `start-page.spec.ts`, `look.spec.ts`, `language.spec.ts`, `README.md`, `organisations`, `OrganisationRef`, `inOrganisation`.
- `decisions.md`, "[2026-12-06][f] — Design review: what was added, changed and accepted" — its items on the record-first limit (3), the secret holders of the host commands (4), checks on a signed-in session (9), the cap on password checks (10) and reset links (11). Keeps to it: A16, A6, A18 and A20, A16 and A19 restate them.
- `decisions.md`, "[2026-12-06][b] — Specify: how accounts, invitations and failed sign-ins behave" — one address one account across organisations, the account states, the limit, the owner-recovery command. Keeps to it: A8, A9, A16 and A7.
- `decisions.md`, "[2026-12-06][h] — Skeleton design: a generic error code, the health answer, missing texts, and what names an organisation" — names `OrganisationRef` and the source rule on it. Keeps to it: the identity lookups carry an `organisation` property holding an `OrganisationRef`, and their file joins the allowed list.
- `decisions.md`, "[2026-12-06][g] — Skeleton phase: one first table, test databases without a template, the browser-test version, fixed role names" — names `organisations` as the only first table and says the first table with `organisation_id` arrives with this phase. Keeps to it: A1 is that table set, written with the policy helper.
- Not about this code: none.
