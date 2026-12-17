# Herstelcoach

Herstelcoach is a coaching app for a small team of practitioners and their
athlete clients. This README takes a fresh checkout to a running app on your own
machine: install, prepare the databases, run the checks, start the app, and sign
in as the practice's owner.

Run every command from the repository's root folder, in the order given. The
commands are those of Ubuntu 24.04; on another Linux, use its own way of
installing and starting PostgreSQL 16.

Commands that begin with `sudo` need administrator rights. As root on a machine
without `sudo`, leave `sudo` out, and run `sudo -u postgres <command>` as
`su postgres -c "<command>"`.

## Install the tools

- **Node.js 24 and pnpm 10.** pnpm runs every project command on Node.js
  24.23.0, the version `.nvmrc` names, and downloads it the first time; the
  `node` on your `PATH` only starts pnpm itself, and pnpm 10 needs it to be
  18.12 or later. With nvm, `nvm install` in this folder installs the version
  `.nvmrc` names. Corepack, which comes with Node.js 24, then provides the pnpm
  version the project names:

  ```sh
  corepack enable pnpm
  ```

  Run the project's tools through pnpm (`pnpm test`, `pnpm exec …`), never as
  bare `node`, `vitest` or `tsc`: only pnpm uses the project's Node.js.

- **PostgreSQL 16**, the version the project is tested on, with its client
  tools, `postgresql-client-16`. `pnpm test` runs the backup and the restore with
  those tools, and they must be 16.10 or later: Ubuntu 24.04's own first release
  of them is older, and its updates bring a newer one, so update the package
  lists first:

  ```sh
  sudo apt update
  sudo apt install postgresql-16 postgresql-client-16
  ```

  Then check the version; it must say 16.10 or later within 16:

  ```sh
  pg_dump --version
  ```

  Where it names another major version, such as 17, put version 16's tools
  first on your `PATH` (`export PATH=/usr/lib/postgresql/16/bin:$PATH`, in every
  shell where you run the tests). Otherwise the backup test stops and names the
  version it found.

