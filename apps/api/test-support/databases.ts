import { sql } from 'drizzle-orm';
import { escapeIdentifier, type Pool, type PoolClient } from 'pg';
import {
  createDatabase,
  type Database,
  type OrganisationContext,
  type OrganisationSource,
  type Transaction,
} from '../src/db/database.ts';
import { type HostContext, openHostContext } from '../src/db/host-context.ts';
import { mintOrganisationRef } from '../src/db/organisation-ref.ts';
import { createOwnerPool } from '../src/db/owner-pool.ts';
import { type AppPool, createAppPool } from '../src/db/pool.ts';
import { writeLog } from '../src/log.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  E2E_DATABASE,
  type Environment,
  localDatabaseUrl,
  OWNER_ROLE,
  WORKER_DATABASES,
} from './local-settings.ts';

/** The database of the test worker Vitest numbers `poolId` (its `VITEST_POOL_ID`). */
export function workerDatabaseName(poolId: string | undefined): string {
  if (poolId === undefined) {
    throw new Error(
      'No test worker number (VITEST_POOL_ID) is set, so this process has no test database: ' +
        'run the integration tests with `pnpm test` or `pnpm vitest run`.',
    );
  }
  const database = /^[1-9][0-9]*$/.test(poolId) ? WORKER_DATABASES[Number(poolId) - 1] : undefined;
  if (database === undefined) {
    throw new Error(
      `Test worker ${poolId} has no database: there are ${WORKER_DATABASES.length}. ` +
        `Keep the run at four workers (maxWorkers in vitest.config.ts).`,
    );
  }
  return database;
}

/** The owner role's address on this worker's database. */
export function workerOwnerUrl(): string {
  return localDatabaseUrl(OWNER_ROLE, workerDatabaseName(process.env.VITEST_POOL_ID), process.env);
}

/** The application role's address on this worker's database. */
export function workerAppUrl(): string {
  return localDatabaseUrl(
    APPLICATION_ROLE,
    workerDatabaseName(process.env.VITEST_POOL_ID),
    process.env,
  );
}

let ownerPool: Pool | undefined;
let appPool: AppPool | undefined;
let appDatabase: Database | undefined;

/** The owner role's pool on this worker's database, which row-level security does not bind. */
export function workerOwnerPool(): Pool {
  ownerPool ??= createOwnerPool(workerOwnerUrl());
  return ownerPool;
}

/**
 * Makes the owner pool the factories insert through a pool on the browser-test database, for a
 * Playwright worker, which has no worker database of its own; `closeWorkerConnections` ends it.
 * A Vitest worker — the one that has `VITEST_POOL_ID` — is refused, and so is any process that is
 * not a Playwright worker, so that no other test inserts into that database. Playwright gives each
 * of its worker processes its number as `TEST_WORKER_INDEX`
 * (https://playwright.dev/docs/test-parallel#worker-index-and-parallel-index; in the installed
 * 1.63, `lib/worker/workerProcessEntry.js` sets it and `types/test.d.ts` documents it under
 * `workerIndex`). A Vitest worker has no such variable; its own is checked as well, for a Vitest
 * run started from inside a Playwright worker.
 */
export function useBrowserTestDatabase(env: Environment = process.env): void {
  if (env.VITEST_POOL_ID !== undefined || env.TEST_WORKER_INDEX === undefined) {
    throw new Error(
      'useBrowserTestDatabase is for a Playwright worker; a Vitest worker uses its own database.',
    );
  }
  ownerPool ??= createOwnerPool(localDatabaseUrl(OWNER_ROLE, E2E_DATABASE, env));
}

/**
 * Makes the owner pool the factories insert through a pool on the backup test's source
 * database; `closeWorkerConnections` ends it. The reverse of `useBrowserTestDatabase`: only a
 * Vitest worker that is not also a Playwright worker may call it. An owner pool already open on
 * another database is not replaced but refused, so that the factories cannot go on filling it.
 */
export function useBackupSourceDatabase(env: Environment = process.env): void {
  if (env.VITEST_POOL_ID === undefined || env.TEST_WORKER_INDEX !== undefined) {
    throw new Error(
      'useBackupSourceDatabase is for a Vitest worker that is not a browser-test worker.',
    );
  }
  const url = localDatabaseUrl(OWNER_ROLE, BACKUP_SOURCE_DATABASE, env);
  if (ownerPool !== undefined && ownerPool.options.connectionString !== url) {
    throw new Error(
      'An owner connection to another database is open in this process; ' +
        'useBackupSourceDatabase does not replace it.',
    );
  }
  ownerPool ??= createOwnerPool(url);
}

