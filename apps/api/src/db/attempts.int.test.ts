import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerAppUrl, workerOwnerPool } from '../../test-support/databases.ts';
import { makeAccount, makeOrganisation } from '../../test-support/factories.ts';
import { addressHash as hashOfAddress } from '../accounts/hashing.ts';
import { type AttemptOutcome, createAttemptStore } from './attempts.ts';

const start = new Date('2026-12-11T09:00:00.000Z');
const minute = 60_000;
const window = 15 * minute;

function hash(): Buffer {
  return randomBytes(32);
}

type StoredAttempt = { id: string; address_hash: Buffer; failed_at: Date };

async function storedAttempts(addressHash?: Buffer): Promise<StoredAttempt[]> {
  const { rows } = await workerOwnerPool().query<StoredAttempt>(
    addressHash === undefined
      ? 'select * from sign_in_attempts order by failed_at, id'
      : 'select * from sign_in_attempts where address_hash = $1 order by failed_at, id',
    addressHash === undefined ? [] : [addressHash],
  );
  return rows;
}

async function countOf(addressHash: Buffer): Promise<number> {
  return (await storedAttempts(addressHash)).length;
}

async function insertAttempt(addressHash: Buffer, failedAt: Date): Promise<void> {
  await workerOwnerPool().query(
    'insert into sign_in_attempts (address_hash, failed_at) values ($1, $2)',
    [addressHash, failedAt],
  );
}

/** Connections a caller has taken from the pool and not yet given back. */
function checkedOut(pool: Pool): number {
  return pool.totalCount - pool.idleCount;
}

const allowed = expect.objectContaining({ allowed: true });
const refused: AttemptOutcome = { allowed: false };

// Pools a test makes for itself, ended after it.
const ownPools: Pool[] = [];

function ownPool(options: { statementTimeoutMs?: number } = {}): Pool {
  const pool = new Pool({
    connectionString: workerAppUrl(),
    max: 2,
    ...(options.statementTimeoutMs === undefined
      ? {}
      : { statement_timeout: options.statementTimeoutMs }),
  });
  pool.on('error', () => {});
  // A connection that is ended while a caller holds it reports that on the connection itself.
  pool.on('connect', (client) => client.on('error', () => {}));
  ownPools.push(pool);
  return pool;
}

afterEach(async () => {
  await Promise.all(ownPools.splice(0).map((pool) => pool.end()));
});

/** The key of the address's advisory lock, worked out apart from the store. */
function lockKeyOf(addressHash: Buffer): string {
  return BigInt.asIntN(64, BigInt(`0x${addressHash.subarray(0, 8).toString('hex')}`)).toString();
}

/**
 * The backend that waits for an advisory lock in this worker's database, once there is one. It
 * looks a bounded number of times and never sleeps: each look is a query of its own.
 */
async function backendWaitingForALock(): Promise<number> {
  for (let look = 0; look < 5000; look += 1) {
    const { rows } = await workerOwnerPool().query<{ pid: number }>(
      `select l.pid from pg_locks l
         join pg_database d on d.oid = l.database
        where l.locktype = 'advisory' and not l.granted and d.datname = current_database()`,
    );
    if (rows[0] !== undefined) {
      return rows[0].pid;
    }
  }
  throw new Error('No session came to wait for an advisory lock.');
}

/** Runs `fn` while a transaction on the owner pool holds the address's advisory lock. */
async function whileItsLockIsHeld<T>(addressHash: Buffer, fn: () => Promise<T>): Promise<T> {
  const holder = await workerOwnerPool().connect();
  try {
    await holder.query('begin');
    await holder.query('select pg_advisory_xact_lock($1::bigint)', [lockKeyOf(addressHash)]);
    return await fn();
  } finally {
    await holder.query('rollback');
    holder.release();
  }
}

