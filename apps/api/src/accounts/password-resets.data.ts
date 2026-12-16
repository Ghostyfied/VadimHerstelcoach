import { and, eq, gt, isNull } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import { passwordResets } from '../db/schema.ts';

export type NewPasswordResetRow = {
  readonly accountId: string;
  readonly tokenHash: Buffer;
  readonly createdAt: Date;
  readonly expiresAt: Date;
};

/** Inserts a password-reset link of the organisation `organisationId` and returns its id. */
export async function insertPasswordReset(
  ctx: OrganisationContext,
  organisationId: string,
  link: NewPasswordResetRow,
): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(passwordResets)
    .values({ organisationId, ...link })
    .returning({ id: passwordResets.id });
  if (row === undefined) {
    throw new Error('The reset link was not stored.');
  }
  return row;
}

/** Whether a reset link of the account, used, ended or expired or not, was made after `after`. */
export async function passwordResetMadeAfter(
  ctx: OrganisationContext,
  accountId: string,
  after: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .select({ id: passwordResets.id })
    .from(passwordResets)
    .where(and(eq(passwordResets.accountId, accountId), gt(passwordResets.createdAt, after)))
    .limit(1);
  return rows.length === 1;
}

/**
 * Ends at `at` every reset link of the account that is neither used nor ended, whether it has
 * expired or not; answers how many it ended. A link used a moment before in the same transaction
 * is no longer open, so a completed reset ends the others with this, and a change of the password
 * ends them all.
 */
export async function endOpenPasswordResets(
  ctx: OrganisationContext,
  accountId: string,
  at: Date,
): Promise<number> {
  const rows = await ctx.tx
    .update(passwordResets)
    .set({ endedAt: at })
    .where(
      and(
        eq(passwordResets.accountId, accountId),
        isNull(passwordResets.usedAt),
        isNull(passwordResets.endedAt),
      ),
    )
    .returning({ id: passwordResets.id });
  return rows.length;
}

/**
 * Marks the link used at `at` when it is neither used nor ended and expires after `at`; true
 * only when this call used it.
 */
export async function consumePasswordReset(
  ctx: OrganisationContext,
  linkId: string,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(passwordResets)
    .set({ usedAt: at })
    .where(
      and(
        eq(passwordResets.id, linkId),
        isNull(passwordResets.usedAt),
        isNull(passwordResets.endedAt),
        gt(passwordResets.expiresAt, at),
      ),
    )
    .returning({ id: passwordResets.id });
  return rows.length === 1;
}
