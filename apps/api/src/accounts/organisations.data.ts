import { eq } from 'drizzle-orm';
import { isOwnerChangeScope, type OwnerChangeScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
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

/**
 * The time zone stored for the context's organisation, the one organisation its context reads, as
 * it is stored: whether `Intl` knows it is the caller's to decide.
 */
export async function organisationTimeZone(ctx: OrganisationContext): Promise<string> {
  const rows = await ctx.tx.select({ timeZone: organisations.timeZone }).from(organisations);
  const [row] = rows;
  if (row === undefined || rows.length !== 1) {
    throw new Error('The context does not read its one organisation.');
  }
  return row.timeZone;
}

/**
 * The practice's inactivity days of the context's organisation, the one organisation its context
 * reads: after how many days without a logged training a client is flagged.
 */
export async function practiceInactivityDays(ctx: OrganisationContext): Promise<number> {
  const rows = await ctx.tx
    .select({ inactivityDays: organisations.inactivityDays })
    .from(organisations);
  const [row] = rows;
  if (row === undefined || rows.length !== 1) {
    throw new Error('The context does not read its one organisation.');
  }
  return row.inactivityDays;
}

/**
 * Sets the practice's inactivity days of the scope's organisation, and no other column. A value
 * that is not a real `OwnerChangeScope` — a copy or a cast included — is refused with a plain error
 * before any query; a scope of an organisation the context does not read changes nothing and throws.
 */
export async function setPracticeInactivityDays(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  days: number,
): Promise<void> {
  if (!isOwnerChangeScope(scope)) {
    throw new Error('Not an owner change scope.');
  }
  const rows = await ctx.tx
    .update(organisations)
    .set({ inactivityDays: days })
    .where(eq(organisations.id, organisationIdOf(scope.organisation)))
    .returning({ id: organisations.id });
  if (rows.length !== 1) {
    throw new Error("The context does not read the scope's organisation.");
  }
}
