import { eq, sql } from 'drizzle-orm';
import { type ClientSelfScope, isClientSelfScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, clientUpdatesSeen } from '../db/schema.ts';

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

/**
 * Up to when the scope's client has marked the updates of their schema seen, or null when they
 * never have. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function updatesSeenAt(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
): Promise<Date | null> {
  const { clientId } = selfScopeChecked(scope);
  const [mark] = await ctx.tx
    .select({ seenAt: clientUpdatesSeen.seenAt })
    .from(clientUpdatesSeen)
    .where(eq(clientUpdatesSeen.clientAccountId, clientId));
  return mark?.seenAt ?? null;
}

/**
 * Marks the updates seen up to `upTo`, or keeps the stored mark when it is later: the mark never
 * moves back. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function markUpdatesSeen(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  upTo: Date,
): Promise<void> {
  const { clientId } = selfScopeChecked(scope);
  await ctx.tx
    .insert(clientUpdatesSeen)
    .values({
      // The client's own organisation. The context reads no account of another, so a client of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
      clientAccountId: clientId,
      seenAt: upTo,
    })
    .onConflictDoUpdate({
      target: [clientUpdatesSeen.organisationId, clientUpdatesSeen.clientAccountId],
      set: { seenAt: sql`greatest(${clientUpdatesSeen.seenAt}, excluded.seen_at)` },
    });
}
