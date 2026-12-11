import { and, eq, gt, isNull } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { invitations } from '../db/schema.ts';

export type NewInvitationRow = {
  readonly accountId: string;
  readonly tokenHash: Buffer;
  readonly expiresAt: Date;
};

/** Inserts an invitation of the organisation `organisationId` and returns its id. */
export async function insertInvitation(
  ctx: OrganisationContext | HostContext,
  organisationId: string,
  invitation: NewInvitationRow,
): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(invitations)
    .values({ organisationId, ...invitation })
    .returning({ id: invitations.id });
  if (row === undefined) {
    throw new Error('The invitation was not stored.');
  }
  return row;
}

/**
 * Ends at `at` every link of the account that is neither used nor ended, whether it has expired
 * or not; answers how many it ended.
 */
export async function endOpenInvitations(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  at: Date,
): Promise<number> {
  const rows = await ctx.tx
    .update(invitations)
    .set({ endedAt: at })
    .where(
      and(
        eq(invitations.accountId, accountId),
        isNull(invitations.usedAt),
        isNull(invitations.endedAt),
      ),
    )
    .returning({ id: invitations.id });
  return rows.length;
}

/**
 * Marks the link used at `at` when it is neither used nor ended and expires after `at`; true
 * only when this call used it.
 */
export async function consumeInvitation(
  ctx: OrganisationContext,
  invitationId: string,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(invitations)
    .set({ usedAt: at })
    .where(
      and(
        eq(invitations.id, invitationId),
        isNull(invitations.usedAt),
        isNull(invitations.endedAt),
        gt(invitations.expiresAt, at),
      ),
    )
    .returning({ id: invitations.id });
  return rows.length === 1;
}