describe('recordFirst', () => {
  it('records an attempt with the address hash and the time given, and answers its id', async () => {
    const store = createAttemptStore(workerAppPool());
    const address = hash();

    const outcome = await store.recordFirst(address, start);

    expect(outcome).toEqual({ allowed: true, attemptId: expect.any(String) });
    const attemptId = outcome.allowed ? outcome.attemptId : '';
    expect(await storedAttempts()).toEqual([
      { id: attemptId, address_hash: address, failed_at: start },
    ]);
  });

  it.each([
    ['an address that has an account', true],
    ['an address nobody has an account for', false],
  ])(
    'allows five attempts within 15 minutes for %s, and refuses the sixth without recording it',
    async (_, withAccount) => {
      const store = createAttemptStore(workerAppPool());
      const clock = testClock(start);
      const email = `someone-${randomUUID()}@example.test`;
      if (withAccount) {
        await makeAccount(await makeOrganisation(), { email });
      }
      const address = hashOfAddress(email, Buffer.alloc(32, 3));

      const outcomes: AttemptOutcome[] = [];
      for (let attempt = 0; attempt < 6; attempt += 1) {
        outcomes.push(await store.recordFirst(address, clock.now()));
        clock.advance(minute);
      }

      expect(outcomes).toEqual([allowed, allowed, allowed, allowed, allowed, refused]);
      expect(await countOf(address)).toBe(5);
    },
  );

  it('does not lengthen the block for attempts made while refused, and allows one more once the oldest is 15 minutes old', async () => {
    const store = createAttemptStore(workerAppPool());
    const clock = testClock(start);
    const address = hash();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await store.recordFirst(address, clock.now());
      clock.advance(minute);
    }

    const whileBlocked: AttemptOutcome[] = [];
    for (let attempt = 0; attempt < 10; attempt += 1) {
      whileBlocked.push(await store.recordFirst(address, clock.now()));
      clock.advance(30_000);
    }
    const justBefore = await store.recordFirst(address, new Date(start.getTime() + window - 1));
    const atFifteenMinutes = new Date(start.getTime() + window);
    const atTheBoundary = await store.recordFirst(address, atFifteenMinutes);
    const rightAfter = await store.recordFirst(address, atFifteenMinutes);

    expect(whileBlocked).toEqual(Array.from({ length: 10 }, () => refused));
    expect(justBefore).toEqual(refused);
    expect(atTheBoundary).toEqual(allowed);
    expect(rightAfter).toEqual(refused);
    const times = (await storedAttempts(address)).map((row) => row.failed_at.getTime());
    expect(times).toEqual([1, 2, 3, 4, 15].map((minutes) => start.getTime() + minutes * minute));
  });

  it('removes a row made exactly 15 minutes before the time given, for any address, and keeps a younger one', async () => {
    const store = createAttemptStore(workerAppPool());
    const [address, other] = [hash(), hash()];
    const now = new Date(start.getTime() + window);
    await insertAttempt(other, start);
    await insertAttempt(other, new Date(start.getTime() + 1));
    await insertAttempt(other, new Date(start.getTime() - window));

    await store.recordFirst(address, now);

    expect(await storedAttempts(other)).toEqual([
      expect.objectContaining({ failed_at: new Date(start.getTime() + 1) }),
    ]);
  });

  it('counts apart two addresses whose hashes share their first 8 bytes', async () => {
    const store = createAttemptStore(workerAppPool());
    const first = Buffer.alloc(32, 0xab);
    const second = Buffer.alloc(32, 0xab);
    second[31] = 0xac;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await store.recordFirst(first, start);
    }

    expect(await store.recordFirst(first, start)).toEqual(refused);
    expect(await store.recordFirst(second, start)).toEqual(allowed);
    expect([await countOf(first), await countOf(second)]).toEqual([5, 1]);
  });

  it('records exactly five of twenty calls made at the same moment for one address, five runs in a row', async () => {
    const pool = workerAppPool();
    const store = createAttemptStore(pool);
    const address = hash();

    for (let run = 0; run < 5; run += 1) {
      const outcomes = await Promise.all(
        Array.from({ length: 20 }, () => store.recordFirst(address, start)),
      );

      expect(outcomes.filter((outcome) => outcome.allowed)).toHaveLength(5);
      expect(await countOf(address)).toBe(5);
      expect(checkedOut(pool)).toBe(0);
      await store.clear(address);
    }
  });

  it('records every attempt made at the same moment for many addresses while old rows of several are removed', async () => {
    const pool = workerAppPool();
    const store = createAttemptStore(pool);

    // Each run is a window later, so the rows the run before recorded are old by then too.
    for (let run = 1; run <= 3; run += 1) {
      const now = new Date(start.getTime() + run * (window + minute));
      const addresses = Array.from({ length: 10 }, () => hash());
      for (const address of addresses) {
        await insertAttempt(address, new Date(now.getTime() - window - minute));
        await insertAttempt(address, new Date(now.getTime() - window));
      }

      const outcomes = await Promise.all(
        addresses.flatMap((address) => [1, 2, 3].map(() => store.recordFirst(address, now))),
      );

      expect(outcomes.every((outcome) => outcome.allowed)).toBe(true);
      const rows = await storedAttempts();
      expect(rows.filter((row) => row.failed_at.getTime() !== now.getTime())).toEqual([]);
      expect(rows).toHaveLength(30);
      for (const address of addresses) {
        expect(await countOf(address)).toBe(3);
      }
      expect(checkedOut(pool)).toBe(0);
    }
  });

  it('works on the owner pool as on the application pool', async () => {
    const store = createAttemptStore(workerOwnerPool());
    const address = hash();

    expect(await store.recordFirst(address, start)).toEqual(allowed);
    expect(await countOf(address)).toBe(1);
  });

  it('takes the lock whose key is the first 8 bytes of the hash, read as a signed 64-bit number', async () => {
    const address = Buffer.concat([Buffer.from('80000000000000ff', 'hex'), randomBytes(24)]);
    const key = BigInt.asIntN(64, BigInt(`0x${address.subarray(0, 8).toString('hex')}`));
    expect(key).toBeLessThan(0n);
    const pool = ownPool({ statementTimeoutMs: 300 });
    const store = createAttemptStore(pool);
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('select pg_advisory_xact_lock($1::bigint)', [(key + 1n).toString()]);
      expect(await store.recordFirst(address, start)).toEqual(allowed);

      await holder.query('select pg_advisory_xact_lock($1::bigint)', [key.toString()]);
      await expect(store.recordFirst(address, start)).rejects.toMatchObject({ code: '57014' });
    } finally {
      await holder.query('rollback');
      holder.release();
    }

    expect(await countOf(address)).toBe(1);
    expect(checkedOut(pool)).toBe(0);
    expect(pool.idleCount).toBeGreaterThan(0);
  });

  it('counts only once its lock is granted: attempts recorded while it waited are counted', async () => {
    const store = createAttemptStore(ownPool());
    const address = hash();

    // The call is handed back unawaited: it can answer only once the lock is let go.
    const { call } = await whileItsLockIsHeld(address, async () => {
      const call = store.recordFirst(address, start);
      await backendWaitingForALock();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await insertAttempt(address, start);
      }
      return { call };
    });

    // A count read before the wait, or with it, would have seen no row and recorded a sixth.
    expect(await call).toEqual(refused);
    expect(await countOf(address)).toBe(5);
  });

  it('keeps no connection whose transaction could not be ended, and works again after it', async () => {
    const pool = ownPool();
    const store = createAttemptStore(pool);
    const address = hash();

    await whileItsLockIsHeld(address, async () => {
      const failing = expect(store.recordFirst(address, start)).rejects.toThrow();
      const backend = await backendWaitingForALock();
      // The application role may end a session of its own.
      await workerAppPool().query('select pg_terminate_backend($1)', [backend]);
      await failing;
    });

    expect(checkedOut(pool)).toBe(0);
    expect(pool.totalCount).toBe(0);
    expect(await store.recordFirst(address, start)).toEqual(allowed);
    expect(await countOf(address)).toBe(1);
    expect(checkedOut(pool)).toBe(0);
  });

  // A stand-in for pg's pool and connection, under the testing guide's one exception to "the
  // database is never mocked": a rollback that fails on a connection still open is a failure the
  // real database cannot be made to produce, no data is faked here, and the case above shows the
  // outcome against the real database. What it stands in for is `release(destroy)` of a pooled
  // client: pg-pool removes the connection from the pool when the argument is truthy (pg-pool
  // 3.14.0, `index.js`, `_release`; https://node-postgres.com/apis/pool).
  it.each([
    ['gives the connection back when the rollback worked', true, undefined],
    ['has the connection closed when the rollback failed too', false, true],
  ])('after a statement that fails, %s', async (_case, rollbackWorks, releasedWith) => {
    const failure = new Error('The statement failed.');
    const released: unknown[] = [];
    // A connection whose every statement but `begin` fails, and whose rollback fails or not.
    const client = {
      query: (text: string) => {
        if (text.startsWith('begin') || (text === 'rollback' && rollbackWorks)) {
          return Promise.resolve({ rows: [] });
        }
        return Promise.reject(text === 'rollback' ? new Error('The rollback failed.') : failure);
      },
      release: (destroy?: unknown) => {
        released.push(destroy);
      },
    };
    const pool = { connect: () => Promise.resolve(client) } as unknown as Pool;

    await expect(createAttemptStore(pool).recordFirst(hash(), start)).rejects.toBe(failure);

    expect(released).toEqual([releasedWith]);
  });

  it('refuses an address hash that is not a 32-byte Buffer, and a time that is not a valid Date, without taking a connection', async () => {
    const pool = ownPool();
    const store = createAttemptStore(pool);

    for (const wrong of [
      Buffer.alloc(31),
      Buffer.alloc(33),
      new Uint8Array(32),
      'a'.repeat(32),
      null,
      undefined,
    ]) {
      await expect(store.recordFirst(wrong as Buffer, start)).rejects.toThrow(
        'The address hash must be a 32-byte Buffer.',
      );
    }
    for (const wrong of [new Date(Number.NaN), start.getTime(), start.toISOString(), null]) {
      await expect(store.recordFirst(hash(), wrong as Date)).rejects.toThrow(
        'The time must be a valid Date.',
      );
    }

    expect(pool.totalCount).toBe(0);
    expect(await storedAttempts()).toEqual([]);
  });
});

