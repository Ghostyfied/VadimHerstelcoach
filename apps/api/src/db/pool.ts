import { type ClientBase, Pool, type QueryConfig } from 'pg';
import { errorClass, type Log } from '../log.ts';
import { applicationRole } from './schema.ts';

/** What the database says about the role a connection logged in as. */
export type ConnectedRole = {
  name: string;
  superuser: boolean;
  bypasses_row_level_security: boolean;
  creates_roles: boolean;
  creates_databases: boolean;
  replicates: boolean;
  member_of_a_role: boolean;
  owns_objects: boolean;
};

/**
 * The statement that reads what the database says about one role: the connection's own
 * (`current_user`), or the role its first parameter names (`$1`).
 */
export function roleQuery(role: 'current_user' | '$1'): string {
  return `
  select r.rolname as name,
         r.rolsuper as superuser,
         r.rolbypassrls as bypasses_row_level_security,
         r.rolcreaterole as creates_roles,
         r.rolcreatedb as creates_databases,
         r.rolreplication as replicates,
         exists (select 1 from pg_auth_members m where m.member = r.oid) as member_of_a_role,
         exists (select 1 from pg_shdepend d
                  where d.refclassid = 'pg_authid'::regclass and d.refobjid = r.oid
                    and d.deptype = 'o') as owns_objects
    from pg_roles r
   where r.rolname = ${role}`;
}

/** Whether a connection's role is the application role, with none of the rights it may not have. */
export function isApplicationRole(role: ConnectedRole | undefined): boolean {
  return (
    role !== undefined &&
    role.name === applicationRole.name &&
    role.superuser === false &&
    role.bypasses_row_level_security === false &&
    role.creates_roles === false &&
    role.creates_databases === false &&
    role.replicates === false &&
    role.member_of_a_role === false &&
    role.owns_objects === false
  );
}

// As long as the pool's own limit on opening a connection: a database that has accepted the
// connection and then stops answering must not hold the caller, or a place in the pool.
const roleCheckTimeoutMs = 2000;

// pg reads `query_timeout` from a query's own settings; its type declarations leave it out.
const roleCheck: QueryConfig & { query_timeout: number } = {
  text: roleQuery('current_user'),
  query_timeout: roleCheckTimeoutMs,
};

function exitProcess(): void {
  process.exit(1);
}

declare const appPoolBrand: unique symbol;

/**
 * A pool `createAppPool` made: checked to run as the application role, and with a limit on how
 * long opening a connection may take. Code that must run under row-level security asks for this
 * type, so the owner role's pool does not type-check in its place.
 */
export type AppPool = Pool & { readonly [appPoolBrand]: true };

/**
 * The server's pool, on the application role. Every new connection is checked to be that role
 * before any caller gets it; when it is not, the pool logs it and calls `stop`.
 */
export function createAppPool(
  databaseUrl: string,
  log: Log,
  stop: () => void = exitProcess,
): AppPool {
  // Only the class: a database error's message carries the statement and its values.
  const logError = (error: unknown) => {
    log({ event: 'database connection error', error: errorClass(error) });
  };

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 2000,
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 10_000,
    // The two above are kept by the database. This one is kept here, for a connection that has
    // gone silent: without it a query on one would never end, and its connection never come back.
    query_timeout: 12_000,
    onConnect: async (client: ClientBase) => {
      // A query that fails here rejects this connection only; the stop is for a wrong role.
      const { rows } = await client.query<ConnectedRole>(roleCheck);
      if (!isApplicationRole(rows[0])) {
        try {
          log({ event: 'database role refused' });
        } finally {
          stop();
        }
        throw new Error('The database connection is not the application role.');
      }
    },
  });

  // The pool listens for errors on idle connections only, and stops listening on a connection
  // while a caller holds it; without a listener there, an error would end the process.
  pool.on('error', logError);
  pool.on('acquire', (client) => client.on('error', logError));
  pool.on('release', (_error, client) => client.off('error', logError));
  return pool as AppPool;
}
