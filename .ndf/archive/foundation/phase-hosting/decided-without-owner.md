# Decisions made without the owner — phase `hosting`

On 2026-12-14, after Task 3, the run stopped with four decisions for the owner (ghosty), each with a
recommendation. The owner answered: "Make all judgment calls by yourself. You also have permission
to run the installing commands". This is the file of what was then decided without them: those four
(entries 1 to 4), and whatever follows in the phase (entry 5 is about the owner's machine). It is for
the owner to read after the phase: each entry says where the workflow would have stopped, what was
chosen, why, and what changing it afterwards would take. The formal record of each decision is its
entry in `.ndf/active/foundation/decisions.md`, named here by its handle.

Not covered by that instruction, and still the owner's alone: pushing to the remote, anything that
cannot be undone outside this repository, and the database superuser's password, which nobody but
the owner holds.

## Entries

Newest last.

### 1. No limit on requests per visitor at the proxy (2026-12-14)

**Where the workflow would have stopped.** The security reviews of the `sign-in` phase left it to
this phase to decide whether the proxy limits how many requests one visitor sends to sign-in,
password reset and the emailed links.

**Chosen.** Not in this phase. The proxy is built as planned, and the hosting guide names the
missing limit as a known gap.

**Why.** The limit protects the app being reachable, not anyone's data; guessing a password stays
limited per email address by the app itself. Standard Caddy has no such limit, so adding it means a
proxy built with a third-party module and tasks the plan does not have.

**Changing it later.** Run `/planning` on the `foundation` feature with the request to add a limit
per visitor at the proxy; it becomes an amendment with its own tasks. Until then: someone who
floods those addresses can slow the app or keep others out until the flood stops, and someone who
holds a valid password can pile up session records by signing in over and over, which nothing
removes.

Record: `decisions.md`, entry [2026-12-14][v], item (1).

### 2. The app's database account can make no temporary tables, anywhere (2026-12-14)

**Where the workflow would have stopped.** An open question since the `skeleton` phase: one
temporary table made by the app's own database account would make the server's safety check stop
the server, and nothing but a convention prevented it.

**Chosen.** The right is taken away on the hosted database (when it is made and after every
restore) and on the local test and development databases.

**Why.** A future mistake then fails in the tests, before it reaches a host. It costs one line in
the hosting files and one in the local setup.

**Changing it later.** Remove the line from `deploy/db/database-rights.sql` and from the local
setup, and run the two setup commands again. On a host already running, the right comes back only
by a statement of the database's owner (`GRANT TEMPORARY ON DATABASE herstelcoach TO PUBLIC`).

Record: `decisions.md`, entry [2026-12-14][v], item (2).

### 3. Six small notes for the hosting guide (2026-12-14)

**Where the workflow would have stopped.** Six notes of the earlier phases said "hosting decides":
what the guide says about the host commands' usage lines, about running one server and its shared
limits, about emails dropped when the queue is full, about how fast the email service must answer,
about never changing the second-step key, and whether a stop of the server gets a time limit of
its own for unsent emails.

**Chosen.** Five become short paragraphs in the guide. The sixth is not built: the guide only says
that a stop can lose emails still queued.

**Why.** Each is the smallest answer to its note, and all of it is text.

**Changing it later.** Edit `deploy/HOSTING.md`. A time limit of its own for the stop would be new
code, through `/planning`.

Record: `decisions.md`, entry [2026-12-14][v], item (3).

### 4. The restore test's helper is named in the plan and gets a test (2026-12-14)

**Where the workflow would have stopped.** Two reviews disagreed twice on whether the plan must say
where a small test helper lives; a review that objects twice goes to the owner.

**Chosen.** The plan names the file (`apps/api/test-support/session-check.ts`) and a test for it.

**Why.** Two lines of plan text, and a helper that answers "is this old session refused?" should
not itself go untested.

**Changing it later.** Nothing to undo; the helper is test support only.

Record: `decisions.md`, entry [2026-12-14][v], item (4).

### 5. The PostgreSQL client tools are unpacked under the home directory, not installed system-wide (2026-12-14)

**Where the workflow would have stopped.** Task 4 needs `pg_dump`, `pg_restore` and `psql` of
version 16. The owner allowed the installing command, but `sudo` asks for a password on this
machine, which an agent never asks for.

**Chosen.** The same Ubuntu packages (`postgresql-client-16` and `libpq5`, 16.16) were downloaded
with `apt-get download` and unpacked with `dpkg -x` into `~/.local/share/herstelcoach-pg16/`.
Nothing outside that folder changed. The test commands of this session name that folder in `PATH`
and `LD_LIBRARY_PATH`; no tracked file does.

**Why.** It gives Task 4 the tools without the owner's password.

**Changing it later.** `sudo apt-get install -y postgresql-client-16` puts the tools on the
system's own path; the folder can then be deleted. Until then, `pnpm test` in a shell without those
two variables fails at the backup test with the message that names the missing tools.

Record: none in `decisions.md`; this is the owner's machine, not the project.

### 6. The hosting guide was written before the files it describes (2026-12-14)

**Where the workflow would have stopped.** After Task 3 the next task, the backup command, needs
the database superuser's password, which only the owner has. Every other open task builds on that
one, except the guide.

**Chosen.** Task 9, the guide (`deploy/HOSTING.md`), was built out of order, from the plan. Where
the plan fixed no name — the folder on the host, the settings the owner fills in, the log file of
the nightly backup — the guide fixed one, and the later tasks follow the guide.

**Why.** Waiting would have left the phase idle. The container check at the end runs every command
of the guide against the built files, so a command that does not fit is found there.

**Changing it later.** Nothing to undo. Until the container check has run, no command in the guide
has been tried: its last section says so.

Record: `decisions.md`, entry [2026-12-14][w], items (1) to (4).

### 7. The security review's second round on the guide was answered without a third (2026-12-14)

**Where the workflow would have stopped.** A reviewer that still has points after a task's one fix
round goes to the owner. The security review of the guide found ten points, none serious; all were
fixed. Its re-check confirmed all ten and added four small ones about the fix itself — one a slip
of mine: after a failed decryption of a backup copy, the guide's clean-up command could have
deleted an original backup of the same name.

**Chosen.** The four were fixed in a second change to the guide, and not sent for a third review.

**Why.** The reviewer wrote that nothing needed a change before the task could close, and the four
are one-line edits to a document.

**Changing it later.** Ask for a security review of `deploy/HOSTING.md` at any time; the container
check in Task 10 runs its commands in any case.

Record: `decisions.md`, entry [2026-12-14][w], item (5).

### 8. A test touched the development database once, and no longer can (2026-12-15)

**What happened.** The first version of Task 4's setup test ran the development-database setup
against `herstelcoach_dev`, twice, before the review caught it. That setup applied the
temporary-tables rule there, brought the database's tables up to date, and set the app's two
database accounts to the local development password, as it does every time it runs. Nothing was
dropped or recreated.

**Chosen.** The test was changed in the fix round: it now makes a throwaway database and drops it
again, and no test names the real development database.

**Why it is here.** I had said I would run `pnpm db:dev:setup` once after the review. The test had
already done the same thing, so I did not run it again.

**Changing it later.** Nothing to undo. If your own app shows a database error after this, run
`pnpm db:dev:setup` yourself; it is the supported way to bring that database in line.

Record: `decisions.md`, entry [2026-12-15], item (6).

### 9. Task 4's fixes were made by a fresh builder, and its second round was not reviewed again (2026-12-15)

**Where the workflow would have stopped.** Two places. The routine has the orchestrating session
apply review fixes itself; here there were thirteen across six files it had not read. And the test
review, after confirming its seven points fixed, raised three more about the fix's own tests — a
reviewer that objects twice goes to the owner.

**Chosen.** A fresh builder made the fixes with the findings as its whole scope. The three later
points — each one test — were added in a second change, each shown to fail when the code it guards
is broken, and not sent for a third review.

**Why.** Fewer mistakes than patching unfamiliar files by hand; and three single tests with proof
that they bite do not need another round.

**Changing it later.** Ask for a test review of Task 4 at any time; the whole suite, 5,754 tests,
passes on its final code.

Record: `decisions.md`, entry [2026-12-15], item (7).

### 10. The restore got checks the plan did not have, and they are not proof against a forged backup (2026-12-15)

**Where the workflow would have stopped.** Two places. The security review of the restore asked
for checks the plan did not have, which changes what the task must do. And after the fix both the
test review and the security review still had points — a reviewer that objects twice goes to the
owner.

**Chosen.** The checks were added. Before loading a backup, the restore now refuses to run as
anyone but the app's owner database account, and never as the database's admin. After loading, it
verifies that every session and emailed link was ended and that the separation between practices is
still switched on for every table that needs it; if not, the whole restore is undone. The second
round's points were fixed in a second change and not reviewed a third time.

**What this does not give you.** A backup file that someone altered on purpose, knowing these
checks, can still pass them or leave the database loaded after a failed restore. The security
reviewer says no check inside the restore can prevent that. What protects you is what the guide
already says: restore only backups you made and kept encrypted yourself.

**Why.** The first check closes a real mistake (running the restore with the admin account). The
others cost a few lines and catch damaged or carelessly altered files.

**Changing it later.** Remove the checks from `deploy/db/restore-check.sql` and
`deploy/db/end-sessions-and-links.sql`; the tests that hold them are in
`deploy/backup-restore.test.ts`. Ask for a security review of Task 5 at any time; the whole suite,
5,813 tests, passes on its final code.

Record: `decisions.md`, entry [2026-12-15][a], items (4) to (7).

### 11. The proxy compresses the web app, and four smaller choices on the container images (2026-12-15)

**Where the workflow would have stopped.** The reviews of the two container images proposed things
the plan did not have, and a change to the plan's design is the owner's to approve. One reviewer
also still had a point after the fix.

**Chosen.**
- The proxy sends the web app's files compressed, so the app loads faster on a phone. Answers that
  hold a person's data are not compressed.
- Stray settings files, keys and backup files left in a source folder are kept out of the images.
- `run.sh backup` with something typed after it now prints the list of commands instead of quietly
  making a backup.
- Not taken: tying the proxy to one exact Caddy release (a rebuild now brings Caddy's security
  fixes), and a checksum on PostgreSQL's signing key (that file is republished when its expiry is
  extended, and the build on the host would then fail for no security reason).