/** The application pool on this worker's database: the connection the tests of server code use. */
export function workerAppPool(): AppPool {
  appPool ??= createAppPool(workerAppUrl(), writeLog, () => {
    throw new Error("The test database's application connection is not the application role.");
  });
  return appPool;
}

/** The application-role `Database` on this worker's database, over `workerAppPool()`. */
export function workerDatabase(): Database {
  appDatabase ??= createDatabase(workerAppPool());
  return appDatabase;
}

/** The source `inOrganisation` takes, for an organisation `makeOrganisation` returned. */
export function organisationSource(organisation: { readonly id: string }): OrganisationSource {
  return { organisation: mintOrganisationRef(organisation.id) };
}

/** Runs `fn` in the organisation's context on this worker's database, as the application role. */
export function inOrganisation<T>(
  organisation: { readonly id: string },
  fn: (ctx: OrganisationContext) => Promise<T>,
): Promise<T> {
  return workerDatabase().inOrganisation(organisationSource(organisation), fn);
}

/** Runs `fn` in a host context on this worker's database, as the owner role. */
export function inHostContext<T>(fn: (ctx: HostContext) => Promise<T>): Promise<T> {
  return openHostContext(workerOwnerPool(), fn);
}

/**
 * This worker's real database, except that a transaction gives up a wait for a lock after 200 ms
 * instead of waiting on: for a test in which another connection holds what the work needs.
 */
export function impatientDatabase(): Database {
  return {
    ...workerDatabase(),
    inOrganisation: (source, fn) =>
      workerDatabase().inOrganisation(source, async (ctx) => {
        await ctx.tx.execute(sql`set local lock_timeout = '200ms'`);
        return fn(ctx);
      }),
  };
}

/**
 * This worker's real database, except that every transaction fails at a last statement of its
 * own, after the work has run: for showing that what the work did is undone and that nothing
 * was answered before the commit.
 */
export function failingLastDatabase(): Database {
  return {
    ...workerDatabase(),
    inOrganisation: (source, fn) =>
      workerDatabase().inOrganisation(source, async (ctx) => {
        const result = await fn(ctx);
        await ctx.tx.execute(sql`select 1 / 0`);
        return result;
      }),
  };
}

/**
 * This worker's real database, except that a transaction, once its work has run, waits for
 * `release` before it commits; `reached` resolves once the work has run. For holding one request's
 * writes uncommitted while a second request, on a connection of its own, meets them.
 */
export function heldDatabase() {
  let reach = (): void => {};
  let release = (): void => {};
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const db: Database = {
    ...workerDatabase(),
    inOrganisation: (source, fn) =>
      workerDatabase().inOrganisation(source, async (ctx) => {
        try {
          return await fn(ctx);
        } finally {
          reach();
          await released;
        }
      }),
  };
  return { db, reached, release };
}

/**
 * Resolves once a statement on this worker's database waits for a lock another transaction
 * holds — `waiting` connections' statements, when more than one is given — or once `settled()`
 * is true, so that work which never waits fails its test's expectation instead of hanging here.
 */
export async function untilALockIsAwaited(settled: () => boolean, waiting = 1): Promise<void> {
  while (!settled()) {
    const { rows } = await workerOwnerPool().query<{ waiting: number }>(
      `select count(distinct l.pid)::int as waiting
       from pg_locks l join pg_stat_activity a on a.pid = l.pid
       where not l.granted and a.datname = current_database()`,
    );
    if ((rows[0]?.waiting ?? 0) >= waiting) {
      return;
    }
  }
}

/**
 * Holds the account's row in a transaction of the owner role and starts each of `sends`; once
 * every one of them waits for a lock — or one has settled, which then fails the test's
 * expectation — runs `meanwhile` in the holding transaction, commits it, and answers what the
 * sends answered, in their order. For showing what work does when the account, or something of
 * it, changes while the work waits for the account's row, and that two pieces of work sent at
 * once are run one after the other.
 */
