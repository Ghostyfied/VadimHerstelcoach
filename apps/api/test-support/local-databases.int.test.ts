import { createServer } from 'node:net';
import { Client } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerAppUrl, workerDatabaseName, workerOwnerPool, workerOwnerUrl } from './databases.ts';
import { readmeSteps, runDatabaseSetup } from './local-databases.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
  CHECK_MEMBER_ROLE,
  CHECK_NOLOGIN_ROLE,
  CHECK_SETTING_ROLE,
  DEV_DATABASE,
  E2E_DATABASE,
  LOCAL_PASSWORD,
  localDatabasePort,
  localDatabaseUrl,
  OWNER_ROLE,
  WORKER_DATABASES,
} from './local-settings.ts';

const wrongPassword = 'marker-wrong-password';

function captureOutput(): string[] {
  const written: string[] = [];
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
  }
  return written;
}

/** A port on this machine on which nothing listens: one the system just handed out and took back. */
async function portNothingListensOn(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') {
    throw new Error('the probe server has no port');
  }
  return address.port;
}

/**
 * Tries a temporary table on this worker's database as the role of `url`, on a connection of its
 * own that ends with the attempt, so that a table it makes ends with it.
 */
async function temporaryTableAttempt(url: string): Promise<unknown> {
  const client = new Client({ connectionString: url });
  client.on('error', () => {});
  await client.connect();
  try {
    await client.query('create temporary table temporary_right_probe (id int)');
    return undefined;
  } catch (error) {
    return error;
  } finally {
    await client.end();
  }
}

/** Whether the application role and the owner role may make temporary tables in each database. */
async function temporaryRights(
  databases: readonly string[],
): Promise<{ database: string; application: boolean; owner: boolean }[]> {
  const { rows } = await workerOwnerPool().query(
    `select d as database,
            has_database_privilege($2, d, 'TEMPORARY') as application,
            has_database_privilege($3, d, 'TEMPORARY') as owner
       from unnest($1::text[]) as d`,
    [databases, APPLICATION_ROLE, OWNER_ROLE],
  );
  return rows;
}

function withoutTemporaryForTheApplication(databases: readonly string[]) {
  return databases.map((database) => ({ database, application: false, owner: true }));
}

/** The backup test's databases and check roles as the catalogue holds them. */
async function backupTestObjects(): Promise<{ databases: unknown[]; roles: unknown[] }> {
  const pool = workerOwnerPool();
  const databases = await pool.query(
    `select oid::int as oid, datname as name, pg_get_userbyid(datdba) as owner
       from pg_database where datname = any($1::text[]) order by datname`,
    [[BACKUP_SOURCE_DATABASE, BACKUP_TARGET_DATABASE]],
  );
  const roles = await pool.query(
    `select r.oid::int as oid, r.rolname as name, r.rolcanlogin, r.rolsuper, r.rolcreaterole,
            r.rolcreatedb, r.rolreplication, r.rolbypassrls, r.rolconfig as settings,
            array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.roleid
                   where m.member = r.oid order by 1) as member_of
       from pg_roles r where r.rolname = any($1::text[]) order by r.rolname`,
    [[CHECK_MEMBER_ROLE, CHECK_NOLOGIN_ROLE, CHECK_SETTING_ROLE]],
  );
  return { databases: databases.rows, roles: roles.rows };
}

const testTargetDatabases = [
  ...WORKER_DATABASES,
  E2E_DATABASE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the roles the setup made', () => {
  it.each([OWNER_ROLE, APPLICATION_ROLE])(
    '%s may log in and nothing more, and stands apart from every other role',
    async (role) => {
      const { rows } = await workerOwnerPool().query(
        `select rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
              (select count(*)::int from pg_auth_members m
                where r.oid in (m.member, m.roleid, m.grantor)) as memberships
         from pg_roles r where r.rolname = $1`,
        [role],
      );

      expect(rows).toEqual([
        {
          rolcanlogin: true,
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolreplication: false,
          rolbypassrls: false,
          memberships: 0,
        },
      ]);
    },
  );

  it('left the application role owning nothing, in any database', async () => {
    const { rows } = await workerOwnerPool().query(
      `select count(*)::int as owned from pg_shdepend d join pg_roles r on r.oid = d.refobjid
        where d.refclassid = 'pg_authid'::regclass and d.deptype = 'o' and r.rolname = $1`,
      [APPLICATION_ROLE],
    );

    expect(rows).toEqual([{ owned: 0 }]);
  });
});

// What the setup left on this worker's database, checked on every run of the tests.
describe("the right to make temporary tables on this worker's database", () => {
  it('is refused to the application role', async () => {
    expect(await temporaryTableAttempt(workerAppUrl())).toMatchObject({ code: '42501' });
  });

  it('is kept by the owner role, which owns the database', async () => {
    expect(await temporaryTableAttempt(workerOwnerUrl())).toBeUndefined();
  });
});

