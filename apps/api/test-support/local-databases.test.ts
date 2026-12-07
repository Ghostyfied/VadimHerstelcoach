import { type Client, DatabaseError } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminConnection,
  existingRoleStop,
  type RoleAttributes,
  readmeSteps,
  runDatabaseSetup,
  SetupStop,
  stopForConnectionFailure,
} from './local-databases.ts';

const secret = 'marker-secret';

function captureStandardError(): string[] {
  const written: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  return written;
}

function stopOf(run: () => unknown): SetupStop {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(SetupStop);
    return error as SetupStop;
  }
  throw new Error('expected the setup to stop');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('adminConnection', () => {
  it('stops, naming DATABASE_ADMIN_URL, when it is not set', () => {
    const stop = stopOf(() => adminConnection({}));

    expect(stop.message).toMatch(/DATABASE_ADMIN_URL is not set/);
    expect(stop.step).toBe(readmeSteps.adminAddress);
  });

  it('stops when DATABASE_ADMIN_URL is empty', () => {
    expect(stopOf(() => adminConnection({ DATABASE_ADMIN_URL: '' })).message).toMatch(
      /DATABASE_ADMIN_URL is not set/,
    );
  });

  it.each([
    `postgres://postgres:${secret}@db.example.com:5432/postgres`,
    `postgres://postgres:${secret}@10.0.0.5:5432/postgres`,
    `postgres://postgres:${secret}@localhost.example.com:5432/postgres`,
    `postgres://postgres:${secret}@127.0.0.2:5432/postgres`,
    `mysql://postgres:${secret}@127.0.0.1:5432/postgres`,
    `not an address ${secret}`,
  ])('refuses an address that is not this machine: %s', (address) => {
    const stop = stopOf(() => adminConnection({ DATABASE_ADMIN_URL: address }));

    expect(stop.message).toMatch(/DATABASE_ADMIN_URL.*this machine/);
    expect(stop.step).toBe(readmeSteps.adminAddress);
    expect(stop.message).not.toContain(secret);
  });

  it.each([
    ['localhost', 'localhost'],
    ['127.0.0.1', '127.0.0.1'],
    ['[::1]', '::1'],
  ])('accepts this machine as %s, with the login and database it names', (host, expected) => {
    const connection = adminConnection({
      DATABASE_ADMIN_URL: `postgresql://post%40gres:${secret}%2F@${host}:5433/admin_db`,
      LOCAL_DATABASE_PORT: '5433',
    });

    expect(connection).toEqual({
      host: expected,
      port: 5433,
      user: 'post@gres',
      password: `${secret}/`,
      database: 'admin_db',
    });
  });

  it('connects to the database postgres when the address names none', () => {
    const connection = adminConnection({
      DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5432`,
    });

    expect(connection.database).toBe('postgres');
  });

  it('counts an address without a port as 5432, which agrees with no LOCAL_DATABASE_PORT', () => {
    const connection = adminConnection({
      DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1/postgres`,
    });

    expect(connection.port).toBe(5432);
  });

  it('accepts port 5432 named in the address when LOCAL_DATABASE_PORT is not set', () => {
    const connection = adminConnection({
      DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5432/postgres`,
    });

    expect(connection.port).toBe(5432);
  });

  it.each([
    [`postgres://postgres:${secret}@127.0.0.1:5433/postgres`, {}],
    [`postgres://postgres:${secret}@127.0.0.1/postgres`, { LOCAL_DATABASE_PORT: '5433' }],
    [`postgres://postgres:${secret}@127.0.0.1:5434/postgres`, { LOCAL_DATABASE_PORT: '5433' }],
  ])('stops, naming LOCAL_DATABASE_PORT, when %s names another port', (address, env) => {
    const stop = stopOf(() => adminConnection({ DATABASE_ADMIN_URL: address, ...env }));

    expect(stop.message).toMatch(/LOCAL_DATABASE_PORT/);
    expect(stop.step).toBe(readmeSteps.databasePort);
    expect(stop.message).not.toContain(secret);
  });

  it('stops, naming LOCAL_DATABASE_PORT, when it is not a port number', () => {
    const stop = stopOf(() =>
      adminConnection({
        DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5432/postgres`,
        LOCAL_DATABASE_PORT: 'five',
      }),
    );

    expect(stop.message).toMatch(/LOCAL_DATABASE_PORT/);
    expect(stop.step).toBe(readmeSteps.databasePort);
  });
});

describe('stopForConnectionFailure', () => {
  function databaseError(code: string): DatabaseError {
    const error = new DatabaseError(`password authentication failed for ${secret}`, 0, 'error');
    error.code = code;
    return error;
  }

  // Node.js's own system error for a refused connection
  // (https://nodejs.org/api/errors.html#common-system-errors).
  function refused(): Error {
    return Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    });
  }

  it('says the database is not running when the connection is refused', () => {
    const stop = stopForConnectionFailure(refused(), 5433);

    expect(stop?.message).toMatch(/Nothing answers on port 5433/);
    expect(stop?.step).toBe(readmeSteps.startDatabase);
  });

  it('reads a refused connection inside the error Node.js raises for several addresses', () => {
    const stop = stopForConnectionFailure(new AggregateError([refused(), refused()]), 5432);

    expect(stop?.step).toBe(readmeSteps.startDatabase);
  });

  // PostgreSQL's codes for a refused login
  // (https://www.postgresql.org/docs/16/errcodes-appendix.html, class 28).
  it.each(['28P01', '28000'])('says the login was refused for error code %s', (code) => {
    const stop = stopForConnectionFailure(databaseError(code), 5432);

    expect(stop?.message).toMatch(/refused the login/);
    expect(stop?.step).toBe(readmeSteps.superuserPassword);
    expect(stop?.message).not.toContain(secret);
  });

  it('leaves any other failure to the caller', () => {
    expect(stopForConnectionFailure(databaseError('3D000'), 5432)).toBeUndefined();
    expect(stopForConnectionFailure(new Error('something else'), 5432)).toBeUndefined();
  });
});

describe('existingRoleStop', () => {
  const asMade: RoleAttributes = {
    rolsuper: false,
    rolcreaterole: false,
    rolcreatedb: false,
    rolcanlogin: true,
    rolreplication: false,
    rolbypassrls: false,
    member_of_a_role: false,
    has_members: false,
    granted_a_membership: false,
    owns_objects: false,
  };

  it('lets a role made as the setup makes it pass', () => {
    expect(existingRoleStop('herstelcoach_app', asMade)).toBeUndefined();
  });

  it.each([
    ['rolsuper', true, 'is a superuser'],
    ['rolcreaterole', true, 'may create roles'],
    ['rolcreatedb', true, 'may create databases'],
    ['rolcanlogin', false, 'may not log in'],
    ['rolreplication', true, 'may replicate'],
    ['rolbypassrls', true, 'bypasses row-level security'],
    ['member_of_a_role', true, 'is a member of another role'],
    ['has_members', true, 'has other roles as members'],
    ['granted_a_membership', true, 'has granted a role membership'],
    ['owns_objects', true, 'owns database objects'],
  ] as const)('stops, naming the role, when %s is %s', (attribute, value, description) => {
    const stop = existingRoleStop('herstelcoach_app', { ...asMade, [attribute]: value });

    expect(stop?.message).toBe(
      `The role herstelcoach_app already exists and ${description}, unlike the role the setup makes.`,
    );
    expect(stop?.step).toBe(readmeSteps.localRoles);
  });

  it('names every difference at once', () => {
    const stop = existingRoleStop('herstelcoach_owner', {
      ...asMade,
      rolsuper: true,
      rolbypassrls: true,
    });

    expect(stop?.message).toContain('is a superuser, bypasses row-level security');
  });
});

describe('runDatabaseSetup, before it connects', () => {
  it.each([
    ['DATABASE_ADMIN_URL is not set', {}, readmeSteps.adminAddress],
    [
      'the address is not this machine',
      { DATABASE_ADMIN_URL: `postgres://postgres:${secret}@db.example.com:5432/postgres` },
      readmeSteps.adminAddress,
    ],
    [
      'the address names another port',
      { DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5433/postgres` },
      readmeSteps.databasePort,
    ],
  ])('fails without connecting when %s', async (_case, env, step) => {
    const errors = captureStandardError();
    const connect = vi.fn();

    const status = await runDatabaseSetup('test', env, connect);

    expect(status).toBe(1);
    expect(connect).not.toHaveBeenCalled();
    const printed = errors.join('');
    expect(printed).toContain(`See the README, step "${step}".`);
    expect(printed).not.toContain(secret);
  });

  it('fails without connecting when it is asked for neither test nor dev', async () => {
    const errors = captureStandardError();
    const connect = vi.fn();

    const status = await runDatabaseSetup(
      'prod',
      { DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5432/postgres` },
      connect,
    );

    expect(status).toBe(1);
    expect(connect).not.toHaveBeenCalled();
    expect(errors.join('')).toMatch(/test or dev/);
  });
});

describe('runDatabaseSetup, when something it does not expect goes wrong', () => {
  const env = { DATABASE_ADMIN_URL: `postgres://postgres:${secret}@127.0.0.1:5432/postgres` };

  function expectOnlyACode(printed: string, code: string): void {
    expect(printed).toBe(`Database setup failed with error code ${code}.\n`);
    expect(printed).not.toContain(secret);
    expect(printed).not.toContain('127.0.0.1');
  }

  it('prints only "unknown" for an error that carries no code, whatever its message says', async () => {
    const errors = captureStandardError();

    const status = await runDatabaseSetup('test', env, async () => {
      throw new Error(`could not reach postgres://postgres:${secret}@127.0.0.1:5432/postgres`);
    });

    expect(status).toBe(1);
    expectOnlyACode(errors.join(''), 'unknown');
  });

  it("prints only the database's code when a statement fails", async () => {
    const errors = captureStandardError();
    const failure = new DatabaseError(`permission denied for ${secret} at 127.0.0.1`, 0, 'error');
    failure.code = '42501';
    const ended = vi.fn(async () => {});
    const client = {
      query: async () => {
        throw failure;
      },
      end: ended,
    } as unknown as Client;

    const status = await runDatabaseSetup('test', env, async () => client);

    expect(status).toBe(1);
    expectOnlyACode(errors.join(''), '42501');
    expect(ended).toHaveBeenCalledOnce();
  });
});
