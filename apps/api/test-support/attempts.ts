import { Pool } from 'pg';
import { addressHash } from '../src/accounts/hashing.ts';
import { type AttemptStore, createAttemptStore } from '../src/db/attempts.ts';
import { workerAppUrl, workerOwnerPool } from './databases.ts';

/** The failed attempts counted for `email`, in whatever spelling, the earliest first. */
export async function attemptsFor(
  email: string,
  addressHashKey: Buffer,
): Promise<{ id: string; failed_at: Date }[]> {
  const { rows } = await workerOwnerPool().query<{ id: string; failed_at: Date }>(
    'select id, failed_at from sign_in_attempts where address_hash = $1 order by failed_at',
    [addressHash(email, addressHashKey)],
  );
  return rows;
}

const pools: Pool[] = [];

/**
 * A real attempt store on the application role, whose statements give up a wait for a lock after
 * 200 ms: for a test in which another connection holds the attempts table. A test file that
 * makes one closes its connections after each test with `closeImpatientAttemptStores`.
 */
export function impatientAttemptStore(): AttemptStore {
  const pool = new Pool({ connectionString: workerAppUrl(), options: '-c lock_timeout=200' });
  pools.push(pool);
  return createAttemptStore(pool);
}

export async function closeImpatientAttemptStores(): Promise<void> {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
}