describe('runDatabaseSetup, run again on a machine it has prepared', () => {
  // The superuser's address is only in the environment of whoever runs the setup, so this
  // case runs where DATABASE_ADMIN_URL is exported and is skipped elsewhere.
  it.skipIf(!process.env.DATABASE_ADMIN_URL)(
    'succeeds a second and a third time (needs DATABASE_ADMIN_URL)',
    async () => {
      const output = captureOutput();

      const statuses = [
        await runDatabaseSetup('test', process.env),
        await runDatabaseSetup('test', process.env),
      ];

      // The line names every database the target makes, the backup test's two included.
      const ready =
        'Databases ready: herstelcoach_test_1, herstelcoach_test_2, herstelcoach_test_3, ' +
        'herstelcoach_test_4, herstelcoach_e2e, herstelcoach_backup_source, ' +
        'herstelcoach_backup_target.\n';
      expect(statuses).toEqual([0, 0]);
      expect(output.join('')).toBe(ready + ready);
    },
  );

  it.skipIf(!process.env.DATABASE_ADMIN_URL)(
    "makes the backup test's databases and check roles, and leaves them as they are when run again (needs DATABASE_ADMIN_URL)",
    async () => {
      captureOutput();

      expect(await runDatabaseSetup('test', process.env)).toBe(0);
      const first = await backupTestObjects();
      expect(await runDatabaseSetup('test', process.env)).toBe(0);
      const second = await backupTestObjects();

      const cannotLogIn = {
        rolcanlogin: false,
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolbypassrls: false,
      };
      expect(first).toEqual({
        databases: [
          { oid: expect.any(Number), name: BACKUP_SOURCE_DATABASE, owner: OWNER_ROLE },
          { oid: expect.any(Number), name: BACKUP_TARGET_DATABASE, owner: OWNER_ROLE },
        ],
        roles: [
          {
            oid: expect.any(Number),
            name: CHECK_MEMBER_ROLE,
            ...cannotLogIn,
            settings: null,
            member_of: [CHECK_NOLOGIN_ROLE],
          },
          {
            oid: expect.any(Number),
            name: CHECK_NOLOGIN_ROLE,
            ...cannotLogIn,
            settings: null,
            member_of: [],
          },
          {
            oid: expect.any(Number),
            name: CHECK_SETTING_ROLE,
            ...cannotLogIn,
            settings: ['application_name=herstelcoach-check'],
            member_of: [],
          },
        ],
      });
      expect(second).toEqual(first);
    },
  );

  it.skipIf(!process.env.DATABASE_ADMIN_URL)(
    'leaves the application role no TEMPORARY on any database of the test target, run once and again (needs DATABASE_ADMIN_URL)',
    async () => {
      captureOutput();

      expect(await runDatabaseSetup('test', process.env)).toBe(0);
      expect(await temporaryRights(testTargetDatabases)).toEqual(
        withoutTemporaryForTheApplication(testTargetDatabases),
      );
      expect(await runDatabaseSetup('test', process.env)).toBe(0);
      expect(await temporaryRights(testTargetDatabases)).toEqual(
        withoutTemporaryForTheApplication(testTargetDatabases),
      );
    },
  );

  // The development target only makes what is missing, migrates and revokes; it drops, resets
  // and overwrites nothing in a development database that already exists.
  it.skipIf(!process.env.DATABASE_ADMIN_URL)(
    'leaves the application role no TEMPORARY on the development database, run once and again (needs DATABASE_ADMIN_URL)',
    async () => {
      const output = captureOutput();

      expect(await runDatabaseSetup('dev', process.env)).toBe(0);
      expect(await temporaryRights([DEV_DATABASE])).toEqual(
        withoutTemporaryForTheApplication([DEV_DATABASE]),
      );
      expect(await runDatabaseSetup('dev', process.env)).toBe(0);
      expect(await temporaryRights([DEV_DATABASE])).toEqual(
        withoutTemporaryForTheApplication([DEV_DATABASE]),
      );
      expect(output.join('')).toBe('Databases ready: herstelcoach_dev.\n'.repeat(2));
    },
  );
});

describe('runDatabaseSetup, when it cannot do its work', () => {
  it('stops and says to start the database when nothing listens at the address', async () => {
    const port = await portNothingListensOn();
    const output = captureOutput();

    const status = await runDatabaseSetup('test', {
      DATABASE_ADMIN_URL: `postgres://postgres:${wrongPassword}@127.0.0.1:${port}/postgres`,
      LOCAL_DATABASE_PORT: String(port),
    });

    expect(status).toBe(1);
    const printed = output.join('');
    expect(printed).toContain(`Nothing answers on port ${port}`);
    expect(printed).toContain(`See the README, step "${readmeSteps.startDatabase}".`);
    expect(printed).not.toContain(wrongPassword);
  });

  it('stops and says to give the superuser a password when the login is refused', async () => {
    const port = localDatabasePort(process.env);
    const output = captureOutput();

    const status = await runDatabaseSetup('test', {
      DATABASE_ADMIN_URL: `postgres://postgres:${wrongPassword}@127.0.0.1:${port}/postgres`,
      LOCAL_DATABASE_PORT: String(port),
    });

    expect(status).toBe(1);
    const printed = output.join('');
    expect(printed).toContain('The database refused the login in DATABASE_ADMIN_URL');
    expect(printed).toContain(`See the README, step "${readmeSteps.superuserPassword}".`);
    expect(printed).not.toContain(wrongPassword);
  });

  it("stops when the login may not create roles: the application role's own", async () => {
    const env = { LOCAL_DATABASE_PORT: String(localDatabasePort(process.env)) };
    const output = captureOutput();

    const status = await runDatabaseSetup('test', {
      ...env,
      DATABASE_ADMIN_URL: localDatabaseUrl(
        APPLICATION_ROLE,
        workerDatabaseName(process.env.VITEST_POOL_ID),
        env,
      ),
    });

    expect(status).toBe(1);
    const printed = output.join('');
    expect(printed).toContain('The login in DATABASE_ADMIN_URL may not create roles');
    expect(printed).toContain(`See the README, step "${readmeSteps.adminAddress}".`);
    expect(printed).not.toContain(LOCAL_PASSWORD);
  });
});
