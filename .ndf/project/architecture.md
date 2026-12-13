# Architecture: Herstelcoach

The shape the `foundation` feature builds. Its `skeleton` and `sign-in` phases
are built. A statement marked *Planned:* describes what a later phase of that
feature builds: no code for it exists yet. The one path such a statement names,
`deploy/`, does not exist yet either.

## What it is
A coaching application for a small team of practitioners and their athlete
clients: the team plans training, the client trains and logs, and the team
follows up. One organisation at launch; the organisation is the unit of
isolation.

## Parts
- **Web app** — the screens, in Dutch and English; shows what the API returns and decides nothing. `apps/web/`
  - The screens are in `apps/web/src/screens/`: sign-in, the second screen for a code, the setup of the second step, the three pages an emailed link opens — an invitation, a setup link, a new password —, asking for a reset link, the settings, the home page and the not-found page. `apps/web/src/router.tsx` holds the routes, inside the two layouts in `apps/web/src/layouts/`: the public one, with the language switch, and the signed-in one, with the person's name, the settings and sign-out. An error in a page is shown inside its layout.
  - `apps/web/src/session/session-provider.tsx#SessionProvider` holds what the server says of the browser's session: it asks for the session's kind on load and whenever a screen asks it to — after each sign-in step and after sign-out — and for the person when the session is full; `not_signed_in` is signed out. The guards, `apps/web/src/session/guards.tsx#RequireSession`, are layout routes that send a person to the address of their session's state: `/sign-in`, `/sign-in/code`, `/setup` or `/`. They only send: the server refuses regardless. The pages a link opens, and asking for a reset link, are under no guard.
    Decided: feature-foundation [2026-12-12][l] Task 19 of sign-in: the session in the web app, the guards, the two sign-in screens, and what the browser tests stand on
  - A page a link opens reads its token from the part of its address after `#` as it first renders, removes it from the address, and keeps it in the page's memory only (`apps/web/src/links/link-token.ts#useLinkToken`).
    Decided: feature-foundation [2026-12-13][c] Task 20 of sign-in: the invitation page, the setup of the second step, the setup-link page, and the owner's first run in the browser tests
    Decided: feature-foundation [2026-12-13][d] K1 correction: `phase-sign-in/design.md` — a token page holds its token in state set once, not in a ref
  - Every request to the server goes through `apps/web/src/api/api-client.ts#apiRequest`, which parses the answer with a schema from the shared contracts — or, given no schema, takes a 202 or a 204 as done — and throws an `ApiError` that carries the answer's error code, or `unreachable` when no answer came. A screen shows an error by its code, never by the answer's message.
  - `apps/web/src/language/` picks the language — the stored choice, else the first of the browser's languages the app has, else Dutch — and switches it. While a person is signed in every text follows the account's language instead, and the switch is not shown. Every text comes from the shared translation files.
  - The look is in `apps/web/src/styles/` (the colour, size and spacing tokens, the font, the base rules) and in the components of `apps/web/src/ui/`, which know no screen. The forms share the labelled field, which leaves what is typed as typed; the field for a new password, with its rule under it and the length judged before anything is sent; the notice of a refusal; and `apps/web/src/session/use-submit.ts#useSubmit`, which sends one request at a time.
    Decided: feature-foundation [2026-12-13][e] Task 21 of sign-in: asking for a reset link, setting a new password from it, and the settings screen
  - `apps/web/vite.config.ts` forwards `/api` to the server, in development and in the preview the browser tests use, and serves the preview under the content security policy `default-src 'self'; frame-ancestors 'none'`.
  - `apps/web/test-support/` holds what the web app's tests share: a fake of the API, the app rendered as the entry file puts it together, and a list of everything a page could have kept in the browser.
