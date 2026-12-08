import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { type OrganisationRef, organisationIdOf } from './organisation-ref.ts';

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

export function createDatabase(pool: Pool): Database {
  const db = drizzle({ client: pool });
  let check: Promise<boolean> | undefined;

  return {
    async inOrganisation(source, fn) {
      const organisationId = organisationIdOf(source.organisation);
      return db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.organisation_id', ${organisationId}, true)`);
        let open = true;
        const ctx: OrganisationContext = {
          get tx() {
            if (!open) {
              throw new Error('The transaction has ended.');
            }
            return tx;
          },
        };
        try {
          return await fn(ctx);
        } finally {
          open = false;
        }
      });
    },

    isReachable() {
      check ??= answersWithinLimit(pool).finally(() => {
        check = undefined;
      });
      return check;
    },
  };
}