export async function whileAccountRowIsHeld<const S extends readonly (() => Promise<unknown>)[]>(
  accountId: string,
  sends: S,
  meanwhile: (holder: PoolClient) => Promise<unknown> = async () => {},
): Promise<{ [K in keyof S]: Awaited<ReturnType<S[K]>> }> {
  const holder = await workerOwnerPool().connect();
  let settled = false;
  try {
    await holder.query('begin');
    await holder.query('select id from accounts where id = $1 for update', [accountId]);
    const sending = sends.map((send) =>
      send().finally(() => {
        settled = true;
      }),
    );
    // A send that fails is reported by the `Promise.all` below, not as an unhandled rejection.
    for (const sent of sending) {
      sent.catch(() => {});
    }
    await untilALockIsAwaited(() => settled, sends.length);
    await meanwhile(holder);
    await holder.query('commit');
    const answers = await Promise.all(sending);
    return answers as { [K in keyof S]: Awaited<ReturnType<S[K]>> };
  } finally {
    await holder.query('rollback');
    holder.release();
  }
}

/**
 * Begins a transaction of the owner role, makes `change` in it, sends the request, waits until
 * the request waits for a lock, then commits the change and answers the response. For showing
 * what work does when it meets a change another transaction has made and not yet committed.
 */
export async function whileAChangeIsUncommitted(
  change: readonly [string, readonly unknown[]],
  send: () => Promise<Response>,
): Promise<Response> {
  const holder = await workerOwnerPool().connect();
  let settled = false;
  try {
    await holder.query('begin');
    await holder.query(change[0], [...change[1]]);
    const sending = send().finally(() => {
      settled = true;
    });
    // A send that fails is reported where it is awaited below, not as an unhandled rejection.
    sending.catch(() => {});
    await untilALockIsAwaited(() => settled);
    await holder.query('commit');
    return await sending;
  } finally {
    // Ends the transaction when something failed before the commit; after it, this does nothing.
    await holder.query('rollback');
    holder.release();
  }
}

// The order of a table's rows by its key: `id`, but for a table that has none.
const keyOrder: Readonly<Record<string, string>> = {
  exercise_favourites: 'exercise_id, practitioner_account_id',
  client_updates_seen: 'client_account_id',
  client_inactivity_days: 'client_account_id',
};

/**
 * Every row of one organisation in a table, every column, in the order of the table's key, read
 * through the owner role: what a test compares before and after to show that an organisation's
 * rows were left as they were.
 */
export async function ownerRows(
  table:
    | 'accounts'
    | 'invitations'
    | 'password_resets'
    | 'recovery_codes'
    | 'second_step_links'
    | 'sessions'
    | 'team_memberships'
    | 'audit_log'
    | 'exercises'
    | 'exercise_favourites'
    | 'schema_versions'
    | 'trainings'
    | 'training_lines'
    | 'training_sets'
    | 'client_updates_seen'
    | 'trajectories'
    | 'trajectory_changes'
    | 'handled_marks'
    | 'client_inactivity_days',
  organisation: { readonly id: string },
): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query(
    `select * from ${escapeIdentifier(table)} where organisation_id = $1 order by ${keyOrder[table] ?? 'id'}`,
    [organisation.id],
  );
  return rows;
}

/** One row of `table`, every column, read through the owner role. */
export async function ownerRow(
  table: string,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  const { rows } = await workerOwnerPool().query(
    `select * from ${escapeIdentifier(table)} where id = $1`,
    [id],
  );
  return rows[0];
}