describe('forget', () => {
  it('removes exactly the attempt it is given, which gives its place back', async () => {
    const store = createAttemptStore(workerAppPool());
    const address = hash();
    const outcomes: AttemptOutcome[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      outcomes.push(await store.recordFirst(address, start));
    }
    const [first] = outcomes;
    const forgotten = first?.allowed ? first.attemptId : '';

    await store.forget(forgotten);

    const left = (await storedAttempts(address)).map((row) => row.id);
    expect(left).toHaveLength(4);
    expect(left).not.toContain(forgotten);
    expect(await store.recordFirst(address, start)).toEqual(allowed);
    expect(await store.recordFirst(address, start)).toEqual(refused);
  });

  it('removes nothing for an id that no attempt has', async () => {
    const store = createAttemptStore(workerAppPool());
    await store.recordFirst(hash(), start);

    await store.forget(randomUUID());

    expect(await storedAttempts()).toHaveLength(1);
  });

  it('refuses an id that is not a UUID, without taking a connection', async () => {
    const pool = ownPool();
    const store = createAttemptStore(pool);

    for (const wrong of ['', 'not-a-uuid', `${randomUUID()} `, `${randomUUID()}' or true --`, 7]) {
      await expect(store.forget(wrong as string)).rejects.toThrow('The attempt id must be a UUID.');
    }
    expect(pool.totalCount).toBe(0);
  });
});

