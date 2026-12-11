import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { type Transaction, transactionEnded, untilEnded } from './database.ts';

/**
 * The host commands' advisory lock, in the form of two 32-bit keys: `host` in ASCII, and 1.
 * PostgreSQL keeps these apart from every one-number key, such as the attempt store takes for an
 * address, so no address can ever hold it.
 */
export const HOST_LOCK_KEY = [0x686f7374, 1] as const;

// Known to this file only, so nothing else can pass the constructor's check.
const openKey = Symbol('openHostContext');

// The class has no public way in; these reach its private parts for the functions below.
let make: (tx: Transaction) => HostContext;
let close: (context: HostContext) => void;
let hasTx: (value: unknown) => boolean;

/**
 * What a host command works in: one transaction on the owner role, which no organisation's
 * policy binds. The private field is what `isHostContext` checks, so no object cast or copied
 * passes for one, and the constructor refuses every caller but `openHostContext`, also at run
 * time.
 */
export class HostContext {
  #tx: Transaction | undefined;

  private constructor(key: symbol, tx: Transaction) {
    if (key !== openKey) {
      throw new Error('Only openHostContext makes a host context.');
    }
    this.#tx = tx;
  }

  /** The transaction; throws once it has ended. */
  get tx(): Transaction {
    if (this.#tx === undefined) {
      throw new Error(transactionEnded);
    }
    return this.#tx;
  }

  static {
    make = (tx) => new HostContext(openKey, tx);
    close = (context) => {
      context.#tx = undefined;
    };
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
export async function openHostContext<T>(
  ownerPool: Pool,
  fn: (context: HostContext) => Promise<T>,
): Promise<T> {
  const client = await ownerPool.connect();
  let ended = false;
  const thrownByFn: unknown[] = [];
  // Whether the connection may go back to the pool: not when opening, committing or rolling
  // back the transaction failed, since its state is then unknown.
  let usable = false;
  try {
    const db = drizzle({ client: untilEnded(client, () => ended) });
    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${HOST_LOCK_KEY[0]}::int, ${HOST_LOCK_KEY[1]}::int)`,
      );
      const context = make(tx);
      try {
        return await fn(context);
      } catch (error) {
        thrownByFn.push(error);
        throw error;
      } finally {
        close(context);
      }
    });
    usable = true;
    return result;
  } catch (error) {
    // The function's own error, rethrown after a rollback that worked.
    usable = thrownByFn.includes(error);
    throw error;
  } finally {
    ended = true;
    client.release(usable ? undefined : true);
  }
}
