import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { inTransaction, type Transaction } from './database.ts';

/**
 * The host commands' advisory lock, in the form of two 32-bit keys: `host` in ASCII, and 1.
 * PostgreSQL keeps these apart from every one-number key, such as the attempt store takes for an
 * address, so no address can ever hold it.
 */
export const HOST_LOCK_KEY = [0x686f7374, 1] as const;

// Known to this file only, so nothing else can pass the constructor's check.
const openKey = Symbol('openHostContext');

// The class has no public way in; these reach its private parts for the functions below.
let make: (tx: () => Transaction) => HostContext;
let hasTx: (value: unknown) => boolean;

/**
 * What a host command works in: one transaction on the owner role, which no organisation's
 * policy binds. The private field is what `isHostContext` checks, so no object cast or copied
 * passes for one; it also keeps the compiler from taking a host context for an organisation
 * context, or the reverse. The constructor refuses every caller but `openHostContext`, also at
 * run time.
 */
export class HostContext {
  readonly #tx: () => Transaction;

  private constructor(key: symbol, tx: () => Transaction) {
    if (key !== openKey) {
      throw new Error('Only openHostContext makes a host context.');
    }
    this.#tx = tx;
  }

  /** The transaction; throws once it has ended. */
  get tx(): Transaction {
    return this.#tx();
  }

  static {
    make = (tx) => new HostContext(openKey, tx);
    hasTx = (value) => typeof value === 'object' && value !== null && #tx in value;
  }
}

/** Whether `value` is a `HostContext` that `openHostContext` made; false for a cast or a copy. */
export function isHostContext(value: unknown): value is HostContext {
  return hasTx(value);
}

/**
 * Runs `fn` in one transaction on a connection of `ownerPool`, committed when `fn` resolves and
 * rolled back when it throws. The transaction's first statement takes the host lock, so a second
 * host context waits until the first has ended.
 */
export function openHostContext<T>(
  ownerPool: Pool,
  fn: (context: HostContext) => Promise<T>,
): Promise<T> {
  return inTransaction(
    ownerPool,
    async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${HOST_LOCK_KEY[0]}::int, ${HOST_LOCK_KEY[1]}::int)`,
      );
    },
    (tx) => fn(make(tx)),
  );
}
