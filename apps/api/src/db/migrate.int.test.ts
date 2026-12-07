import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  meetParallelFile,
  workerDatabaseName,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import { migrateWorkerDatabases } from '../../test-support/integration-setup.ts';
import { localDatabaseUrl, OWNER_ROLE } from '../../test-support/local-settings.ts';
import { applyMigrations } from '../cli/migrate.ts';

function journalLength(): number {
  const journal = JSON.parse(
    readFileSync(join(import.meta.dirname, 'migrations', 'meta', '_journal.json'), 'utf8'),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

/** What a migration could change: the migrator's record, the tables, policies and grants, and the rows. */
async function databaseState(): Promise<Record<string, unknown[]>> {
  const pool = workerOwnerPool();
  const read = async (statement: string): Promise<unknown[]> => (await pool.query(statement)).rows;
  return {
    migrations: await read(
      'select id, hash, created_at from drizzle.__drizzle_migrations order by id',
    ),
    columns: await read(
      `select table_name, column_name, data_type, is_nullable, column_default
         from information_schema.columns where table_schema = 'public'
        order by table_name, column_name`,
    ),
    policies: await read(
      `select tablename, policyname, permissive, roles, cmd, qual, with_check
         from pg_policies where schemaname = 'public' order by tablename, policyname`,
    ),
    grants: await read(
      `select grantee, table_name, privilege_type
         from information_schema.role_table_grants where table_schema = 'public'
        order by grantee, table_name, privilege_type`,
    ),
    organisations: await read('select * from organisations order by id'),
  };
}

describe('this file and databases.int.test.ts', () => {
  it('run at the same time, each against its own worker database', async () => {
    const meeting = await meetParallelFile('migrate.int.test.ts', 'databases.int.test.ts');

    expect(meeting.ownDatabase).toBe(workerDatabaseName(process.env.VITEST_POOL_ID));
    expect(meeting.otherDatabase).toMatch(/^herstelcoach_test_[1-4]$/);
    expect(meeting.otherDatabase).not.toBe(meeting.ownDatabase);
  }, 40_000);
});

describe('applyMigrations', () => {
  it('run twice changes nothing the second time', async () => {
    const ownerUrl = localDatabaseUrl(
      OWNER_ROLE,
      workerDatabaseName(process.env.VITEST_POOL_ID),
      process.env,
    );
    await makeOrganisation();

    await applyMigrations(ownerUrl);
    const afterFirst = await databaseState();
    await applyMigrations(ownerUrl);
    const afterSecond = await databaseState();

    expect(afterSecond).toEqual(afterFirst);
    expect(afterFirst.migrations).toHaveLength(journalLength());
    expect(afterFirst.policies).not.toEqual([]);
    expect(afterFirst.organisations).toHaveLength(1);
  });
});

describe('the migrations before a test run', () => {
  it('stop the run with "run `pnpm db:test:setup`" when the databases cannot be reached', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const port = typeof address === 'object' && address !== null ? address.port : 0;

    await expect(migrateWorkerDatabases({ LOCAL_DATABASE_PORT: String(port) })).rejects.toThrow(
      'run `pnpm db:test:setup`',
    );
  });
});
