import { type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { escapeIdentifier, type PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { workerOwnerPool } from '../../test-support/databases.ts';
import { APPLICATION_ROLE, OWNER_ROLE } from '../../test-support/local-settings.ts';
import { checkSchema, policyStatement } from '../../test-support/schema-catalogue.ts';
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
      { ...expectedSchema, exceptions: ['schema_check_attempts'] },
    );

    await expect(violations).resolves.toEqual([]);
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
      { ...expectedSchema, columnGrants: { organisations: { name: ['UPDATE'] } } },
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

  function makeFunction(client: PoolClient): Promise<void> {
    return run(
      client,
      "create function schema_check_function(integer) returns integer language sql security definer as 'select 1'",
      `revoke execute on function ${signature} from public`,
      `grant execute on function ${signature} to ${app}`,
    );
  }

  function listing(...functions: ExpectedSchema['functions']): ExpectedSchema {
    return { ...expectedSchema, functions };
  }

  it('pass when the function is as listed', async () => {
    await expect(violationsAfter(makeFunction, listing(listed))).resolves.toEqual([]);
  });

  it('report a function whose SECURITY DEFINER mark differs from the list', async () => {
    const violations = violationsAfter(
      makeFunction,
      listing({ ...listed, securityDefiner: false }),
    );

    await expect(violations).resolves.toEqual([
      `public.${signature} is SECURITY DEFINER, where the list says it is not`,
    ]);
  });

  it('report a function that others may execute than the list says', async () => {
    const violations = violationsAfter(
      makeFunction,
      listing({ ...listed, executableBy: ['PUBLIC'] }),
    );

    await expect(violations).resolves.toEqual([
      `public.${signature} may be executed by ${APPLICATION_ROLE}, where the list says PUBLIC`,
    ]);
  });

  it('report a function on the list that does not exist', async () => {
    await expect(violationsAfter(async () => {}, listing(listed))).resolves.toEqual([
      `public.${signature} is on the list and does not exist`,
    ]);
  });
});

describe('the schema checks, after every case above', () => {
  it('still pass, so the cases left the catalogue unchanged', async () => {
    await expect(violationsAfter(async () => {})).resolves.toEqual([]);
  });
});
