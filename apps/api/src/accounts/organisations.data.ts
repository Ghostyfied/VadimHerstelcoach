import type { HostContext } from '../db/host-context.ts';
import { organisations } from '../db/schema.ts';

/**
 * The ids of at most two organisations: enough for a host command to tell none, one and more
 * than one apart. A host context sees every organisation, so this reads them all.
 */
export async function organisationIdsAtMostTwo(ctx: HostContext): Promise<string[]> {
  const rows = await ctx.tx.select({ id: organisations.id }).from(organisations).limit(2);
  return rows.map((row) => row.id);
}

/** Inserts an organisation named `name`, in the default time zone, and returns its id. */
export async function insertOrganisation(ctx: HostContext, name: string): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(organisations)
    .values({ name })
    .returning({ id: organisations.id });
  if (row === undefined) {
    throw new Error('The organisation was not stored.');
  }
  return row;
}
