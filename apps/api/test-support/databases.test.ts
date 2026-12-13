import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closeWorkerConnections,
  emptyTables,
  useBrowserTestDatabase,
  workerDatabaseName,
  workerOwnerPool,
} from './databases.ts';
import { E2E_DATABASE, OWNER_ROLE, WORKER_DATABASES } from './local-settings.ts';

describe('the test run', () => {
  // Files that run at the same time run in different workers, and each worker has its own
  // database only while there are no more workers than worker databases.
  it('has one worker for each worker database, and runs test files in parallel', async () => {
    const configPath = join(import.meta.dirname, '..', '..', '..', 'vitest.config.ts');
    const config = (await import(pathToFileURL(configPath).href)) as {
      default: { test?: { maxWorkers?: unknown; fileParallelism?: unknown } };
    };

    expect(config.default.test?.maxWorkers).toBe(WORKER_DATABASES.length);
    expect(config.default.test?.fileParallelism).not.toBe(false);
  });
});

describe('emptyTables', () => {
  // No database runs for this test: a refusal that came after a connection attempt would
  // fail with a connection error, not with this message.
  it.each(['herstelcoach_dev', 'herstelcoach', 'herstelcoach_test_5', 'postgres', ''])(
    'refuses the database "%s" before it connects',
    async (database) => {
      await expect(emptyTables(database)).rejects.toThrow(
        `emptyTables refuses to empty the database "${database}": it is not a local test database.`,
      );
    },
  );
});

describe('workerDatabaseName', () => {
  it.each([
    ['1', 'herstelcoach_test_1'],
    ['2', 'herstelcoach_test_2'],
    ['3', 'herstelcoach_test_3'],
    ['4', 'herstelcoach_test_4'],
  ])('gives pool id %s the database %s', (poolId, database) => {
    expect(workerDatabaseName(poolId)).toBe(database);
  });

  it('says to run the tests through Vitest when there is no pool id', () => {
    expect(() => workerDatabaseName(undefined)).toThrow(
      /no test worker number.*run the integration tests with `pnpm test`/i,
    );
  });

  it('says to keep the run at four workers for pool id 5', () => {
    expect(() => workerDatabaseName('5')).toThrow(
      /test worker 5 has no database.*four workers.*maxWorkers/i,
    );
  });

  it.each(['0', '', 'x', '1.5', '01'])('refuses the pool id %j', (poolId) => {
    expect(() => workerDatabaseName(poolId)).toThrow(/has no database/);
  });
});

// `TEST_WORKER_INDEX` is Playwright's: each of its worker processes has its number there
// (https://playwright.dev/docs/test-parallel#worker-index-and-parallel-index).
describe('useBrowserTestDatabase', () => {
  afterEach(async () => {
    await closeWorkerConnections();
  });

  // This test runs in a Vitest worker, whose own environment is the one refused.
  it('refuses a Vitest worker, whose factories insert into its own database', () => {
    expect(process.env.VITEST_POOL_ID).toBeDefined();

    expect(() => useBrowserTestDatabase()).toThrow(
      'useBrowserTestDatabase is for a Playwright worker; a Vitest worker uses its own database.',
    );
  });

  it.each([
    [
      'of a Vitest worker, even with a Playwright worker number',
      { VITEST_POOL_ID: '1', TEST_WORKER_INDEX: '0' },
    ],
    ['without a Playwright worker number', {}],
  ])('refuses an environment %s', (_, env) => {
    expect(() => useBrowserTestDatabase(env)).toThrow(/is for a Playwright worker/);
  });

  // No database runs for this test: a pool connects only when a statement is sent through it.
  it('points the owner pool the factories use at the browser-test database, in a Playwright worker', () => {
    useBrowserTestDatabase({ TEST_WORKER_INDEX: '0', LOCAL_DATABASE_PORT: '5999' });

    const url = new URL(workerOwnerPool().options.connectionString ?? '');
    expect(url.username).toBe(OWNER_ROLE);
    expect(url.pathname).toBe(`/${E2E_DATABASE}`);
    expect(url.port).toBe('5999');
  });

  it('keeps the one pool when a second fixture asks again', () => {
    useBrowserTestDatabase({ TEST_WORKER_INDEX: '0' });
    const first = workerOwnerPool();

    useBrowserTestDatabase({ TEST_WORKER_INDEX: '0' });

    expect(workerOwnerPool()).toBe(first);
  });
});