/** The ids of the rows of `table` that the transaction can read, in order. */
export async function idsOf(tx: Transaction, table: string): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(table)} order by id`,
  );
  return rows.map((row) => row.id);
}

/**
 * The error the database answered a refused statement with, read from the driver's error: its
 * `code`, and where the database gives them its `constraint`, `column` and `message`. A statement
 * that was not refused fails the test.
 */
export async function refusal(work: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await work;
  } catch (error) {
    return ((error as { cause?: unknown }).cause ?? error) as Record<string, unknown>;
  }
  throw new Error('The statement was not refused.');
}

/**
 * What `work` threw in the organisation's context — undefined when it threw nothing — after which
 * the transaction still worked: a statement the database had refused would have ended it.
 */
export async function refusedWithoutAStatement(
  organisation: { readonly id: string },
  work: (ctx: OrganisationContext) => Promise<unknown>,
): Promise<unknown> {
  return inOrganisation(organisation, async (ctx) => {
    const refused = await work(ctx).then(
      () => undefined,
      (error: unknown) => error,
    );
    await ctx.tx.execute(sql`select 1`);
    return refused;
  });
}

const transactionFailed = '25P02';

/**
 * What `work` threw in a transaction — the one `within` opens — that had already failed, in which
 * the database answers every further statement with an error of its own. So an error that is
 * `work`'s own shows that `work` refused before it sent the database anything. `prepare` runs in
 * the transaction before it is failed, and `work` is handed what it made. The transaction is
 * rolled back.
 */
async function refusedOnceFailed<Context extends { readonly tx: Transaction }, Prepared>(
  within: (run: (ctx: Context) => Promise<never>) => Promise<never>,
  prepare: (ctx: Context) => Promise<Prepared>,
  work: (ctx: Context, prepared: Prepared) => Promise<unknown>,
): Promise<unknown> {
  const rolledBack = new Error('Rolled back: the transaction was failed on purpose.');
  let refused: unknown;
  await within(async (ctx) => {
    const prepared = await prepare(ctx);
    await refusal(ctx.tx.execute(sql`select 1 / 0`));
    refused = await work(ctx, prepared).then(
      () => undefined,
      (error: unknown) => error,
    );
    const after = await refusal(ctx.tx.execute(sql`select 1`));
    if (after.code !== transactionFailed) {
      throw new Error('The transaction had not failed, so it shows nothing.');
    }
    throw rolledBack;
  }).catch((error: unknown) => {
    if (error !== rolledBack) {
      throw error;
    }
  });
  return refused;
}

const nothingPrepared = async (): Promise<undefined> => undefined;

/**
 * What `work` threw in a transaction of the organisation that had already failed: an error of
 * `work`'s own shows that it refused before any query. With `prepare`, what `work` needs from the
 * transaction itself — a client locked in it, a client just created in it — is made before the
 * transaction is failed and handed to `work`.
 */
export function refusedInAFailedTransaction(
  organisation: { readonly id: string },
  work: (ctx: OrganisationContext) => Promise<unknown>,
): Promise<unknown>;
export function refusedInAFailedTransaction<Prepared>(
  organisation: { readonly id: string },
  work: (ctx: OrganisationContext, prepared: Prepared) => Promise<unknown>,
  prepare: (ctx: OrganisationContext) => Promise<Prepared>,
): Promise<unknown>;
export function refusedInAFailedTransaction<Prepared>(
  organisation: { readonly id: string },
  work: (ctx: OrganisationContext, prepared: Prepared | undefined) => Promise<unknown>,
  prepare: (ctx: OrganisationContext) => Promise<Prepared | undefined> = nothingPrepared,
): Promise<unknown> {
  return refusedOnceFailed((run) => inOrganisation(organisation, run), prepare, work);
}

/** The same under a host context, whose transaction the owner role holds. */
export function refusedInAFailedHostTransaction(
  work: (ctx: HostContext) => Promise<unknown>,
): Promise<unknown> {
  return refusedOnceFailed((run) => inHostContext(run), nothingPrepared, work);
}

export async function closeWorkerConnections(): Promise<void> {
  const pools = [ownerPool, appPool];
  ownerPool = undefined;
  appPool = undefined;
  appDatabase = undefined;
  await Promise.all(pools.map((pool) => pool?.end()));
}

const emptiableDatabases = new Set([...WORKER_DATABASES, E2E_DATABASE]);

function refuseUnlessEmptiable(database: string): void {
  if (!emptiableDatabases.has(database)) {
    throw new Error(
      `emptyTables refuses to empty the database "${database}": it is not a local test database.`,
    );
  }
}

async function truncatePublicTables(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ database: string }>(
      'select current_database() as database',
    );
    refuseUnlessEmptiable(rows[0]?.database ?? '');
    const tables = await client.query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = 'public'",
    );
    if (tables.rows.length > 0) {
      const names = tables.rows.map((table) => `public.${escapeIdentifier(table.name)}`);
      await client.query(`truncate table ${names.join(', ')} restart identity cascade`);
    }
  } finally {
    client.release();
  }
}

/**
 * Empties every table of the `public` schema of a local test database: this worker's, or the
 * one named. The connection is always made from the local settings, never handed in, and a
 * name that is not a local test database is refused before anything connects.
 */
export async function emptyTables(database?: string): Promise<void> {
  if (database === undefined) {
    await truncatePublicTables(workerOwnerPool());
    return;
  }
  refuseUnlessEmptiable(database);
  const pool = createOwnerPool(localDatabaseUrl(OWNER_ROLE, database, process.env));
  try {
    await truncatePublicTables(pool);
  } finally {
    await pool.end();
  }
}