- On the host, the proxy runs with every special right removed except opening ports 80 and 443
  (built in Task 7; tried on the built image, it starts and serves).
- The restore keeps its temporary file on disk, not in memory: the same data already lies on that
  disk in the database, and memory would limit how large a backup can be restored.
- The test reviewer's last point, one missing check, I added myself and did not send for a third
  review.

**Why.** You rank ease of use high, and compression is invisible to users except in speed. The
others are small protections against mistakes.

**Changing it later.** Remove the line `encode zstd gzip` from `deploy/proxy/Caddyfile` and its
test in `deploy/compose.test.ts` to stop compressing. To tie Caddy to a release, change `caddy:2`
in `deploy/proxy.Dockerfile` to that release and the test with it.

Record: `decisions.md`, entries [2026-12-15][c], [2026-12-15][d] and [2026-12-15][e].

### 12. What the reviews changed in the hosted setup (2026-12-15)

**Where the workflow would have stopped.** The reviews of the production Compose file proposed
things the plan did not have, and two reviewers still had a point after the fix.

**Chosen.**
- The database writes its errors to its log without their details. Otherwise an email address
  would land there every time someone is invited whose address is already in use, and later a
  note's text could. You still see the full error where you run a command yourself.
- The app's own containers run with every special right removed.
- The stack has a fixed name, `herstelcoach`, so its containers are called
  `herstelcoach-server-1` and so on, not after the folder. It does not touch your development
  database container `herstelcoach-postgres`: I checked that one belongs to no stack.
