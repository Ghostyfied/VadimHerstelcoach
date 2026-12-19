import { eq, sql } from 'drizzle-orm';
import { type ClientTeamScope, isClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, clientInactivityDays } from '../db/schema.ts';

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

/**
 * The scope's client's own inactivity days; null when none were ever set or they were cleared. A
 * value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function inactivityDaysOf(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<number | null> {
  const { clientId } = teamScopeChecked(scope);
  const [row] = await ctx.tx
    .select({ days: clientInactivityDays.days })
    .from(clientInactivityDays)
    .where(eq(clientInactivityDays.clientAccountId, clientId));
  return row?.days ?? null;
}

/**
 * Sets the scope's client's own inactivity days — null clears them — by the scope's practitioner at
 * `now`, on the client's one row: stored when there is none, else updated in the same statement. A
 * value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function setInactivityDays(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  days: number | null,
  now: Date,
): Promise<void> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  await ctx.tx
    .insert(clientInactivityDays)
    .values({
      // The client's own organisation. The context reads no account of another, so a client of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
      clientAccountId: clientId,
      days,
      setBy: practitionerId,
      setAt: now,
    })
    .onConflictDoUpdate({
      target: [clientInactivityDays.organisationId, clientInactivityDays.clientAccountId],
      set: { days, setBy: practitionerId, setAt: now },
    });
}
