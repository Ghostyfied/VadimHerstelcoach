import { is, type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { type PgPolicy, PgRole, type PgTable, pgTable, uuid } from 'drizzle-orm/pg-core';
import type { ClientBase, Pool, PoolClient, QueryResultRow } from 'pg';
import { type ConnectedRole, isApplicationRole, roleQuery } from '../src/db/pool.ts';
import { isolationPolicy } from '../src/db/schema.ts';
import type { ExpectedSchema } from '../src/db/schema-checks.expected.ts';
import { APPLICATION_ROLE, OWNER_ROLE } from './local-settings.ts';

// For tests outside `apps/api`, which reach the server's code only through the test support.
export { expectedSchema } from '../src/db/schema-checks.expected.ts';

export type CataloguePolicy = {
  name: string;
  permissive: boolean;
  /** `*` for every command. */
  command: string;
  /** Sorted; `PUBLIC` is everyone. */
  roles: string[];
  using: string | null;
  withCheck: string | null;
};

export type CatalogueTable = {
  name: string;
  rowLevelSecurity: boolean;
  columns: { name: string; type: string; notNull: boolean }[];
  policies: CataloguePolicy[];
};

export type CatalogueForeignKey = {
  name: string;
  table: string;
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
};

export type CataloguePrivilege = {
  /** The application role, or `PUBLIC`. */
  grantee: string;
  privilege: string;
  schema: string;
  table: string;
  /** Null for a privilege on the whole table. */
  column: string | null;
  /** Whether the grantee may grant it to others. */
  grantable: boolean;
};

export type CatalogueFunction = {
  signature: string;
  owner: string;
  securityDefiner: boolean;
  /** The settings the function runs with, each as `name=value`. */
  settings: string[];
  executableBy: string[];
  /** The roles, other than its owner, that may pass the right to execute it on. */
  grantableBy: string[];
};

export type IsolationCondition = { using: string | null; withCheck: string | null };

/** What the catalogue holds that the schema checks judge. */
export type Catalogue = {
  /** Every schema but PostgreSQL's own. */
  schemas: string[];
  /** Everything in `public` that `pg_class` lists, with its kind. */
  relations: { name: string; kind: string }[];
  /** The tables in `public`. */
  tables: CatalogueTable[];
  /** The foreign keys between tables in `public`. */
  foreignKeys: CatalogueForeignKey[];
  /** What the application role and everyone hold on tables and columns in `public` and `drizzle`. */
  privileges: CataloguePrivilege[];
  /** What the application role holds on the schemas `public` and `drizzle`. */
  schemaPrivileges: { schema: string; privilege: string }[];
  /** Whether the application role may create schemas in this database. */
  createsSchemas: boolean;
  /** The functions in `public`. */
  functions: CatalogueFunction[];
  /**
   * The settings stored for the application role, or for every role in this database, which a
   * connection starts with; `role` is null for every role.
   */
  storedSettings: { role: string | null; setting: string }[];
  /** The conditions of a policy made with `isolationPolicy`, by the column it is made on. */
  isolationConditions: Readonly<Record<string, IsolationCondition>>;
  applicationRole: ConnectedRole | undefined;
};

/** The statement that makes `policy` on `table`, its conditions rendered by drizzle. */
export function policyStatement(table: PgTable, policy: PgPolicy): SQL {
  if (!is(policy.to, PgRole) || policy.using === undefined || policy.withCheck === undefined) {
    throw new Error('policyStatement takes a policy for one role, with both conditions.');
  }
  return sql`create policy ${sql.identifier(policy.name)} on ${table}
    as ${sql.raw(policy.as ?? 'permissive')} for ${sql.raw(policy.for ?? 'all')}
    to ${sql.identifier(policy.to.name)}
    using (${policy.using}) with check (${policy.withCheck})`;
}

const isolationColumnOf = (table: string) => (table === 'organisations' ? 'id' : 'organisation_id');

const probe = pgTable('schema_check_probe', {
  id: uuid('id'),
  organisationId: uuid('organisation_id'),
});

// PostgreSQL stores a condition in its own spelling, so the expected one is read back from a
// policy that `isolationPolicy` makes on a temporary table, which is then rolled back.
async function readIsolationConditions(
  client: PoolClient,
): Promise<Record<string, IsolationCondition>> {
  const conditions: Record<string, IsolationCondition> = {};
  await client.query('savepoint schema_check_probe');
  try {
    await client.query('create temporary table schema_check_probe (id uuid, organisation_id uuid)');
    for (const column of [probe.id, probe.organisationId]) {
      const policy = isolationPolicy(`schema_check_probe_${column.name}`, column);
      await drizzle({ client }).execute(policyStatement(probe, policy));
      const { rows } = await client.query<IsolationCondition>(
        `select pg_get_expr(polqual, polrelid) as using,
                pg_get_expr(polwithcheck, polrelid) as "withCheck"
           from pg_policy
          where polrelid = 'pg_temp.schema_check_probe'::regclass and polname = $1`,
        [policy.name],
      );
      const condition = rows[0];
      if (condition === undefined) {
        throw new Error(`The probe policy on ${column.name} was not found in the catalogue.`);
      }
      conditions[column.name] = condition;
    }
  } finally {
    await client.query('rollback to savepoint schema_check_probe');
    await client.query('release savepoint schema_check_probe');
  }
  return conditions;
}

const roleName = (oid: string) =>
  `(case when ${oid} = 0 then 'PUBLIC' else pg_get_userbyid(${oid})::text end)`;

const columnNames = (relation: string, attnums: string) =>
  `array(select a.attname::text
           from unnest(${attnums}) with ordinality u(attnum, position)
           join pg_attribute a on a.attrelid = ${relation} and a.attnum = u.attnum
          order by u.position)`;

const queries = {
  schemas: `
    select nspname::text as name from pg_namespace
     where nspname not like 'pg\\_%' and nspname <> 'information_schema'
     order by 1`,
  relations: `
    select relname::text as name, relkind::text as kind from pg_class
     where relnamespace = 'public'::regnamespace
     order by 1`,
  tables: `
    select c.relname::text as name,
           c.relrowsecurity as "rowLevelSecurity",
           coalesce((select json_agg(json_build_object(
                              'name', a.attname,
                              'type', format_type(a.atttypid, a.atttypmod),
                              'notNull', a.attnotnull) order by a.attnum)
                       from pg_attribute a
                      where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
                    '[]'::json) as columns,
           coalesce((select json_agg(json_build_object(
                              'name', p.polname,
                              'permissive', p.polpermissive,
                              'command', p.polcmd,
                              'roles', array(select ${roleName('r')} from unnest(p.polroles) r order by 1),
                              'using', pg_get_expr(p.polqual, p.polrelid),
                              'withCheck', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname)
                       from pg_policy p
                      where p.polrelid = c.oid),
                    '[]'::json) as policies
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     order by 1`,
  foreignKeys: `
    select k.conname::text as name,
           c.relname::text as table,
           ${columnNames('k.conrelid', 'k.conkey')} as columns,
           f.relname::text as "referencedTable",
           ${columnNames('k.confrelid', 'k.confkey')} as "referencedColumns"
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_class f on f.oid = k.confrelid
     where k.contype = 'f'
       and c.relnamespace = 'public'::regnamespace and f.relnamespace = 'public'::regnamespace
     order by 2, 1`,
  // A grant on single columns shows only in the column's own privilege list.
  privileges: `
    select ${roleName('a.grantee')} as grantee, a.privilege_type as privilege,
           n.nspname::text as schema, c.relname::text as table, null::text as column,
           a.is_grantable as grantable
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
     where n.nspname in ('public', 'drizzle')
       and a.grantee in (0, (select oid from pg_roles where rolname = $1))
    union all
    select ${roleName('a.grantee')}, a.privilege_type,
           n.nspname::text, c.relname::text, t.attname::text, a.is_grantable
      from pg_attribute t
      join pg_class c on c.oid = t.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(t.attacl) a
     where n.nspname in ('public', 'drizzle') and t.attnum > 0 and not t.attisdropped
       and a.grantee in (0, (select oid from pg_roles where rolname = $1))
     order by 3, 4, 5 nulls first, 1, 2`,
  schemaPrivileges: `
    select n.nspname::text as schema, p.privilege
      from pg_namespace n
      cross join (values ('USAGE'), ('CREATE')) p(privilege)
     where n.nspname in ('public', 'drizzle') and has_schema_privilege($1, n.oid, p.privilege)
     order by 1, 2`,
  createsSchemas: `select has_database_privilege($1, current_database(), 'CREATE') as allowed`,
  // A function nobody granted anything on still runs for everyone; only acldefault shows it.
  functions: `
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
           pg_get_userbyid(p.proowner)::text as owner,
           p.prosecdef as "securityDefiner",
           coalesce(p.proconfig, '{}') as settings,
           array(select ${roleName('a.grantee')}
                   from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner
                  order by 1) as "executableBy",
           array(select ${roleName('a.grantee')}
                   from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner
                    and a.is_grantable
                  order by 1) as "grantableBy"
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
     order by 1`,
  storedSettings: `
    select r.rolname::text as role, unnest(s.setconfig) as setting
      from pg_db_role_setting s
      left join pg_roles r on r.oid = s.setrole
     where s.setdatabase in (0, (select oid from pg_database where datname = current_database()))
       and (s.setrole = 0 or r.rolname = $1)
     order by 1 nulls first, 2`,
};

/** What the database says about the role `name`, in the terms `isApplicationRole` judges. */
export async function readRole(
  client: ClientBase | Pool,
  name: string,
): Promise<ConnectedRole | undefined> {
  return (await client.query<ConnectedRole>(roleQuery('$1'), [name])).rows[0];
}

/**
 * The settings stored for the role `name`, or for every role in this database, which a
 * connection of that role starts with.
 */
export async function readStoredSettings(
  client: ClientBase | Pool,
  name: string,
): Promise<Catalogue['storedSettings']> {
  return (await client.query(queries.storedSettings, [name])).rows;
}

/**
 * Reads what the schema checks judge, on an owner connection. It must run inside the caller's
 * transaction, which it leaves as it found it, so the checks also see what that transaction made.
 */
export async function readCatalogue(client: PoolClient): Promise<Catalogue> {
  const rows = async <Row extends QueryResultRow>(text: string, values: string[] = []) =>
    (await client.query<Row>(text, values)).rows;
  const role = [APPLICATION_ROLE];
  return {
    schemas: (await rows<{ name: string }>(queries.schemas)).map((schema) => schema.name),
    relations: await rows(queries.relations),
    tables: await rows(queries.tables),
    foreignKeys: await rows(queries.foreignKeys),
    privileges: await rows(queries.privileges, role),
    schemaPrivileges: await rows(queries.schemaPrivileges, role),
    createsSchemas:
      (await rows<{ allowed: boolean }>(queries.createsSchemas, role))[0]?.allowed !== false,
    functions: await rows(queries.functions),
    storedSettings: await readStoredSettings(client, APPLICATION_ROLE),
    isolationConditions: await readIsolationConditions(client),
    applicationRole: await readRole(client, APPLICATION_ROLE),
  };
}

const allowedSchemas = new Set(['public', 'drizzle']);

function schemaViolations(catalogue: Catalogue): string[] {
  const further = catalogue.schemas.filter((schema) => !allowedSchemas.has(schema));
  const forbidden = catalogue.schemaPrivileges.filter(
    (granted) => granted.schema === 'drizzle' || granted.privilege === 'CREATE',
  );
  return [
    ...further.map((schema) => `schema ${schema} is not expected`),
    ...forbidden.map((g) => `${APPLICATION_ROLE} has ${g.privilege} on schema ${g.schema}`),
    ...(catalogue.createsSchemas ? [`${APPLICATION_ROLE} has CREATE on the database`] : []),
  ];
}

function relationViolations(catalogue: Catalogue): string[] {
  return catalogue.relations.flatMap(({ name, kind }) => {
    if (kind === 'v' || kind === 'm') {
      return [`public.${name} is a view`];
    }
    if (kind !== 'r' && kind !== 'i' && kind !== 'S') {
      return [
        `public.${name} is of kind '${kind}', where public holds only tables, indexes and sequences`,
      ];
    }
    return [];
  });
}

function conditionViolation(
  policy: string,
  part: 'reading' | 'writing',
  actual: string | null,
  expected: string | null | undefined,
  column: string,
): string[] {
  if (actual === null) {
    return [`policy ${policy} has no ${part} condition`];
  }
  if (expected === undefined || expected === null || actual !== expected) {
    return [
      `policy ${policy} has a ${part} condition that is not the isolation condition on ${column}`,
    ];
  }
  return [];
}

function exceptionViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  return expected.exceptions
    .filter((name) => !catalogue.tables.some((table) => table.name === name))
    .map((name) => `the list of exceptions names ${name}, which is not a table in public`);
}

function tableViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  const appRoleAlone = [APPLICATION_ROLE];
  return catalogue.tables
    .filter((table) => !expected.exceptions.includes(table.name))
    .flatMap((table) => {
      const column = isolationColumnOf(table.name);
      const isolation = catalogue.isolationConditions[column];
      const found: string[] = [];
      if (!table.rowLevelSecurity) {
        found.push('row-level security is not enabled');
      }
      const [policy, ...others] = table.policies;
      if (policy === undefined || others.length > 0) {
        found.push(`${table.policies.length} policies, where exactly one is allowed`);
      } else {
        if (!policy.permissive) {
          found.push(`policy ${policy.name} is restrictive`);
        }
        if (policy.command !== '*') {
          found.push(`policy ${policy.name} is not for every command`);
        }
        if (policy.roles.join(', ') !== appRoleAlone.join(', ')) {
          found.push(
            `policy ${policy.name} is for ${policy.roles.join(', ')}, not for ${APPLICATION_ROLE} alone`,
          );
        }
        found.push(
          ...conditionViolation(policy.name, 'reading', policy.using, isolation?.using, column),
          ...conditionViolation(
            policy.name,
            'writing',
            policy.withCheck,
            isolation?.withCheck,
            column,
          ),
        );
      }
      const isolationColumn = table.columns.find((candidate) => candidate.name === column);
      if (isolationColumn === undefined) {
        found.push(`has no column ${column}`);
      } else {
        if (isolationColumn.type !== 'uuid') {
          found.push(`${column} is not a uuid`);
        }
        if (!isolationColumn.notNull) {
          found.push(`${column} may be null`);
        }
      }
      return found.map((violation) => `public.${table.name}: ${violation}`);
    });
}

function foreignKeyViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  const isOrganisationTable = (table: string) => !expected.exceptions.includes(table);
  return catalogue.foreignKeys
    .filter((key) => isOrganisationTable(key.table) && isOrganisationTable(key.referencedTable))
    .filter(
      (key) =>
        !key.columns.some(
          (column, position) =>
            column === isolationColumnOf(key.table) &&
            key.referencedColumns[position] === isolationColumnOf(key.referencedTable),
        ),
    )
    .map((key) => `public.${key.table}: foreign key ${key.name} does not include the organisation`);
}

function grantText(privilege: string, schema: string, table: string, column: string | null) {
  return column === null
    ? `${privilege} on ${schema}.${table}`
    : `${privilege} (${column}) on ${schema}.${table}`;
}

function grantViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  const listed = new Set<string>();
  for (const [table, privileges] of Object.entries(expected.tableGrants)) {
    for (const privilege of privileges) {
      listed.add(grantText(privilege, 'public', table, null));
    }
  }
  for (const [table, columns] of Object.entries(expected.columnGrants)) {
    for (const [column, privileges] of Object.entries(columns)) {
      for (const privilege of privileges) {
        listed.add(grantText(privilege, 'public', table, column));
      }
    }
  }

  const held = new Set<string>();
  const found: string[] = [];
  for (const { grantee, privilege, schema, table, column, grantable } of catalogue.privileges) {
    const grant = grantText(privilege, schema, table, column);
    if (grantee === 'PUBLIC') {
      found.push(`PUBLIC has ${grant}, and nothing on a table may be granted to everyone`);
    } else {
      held.add(grant);
      if (!listed.has(grant)) {
        found.push(`${APPLICATION_ROLE} has ${grant}, which is not on the list`);
      }
      if (grantable) {
        found.push(`${APPLICATION_ROLE} may grant ${grant} to others`);
      }
    }
  }
  for (const grant of listed) {
    if (!held.has(grant)) {
      found.push(`${APPLICATION_ROLE} lacks ${grant}, which is on the list`);
    }
  }
  return found;
}