- **The Docker client, with its Compose plugin.** `pnpm test` runs
  `docker compose config` on the stack's files, which needs the client only, not
  a running Docker; [Run the app in containers](#run-the-app-in-containers)
  needs a running one. Install Docker Engine and the Compose plugin from
  Docker's own package repository, as Docker's page "Install Docker Engine on
  Ubuntu" describes (section 1 of `deploy/HOSTING.md` gives the same steps), or
  install Docker Desktop. Check it; the command prints a version number:

  ```sh
  docker compose version
  ```

- **`script`**, which `pnpm test` uses to give the secrets script a terminal. It
  comes with every Ubuntu, in the package `bsdutils` of util-linux; there is
  nothing to install.

- **Chromium for Playwright**, for the browser tests. See
  [Run the checks](#run-the-checks); a machine without it can install it there.

- **ffmpeg and ffprobe**, which read and convert uploaded videos. The server
  checks at its start that both answer, and does not start otherwise; the
  tests start the server, so they need them too. On Ubuntu or Debian both come
  in the package `ffmpeg`:

  ```sh
  sudo apt install ffmpeg
  ```

  It puts them at `/usr/bin/ffmpeg` and `/usr/bin/ffprobe`. The tests and
  `pnpm e2e` find them through two variables, which belong in your shell's
  environment, in every shell where you run the tests or `pnpm e2e` (add the
  lines to your shell's start-up file to keep them):

  ```sh
  export FFMPEG_PATH=/usr/bin/ffmpeg
  export FFPROBE_PATH=/usr/bin/ffprobe
  ```

  Where your ffmpeg is elsewhere, write its absolute paths instead. Without
  these variables, the tests that start a server stop with a message that
  names the missing one.

## Install the project

```sh
pnpm install --frozen-lockfile
```

The lockfile pins every dependency; `--frozen-lockfile` stops rather than change
it.

At the end it may print a box headed "Warning" that says `Ignored build
scripts:`, names some versions of `esbuild`, and suggests `pnpm approve-builds`.
Leave it: every later step works without those scripts, and you need not run
`pnpm approve-builds`.

## Choose the database port

The database setup and the tests look for the project's PostgreSQL at
`127.0.0.1`, on port 5432. If nothing else holds port 5432 on your machine, skip
this step.

If another program holds it — another PostgreSQL, for example — run the
project's PostgreSQL 16 on a free port. For port 5433:

```sh
sudo pg_conftool 16 main set port 5433
export LOCAL_DATABASE_PORT=5433
```

`LOCAL_DATABASE_PORT` belongs in your shell's environment, in every shell where
you run the database setup, the tests or `pnpm e2e`; add the `export` line to
your shell's start-up file to keep it. The port is then written in three places,
and nothing checks that they agree:

1. `LOCAL_DATABASE_PORT`, as above;
2. the port in `DATABASE_ADMIN_URL` (step [Set DATABASE_ADMIN_URL](#set-database_admin_url));
3. the port in `DATABASE_URL` in your `.env` (step [Configure the server](#configure-the-server)).

Use the same port wherever this README writes 5432 below: in the `psql` commands
and in `MIGRATION_DATABASE_URL`. The project does not
use `PGPORT`: that variable is every PostgreSQL client's setting, and would move
your other database tools to this database as well.

## Start the database

```sh
sudo pg_ctlcluster 16 main start
```

If it answers that the cluster is already running, go on; after changing the
port, restart it instead with `sudo pg_ctlcluster 16 main restart`.
`pg_lsclusters` shows the cluster's port and whether it is online.

## Give the database's superuser a password

This is the one step done by hand. Ubuntu's PostgreSQL lets its superuser,
`postgres`, in without a password only from the operating-system user of the
same name; the database setup logs in over `127.0.0.1`, which needs a password.
Choose one of your own:

```sh
sudo -u postgres psql -p 5432 -c '\password postgres'
```

`psql` asks for the new password twice.

## Set DATABASE_ADMIN_URL

The database setup reads the superuser's address from `DATABASE_ADMIN_URL`. Put
your password in place of `YOUR-PASSWORD`:

```sh
export DATABASE_ADMIN_URL='postgres://postgres:YOUR-PASSWORD@127.0.0.1:5432/postgres'
```

Write the characters `@ : / ? # %` in the password percent-encoded (`@` as
`%40`, for example). The setup accepts only an address on this machine
(`localhost`, `127.0.0.1` or `::1`) whose port is the one in
`LOCAL_DATABASE_PORT` (5432 when it is not set), and only a superuser's login.
Only the two setup commands read this variable. Keep it in your shell, out of
`.env` and out of any file you commit.

## Prepare the test databases

```sh
pnpm db:test:setup
```

It creates the two database roles the project uses, `herstelcoach_owner` and
`herstelcoach_app`, then the four databases the test workers use and the one the
browser tests use, and migrates them. For the backup test it also creates two
empty databases, `herstelcoach_backup_source` and `herstelcoach_backup_target`,
and three roles that cannot log in, `herstelcoach_check_nologin`,
`herstelcoach_check_member` and `herstelcoach_check_setting`. On every database
it makes, it takes from everyone the right to make temporary tables, which only
the owner role keeps. Run it once per machine; running it again is safe. Each
test run brings its databases up to the latest migration itself.

If you ran it before the backup test was added, run it again once: the backup
test stops, and says so, until its databases and roles exist.

When it cannot do its work, it stops with a message that names the step of this
README that fixes it.

## Run the checks

The last of the five checks, `pnpm e2e`, runs in Chromium through Playwright
1.63.0. On a machine that does not have Playwright's Chromium, install it first:

```sh
pnpm --filter @herstelcoach/e2e exec playwright install chromium
```

If Chromium is there but cannot start because system libraries are missing,
install them as root. On Ubuntu 24.04 these are `libnspr4`, `libnss3` and
`libasound2t64`:

```sh
sudo apt install libnspr4 libnss3 libasound2t64
```

or install everything Playwright names for Chromium (it asks for `sudo` itself):

```sh
pnpm --filter @herstelcoach/e2e exec playwright install-deps chromium
```

Then run the checks:

```sh
pnpm test
pnpm test:fast
pnpm lint
pnpm typecheck
pnpm e2e
```

- `pnpm test` runs the whole Vitest suite: unit, component and integration
  tests. The integration tests need the database.
- `pnpm test:fast` runs the unit and component tests only, and needs no database
  and no browser.
- `pnpm lint` checks lint and formatting with Biome; `pnpm typecheck` checks the
  types of every package.
- `pnpm e2e` runs the browser tests in Chromium. It builds the web app, starts
  the server on port 3100 and the web app on port 4173, against the browser-test
  database, and stops them when it is done. It never uses a server that is
  already running: if another program holds one of those ports, the run fails.
  [Move the server's ports](#move-the-servers-ports) says what to do then.
- Before any other browser test, `pnpm e2e` runs one test alone: the owner's
  first run, the Playwright project `first-run`. It runs the setup command (see
  [Make the practice and its owner](#make-the-practice-and-its-owner)) against
  the browser-test database, with settings of its own and not your `.env`, and
  follows the owner from the invitation email to the client list. When it
  fails, the other browser tests do not run. Running the tests at one screen
  width only, with `pnpm e2e --project desktop` or `pnpm e2e --project phone`,
  still runs it first.
- The browser tests' server writes its emails to `e2e/.outbox`, not to the
  development server's folder, and keeps its videos in `e2e/.videos`, which
  each run makes anew. Every other test that starts a server gives it a
  temporary video folder of its own and removes it when the server stops.

`pnpm test:coverage` writes a coverage report to `coverage/`.

## Prepare the development database

```sh
pnpm db:dev:setup
```

It creates the development database, `herstelcoach_dev`, with the same two roles,
and migrates it. Like the test setup, it takes from everyone the right to make
temporary tables there, which only the owner role keeps, and it reads
`DATABASE_ADMIN_URL`. If you ran it before that was added, run it again once.

## Configure the server

```sh
cp .env.example .env
```

`.env` holds the server's settings for development. It is not committed. The
copy runs the server in development mode, with keys that are good for
development only, and it writes emails to a folder instead of sending them. If
your PostgreSQL listens on another port than 5432, change the port in
`DATABASE_URL`. [The server's settings](#the-servers-settings) says what each
setting is for.

The copy keeps uploaded videos in `/var/tmp/herstelcoach-videos`. Make that
folder, readable by you alone:

```sh
mkdir -m 700 /var/tmp/herstelcoach-videos
```

If `mkdir` says the folder already exists, do not use it: someone else may own
it. Choose another path instead, as the next paragraph says.

To keep them elsewhere, make another folder and write its absolute path in
`VIDEO_DIR`. Where your ffmpeg is not at `/usr/bin` (see
[Install the tools](#install-the-tools)), write its two paths in `FFMPEG_PATH`
and `FFPROBE_PATH`.

If you made your `.env` from an older `.env.example`, it lacks settings that
signing in or the videos need, and the server will not start. Copy the file
again, or copy the lines your `.env` lacks from `.env.example`; keep your own
port in `DATABASE_URL`, your own `PORT` and your own video settings.

## Start the app

```sh
pnpm dev
```

This starts the server on `127.0.0.1:3000`, restarting it when its files change,
and the web app on <http://localhost:5173>, which forwards `/api` to the server.
The server's port is `PORT` in your `.env`; where another program holds port
3000, see [Move the server's ports](#move-the-servers-ports).

If the server prints a line that begins `Invalid server settings:` instead, the
line names each setting that is missing or wrong, and never its value. Correct
those in `.env` (see [Configure the server](#configure-the-server)) and start
again. `VIDEO_DIR` named there means the folder does not exist or you cannot
write in it; `FFMPEG_PATH` or `FFPROBE_PATH`, that no ffmpeg or ffprobe answers
at that path.

Open <http://localhost:5173>: the web app shows the sign-in screen. There is no
account yet; the next step makes the first one.

To see whether the server reaches its database, run this in a second terminal
while `pnpm dev` runs:

```sh
curl http://localhost:5173/api/health
```

It answers `{"database":"reachable"}`, or `{"database":"unreachable"}` when the
server cannot reach the database.

Stop both with Ctrl+C. pnpm then prints two lines that look like errors,
`ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` and `ELIFECYCLE Command failed`. That is how
`pnpm dev` stops; nothing went wrong.

## Make the practice and its owner

The app holds one practice — an organisation, in the commands' words — and the
practice's owner is its first practitioner. The setup command makes both and
emails the owner an invitation. It works only while the database holds no
organisation, so it is run once.

The development database must hold the latest migrations. `pnpm db:dev:setup`
above did that; if you prepared the database before you pulled new code, first
see [Apply new migrations](#apply-new-migrations).

Keep `pnpm dev` running, and in a second terminal, in the repository's root
folder, run the command with your practice's name, your own name and your email
address:

```sh
MIGRATION_DATABASE_URL='postgres://herstelcoach_owner:herstelcoach-local-only@127.0.0.1:5432/herstelcoach_dev' pnpm cli setup --org 'My Practice' --name 'Your Name' --email you@example.org --role physio --language en
```

All five options are needed:

- `--org`: the practice's name.
- `--name`: the owner's name, as the app shows it.
- `--email`: the owner's email address — one plain address in ASCII, on a
  domain such as example.org. In development no email leaves your machine, so
  any address of that form will do.
- `--role`: the owner's profession, `physio`, `strength_trainer` or
  `technique_analyst`.
- `--language`: the language of the owner's account and of the invitation
  email, `nl` for Dutch or `en` for English.

Put a value that holds spaces in quotes, as above. Write a value that starts with
a dash with an equals sign between option and value, for example
`--org=-Practice`.

`MIGRATION_DATABASE_URL` is the address of the database's owner role on the
development database, the same as in [Apply new migrations](#apply-new-migrations);
write your own port in place of 5432. Give it in front of the command, as above,
and never in `.env` or with `export`: the server refuses to start when
`MIGRATION_DATABASE_URL` is set. The command reads every other setting from your
`.env`; [About the host commands](#about-the-host-commands) says more.

When everything went well, it prints:

```text
Created the organisation and its owner, and sent the owner an invitation email.
```

If it prints `Nothing changed: an organisation already exists, so setup has been
run before.`, the database already holds its practice. To start over on your
own machine, see [Reset the local database roles](#reset-the-local-database-roles).

Now open the invitation. In development it is the newest line of the email file
(see [Find the app's emails](#find-the-apps-emails)):

```sh
tail -n 1 apps/api/.outbox/outbox.jsonl
```

The line is the email, written as one JSON object. Its `"link"` is the
invitation's address: `http://localhost:5173/invitation#` followed by a long
code. Open that address in your browser while `pnpm dev` runs. The names below
are those of the English pages.

1. The invitation page welcomes the owner by name. Choose a password of 12 to
   128 characters and press "Save password".
2. The page "Set up the second step" shows a code to scan. Scan it with an
   authenticator app on your phone, or type the key the page shows into the
   app. Enter the code the app then shows, and press "Confirm".
3. The page shows ten recovery codes, once. Each works once, for when you cannot
   use the authenticator app. Write them down or keep them somewhere safe, then
   press "I have saved them".
4. The page "Clients" opens, with the owner's name in the top bar: you are
   signed in as the owner. It lists the clients whose treatment team you are on;
   until there are any, it says "You are not on the treatment team of any client
   yet."

From then on, signing in asks for the email address and the password, and then
for the code from the authenticator app or one of the recovery codes.

The invitation's link works once, for 7 days. If it is lost or has expired, or
went to a wrong address, see [Recover the owner's access](#recover-the-owners-access).

## Find the app's emails

In development no email leaves your machine. `.env.example` sets
`MAIL_TRANSPORT` to `file`: the server and the host commands then add each email
as one line of JSON to the file `outbox.jsonl`, in the folder that `MAIL_OUTBOX`
names. Both run in the folder `apps/api`, so the `.outbox` of `.env.example` is
`apps/api/.outbox`, and the emails are in `apps/api/.outbox/outbox.jsonl`, the
newest last. git ignores the folder.

The links in that file work, so the folder and the file are readable by your
own user only; keep them to yourself.

Three kinds of email land there. Each line names its kind as `"template"`:

- `invitation` — the owner's invitation, from the setup command or an owner
  recovery.
- `second-step-setup` — a link to set up the second step, sent when a
  practitioner who has none signs in. It opens the page "Set up the second
  step"; press "Continue", and go on as in step 2 above.
- `password-reset` — a link to choose a new password. "Forgot your password?"
  on the sign-in screen asks for one; that page and the page the link opens are
  open to anyone, signed in or not.

Each line also holds the recipient (`"to"`), the `"subject"`, the email's
`"text"` and its `"link"`.

The browser tests' server writes its emails to `e2e/.outbox` instead.

The local stack (see [Run the app in containers](#run-the-app-in-containers))
sends its emails to its mail viewer, not to this file: open
<http://localhost:8425> to read them.

## Recover the owner's access

The owner-recovery command helps the owner back in when the owner cannot get in
alone:

```sh
MIGRATION_DATABASE_URL='postgres://herstelcoach_owner:herstelcoach-local-only@127.0.0.1:5432/herstelcoach_dev' pnpm cli owner-recovery
```

What it does depends on whether the owner has set a password yet.

- **The owner has not set a password yet** — the invitation is lost, has
  expired, or was never sent. The command makes a new invitation and emails it;
  the earlier link stops working. It prints:

  ```text
  Made the owner a new invitation and sent it by email; the earlier link no longer works.
  ```

  If the invitation went to a wrong address, give the right one with `--email`:

  ```sh
  MIGRATION_DATABASE_URL='postgres://herstelcoach_owner:herstelcoach-local-only@127.0.0.1:5432/herstelcoach_dev' pnpm cli owner-recovery --email right@example.org
  ```

  It then prints `Corrected the owner's email address and made a new invitation
  and sent it by email; the earlier link no longer works.`

- **The owner has set a password** — and can no longer give a code from the
  authenticator app, whether or not any recovery codes are left. The command
  resets the owner's second step, ends all their sessions and clears their
  failed sign-in attempts. It prints:

  ```text
  Reset the owner's second step and ended their sessions. Their next sign-in sends a setup link by email; if none arrives, one was made in the last 5 minutes: sign in again after that.
  Cleared the failed sign-in attempts for the owner's address.
  ```

  The owner then signs in with their password, and the sign-in screen says that
  an email with a link to set up the second step was sent. If no email arrives,
  one was made in the last 5 minutes, as the first line says: sign in again
  after that. Opening the link and pressing "Continue" leads
  through steps 2 to 4 of
  [Make the practice and its owner](#make-the-practice-and-its-owner).

  An owner who has set a password keeps their email address: no command
  corrects it. With `--email`, the command prints `Nothing changed: the owner
  has set a password, so their email address cannot be corrected here.`

A forgotten password needs no command: "Forgot your password?" on the sign-in
screen sends a link to choose a new one.

## About the host commands

`pnpm cli setup` and `pnpm cli owner-recovery` are the host commands: they are
run by whoever looks after the app, on the machine it runs on, and not from the
web app.

**Their settings.** Run through `pnpm cli`, a command reads your `.env` for
every setting the shell does not give it; a setting given in the shell wins.
Each command reads `APP_ENV`, `PUBLIC_BASE_URL`, `ADDRESS_HASH_KEY` and the
mail settings, as the server does, and `MIGRATION_DATABASE_URL`, which only the
shell gives. Two of them must be the server's own:

- `PUBLIC_BASE_URL`, from which the invitation's link is made: with another
  one, the link leads elsewhere.
- `ADDRESS_HASH_KEY`: with another key, an owner recovery clears none of the
  owner's failed sign-in attempts, and still says it did.

When a setting is missing or wrong, the command changes nothing and prints a
line that begins `Invalid command settings:`, naming each such setting and never
its value.

**What they print.** One or two lines, never a link, a code or what you typed.
A line that begins `Nothing changed:` says what was refused and why. Any other
failure prints `Failed with` and the class of the error, with its code where it
has one.

**Exit status.** `echo $?`, run right after a command, shows its exit status.
When it is not 0, pnpm adds a line of its own under the command's, `ELIFECYCLE
Command failed with exit code 1.` (or `2`); it says no more than the status does:

- `0` — everything was done, the email sent included.
- `1` — refused, failed, or done only in part.
- `2` — called wrongly: an option missing, unknown, given twice, or with a value
  it does not take. Nothing was read or changed, and the command printed how to
  call it, one of these lines (a word other than `setup` or `owner-recovery`
  after `pnpm cli` prints both):

  ```text
  Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>
  Usage: pnpm cli owner-recovery [--email <address>]
  ```

Status 1 after `setup` can mean that the practice and its owner were made and
only the email failed. The command then prints `Created the organisation and its
owner; the invitation is stored.` and a line that begins `Invitation email not
sent`. Do not run `setup` again — it would refuse, since the practice exists; run
`owner-recovery`, which sends a new invitation.

Status 1 after an `owner-recovery` that reset the second step, with a line that
begins `Failed sign-in attempts not cleared`, means the reset stands; the
attempts lapse within 15 minutes.

**In the local stack.** The same commands run in the stack's `cli` container, as
[Run the app in containers](#run-the-app-in-containers) shows.

## The server's settings

The server reads these from its environment; in development, from `.env`. When
one is missing or wrong, it does not start, and names the setting without its
value.

- `APP_ENV` — where the server runs: `development` on your own machine, `test`
  for the browser tests' server, `production` for the real app. Required. In
  `production` the server refuses settings that are only for development (see
  below).
- `DATABASE_URL` — the address of the database for the role the server runs as,
  `herstelcoach_app`.
- `PUBLIC_BASE_URL` — the web app's address, such as `http://localhost:5173`,
  without a path. The links in emails are made from it.
- `PORT` — the server's port, 3000 when it is not set.
- `HOST` — the address the server listens on, `127.0.0.1` when it is not set.
  `.env.example` does not name it.
- `SECOND_STEP_KEY` — the key that encrypts each practitioner's authenticator
  secret, and `SECOND_STEP_KEY_ID`, a name for that key of 1 to 64 letters,
  digits, `_` or `-`. Do not change either once people have set up their second
  step: the server can then no longer check their authenticator codes.
- `ADDRESS_HASH_KEY` — the key with which failed sign-in attempts are counted
  per email address, without storing the address. The host commands need the
  same one.
- `MAIL_TRANSPORT` — `file` to write emails to a folder, `smtp` to send them.
  - With `file`: `MAIL_OUTBOX`, the folder (see [Find the app's emails](#find-the-apps-emails)).
  - With `smtp`: `SMTP_HOST` and `SMTP_PORT`, the mail server; `SMTP_SECURE`,
    `true` when the connection starts encrypted and `false` when it does not;
    `MAIL_FROM`, the sender's address, one plain address; and, when the mail
    server asks for a login, `SMTP_USER` and `SMTP_PASSWORD`, both or neither.

    Outside production, with `SMTP_SECURE=false`, the server does not insist on
    encryption: to a mail server that offers none, it logs in and sends over a
    plain connection, so the password and the links in the emails travel
    readable. That is meant for a mail viewer on your own machine, such as the
    local stack's. Never point a development setup at a mail server elsewhere.
- `VIDEO_DIR` — the folder that holds the uploaded videos, as an absolute path.
  Required. It must exist, and the server must be able to write in it; the
  server checks both at its start.
- `FFMPEG_PATH` and `FFPROBE_PATH` — the absolute paths of ffmpeg and ffprobe,
  `/usr/bin/ffmpeg` and `/usr/bin/ffprobe` with Ubuntu's or Debian's package
  (see [Install the tools](#install-the-tools)). Required. The server checks at
  its start that each answers its version.

Each key is 32 bytes written in base64; the two keys must differ, and neither
may be all zeros. Instead of a key itself, `SECOND_STEP_KEY_FILE` or
`ADDRESS_HASH_KEY_FILE` can name a file that holds it; give the key or its file,
not both. A password can come from a file in the same way, which is how the
containers get theirs: `DATABASE_PASSWORD_FILE` for the password of
`DATABASE_URL`, which then carries none; `SMTP_PASSWORD_FILE` in place of
`SMTP_PASSWORD`; and, for `pnpm db:migrate` and the host commands,
`MIGRATION_DATABASE_PASSWORD_FILE` for the password of
`MIGRATION_DATABASE_URL`.

`MIGRATION_DATABASE_URL` is not a setting of the server: it is the owner role's
address, for `pnpm db:migrate` and the host commands only, and the server
refuses to start when it is set.

With `APP_ENV=production`, the server and the host commands refuse the keys of
`.env.example`, the local database password, the `file` mail transport, a
`PUBLIC_BASE_URL` that does not begin with `https://`, and an example address
under `.invalid` left in `PUBLIC_BASE_URL`, `SMTP_HOST` or `MAIL_FROM`; an SMTP
connection that
does not start encrypted must then switch to encryption. Make each key of your
own with:

```sh
openssl rand -base64 32
```

Run it once for each key, so that the two differ.

## Move the server's ports

Port 3000, for the server in development, and port 3100, for the server the
browser tests start, are defaults that a machine can move.

- Where another program holds port 3000, write another port in your `.env`, for
  example `PORT=3300`. The server and the web app's forwarding of `/api` both
  read it, so the one line moves both.
- Where another program holds port 3100, set a free port for the browser tests'
  server before `pnpm e2e`:

  ```sh
  export LOCAL_E2E_API_PORT=3400
  ```

The web app's own ports, 5173 for `pnpm dev` and 4173 for `pnpm e2e`, must be
free: the web app stops rather than move to another port.

## Apply new migrations

`pnpm test` and `pnpm e2e` migrate their own databases. The development database
is migrated by `pnpm db:dev:setup`, which you can run again after pulling a new
migration, or by `pnpm db:migrate`.

`pnpm db:migrate` reads the address of the owner role, which applies the
migrations, from `MIGRATION_DATABASE_URL` in the shell's environment. It is not
in `.env`: the server refuses to start when that variable is set. On your own
machine, with the local password the setup gives the role:

```sh
MIGRATION_DATABASE_URL='postgres://herstelcoach_owner:herstelcoach-local-only@127.0.0.1:5432/herstelcoach_dev' pnpm db:migrate
```

New code can also bring new settings. When the server will not start after a
pull and names settings, see [Configure the server](#configure-the-server).

## Reset the local database roles

The database setup stops when a role named `herstelcoach_owner` or
`herstelcoach_app` already exists and differs from the role the setup makes —
a superuser, for example, a role that may create roles or databases, one with
role memberships, or an application role that owns objects; the message lists
what differs. It stops in the same way for the backup test's three roles,
`herstelcoach_check_nologin`, `herstelcoach_check_member` and
`herstelcoach_check_setting`, and when one of its databases already exists and
is owned by another role than `herstelcoach_owner`. To start over, remove the
project's local databases and these roles, then run the setup steps again. This
deletes the local test and development data and nothing else:

```sh
sudo -u postgres psql -p 5432 -v ON_ERROR_STOP=1 <<'SQL'
DROP DATABASE IF EXISTS herstelcoach_test_1 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_2 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_3 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_4 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_e2e WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_dev WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_backup_source WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_backup_target WITH (FORCE);
DROP ROLE IF EXISTS herstelcoach_check_member, herstelcoach_check_setting, herstelcoach_check_nologin;
DROP ROLE IF EXISTS herstelcoach_app;
DROP ROLE IF EXISTS herstelcoach_owner;
SQL
pnpm db:test:setup
pnpm db:dev:setup
```

If PostgreSQL refuses to drop a role because objects in another database depend
on it, connect to that database (`sudo -u postgres psql -p 5432 -d <database>`),
run `DROP OWNED BY herstelcoach_app;` or `DROP OWNED BY herstelcoach_owner;`
there, and drop the role again.

## Run the app in containers

The local stack runs the app in the same containers as the real host: the
database, the migration, the server and the proxy, with a mail viewer beside
them. You reach it over plain HTTP; on the host the proxy adds HTTPS.

It needs Docker with Docker Compose 2.24.4 or later, pnpm (see
[Install the tools](#install-the-tools)) and `openssl`. It needs neither
[Install the project](#install-the-project) nor a database of your own: it has
its own, in a Docker volume, apart from the development database.

**Prepare it once.** From the repository's root folder:

```sh
pnpm stack:init
```

It does three things, each only when its result is not there yet:

- It generates the six secrets — three database passwords, two keys and a mail
  password — each as a file in `deploy/secrets.local`, from random values. It
  prints the files' names, never a value. Run again, it changes none of them.
- It makes the folder `deploy/backups.local`, for the stack's backups, readable
  by you alone.
- It copies `deploy/local.env` to `deploy/.env`, the stack's settings. Never copy
  either file to a host: they run the app with development settings.

git ignores all three.

A `deploy/.env` made before the video library came in lacks the setting
`SERVER_MEMORY_LIMIT`, and `pnpm stack:init` leaves an existing file as it is:
every `docker compose` command then stops and names the setting. This adds the
line `deploy/local.env` has, `SERVER_MEMORY_LIMIT=1g`, when it is missing, and
does nothing otherwise:

```sh
grep -q '^SERVER_MEMORY_LIMIT=' deploy/.env || printf '\nSERVER_MEMORY_LIMIT=1g\n' >> deploy/.env
```

On Linux, the stack's backup runs as user number 1000, the server image's user,
and writes into `deploy/backups.local`. Your own user number is what this
prints:

```sh
id -u
```

If it is not 1000, give the folder to user 1000, as the hosting guide does for
the host's backup folder:

```sh
sudo chown 1000 deploy/backups.local
```

The folder is then that user's, so you read the backups in it with `sudo`.

**Start it.**

```sh
pnpm stack:up
```

It builds the images and starts the containers. The migration runs first and
ends by itself; the command returns once the database, the server, the proxy
and the mail viewer report healthy. Then open, in a Chromium-based browser
(Chrome, Edge), the only kind in which signing in over plain
`http://localhost` has been tried:

- the app on <http://localhost:8480>;
- the mail viewer on <http://localhost:8425>, where every email the stack sends
  lands.

Both are published on your own machine only (`127.0.0.1`). Where another
program holds one of the two ports, change `PROXY_PORT` or `MAIL_VIEWER_PORT` in
`deploy/.env` — for `PROXY_PORT`, also the port in `SITE_ADDRESS` and
`PUBLIC_BASE_URL` — and start it again.

Every `docker compose` command below is run in the folder `deploy`, where
`deploy/.env` names both of the stack's Compose files, so no command has to:

```sh
cd deploy
```

**Run the host commands in the stack.** The commands of
[About the host commands](#about-the-host-commands) run in the stack's `cli`
container:

```sh
docker compose run --rm -T cli setup --org 'My Practice' --name 'Your Name' --email you@example.org --role physio --language en
```

```sh
docker compose run --rm -T cli owner-recovery
```

They take the same options, print the same lines and exit with the same
statuses as through `pnpm cli`, without pnpm's `ELIFECYCLE` line; a usage line
they print still says `pnpm cli`, and stands for this form. They take their
settings from the stack and need no `MIGRATION_DATABASE_URL`. The invitation and
every other email is in the mail viewer, not in the email file; its link opens
the app on <http://localhost:8480>.

**Stop it.**

```sh
docker compose down
```

The database's volume stays, and `pnpm stack:up`, from the repository's root
folder, starts the stack again with its data.

**Reset it.** To start over with an empty database, remove the stack's volumes
and the secrets in one command, so that the secrets go only once the volumes
are gone: the database keeps the passwords it was first given, and new secrets
beside an old volume would lock the server out of its database.

```sh
docker compose down -v && rm -rf -- secrets.local
```

Then go back to the repository's root folder, and run `pnpm stack:init` and
`pnpm stack:up` again.

**One stack on a computer.** The stack's name, its database volume and its two
ports are the same in every copy of this repository, a git worktree included,
so a second copy does not get a stack of its own: its `docker compose` commands
act on the stack the first one started. Use the stack from one copy at a time.
Before you start it from another copy, reset it in the copy that started it;
otherwise the other copy's `pnpm stack:init` makes secrets that the database
already there does not know.