describe('clear', () => {
  it("removes every attempt of the address, which gives all five places back, and leaves another address's", async () => {
    const store = createAttemptStore(workerAppPool());
    const [address, other] = [hash(), hash()];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await store.recordFirst(address, start);
      await store.recordFirst(other, start);
    }
    const othersBefore = await storedAttempts(other);

    await store.clear(address);

    expect(await countOf(address)).toBe(0);
    expect(await storedAttempts(other)).toEqual(othersBefore);
    const again: AttemptOutcome[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      again.push(await store.recordFirst(address, start));
    }
    expect(again).toEqual([allowed, allowed, allowed, allowed, allowed, refused]);
  });

  it('refuses an address hash that is not a 32-byte Buffer, without taking a connection', async () => {
    const pool = ownPool();
    const store = createAttemptStore(pool);

    for (const wrong of [Buffer.alloc(0), Buffer.alloc(31), 'a'.repeat(32), null]) {
      await expect(store.clear(wrong as Buffer)).rejects.toThrow(
        'The address hash must be a 32-byte Buffer.',
      );
    }
    expect(pool.totalCount).toBe(0);
  });
});

describe('sign_in_attempts', () => {
  it('has an index on (address_hash, failed_at) for the count and one on (failed_at) for the removal', async () => {
    const { rows } = await workerOwnerPool().query<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef from pg_indexes
        where schemaname = 'public' and tablename = 'sign_in_attempts' order by indexname`,
    );

    expect(rows.map((row) => row.indexdef.replace(/^.* USING /, ''))).toEqual([
      'btree (address_hash, failed_at)',
      'btree (failed_at)',
      'btree (id)',
    ]);
  });
});
