import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { type OrganisationRef, organisationIdOf } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';

export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** What names the organisation: the actor, or what an identity lookup returned. */
export type OrganisationSource = { readonly organisation: OrganisationRef };

export type OrganisationContext = { readonly tx: Transaction };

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

export const transactionEnded = 'The transaction has ended.';

/**
 * `client`, except that it runs no statement once `hasEnded()` says so. A `tx` someone kept
 * would otherwise still reach the connection after the pool has given it to another caller.
 */
export function untilEnded(client: PoolClient, hasEnded: () => boolean): PoolClient {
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

export function createDatabase(pool: AppPool): Database {
  let check: Promise<boolean> | undefined;

  return {
    async inOrganisation(source, fn) {
      const organisationId = organisationIdOf(source.organisation);
      const client = await pool.connect();
      let ended = false;
      const thrownByFn: unknown[] = [];
      // Whether the connection may go back to the pool: not when opening, committing or
      // rolling back the transaction failed, since its state is then unknown.
      let usable = false;
      try {
        // On one connection, Drizzle opens the transaction, commits it when the function
        // resolves and rolls it back when it throws.
        const db = drizzle({ client: untilEnded(client, () => ended) });
        const result = await db.transaction(async (tx) => {
          await tx.execute(sql`select set_config('app.organisation_id', ${organisationId}, true)`);
          let open = true;
          const ctx: OrganisationContext = {
            get tx() {
              if (!open) {
                throw new Error(transactionEnded);
              }
              return tx;
            },
          };
          try {
            return await fn(ctx);
          } catch (error) {
            thrownByFn.push(error);
            throw error;
          } finally {
            open = false;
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
    },

    isReachable() {
      check ??= answersWithinLimit(pool).finally(() => {
        check = undefined;
      });
      return check;
    },
  };
}
