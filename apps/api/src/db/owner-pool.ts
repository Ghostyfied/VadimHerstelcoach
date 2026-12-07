import { Pool } from 'pg';

/** A pool on the owner role, which row-level security does not bind. */
export function createOwnerPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl });
}
