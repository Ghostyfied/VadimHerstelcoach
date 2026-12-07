import { describe, expect, it } from 'vitest';
import { createOwnerPool } from '../src/db/owner-pool.ts';
import { emptyTables, meetParallelFile, workerDatabaseName, workerOwnerPool } from './databases.ts';
import { makeOrganisation } from './factories.ts';
import { localDatabaseUrl, OWNER_ROLE } from './local-settings.ts';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function organisationIds(): Promise<string[]> {
  const { rows } = await workerOwnerPool().query<{ id: string }>(
    'select id from organisations order by id',
  );
  return rows.map((row) => row.id);
}

describe('this file and migrate.int.test.ts', () => {
  it('run at the same time, each against its own worker database', async () => {
    const meeting = await meetParallelFile('databases.int.test.ts', 'migrate.int.test.ts');

    expect(meeting.ownDatabase).toBe(workerDatabaseName(process.env.VITEST_POOL_ID));
    expect(meeting.otherDatabase).toMatch(/^herstelcoach_test_[1-4]$/);
    expect(meeting.otherDatabase).not.toBe(meeting.ownDatabase);
  }, 40_000);
});

describe('makeOrganisation', () => {
  it('returns the row it inserted, with a name and the default time zone', async () => {
    const organisation = await makeOrganisation();

    expect(organisation.id).toMatch(uuidPattern);
    expect(organisation.name).not.toBe('');
    expect(organisation.timeZone).toBe('Europe/Amsterdam');
    const { rows } = await workerOwnerPool().query(
      'select id, name, time_zone as "timeZone" from organisations',
    );
    expect(rows).toEqual([organisation]);
  });

  it('takes the fields a test cares about', async () => {
    const organisation = await makeOrganisation({ name: 'Praktijk Proef', timeZone: 'UTC' });

    expect(organisation).toMatchObject({ name: 'Praktijk Proef', timeZone: 'UTC' });
  });
});

describe('the tables between two tests', () => {
  let madeByTheFirstTest: string | undefined;

  it('hold the rows a test made, while it runs', async () => {
    madeByTheFirstTest = (await makeOrganisation()).id;

    expect(await organisationIds()).toEqual([madeByTheFirstTest]);
  });

  it('are empty when the next test starts, without either test asking', async () => {
    expect(madeByTheFirstTest).toMatch(uuidPattern);
    expect(await organisationIds()).toEqual([]);
  });
});

describe('emptyTables', () => {
  it('empties the tables of the worker database', async () => {
    await makeOrganisation();
    await makeOrganisation();

    await emptyTables();

    expect(await organisationIds()).toEqual([]);
  });

  it('refuses a database that is not a local test database', async () => {
    const pool = createOwnerPool(localDatabaseUrl(OWNER_ROLE, 'postgres', process.env));
    try {
      await expect(emptyTables(pool)).rejects.toThrow(
        /refuses to empty the database "postgres": it is not a local test database/,
      );
    } finally {
      await pool.end();
    }
  });
});