// A SECURITY DEFINER function runs with its owner's rights, past the policies. It is safe only
// when that owner is the owner role and its search path is fixed, so that nothing the caller
// made can stand in for what the function names.
const fixedSearchPath = 'pg_catalog, pg_temp';

function definerViolations(name: string, actual: CatalogueFunction): string[] {
  const found: string[] = [];
  if (actual.owner !== OWNER_ROLE) {
    found.push(`${name} is SECURITY DEFINER and owned by ${actual.owner}, not by ${OWNER_ROLE}`);
  }
  if (!actual.settings.includes(`search_path=${fixedSearchPath}`)) {
    found.push(`${name} is SECURITY DEFINER without the fixed search path "${fixedSearchPath}"`);
  }
  // Another setting, such as one that turns row-level security off, would run with the owner's
  // rights too.
  const others = actual.settings.filter((setting) => !setting.startsWith('search_path='));
  if (others.length > 0) {
    found.push(
      `${name} is SECURITY DEFINER with a setting beyond its search path: ${others.join(', ')}`,
    );
  }
  return found;
}

function functionViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  const found: string[] = [];
  for (const actual of catalogue.functions) {
    const listed = expected.functions.find((entry) => entry.signature === actual.signature);
    const name = `public.${actual.signature}`;
    if (listed === undefined) {
      found.push(`${name} is a function not on the list`);
      continue;
    }
    if (actual.securityDefiner) {
      found.push(...definerViolations(name, actual));
    }
    if (actual.securityDefiner !== listed.securityDefiner) {
      found.push(
        actual.securityDefiner
          ? `${name} is SECURITY DEFINER, where the list says it is not`
          : `${name} is not SECURITY DEFINER, where the list says it is`,
      );
    }
    const executors = actual.executableBy.join(', ');
    const listedExecutors = [...listed.executableBy].sort().join(', ');
    if (executors !== listedExecutors) {
      found.push(
        `${name} may be executed by ${executors || 'its owner alone'}, where the list says ${listedExecutors || 'its owner alone'}`,
      );
    }
  }
  for (const { signature, grantableBy } of catalogue.functions) {
    if (grantableBy.length > 0) {
      found.push(`${grantableBy.join(', ')} may pass on the right to execute public.${signature}`);
    }
  }
  for (const listed of expected.functions) {
    if (!catalogue.functions.some((actual) => actual.signature === listed.signature)) {
      found.push(`public.${listed.signature} is on the list and does not exist`);
    }
  }
  return found;
}

