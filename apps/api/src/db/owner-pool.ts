import { Pool } from 'pg';

/** A pool on the owner role, which row-level security does not bind. */
export function createOwnerPool(databaseUrl: string): Pool {
  const pool = new Pool({ connectionString: databaseUrl });
  // Without a listener Node.js prints the whole error and ends the process. An error on an
  // idle connection is left to the caller's next statement, which fails and is reported there.
  pool.on('error', () => {});
  return pool;
}
