import { type ClientBase, Pool } from 'pg';
import type { Log } from '../log.ts';
import { applicationRole } from './schema.ts';

type ConnectedRole = {
  name: string;
  superuser: boolean;
  bypasses_row_level_security: boolean;
  creates_roles: boolean;
  creates_databases: boolean;
  replicates: boolean;
  member_of_a_role: boolean;
  owns_objects: boolean;
};

const connectedRole = `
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
   where r.rolname = current_user`;

function isApplicationRole(role: ConnectedRole | undefined): boolean {
  return (
    role !== undefined &&
    role.name === applicationRole.name &&
    !role.superuser &&
    !role.bypasses_row_level_security &&
    !role.creates_roles &&
    !role.creates_databases &&
    !role.replicates &&
    !role.member_of_a_role &&
    !role.owns_objects
  );
}

function exitProcess(): void {
  process.exit(1);
}

function className(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * The server's pool, on the application role. Every new connection is checked to be that role
 * before any caller gets it; when it is not, the pool logs it and calls `stop`.
 */
export function createAppPool(databaseUrl: string, log: Log, stop: () => void = exitProcess): Pool {
  // Only the class: a database error's message carries the statement and its values.
  const logError = (error: unknown) => {
    log({ event: 'database connection error', error: className(error) });
  };

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 2000,
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 10_000,
    onConnect: async (client: ClientBase) => {
      // A query that fails here rejects this connection only; the stop is for a wrong role.
      const { rows } = await client.query<ConnectedRole>(connectedRole);
      if (!isApplicationRole(rows[0])) {
        log({ event: 'database role refused' });
        stop();
        throw new Error('The database connection is not the application role.');
      }
    },
  });

  // The pool listens for errors on idle connections only, and stops listening on a connection
  // while a caller holds it; without a listener there, an error would end the process.
  pool.on('error', logError);
  pool.on('acquire', (client) => client.on('error', logError));
  pool.on('release', (_error, client) => client.off('error', logError));
  return pool;
}
