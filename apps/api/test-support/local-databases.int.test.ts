import { createServer } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerDatabaseName, workerOwnerPool } from './databases.ts';
import { readmeSteps, runDatabaseSetup } from './local-databases.ts';
import {
  APPLICATION_ROLE,
  LOCAL_PASSWORD,
  localDatabasePort,
  localDatabaseUrl,
  OWNER_ROLE,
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

      const ready =
        'Databases ready: herstelcoach_test_1, herstelcoach_test_2, herstelcoach_test_3, ' +
        'herstelcoach_test_4, herstelcoach_e2e.\n';
      expect(statuses).toEqual([0, 0]);
      expect(output.join('')).toBe(ready + ready);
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
