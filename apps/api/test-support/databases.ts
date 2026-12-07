import { setTimeout as wait } from 'node:timers/promises';
import { Client, escapeIdentifier, type Pool } from 'pg';
import { createOwnerPool } from '../src/db/owner-pool.ts';
import { E2E_DATABASE, localDatabaseUrl, OWNER_ROLE, WORKER_DATABASES } from './local-settings.ts';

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

function workerOwnerUrl(): string {
  return localDatabaseUrl(OWNER_ROLE, workerDatabaseName(process.env.VITEST_POOL_ID), process.env);
}

let ownerPool: Pool | undefined;

/** The owner role's pool on this worker's database, which row-level security does not bind. */
export function workerOwnerPool(): Pool {
  ownerPool ??= createOwnerPool(workerOwnerUrl());
  return ownerPool;
}

export async function closeWorkerConnections(): Promise<void> {
  const pool = ownerPool;
  ownerPool = undefined;
  await pool?.end();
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

/**
 * Proves that two test files run at the same time: each holds an owner session named after
 * itself, open until it has seen the other's and the other has seen its own. Sessions on
 * every database of the server are listed in `pg_stat_activity`, which is how each finds the
 * other's database.
 */
export async function meetParallelFile(
  ownName: string,
  otherName: string,
  timeoutMs = 30_000,
): Promise<{ ownDatabase: string; otherDatabase: string }> {
  const client = new Client({ connectionString: workerOwnerUrl(), application_name: ownName });
  client.on('error', () => {});
  await client.connect();
  const deadline = Date.now() + timeoutMs;
  const sessionsNamed = async (names: string[]) =>
    (
      await client.query<{ datname: string }>(
        'select datname from pg_stat_activity where application_name = any($1)',
        [names],
      )
    ).rows;
  const until = async <T>(found: () => Promise<T | undefined>): Promise<T> => {
    for (;;) {
      const result = await found();
      if (result !== undefined) {
        return result;
      }
      if (Date.now() > deadline) {
        throw new Error(`${ownName} did not meet ${otherName} within ${timeoutMs} ms.`);
      }
      await wait(50);
    }
  };
  try {
    const own = await client.query<{ database: string }>('select current_database() as database');
    const other = await until(
      async () => (await sessionsNamed([otherName, `${otherName}:met`]))[0],
    );
    await client.query("select set_config('application_name', $1, false)", [`${ownName}:met`]);
    // Stay until the other has seen this session too: it renames itself, or leaves, only then.
    await until(async () => ((await sessionsNamed([otherName])).length === 0 ? true : undefined));
    return { ownDatabase: own.rows[0]?.database ?? '', otherDatabase: other.datname };
  } finally {
    await client.end();
  }
}