- **Server** — the HTTP API that holds every business and access rule. `apps/api/`
  - `apps/api/src/server.ts` is the entry file and `apps/api/src/app.ts` puts the app together from its route sets. Five files belong to no module and may be imported by all: `apps/api/src/errors.ts` (the error classes and the status of each error code), `apps/api/src/config.ts` (the settings, read and checked once at the start), `apps/api/src/log.ts` (one JSON line per entry, with an error's class and never its message), `apps/api/src/clock.ts` (where every rule about time takes the time from) and `apps/api/src/background.ts` (the queue for work after a response). They import no module and none of each other, with one exception: `background.ts` imports `log.ts`.
  - Requests enter through the middleware in `apps/api/src/http/`, in this order: a request id made by the server; the header `Cache-Control: no-store`, put on every answer once there is one, an error answer and the not-found answer included; the request log; a guard that turns a thrown value that is not an error into one; a body limit of 100 kilobytes; the cross-site request check; session resolution; then the route's handler, behind the gate of its kind (architecture/access.md). One error handler turns a thrown error into the shared error shape. A route is registered only through the helper there, which records the kind of session each route accepts.
    Decided: feature-foundation [2026-12-08][g] Task 10: what the cross-site request check and the body limit hold a request to
    Decided: feature-foundation [2026-12-11][k] Task 9 of sign-in: the queue takes a kind, the header is a handler of its own, and what `server.ts` exports and hands on
  - A route handler is given the dependencies its kind may hold (architecture/access.md): the database, the clock, the mailer, the queue, a part of the settings and the log, and, only on routes before a full session, the identity lookups or the store of failed attempts. It opens its organisation's transaction through the database (Data isolation, below). `apps/api/src/server.ts#createDependencies` makes each of them once, from one pool. The routes are `GET /api/health`, which asks only whether the database answers, and those of Accounts, below.
  - The queue, `apps/api/src/background.ts#createBackground`, as the server makes it, runs two jobs at once and holds at most fifty more; a job that finds no place is dropped and logged by its kind, and one that fails is logged by its kind and the error's class. A kind is one of a closed list — `password-reset` and `second-step-setup-link` — and `run` returns nothing and never throws. The queue is in the server's memory.
    Decided: feature-foundation [2026-12-11][k] Task 9 of sign-in: the queue takes a kind, the header is a handler of its own, and what `server.ts` exports and hands on
  - On the first stop signal the server takes no new connection and finishes the requests in flight; then it waits for the queued and running work, and only then closes the pool (`apps/api/src/server.ts#drainThenClose`). The same signal sent a second time ends the process at once, queued work and all.
    Decided: feature-foundation [2026-12-11][k] Task 9 of sign-in: the queue takes a kind, the header is a handler of its own, and what `server.ts` exports and hands on
    Decided: feature-foundation [2026-12-11][l] The owner rules: a stop signal sent a second time ends the server at once
  - The settings name their mode, `APP_ENV`, with no default. In production the server and the host commands refuse the local database password, a public address without `https`, a development key and the file outbox, and an SMTP connection that does not start with TLS must upgrade to it. A refusal names the settings found wrong and never a value.
    Decided: feature-foundation [2026-12-11][b] Task 2 of sign-in: how the settings are read, and what the rule on the database's clock reaches
  - The commands are in `apps/api/src/cli/`: the migration command, and the two host commands, `pnpm cli setup` and `pnpm cli owner-recovery`, behind the one entry file `apps/api/src/cli/host-commands.ts`. A host command runs its service in one host context (Data isolation, below) and, after that transaction, sends the owner's invitation or clears the owner's failed attempts. It prints one or two lines of fixed English text, never a link, a token or what was typed, and exits with 0 only when everything was done, the email sent included; with 1 for a refusal, a failure or work done in part; with 2 for a wrong call.
    Decided: feature-foundation [2026-12-12][i] Task 18 of sign-in: the two host commands, how they name an organisation, what they print, and three source rules
  - `apps/api/test-support/` holds what the server's tests share: the local database setup and settings, each test worker's database, the factories, sign-in as a given person, a clock a test moves, the handlers' dependencies for a test, the outbox reader, the schema checks, the source rules, and the servers a test starts. Only test files and the test setup — the Vitest configuration and the browser tests' configuration, database step, fixtures and command runner — import it.
  - *Planned:* practitioners, clients, treatment teams and the owner's team overview live in the server's `people` module; the audit log (the app's log) is appended to through the server's `audit` module.
- **Accounts** — accounts and their states, the sign-in with its second step, sessions, invitations, the password reset, the signed-in person's own settings, and the services of the host commands. `apps/api/src/accounts/` → architecture/accounts.md
- **Access** — who a request comes from, which kind of session a route accepts, and the owner check. `apps/api/src/access/` → architecture/access.md
  - *Planned:* data functions about a client require the scope `access` hands out, or a value made from one.
- **Mail** — sends the app's emails. `apps/api/src/mail/`
  - `send({ to, toName, template, language, link })` answers whether the email was handed on and never throws: whatever keeps one from being handed on is logged, by the error's class and short code and never its message, and answered `false`. An email goes only to one bare address; any other recipient is refused before anything is sent or written.
  - The three templates — `invitation`, `password-reset`, `second-step-setup` — take their subject and body from the translation files, as plain text. The name goes in on one line, and where that leaves nothing the address stands in its place.
  - `apps/api/src/mail/mailer.ts#mailerFor` is the one choice of mailer, for the server and the host commands alike: the SMTP mailer, which bounds each wait at 10 seconds and a whole send at 30, or the file mailer, which appends one JSON line per email to `outbox.jsonl` in the folder the settings name, made for the server's user alone.
    Decided: feature-foundation [2026-12-11][f] Task 5 of sign-in: what an email may hold of a typed name, whom it may go to, and what a send that fails does
- **Data isolation** — how one organisation's rows are kept from every other organisation's: the two database roles, the row-level security policy, the transaction bound to one organisation, the lookups and the count that run before an organisation is known, the host context, and the checks that keep them in place; with it the server's schema, migrations and database context. `apps/api/src/db/` → architecture/data-isolation.md
- **Shared contracts** — the error codes and the error shape, the health answer, the request and response schemas of the sign-in, link and account routes, the length rule for a new password, the two languages, the translation files and the translator, used by both. `packages/shared/` *Planned:* the request and response schemas of the later routes.
  - The package's index first loads the setting that makes Zod parse without compiling code, which the web app's content security policy needs; the web app reaches Zod only through this package.
- **Browser tests** — the critical paths through the running app, in Chromium at a phone's and a desktop's width. `e2e/`
  - A run builds the web app, prepares its own database, and starts the server's own program and the web app's preview, each given only the settings it names; it never uses a server that is already running. Every test fails on a request to another host, on a console error it did not name — the browser's line for the 401 that asking for the session gets while nobody is signed in is the one it need not name —, and on a violation of the content security policy.
  - The database is brought up to date and emptied once, with the server's outbox, before the server starts. Each test then makes what it needs itself, through the server's test-support factories — an organisation of its own and the accounts in it — and finds its emails in the server's outbox by the recipient's address; no test empties or counts the whole database.
    Decided: feature-foundation [2026-12-12][k] K2 correction: `phase-sign-in/design.md` and `tasks.md` — how the browser tests get their accounts and a database state of their own
  - The owner's first run needs a database with no organisation in it, since the setup command refuses otherwise. It is `e2e/first-run.spec.ts`, alone in the Playwright project `first-run`, and runs the real setup command through `e2e/run-cli.ts`; the `phone` and `desktop` projects leave the file out and depend on that project, so it runs first, and when it fails none of the others run.
    Decided: feature-foundation [2026-12-13][c] Task 20 of sign-in: the invitation page, the setup of the second step, the setup-link page, and the owner's first run in the browser tests
  - `e2e/protected-addresses.json` is the one list of the addresses a person reaches only with a session: the browser tests open each of them signed out, and the web app's router test requires that exactly those pages are under a guard that asks for a session.
    Decided: feature-foundation [2026-12-13][e] Task 21 of sign-in: asking for a reset link, setting a new password from it, and the settings screen
- **Deployment** — *Planned:* container definitions, Compose files, proxy configuration, backup and restore, the hosting guide, in `deploy/`.

## How the parts connect
- The web app calls the server over HTTP under `/api` on the same origin; every answer that has a body is parsed with a schema from the shared contracts, and an answer the server sends without one is taken as done.
- The database context gives a caller one database transaction bound to one organisation, in which PostgreSQL's row-level security rejects every other organisation's rows for the server's database role (Data isolation, architecture/data-isolation.md). A route for a signed-in person opens one such transaction, bound to the organisation of the session it was handed; a route before sign-in opens it with what an identity lookup returned.
- Before an organisation is known, the server only looks up one account, session, invitation, password reset or second-step setup link by its exact key, through five database functions, and counts failed sign-ins per keyed hash of the email address in a table that holds no organisation's data (architecture/data-isolation.md).
- The server sends email only after the transaction that caused it has committed: a reset link by the queued work that made it, a setup link by work the sign-in route queues once the sign-in has returned. A host command sends its invitation after its transaction (architecture/accounts.md).
- A session cookie from a browser is the only way to be signed in. A practitioner who has entered only a password holds a second-step session, which every route that needs a session refuses except the second-step route, the route that tells a session's kind and signing out; a practitioner without a confirmed second step reaches setup only through an invitation or an emailed setup link (architecture/access.md, architecture/accounts.md).
- An emailed link leads to a page of the web app with its token after `#`, so the token is in no request the browser sends by itself; the page sends it to the server in a request's body.
- The migration command and the host commands run on the owner database role; the running server never has that role's secret (Data isolation, architecture/data-isolation.md). *Planned:* the host commands and the migration run in a short-lived container of their own.

## Where state lives
- **PostgreSQL** — everything the server stores: the organisations, the accounts, sessions, invitations, password-reset links, second-step setup links and recovery codes, and the failed sign-in attempts. *Planned:* treatment teams, the audit log. Owned by the server.
- **The environment file** — the server's settings: its mode, the database address of the role it runs as, the web app's address, the server's host and port, the key that encrypts second-step secrets and that key's id, the key for hashing sign-in addresses, and the mail settings. The owner role's address is not among them: the server refuses to start when it is set, and a command is given it in the shell. *Planned:* the same settings as secrets on the host.
- **The mail outbox** — where the file mailer is chosen, the emails the server and the host commands wrote, in `outbox.jsonl` in the folder the settings name. Owned by the server.
- **The server's memory** — the queue of work after a response, and the four password slots. Neither outlives the process.
- **The browser** — the language chosen before sign-in, in the browser's own storage, and the session cookie, which a script cannot read. Nothing is cached for offline use.

## Deployment
Today the app runs from a checkout on a developer's machine: `pnpm dev` starts
the server and the web app's development server against a local PostgreSQL 16,
`pnpm cli setup` makes the organisation and its owner, and the emails are
written to a file outbox, as `./README.md` describes.

*Planned:* Docker Compose on one machine: PostgreSQL 16 with a data volume; a
one-shot migration step; the server; a Caddy proxy that serves the web app's
built files and forwards `/api` to the server, with automatic HTTPS for a domain
name. Locally the same files run with a mail viewer added. The real host, an
Ubuntu 24.04 machine inside the EU, is set up later by the owner.

## Deliberately absent
- No offline cache and no push notifications.
- No third-party sign-in library, and no third-party host contacted by the web app.
- No scheduled jobs yet: the only work after a response is the email work on the server's queue, which is not kept across a restart. Later features add the scheduled removals.
- No limit per caller on requests: failed sign-ins are counted per address, password work is bounded by four slots, and requests for a reset link are bounded only by the queue's size.
  Decided: feature-foundation [2026-12-12][g] Task 16 of sign-in: how a password reset is asked for and completed, and that reset requests are not bounded before the queue
- No screen for the audit log, and no second organisation from the interface.

## Not described
