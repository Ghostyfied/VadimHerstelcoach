# Data isolation
How one organisation's rows are kept from every other organisation: in the database, on the server's connections, and in the server's source.

## Responsibilities
- The database rejects every other organisation's rows for the role the server runs as, and the server binds each transaction to one organisation before it reads or writes.
- Two kinds of test keep that true as tables, grants and files are added: the schema checks read the database's catalogue, and the source rules read the server's files.
- Left to others: which user may reach which client's data, and the lookups that establish identity before an organisation is known. *Planned:* later phases of `foundation` build both.

## Contracts
- **Two database roles, with the same names on every machine.** `herstelcoach_owner` owns the tables and applies the migrations; `herstelcoach_app` is the role the server runs as. Both may log in and are not superusers, may not create roles or databases, may not replicate, and may not bypass row-level security. On a developer's machine `apps/api/test-support/local-databases.ts` creates them and stops when a role of either name exists with other rights. The policies name the application role, which is why the names are fixed.
  Decided: feature-foundation [2026-12-06][g] Skeleton phase: one first table, test databases without a template, the browser-test version, fixed role names
- **One policy shape.** `apps/api/src/db/schema.ts#isolationPolicy` returns the one policy a table carries: permissive, for every command, for the application role alone, with the same condition for reading and for writing — the table's organisation column equals `nullif(current_setting('app.organisation_id', true), '')::uuid`. Row-level security is enabled on the table, not forced, so the owner role is not bound by it. The table `organisations` uses the policy on its own `id`; every later table uses it on `organisation_id`. With no organisation set, the condition holds for no row.
- **`inOrganisation(source, fn)`** — `apps/api/src/db/database.ts#createDatabase` returns it. It runs `fn` in one transaction on one connection, after setting `app.organisation_id` for that transaction only, with the id passed as a parameter and never joined into the statement. The transaction commits when `fn` resolves and rolls back when it throws. The context `fn` receives exposes `tx`, which throws once the transaction has ended; a `tx` someone kept runs no statement afterwards. A connection whose transaction could not be opened, committed or rolled back is closed, not returned to the pool.
  Decided: feature-foundation [2026-12-08][a] Task 7: how `inOrganisation` holds its connection, how an `OrganisationRef` is made and read, and what `createDatabase` accepts
- **`OrganisationRef`** — what names the organisation: `source` is an object with an `organisation` property that holds one. The class in `apps/api/src/db/organisation-ref.ts` has a private constructor and a private field, and `inOrganisation` reads the id through that field, so no other object stands in for one. `mintOrganisationRef(id)` in the same file is the one way to make one, and it refuses anything that is not a UUID.
  Decided: feature-foundation [2026-12-06][h] Skeleton design: a generic error code, the health answer, missing texts, and what names an organisation
- **The application pool checks its own role.** `apps/api/src/db/pool.ts#createAppPool` makes the server's pool: at most 10 connections, 2 seconds to open one, 10 seconds for a statement and for a transaction left idle. On every new connection, before any caller gets it, the pool asks the database which role it is. Unless the answer is `herstelcoach_app` with an explicit "no" for each of superuser, bypassing row-level security, creating roles, creating databases and replicating, no membership of any role and no object it owns, the pool logs `database role refused` and stops the process. A check that could not be made, because the database did not answer within 2 seconds, fails that one connection and stops nothing.
  Decided: feature-foundation [2026-12-07][i] Task 6: how the application pool stops, what its role check asks, and what it logs
  Decided: feature-foundation [2026-12-08][m] The owner rules: the role check needs an explicit "no" for each right