- The server, the host commands and the restore share one image, so a restore after an update
  never runs with old scripts.
- The database's first start refuses a password file it cannot read, where it would otherwise
  have created the app's database accounts without a password.
- Not taken: separate internal networks for the proxy and the database. The security reviewer
  called it an extra layer only and accepted leaving it.
- The two last review points I changed myself and did not send for a third review.

**Why.** The first is the same protection the app's own logs already have. The others are small
and cheap before a host exists; renaming the stack later would leave the certificate storage
behind.

**Changing it later.** For full error details in the database's log, remove the `command:` line
of `db` in `deploy/compose.yaml` and its test. Everything here is in `deploy/compose.yaml` and
`deploy/db/init/10-roles-and-database.sh`, held by `deploy/compose.test.ts`.

Record: `decisions.md`, entries [2026-12-15][f] and [2026-12-15][g].

### 13. The local stack and the secrets script (2026-12-15)

**Where the workflow would have stopped.** The reviews of the local stack and of the script that
makes the secret files proposed things the plan did not have, and two reviewers still had a point
after the fix.

**Chosen.**
- The secrets script makes every password and key first and writes nothing until it has them
  all. A failing or missing `openssl` can no longer leave a folder with only some of the six files (a disk that fills up in the middle of writing still can).
- It refuses a mail password with a space before or after it. The server would have sent the
  password without those spaces, and your emails would simply not have gone out.
- It refuses a folder that belongs to another user, and one that is a link to somewhere else.
- The mail viewer of the local stack gets the same log limits and reduced rights as the other
  containers.
- The README's command to start over is one line that removes the database and the secrets
  together. Removing the secrets alone locks the app out of its database.
- The README says that every copy of the project on one computer shares one stack. That is
  true for the worktrees this project is built in, and it follows from the fixed stack name of
  entry 12.
