import type { Pool, PoolClient } from 'pg';

export type AttemptOutcome =
  | { readonly allowed: false }
  | { readonly allowed: true; readonly attemptId: string };

export type AttemptStore = {
  /**
   * Records an attempt for the address at `now`, unless the address already has 5 attempts
   * within the 15 minutes before it; then it answers `{ allowed: false }` and records nothing.
   */
  recordFirst(addressHash: Buffer, now: Date): Promise<AttemptOutcome>;
  /** Removes the one attempt with this id. */
  forget(attemptId: string): Promise<void>;
  /** Removes every attempt of the address. */
  clear(addressHash: Buffer): Promise<void>;
};

const maxAttempts = 5;
const windowMs = 15 * 60_000;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkAddressHash(addressHash: unknown): asserts addressHash is Buffer {
  if (!Buffer.isBuffer(addressHash) || addressHash.length !== 32) {
    throw new TypeError('The address hash must be a 32-byte Buffer.');
  }
}

function checkTime(now: unknown): asserts now is Date {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError('The time must be a valid Date.');
  }
}

function checkAttemptId(attemptId: unknown): asserts attemptId is string {
  if (typeof attemptId !== 'string' || !uuidPattern.test(attemptId)) {
    throw new TypeError('The attempt id must be a UUID.');
  }
}

/** The address's advisory lock key: the hash's first 8 bytes as a signed 64-bit number. */
function lockKeyOf(addressHash: Buffer): string {
  return addressHash.readBigInt64BE(0).toString();
}

/** Runs `fn` in one read-committed transaction on one connection taken from the pool. */
async function inTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // Whether the connection may go back to the pool: not when its transaction could not be
  // ended, since its state is then unknown.
  let usable = false;
  try {
    await client.query('begin isolation level read committed');
    const result = await fn(client);
    await client.query('commit');
    usable = true;
    return result;
  } catch (error) {
    usable = await client.query('rollback').then(
      () => true,
      () => false,
    );
    throw error;
  } finally {
    client.release(usable ? undefined : true);
  }
}

async function recordOn(
  client: PoolClient,
  addressHash: Buffer,
  now: Date,
): Promise<AttemptOutcome> {
  const cutOff = new Date(now.getTime() - windowMs);
  // Statements of their own: a lock taken inside a statement does not hold back that
  // statement's own reading of the table.
  await client.query('select pg_advisory_xact_lock($1::bigint)', [lockKeyOf(addressHash)]);
  // The old rows of every address go, so the table holds no more than the last 15 minutes.
  await client.query('delete from public.sign_in_attempts where failed_at <= $1', [cutOff]);
  // Rows as old as the cut-off are not counted, also when another call is still removing them.
  const counted = await client.query<{ count: number }>(
    `select count(*)::int as count from public.sign_in_attempts
      where address_hash = $1 and failed_at > $2`,
    [addressHash, cutOff],
  );
  if ((counted.rows[0]?.count ?? 0) >= maxAttempts) {
    return { allowed: false };
  }
  const recorded = await client.query<{ id: string }>(
    'insert into public.sign_in_attempts (address_hash, failed_at) values ($1, $2) returning id',
    [addressHash, now],
  );
  const attemptId = recorded.rows[0]?.id;
  if (attemptId === undefined) {
    throw new Error('The attempt was not recorded.');
  }
  return { allowed: true, attemptId };
}

/**
 * The store of failed sign-in attempts, counted per keyed hash of an address. It runs on the
 * pool it is given, in short transactions of its own, never inside an organisation's. The server
 * gives it the application pool, whose statement and query timeouts bound every wait here; a
 * host command gives it the owner pool for its one `clear`. An argument of the wrong shape is
 * refused before any connection is taken. Nothing is logged, and a database error is passed on
 * as it is: a caller treats a `recordFirst` that throws as an attempt refused.
 */
export function createAttemptStore(pool: Pool): AttemptStore {
  return {
    async recordFirst(addressHash, now) {
      checkAddressHash(addressHash);
      checkTime(now);
      return inTransaction(pool, (client) => recordOn(client, addressHash, now));
    },

    async forget(attemptId) {
      checkAttemptId(attemptId);
      await pool.query('delete from public.sign_in_attempts where id = $1', [attemptId]);
    },

    async clear(addressHash) {
      checkAddressHash(addressHash);
      await pool.query('delete from public.sign_in_attempts where address_hash = $1', [
        addressHash,
      ]);
    },
  };
}