- **Only that pool reaches `inOrganisation`.** `createDatabase` takes an `AppPool`, a type only `createAppPool` makes, so the owner role's pool does not type-check in its place.
- **The owner role stays out of the running server.** `apps/api/src/db/owner-pool.ts#createOwnerPool` is imported only from `apps/api/src/cli/` among the server's files. The migration command, `apps/api/src/cli/migrate.ts`, reads the owner's address from `MIGRATION_DATABASE_URL`; `apps/api/src/config.ts` refuses to load the server's settings when that variable is set at all.
- **Grants.** The application role's privileges are granted by hand-written migrations in `apps/api/src/db/migrations/`: `SELECT` on `organisations`, and nothing else so far.
- **The schema checks.** `apps/api/test-support/schema-catalogue.ts#checkSchema` reads the catalogue on an owner connection and returns every departure from the rules and from the list in `apps/api/src/db/schema-checks.expected.ts`; `apps/api/src/db/schema-checks.int.test.ts` runs it on the migrated database. The rules:
  - the database holds the schemas `public` and `drizzle` besides PostgreSQL's own, and `public` holds no view; the application role has no privilege on `drizzle`, may create nothing in `public` and no schema in the database;
  - every table in `public` that is not a listed exception has row-level security enabled and exactly one policy, of the shape above, on `id` for `organisations` and on a non-null `uuid` column `organisation_id` for every other table;
  - a foreign key between organisation tables includes the organisation;
  - the application role's privileges on tables and on single columns are exactly those listed, it may pass none on, and no table privilege is granted to everyone;
  - the functions in `public` are exactly those listed, and a `SECURITY DEFINER` function is owned by the owner role with the fixed `search_path` of `pg_catalog, pg_temp`;
  - no setting is stored for the application role or for every role in the database;
  - the application role has none of the rights the pool's check refuses, read with the same statement (`apps/api/src/db/pool.ts#roleQuery`).
  The expected list holds one table, no exception and no function.
  Decided: feature-foundation [2026-12-08][c] Task 8: how the schema checks are built, the rules they hold beyond the design's first list, and what they do not read
- **The source rules.** `apps/api/test-support/source-rules.ts#findSourceViolations` judges every file under `apps/api/src/` by path and text; `apps/api/src/source-rules.test.ts` runs it on the real files. The rules:
  1. each module imports only the modules its row in the table of directions names; `errors.ts`, `config.ts` and `log.ts` import no module; a directory or top-level file the table does not name is a violation; only a test file imports test support;
  2. `db/owner-pool.ts` is imported only from `cli`;
  3. a file named `<name>.routes.ts` or `<name>.service.ts` does not import `db/pool.ts`;
  4. `mintOrganisationRef` is named only in the files on its list, which holds `db/organisation-ref.ts` alone; `new OrganisationRef` and `OrganisationRef as` appear only there; that file is never imported or re-exported as a whole;
  5. `set_config` and `app.organisation_id` appear only in `db/schema.ts`, `db/database.ts` and the migrations;
  6. no file outside the tests uses `import(` or `require(`;
  7. `as AppPool` appears only in `db/pool.ts`;
  8. every argument of a `new` of a class that `apps/api/src/errors.ts` exports is a string literal or a bare name.
  Test files are exempt from rules 1, 4, 5, 6 and 7; rules 2, 3 and 8 hold for them too.
  Decided: feature-foundation [2026-12-08][l] K2 correction: phase-skeleton design.md, spec.md, tasks.md and conventions.md — two more source rules, by the owner's ruling
  Decided: feature-foundation [2026-12-10][m] K2 correction: phase-skeleton design.md and conventions.md — what the source rules read, as Task 12 built them

## Invariants
- A statement the server runs on an organisation's table runs inside `inOrganisation`, on a connection that was checked to be the application role.
- The organisation setting is written in one place and lasts for one transaction: a pooled connection never carries one organisation's setting into the next caller's work. `apps/api/src/db/database.int.test.ts` interleaves calls for two organisations and finds each with its own rows only, and no organisation left set.
- A table added without a policy, with a policy of another shape, or with a grant that is not on the list fails the schema checks, which name it.
- The source rules guard against a shortcut taken by mistake; they are not a barrier against someone set on going around them.

## Code
- `apps/api/src/db/` — the schema and the policy helper, the migrations, the two pools, `OrganisationRef`, `inOrganisation`, and the list the schema checks expect.
- `apps/api/test-support/schema-catalogue.ts` — the schema checks.
- `apps/api/test-support/source-rules.ts` — the source rules.
- `apps/api/test-support/local-databases.ts` — the local setup that creates the two roles and the databases.
- `apps/api/test-support/databases.ts` and `apps/api/test-support/factories.ts` — what a data-access test uses: its worker's database on both roles, and rows inserted through the owner connection.
