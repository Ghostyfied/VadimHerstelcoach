# Herstelcoach

Herstelcoach is a coaching app for a small team of practitioners and their
athlete clients. This README takes a fresh checkout to a running app on your own
machine: install, prepare the databases, run the checks, start the app.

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

- **PostgreSQL 16**, the version the project is tested on:

  ```sh
  sudo apt install postgresql-16
  ```

- **Chromium for Playwright**, for the browser tests. See
  [Run the checks](#run-the-checks); a machine without it can install it there.

## Install the project

```sh
pnpm install --frozen-lockfile
```

The lockfile pins every dependency; `--frozen-lockfile` stops rather than change
it.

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
browser tests use, and migrates them. Run it once per machine; running it again
is safe. Each test run brings its databases up to the latest migration itself.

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

`pnpm test:coverage` writes a coverage report to `coverage/`.

## Prepare the development database

```sh
pnpm db:dev:setup
```

It creates the development database, `herstelcoach_dev`, with the same two roles,
and migrates it. Like the test setup, it reads `DATABASE_ADMIN_URL`.

## Configure the server

```sh
cp .env.example .env
```

`.env` holds the server's settings for development: `DATABASE_URL`, the
address of the development database for the role the server runs as;
`PUBLIC_BASE_URL`, the web app's address; and `PORT`, the server's port. It is
not committed. If your PostgreSQL listens on another port than 5432, change the
port in `DATABASE_URL`.

## Start the app

```sh
pnpm dev
```

This starts the server on `127.0.0.1:3000`, restarting it when its files change,
and the web app on <http://localhost:5173>, which forwards `/api` to the server.
Open that address: the start page says whether the server reaches its database.
Stop both with Ctrl+C.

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

## Reset the local database roles

The database setup stops when a role named `herstelcoach_owner` or
`herstelcoach_app` already exists and differs from the role the setup makes —
a superuser, for example, a role that may create roles or databases, one with
role memberships, or an application role that owns objects; the message lists
what differs. To start over, remove the project's local databases and both
roles, then run the setup steps again. This deletes the local test and
development data and nothing else:

```sh
sudo -u postgres psql -p 5432 -v ON_ERROR_STOP=1 <<'SQL'
DROP DATABASE IF EXISTS herstelcoach_test_1 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_2 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_3 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_test_4 WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_e2e WITH (FORCE);
DROP DATABASE IF EXISTS herstelcoach_dev WITH (FORCE);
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