function storedSettingViolations(catalogue: Catalogue): string[] {
  return catalogue.storedSettings.map(
    ({ role, setting }) =>
      `a setting is stored for ${role ?? 'every role'} in this database: ${setting}`,
  );
}

// The decision is `isApplicationRole`'s; this only names what it refused.
function roleViolations(role: ConnectedRole | undefined): string[] {
  if (role === undefined) {
    return [`the application role ${APPLICATION_ROLE} does not exist`];
  }
  if (isApplicationRole(role)) {
    return [];
  }
  const held = Object.entries(role)
    .filter(([key, value]) => key !== 'name' && value !== false)
    .map(([right]) => `the application role ${role.name} has a right it may not have: ${right}`);
  return held.length > 0
    ? held
    : [`the application role ${role.name} is not accepted as the application role`];
}

/** Every way `catalogue` departs from the rules and from `expected`, each naming what it is about. */
export function findSchemaViolations(catalogue: Catalogue, expected: ExpectedSchema): string[] {
  return [
    ...schemaViolations(catalogue),
    ...relationViolations(catalogue),
    ...exceptionViolations(catalogue, expected),
    ...tableViolations(catalogue, expected),
    ...foreignKeyViolations(catalogue, expected),
    ...grantViolations(catalogue, expected),
    ...functionViolations(catalogue, expected),
    ...storedSettingViolations(catalogue),
    ...roleViolations(catalogue.applicationRole),
  ];
}

/** Reads the catalogue on `client`, inside its open transaction, and returns the violations. */
export async function checkSchema(client: PoolClient, expected: ExpectedSchema): Promise<string[]> {
  return findSchemaViolations(await readCatalogue(client), expected);
}
