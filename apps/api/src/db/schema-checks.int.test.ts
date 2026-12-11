import { type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { escapeIdentifier, type PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { workerOwnerPool } from '../../test-support/databases.ts';
import { APPLICATION_ROLE, OWNER_ROLE } from '../../test-support/local-settings.ts';
import {
  checkSchema,
  policyStatement,
  readCatalogue,
  readRole,
  readStoredSettings,
} from '../../test-support/schema-catalogue.ts';
import { isolationPolicy } from './schema.ts';
import { type ExpectedSchema, expectedSchema } from './schema-checks.expected.ts';

const app = escapeIdentifier(APPLICATION_ROLE);

// Tables the cases make. Their policies are rendered from `isolationPolicy` itself.
const things = pgTable('schema_check_things', {
  id: uuid('id'),
  organisationId: uuid('organisation_id'),
});
const parts = pgTable('schema_check_parts', { organisationId: uuid('organisation_id') });
const isolation = isolationPolicy('schema_check_things_isolation', things.organisationId);
const sameOrganisation = isolation.using;
if (sameOrganisation === undefined) {
  throw new Error('isolationPolicy gave no reading condition.');
}

// Things with a second unique pair, so that a foreign key can name the two columns in either order.
const crossable =
  'id uuid primary key, organisation_id uuid not null, unique (organisation_id, id), unique (id, organisation_id)';

const THINGS = 'public.schema_check_things';
const POLICY = 'schema_check_things_isolation';

/**
 * Makes what `make` makes and runs the checks, on one owner connection, inside a transaction
 * that is always rolled back.
 */
async function violationsAfter(
  make: (client: PoolClient) => Promise<unknown>,
  expected: ExpectedSchema = expectedSchema,
): Promise<string[]> {
  const client = await workerOwnerPool().connect();
  try {
    await client.query('begin');
    await make(client);
    return await checkSchema(client, expected);
  } finally {
    await client.query('rollback');
    client.release();
  }
}

async function run(client: PoolClient, ...statements: (string | SQL)[]): Promise<void> {
  for (const statement of statements) {
    if (typeof statement === 'string') {
      await client.query(statement);
    } else {
      await drizzle({ client }).execute(statement);
    }
  }
}

type ThingsTable = {
  columns?: string;
  rowLevelSecurity?: boolean;
  policies?: SQL[];
};

/** `schema_check_things`, an organisation table that keeps every rule unless told otherwise. */
async function makeThings(client: PoolClient, table: ThingsTable = {}): Promise<void> {
  const {
    columns = 'id uuid primary key, organisation_id uuid not null, unique (organisation_id, id)',
    rowLevelSecurity = true,
    policies = [policyStatement(things, isolation)],
  } = table;
  await run(client, `create table schema_check_things (${columns})`);
  if (rowLevelSecurity) {
    await run(client, 'alter table schema_check_things enable row level security');
  }
  await run(client, ...policies);
}

/** `schema_check_parts`, an organisation table that refers to things with `reference`. */
async function makeParts(client: PoolClient, reference: string): Promise<void> {
  await run(
    client,
    `create table schema_check_parts (
       organisation_id uuid not null references organisations (id),
       thing_id uuid not null,
       ${reference})`,
    'alter table schema_check_parts enable row level security',
    policyStatement(parts, isolationPolicy('schema_check_parts_isolation', parts.organisationId)),
  );
}

describe('the schema checks', () => {
  it('pass on the migrated database with the expected description of this phase', async () => {
    await expect(violationsAfter(async () => {})).resolves.toEqual([]);
  });

  it('pass for an organisation table whose policy is made with isolationPolicy', async () => {
    await expect(violationsAfter((client) => makeThings(client))).resolves.toEqual([]);
  });

  it('pass for foreign keys that include the organisation', async () => {
    const violations = violationsAfter(async (client) => {
      await makeThings(client);
      await makeParts(
        client,
        'foreign key (organisation_id, thing_id) references schema_check_things (organisation_id, id)',
      );
    });

    await expect(violations).resolves.toEqual([]);
  });

  it('pass for a table without row-level security that is on the list of exceptions', async () => {
    const violations = violationsAfter(
      (client) => run(client, 'create table schema_check_attempts (address_hash text)'),
      { ...expectedSchema, exceptions: [...expectedSchema.exceptions, 'schema_check_attempts'] },
    );

    await expect(violations).resolves.toEqual([]);
  });

  it('report sign_in_attempts, the one listed exception, when the list leaves it out', async () => {
    const violations = violationsAfter(async () => {}, { ...expectedSchema, exceptions: [] });

    await expect(violations).resolves.toEqual([
      'public.sign_in_attempts: row-level security is not enabled',
      'public.sign_in_attempts: 0 policies, where exactly one is allowed',
      'public.sign_in_attempts: has no column organisation_id',
    ]);
  });

  it('report a table without row-level security', async () => {
    const violations = violationsAfter((client) => makeThings(client, { rowLevelSecurity: false }));

    await expect(violations).resolves.toEqual([`${THINGS}: row-level security is not enabled`]);
  });

  it('report a policy with only a reading condition', async () => {
    const policy = sql`create policy ${sql.identifier(POLICY)} on ${things}
      as permissive for all to ${sql.identifier(APPLICATION_ROLE)} using (${sameOrganisation})`;

    const violations = violationsAfter((client) => makeThings(client, { policies: [policy] }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: policy ${POLICY} has no writing condition`,
    ]);
  });

  it('report a policy whose condition is true', async () => {
    const policy = sql`create policy ${sql.identifier(POLICY)} on ${things}
      as permissive for all to ${sql.identifier(APPLICATION_ROLE)} using (true) with check (true)`;

    const violations = violationsAfter((client) => makeThings(client, { policies: [policy] }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: policy ${POLICY} has a reading condition that is not the isolation condition on organisation_id`,
      `${THINGS}: policy ${POLICY} has a writing condition that is not the isolation condition on organisation_id`,
    ]);
  });

  it('report a policy on another column', async () => {
    const policy = policyStatement(things, isolationPolicy(POLICY, things.id));

    const violations = violationsAfter((client) => makeThings(client, { policies: [policy] }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: policy ${POLICY} has a reading condition that is not the isolation condition on organisation_id`,
      `${THINGS}: policy ${POLICY} has a writing condition that is not the isolation condition on organisation_id`,
    ]);
  });

  it('report a second policy', async () => {
    const second = isolationPolicy('schema_check_things_second', things.organisationId);
    const policies = [policyStatement(things, isolation), policyStatement(things, second)];

    const violations = violationsAfter((client) => makeThings(client, { policies }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: 2 policies, where exactly one is allowed`,
    ]);
  });

  it('report a restrictive policy, and a policy for one command only', async () => {
    const policy = sql`create policy ${sql.identifier(POLICY)} on ${things}
      as restrictive for select to ${sql.identifier(APPLICATION_ROLE)} using (${sameOrganisation})`;

    const violations = violationsAfter((client) => makeThings(client, { policies: [policy] }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: policy ${POLICY} is restrictive`,
      `${THINGS}: policy ${POLICY} is not for every command`,
      `${THINGS}: policy ${POLICY} has no writing condition`,
    ]);
  });

  it.each([
    ['everyone', 'public', 'PUBLIC'],
    [
      'the application role and the owner role',
      `${app}, current_user`,
      `${APPLICATION_ROLE}, ${OWNER_ROLE}`,
    ],
  ])('report a policy for %s', async (_whom, roles, reported) => {
    const policy = sql`create policy ${sql.identifier(POLICY)} on ${things}
      as permissive for all to ${sql.raw(roles)}
      using (${sameOrganisation}) with check (${sameOrganisation})`;

    const violations = violationsAfter((client) => makeThings(client, { policies: [policy] }));

    await expect(violations).resolves.toEqual([
      `${THINGS}: policy ${POLICY} is for ${reported}, not for ${APPLICATION_ROLE} alone`,
    ]);
  });

  it('report an organisation_id that may be null', async () => {
    const violations = violationsAfter((client) =>
      makeThings(client, { columns: 'id uuid primary key, organisation_id uuid' }),
    );

    await expect(violations).resolves.toEqual([`${THINGS}: organisation_id may be null`]);
  });

  it('report an organisation_id that is not a uuid', async () => {
    const violations = violationsAfter((client) =>
      makeThings(client, {
        columns: 'id uuid primary key, organisation_id text not null',
        policies: [],
      }),
    );

    await expect(violations).resolves.toEqual([
      `${THINGS}: 0 policies, where exactly one is allowed`,
      `${THINGS}: organisation_id is not a uuid`,
    ]);
  });

  it('pass for a foreign key whose organisation pair is not its first', async () => {
    const violations = violationsAfter(async (client) => {
      await makeThings(client, { columns: crossable });
      await makeParts(
        client,
        'foreign key (thing_id, organisation_id) references schema_check_things (id, organisation_id)',
      );
    });

    await expect(violations).resolves.toEqual([]);
  });

  it('report a foreign key that pairs the organisation with another column of the table it refers to', async () => {
    const violations = violationsAfter(async (client) => {
      await makeThings(client, { columns: crossable });
      await makeParts(
        client,
        'constraint schema_check_parts_crossed foreign key (organisation_id, thing_id) references schema_check_things (id, organisation_id)',
      );
    });

    await expect(violations).resolves.toEqual([
      'public.schema_check_parts: foreign key schema_check_parts_crossed does not include the organisation',
    ]);
  });

  it('report a foreign key without the organisation', async () => {
    const violations = violationsAfter(async (client) => {
      await makeThings(client);
      await makeParts(client, 'foreign key (thing_id) references schema_check_things (id)');
    });

    await expect(violations).resolves.toEqual([
      'public.schema_check_parts: foreign key schema_check_parts_thing_id_fkey does not include the organisation',
    ]);
  });

  it.each([
    ['on a table', `grant insert on organisations to ${app}`, 'INSERT on public.organisations'],
    [
      'on a column',
      `grant update (name) on organisations to ${app}`,
      'UPDATE (name) on public.organisations',
    ],
    [
      'in the drizzle schema',
      `grant select on drizzle.__drizzle_migrations to ${app}`,
      'SELECT on drizzle.__drizzle_migrations',
    ],
  ])('report a grant %s that is not on the list', async (_where, grant, reported) => {
    const violations = violationsAfter((client) => run(client, grant));

    await expect(violations).resolves.toEqual([
      `${APPLICATION_ROLE} has ${reported}, which is not on the list`,
    ]);
  });

  it('report a grant on the list that is missing', async () => {
    const violations = violationsAfter((client) =>
      run(client, `revoke select on organisations from ${app}`),
    );

    await expect(violations).resolves.toEqual([
      `${APPLICATION_ROLE} lacks SELECT on public.organisations, which is on the list`,
    ]);
  });

  it('pass for a grant on a column that is on the list', async () => {
    const violations = violationsAfter(
      (client) => run(client, `grant update (name) on organisations to ${app}`),
      {
        ...expectedSchema,
        columnGrants: { ...expectedSchema.columnGrants, organisations: { name: ['UPDATE'] } },
      },
    );

    await expect(violations).resolves.toEqual([]);
  });

  it.each([
    ['a table', 'grant select on organisations to public', 'SELECT on public.organisations'],
    [
      'a column',
      'grant update (name) on organisations to public',
      'UPDATE (name) on public.organisations',
    ],
  ])('report a grant to everyone on %s', async (_what, grant, reported) => {
    const violations = violationsAfter((client) => run(client, grant));

    await expect(violations).resolves.toEqual([
      `PUBLIC has ${reported}, and nothing on a table may be granted to everyone`,
    ]);
  });

  it.each([
    ['a view', 'create view schema_check_view as select 1 as one'],
    ['a materialized view', 'create materialized view schema_check_view as select 1 as one'],
  ])('report %s', async (_what, statement) => {
    const violations = violationsAfter((client) => run(client, statement));

    await expect(violations).resolves.toEqual(['public.schema_check_view is a view']);
  });

  it('report an object in public that is not a table, an index or a sequence', async () => {
    const violations = violationsAfter((client) =>
      run(client, 'create type schema_check_pair as (one integer, two integer)'),
    );

    await expect(violations).resolves.toEqual([
      "public.schema_check_pair is of kind 'c', where public holds only tables, indexes and sequences",
    ]);
  });

  it('report a function that is not on the list', async () => {
    const violations = violationsAfter((client) =>
      run(
        client,
        "create function schema_check_function() returns integer language sql as 'select 1'",
      ),
    );

    await expect(violations).resolves.toEqual([
      'public.schema_check_function() is a function not on the list',
    ]);
  });

  it('report a grant on the list that the application role may pass on', async () => {
    const violations = violationsAfter((client) =>
      run(client, `grant select on organisations to ${app} with grant option`),
    );

    await expect(violations).resolves.toEqual([
      `${APPLICATION_ROLE} may grant SELECT on public.organisations to others`,
    ]);
  });

  it('report a name on the list of exceptions that is not a table', async () => {
    const violations = violationsAfter(async () => {}, {
      ...expectedSchema,
      exceptions: [...expectedSchema.exceptions, 'schema_check_gone'],
    });

    await expect(violations).resolves.toEqual([
      'the list of exceptions names schema_check_gone, which is not a table in public',
    ]);
  });

  it('report a setting stored for the database, which every connection would start with', async () => {
    const violations = violationsAfter(async (client) => {
      const { rows } = await client.query<{ name: string }>('select current_database() as name');
      await run(
        client,
        `alter database ${escapeIdentifier(rows[0]?.name ?? '')} set statement_timeout = '5s'`,
      );
    });

    await expect(violations).resolves.toEqual([
      'a setting is stored for every role in this database: statement_timeout=5s',
    ]);
  });

  it("read a setting stored for one role as that role's, and not as another role's", async () => {
    const client = await workerOwnerPool().connect();
    try {
      await client.query('begin');
      // A role may store a setting for itself; the owner role stands in for the application
      // role here, which the owner role may not alter.
      await client.query("alter role current_user set statement_timeout = '5s'");

      await expect(readStoredSettings(client, OWNER_ROLE)).resolves.toEqual([
        { role: OWNER_ROLE, setting: 'statement_timeout=5s' },
      ]);
      await expect(readStoredSettings(client, APPLICATION_ROLE)).resolves.toEqual([]);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('report the application role being allowed to create schemas in the database', async () => {
    const violations = violationsAfter(async (client) => {
      const { rows } = await client.query<{ name: string }>('select current_database() as name');
      await run(
        client,
        `grant create on database ${escapeIdentifier(rows[0]?.name ?? '')} to ${app}`,
      );
    });

    await expect(violations).resolves.toEqual([`${APPLICATION_ROLE} has CREATE on the database`]);
  });

  it('read back, for a policy made with isolationPolicy, the condition that compares the column with the setting', async () => {
    const client = await workerOwnerPool().connect();
    try {
      await client.query('begin');
      const { isolationConditions } = await readCatalogue(client);

      // Written out once, in PostgreSQL 16's spelling, so that a change to the helper itself
      // cannot pass unseen: the checks compare every policy with what is read back here.
      const sameAs = (column: string) =>
        `(${column} = (NULLIF(current_setting('app.organisation_id'::text, true), ''::text))::uuid)`;
      expect(isolationConditions).toEqual({
        id: { using: sameAs('id'), withCheck: sameAs('id') },
        organisation_id: { using: sameAs('organisation_id'), withCheck: sameAs('organisation_id') },
      });
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('report a further schema', async () => {
    const violations = violationsAfter((client) => run(client, 'create schema schema_check_extra'));

    await expect(violations).resolves.toEqual(['schema schema_check_extra is not expected']);
  });

  it.each([
    ['USAGE', 'drizzle', `grant usage on schema drizzle to ${app}`],
    ['CREATE', 'drizzle', `grant create on schema drizzle to ${app}`],
    ['CREATE', 'public', `grant create on schema public to ${app}`],
  ])('report the application role holding %s on schema %s', async (privilege, schema, grant) => {
    const violations = violationsAfter((client) => run(client, grant));

    await expect(violations).resolves.toEqual([
      `${APPLICATION_ROLE} has ${privilege} on schema ${schema}`,
    ]);
  });
});

describe('the schema checks, on a function the list names', () => {
  const signature = 'schema_check_function(integer)';
  const listed = { signature, securityDefiner: true, executableBy: [APPLICATION_ROLE] };
  const fixedSearchPath = 'set search_path = pg_catalog, pg_temp';

  /** A function for the application role alone, SECURITY DEFINER with the fixed search path unless told otherwise. */
  function makeFunction(options = `security definer ${fixedSearchPath}`) {
    return (client: PoolClient) =>
      run(
        client,
        `create function schema_check_function(integer) returns integer language sql ${options} as 'select 1'`,
        `revoke execute on function ${signature} from public`,
        `grant execute on function ${signature} to ${app}`,
      );
  }

  function listing(...functions: ExpectedSchema['functions']): ExpectedSchema {
    return { ...expectedSchema, functions: [...expectedSchema.functions, ...functions] };
  }

  it('pass when the function is as listed', async () => {
    await expect(violationsAfter(makeFunction(), listing(listed))).resolves.toEqual([]);
  });

  it('pass for a listed function that is not SECURITY DEFINER and sets no search path', async () => {
    const violations = violationsAfter(
      makeFunction(''),
      listing({ ...listed, securityDefiner: false }),
    );

    await expect(violations).resolves.toEqual([]);
  });

  it('report a function whose SECURITY DEFINER mark differs from the list', async () => {
    const violations = violationsAfter(
      makeFunction(),
      listing({ ...listed, securityDefiner: false }),
    );

    await expect(violations).resolves.toEqual([
      `public.${signature} is SECURITY DEFINER, where the list says it is not`,
    ]);
  });

  it.each([
    ['no search path of its own', 'security definer'],
    ['another search path', 'security definer set search_path = public, pg_temp'],
    [
      'the fixed search path with a further schema after it',
      'security definer set search_path = pg_catalog, pg_temp, public',
    ],
  ])('report a SECURITY DEFINER function with %s', async (_what, options) => {
    const violations = violationsAfter(makeFunction(options), listing(listed));

    await expect(violations).resolves.toEqual([
      `public.${signature} is SECURITY DEFINER without the fixed search path "pg_catalog, pg_temp"`,
    ]);
  });

  it('report a function that others may execute than the list says', async () => {
    const violations = violationsAfter(
      makeFunction(),
      listing({ ...listed, executableBy: ['PUBLIC'] }),
    );

    await expect(violations).resolves.toEqual([
      `public.${signature} may be executed by ${APPLICATION_ROLE}, where the list says PUBLIC`,
    ]);
  });

  it.each([
    ['its owner alone', [], 'its owner alone'],
    ['the application role', [APPLICATION_ROLE], APPLICATION_ROLE],
  ])(
    'report a function nobody was granted anything on, which everyone may then execute, where the list says %s',
    async (_who, executableBy, listedAs) => {
      const violations = violationsAfter(
        (client) =>
          run(
            client,
            "create function schema_check_function(integer) returns integer language sql as 'select 1'",
          ),
        listing({ signature, securityDefiner: false, executableBy }),
      );

      await expect(violations).resolves.toEqual([
        `public.${signature} may be executed by PUBLIC, where the list says ${listedAs}`,
      ]);
    },
  );

  it('report a function on the list that does not exist', async () => {
    await expect(violationsAfter(async () => {}, listing(listed))).resolves.toEqual([
      `public.${signature} is on the list and does not exist`,
    ]);
  });
});

describe('the schema checks, on the five identity functions', () => {
  const accountByEmail = 'account_by_email(text)';
  const sessionByTokenHash = 'session_by_token_hash(bytea)';

  it('are what the list names', () => {
    expect(expectedSchema.functions.map((listed) => listed.signature)).toEqual([
      accountByEmail,
      sessionByTokenHash,
      'invitation_by_token_hash(bytea)',
      'password_reset_by_token_hash(bytea)',
      'second_step_link_by_token_hash(bytea)',
    ]);
  });

  it('report a sixth SECURITY DEFINER function, made as they are, that is not on the list', async () => {
    const violations = violationsAfter((client) =>
      run(
        client,
        `create function schema_check_function(text) returns integer language sql stable strict
           security definer set search_path = pg_catalog, pg_temp as 'select 1'`,
        'revoke execute on function schema_check_function(text) from public',
        `grant execute on function schema_check_function(text) to ${app}`,
      ),
    );

    await expect(violations).resolves.toEqual([
      'public.schema_check_function(text) is a function not on the list',
    ]);
  });

  it('report an identity function that everyone may execute', async () => {
    const violations = violationsAfter((client) =>
      run(client, `grant execute on function public.${accountByEmail} to public`),
    );

    await expect(violations).resolves.toEqual([
      expect.stringMatching(
        new RegExp(
          `^public\\.account_by_email\\(text\\) may be executed by (PUBLIC, ${APPLICATION_ROLE}|${APPLICATION_ROLE}, PUBLIC), where the list says ${APPLICATION_ROLE}$`,
        ),
      ),
    ]);
  });

  it('report an identity function the application role may not execute', async () => {
    const violations = violationsAfter((client) =>
      run(client, `revoke execute on function public.${sessionByTokenHash} from ${app}`),
    );

    await expect(violations).resolves.toEqual([
      `public.${sessionByTokenHash} may be executed by its owner alone, where the list says ${APPLICATION_ROLE}`,
    ]);
  });

  it('report an identity function that is missing', async () => {
    const violations = violationsAfter((client) =>
      run(client, `drop function public.${sessionByTokenHash}`),
    );

    await expect(violations).resolves.toEqual([
      `public.${sessionByTokenHash} is on the list and does not exist`,
    ]);
  });

  it('report an identity function that runs with its caller rights, or without the fixed search path', async () => {
    const violations = violationsAfter((client) =>
      run(
        client,
        `alter function public.${accountByEmail} security invoker`,
        `alter function public.${sessionByTokenHash} reset search_path`,
      ),
    );

    await expect(violations).resolves.toEqual([
      `public.${accountByEmail} is not SECURITY DEFINER, where the list says it is`,
      `public.${sessionByTokenHash} is SECURITY DEFINER without the fixed search path "pg_catalog, pg_temp"`,
    ]);
  });
});

describe('readRole', () => {
  const none = {
    superuser: false,
    bypasses_row_level_security: false,
    creates_roles: false,
    creates_databases: false,
    replicates: false,
    member_of_a_role: false,
    owns_objects: false,
  };

  it('reports none of the rights for the application role', async () => {
    await expect(readRole(workerOwnerPool(), APPLICATION_ROLE)).resolves.toEqual({
      name: APPLICATION_ROLE,
      ...none,
    });
  });

  it('reports the owner role as owning objects, and nothing else', async () => {
    await expect(readRole(workerOwnerPool(), OWNER_ROLE)).resolves.toEqual({
      name: OWNER_ROLE,
      ...none,
      owns_objects: true,
    });
  });

  it("reports each right the server's first superuser holds by its attributes", async () => {
    // The role PostgreSQL itself is installed as always has the object id 10.
    const { rows } = await workerOwnerPool().query<{ name: string }>(
      'select rolname::text as name from pg_roles where oid = 10',
    );

    await expect(readRole(workerOwnerPool(), rows[0]?.name ?? '')).resolves.toMatchObject({
      superuser: true,
      bypasses_row_level_security: true,
      creates_roles: true,
      creates_databases: true,
      replicates: true,
    });
  });

  it('reports a role that is a member of another, on a role PostgreSQL ships with', async () => {
    // pg_monitor is a member of pg_read_all_settings, pg_read_all_stats and pg_stat_scan_tables
    // (https://www.postgresql.org/docs/16/predefined-roles.html).
    await expect(readRole(workerOwnerPool(), 'pg_monitor')).resolves.toEqual({
      name: 'pg_monitor',
      ...none,
      member_of_a_role: true,
    });
  });

  it('reports nothing for a role that does not exist', async () => {
    await expect(readRole(workerOwnerPool(), 'schema_check_nobody')).resolves.toBeUndefined();
  });
});

describe('the schema checks, after every case above', () => {
  it('still pass, so the cases left the catalogue unchanged', async () => {
    await expect(violationsAfter(async () => {})).resolves.toEqual([]);
  });
});
