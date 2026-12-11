import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { type OrganisationRef, organisationIdOf } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';

export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** What names the organisation: the actor, or what an identity lookup returned. */
export type OrganisationSource = { readonly organisation: OrganisationRef };

// Set by `inOrganisation` alone. It makes the type the mark's own: an object that merely has a
// `tx` — a host context, which runs as the owner role — is not an organisation context for the
// compiler, so a function that takes only this one cannot be handed the other.
const boundToOrganisation: unique symbol = Symbol('organisation context');

export type OrganisationContext = {
  readonly tx: Transaction;
  readonly [boundToOrganisation]: true;
};

export type Database = {
  /**
   * Runs `fn` in one transaction bound to the source's organisation: committed when `fn`
   * resolves, rolled back when it throws.
   */
  inOrganisation<T>(
    source: OrganisationSource,
    fn: (ctx: OrganisationContext) => Promise<T>,
  ): Promise<T>;
  /** Whether the database answers `select 1` within 2 seconds. */
  isReachable(): Promise<boolean>;
};

const reachabilityTimeoutMs = 2000;

async function answersWithinLimit(pool: Pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<false>((resolve) => {
    timer = setTimeout(resolve, reachabilityTimeoutMs, false);
  });
  const connecting = pool.connect();
  try {
    const client = await Promise.race([connecting, limit]);
    if (client === false) {
      // A connection that arrives after the limit is closed, not handed back to the pool.
      connecting.then(
        (late) => late.release(true),
        () => {},
      );
      return false;
    }
    const answered = await Promise.race([
      client.query('select 1').then(
        () => true,
        () => false,
      ),
      limit,
    ]);
    // A connection that did not answer is closed, not handed back to the pool.
    client.release(answered ? undefined : true);
    return answered;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const transactionEnded = 'The transaction has ended.';

/**
 * `client`, except that it runs no statement once `hasEnded()` says so. A `tx` someone kept
 * would otherwise still reach the connection after the pool has given it to another caller.
 */
function untilEnded(client: PoolClient, hasEnded: () => boolean): PoolClient {
  return new Proxy(client, {
    get(target, property) {
      if (property !== 'query') {
        return Reflect.get(target, property, target);
      }
      return (...args: unknown[]) =>
        hasEnded()
          ? Promise.reject(new Error(transactionEnded))
          : Reflect.apply(target.query, target, args);
    },
  });
}

/**
 * Runs `run` in one transaction on a connection of `pool`, after `start` has run its first
 * statements: committed when `run` resolves, rolled back when it throws. `run` is handed a
 * function that gives the transaction and throws once it has ended. The connection goes back to
 * the pool only when the transaction was opened and ended as it should; otherwise its state is
 * unknown and it is closed. Its two callers are `inOrganisation` and the host context's opener.
 */
export async function inTransaction<T>(
  pool: Pool,
  start: (tx: Transaction) => Promise<void>,
  run: (tx: () => Transaction) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let ended = false;
  const thrownByRun: unknown[] = [];
  // Whether the connection may go back to the pool: not when opening, committing or rolling
  // back the transaction failed.
  let usable = false;
  try {
    // On one connection, Drizzle opens the transaction, commits it when the function resolves
    // and rolls it back when it throws.
    const db = drizzle({ client: untilEnded(client, () => ended) });
    const result = await db.transaction(async (tx) => {
      await start(tx);
      let open = true;
      try {
        return await run(() => {
          if (!open) {
            throw new Error(transactionEnded);
          }
          return tx;
        });
      } catch (error) {
        thrownByRun.push(error);
        throw error;
      } finally {
        open = false;
      }
    });
    usable = true;
    return result;
  } catch (error) {
    // The function's own error, rethrown after a rollback that worked.
    usable = thrownByRun.includes(error);
    throw error;
  } finally {
    ended = true;
    client.release(usable ? undefined : true);
  }
}

export function createDatabase(pool: AppPool): Database {
  let check: Promise<boolean> | undefined;

  return {
    // async, so that a source that names no organisation rejects rather than throws.
    async inOrganisation(source, fn) {
      const organisationId = organisationIdOf(source.organisation);
      return inTransaction(
        pool,
        async (tx) => {
          await tx.execute(sql`select set_config('app.organisation_id', ${organisationId}, true)`);
        },
        (tx) =>
          fn({
            get tx() {
              return tx();
            },
            [boundToOrganisation]: true,
          }),
      );
    },

    isReachable() {
      check ??= answersWithinLimit(pool).finally(() => {
        check = undefined;
      });
      return check;
    },
  };
}
