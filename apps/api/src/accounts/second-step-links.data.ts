import { and, eq, gt, isNull } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { secondStepLinks } from '../db/schema.ts';

export type NewSecondStepLinkRow = {
  readonly accountId: string;
  readonly tokenHash: Buffer;
  readonly createdAt: Date;
  readonly expiresAt: Date;
};

/** Inserts a second-step setup link of the organisation `organisationId` and returns its id. */
export async function insertSecondStepLink(
  ctx: OrganisationContext,
  organisationId: string,
  link: NewSecondStepLinkRow,
): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(secondStepLinks)
    .values({ organisationId, ...link })
    .returning({ id: secondStepLinks.id });
  if (row === undefined) {
    throw new Error('The setup link was not stored.');
  }
  return row;
}

/** Whether a link of the account, used, ended or expired or not, was made after `after`. */
export async function secondStepLinkMadeAfter(
  ctx: OrganisationContext,
  accountId: string,
  after: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .select({ id: secondStepLinks.id })
    .from(secondStepLinks)
    .where(and(eq(secondStepLinks.accountId, accountId), gt(secondStepLinks.createdAt, after)))
    .limit(1);
  return rows.length === 1;
}

/**
 * Ends at `at` every link of the account that is neither used nor ended, whether it has expired
 * or not; answers how many it ended. Under a host context the account's id alone bounds it.
 */
export async function endOpenSecondStepLinks(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  at: Date,
): Promise<number> {
  const rows = await ctx.tx
    .update(secondStepLinks)
    .set({ endedAt: at })
    .where(
      and(
        eq(secondStepLinks.accountId, accountId),
        isNull(secondStepLinks.usedAt),
        isNull(secondStepLinks.endedAt),
      ),
    )
    .returning({ id: secondStepLinks.id });
  return rows.length;
}

/**
 * Marks the link used at `at` when it is neither used nor ended and expires after `at`; true
 * only when this call used it.
 */
export async function consumeSecondStepLink(
  ctx: OrganisationContext,
  linkId: string,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(secondStepLinks)
    .set({ usedAt: at })
    .where(
      and(
        eq(secondStepLinks.id, linkId),
        isNull(secondStepLinks.usedAt),
        isNull(secondStepLinks.endedAt),
        gt(secondStepLinks.expiresAt, at),
      ),
    )
    .returning({ id: secondStepLinks.id });
  return rows.length === 1;
}