- The last two review points I changed myself and did not send for a third review.

**Something you should know.** The local stack ran here today, started from a fresh copy with
the README's two commands, and everything I looked at worked first time. I started it for a
first look and took it down again before the formal check.

**Why.** Each is a protection against a mistake that is easy to make and hard to diagnose.

**Changing it later.** Everything is in `deploy/scripts/generate-secrets.sh`,
`deploy/compose.local.yaml` and the README's section "Run the app in containers", held by
`deploy/compose.test.ts`.

Record: `decisions.md`, entries [2026-12-15][i] and [2026-12-15][j].

### 14. One unreliable test from an earlier phase gets fixed in this one (2026-12-15)

**Where the workflow would have stopped.** The whole test suite failed once, on one test of the
second-step sign-in screen, built in the `sign-in` phase. A change outside the phase's own files
needs the owner's go-ahead.

**Chosen.** The fix is added to this phase's last task: the test waits for the requests it
checks, where it now reads them a moment too early. One line of one test; no change to the app.

**Why.** The app is not at fault: the test checks a list of requests just before the last one is
sent, and loses that race about once in a few hundred runs. It had already stopped two commits
in this phase without anyone seeing which test it was. A test that fails now and then for no
reason teaches everyone to rerun without reading.

**Changing it later.** Nothing to undo; the test checks the same thing as before.

Record: `decisions.md`, entry [2026-12-15][k].

### 15. The container check, and three things it left as they are (2026-12-15)

**Where the workflow would have stopped.** The check showed things the plan had not expected,
the security review of the guide still had points after its correction, and the phase's own
final check is the same exercise as the last task's.

**What happened.** The whole stack was built and started on your computer from a fresh copy of
the code and walked through nine steps: start, what is inside the images, the open ports, the
proxy, the refusal of placeholder settings, the first run of an owner in a real browser, the
home-screen install check, a backup restored into a new database, and the guide's other commands.
It passed the first time, and a second time when an independent checker repeated it. Nothing of
it is left on Docker; your development database was not touched.

**Chosen.**
- **One step was done by another means than its words.** For the restore, the new database
  volume's name was given to Docker Compose in the shell, not typed into the stack's `.env`
  file: this project forbids an agent to touch any file of that name, and I left that rule alone.
  Compose treats the two the same. What nobody has done yet is edit that line by hand, as you
  will on a host.
- **The proxy's own error answer stays without the security headers.** When the server is
  down, the proxy answers with an empty "502". Those headers protect a page's content, and
  there is none. The security reviewer accepted this.
- **The same run counts for the phase's final check.** It was not run a third time.
- **The guide's last corrections were not reviewed again.** The security reviewer asked for
  safer wording in two recovery steps and a more modest account of what a local run proves. I
  made those edits myself.

**What a local run cannot show, and you will see on the host.** HTTPS on your real domain
name; file rights on Linux; the app in production mode with your real mail service; the
firewall. The guide says at which step you see each.

**Changing it later.** For security headers on the proxy's own errors: a `handle_errors` block
in `deploy/proxy/Caddyfile`, through `/planning`.

Record: `decisions.md`, entry [2026-12-15][l].

### 16. At the phase's close: recovery codes after a restore, and how the phase is merged (2026-12-15)

**Where the workflow would have stopped.** Two places. An open question from the start of this
phase was yours to answer: a recovery code that someone used after a backup was made works again
once that backup is restored. And at every phase's close you are asked how to merge it.

**Chosen.**
- **Recovery codes are left as the backup has them.** The restore does not cancel them. The
  guide's restore section now says: if a code was used because a phone was lost or stolen, reset
  that person's second step after the restore, and they get new codes.
- **The phase is merged as one commit** on the integration branch, with its tag, as the three
  phases before it. Nothing is pushed: that stays yours.

**Why.** The app has no button for "give me new recovery codes"; the only way to new codes is
setting the second step up again. Cancelling every code at a restore would leave each
practitioner without any until you reset them one by one, on a day that has already cost the
practice its recent work. A code that comes back is one its owner already used, and it still
needs the password.

**Changing it later.** To cancel all codes at a restore instead: one statement in
`deploy/db/end-sessions-and-links.sql` and a test, through `/planning`.

**Still open, and yours.** Old sign-in sessions and emailed links are never cleaned out of the
database. Cleaning them on a schedule needs your decision and a change to the project's own
rules about what a scheduled job may delete; it is noted in `.ndf/project/project.md` for the
first feature that adds a scheduled job.

Record: `decisions.md`, entry [2026-12-15][m].
