import { and, eq, isNull } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { recoveryCodes } from '../db/schema.ts';

/**
 * Stores the hashes as unused recovery codes of the account, in the organisation
 * `organisationId`; answers how many it stored.
 */
export async function insertRecoveryCodes(
  ctx: OrganisationContext,
  organisationId: string,
  accountId: string,
  codeHashes: readonly Buffer[],
): Promise<number> {
  if (codeHashes.length === 0) {
    return 0;
  }
  const rows = await ctx.tx
    .insert(recoveryCodes)
    .values(codeHashes.map((codeHash) => ({ organisationId, accountId, codeHash })))
    .returning({ id: recoveryCodes.id });
  return rows.length;
}

/**
 * Removes every recovery code of the account, used or not; answers how many. Under a host context
 * the account's id alone bounds it.
 */
export async function deleteRecoveryCodes(
  ctx: OrganisationContext | HostContext,
  accountId: string,
): Promise<number> {
  const rows = await ctx.tx
    .delete(recoveryCodes)
    .where(eq(recoveryCodes.accountId, accountId))
    .returning({ id: recoveryCodes.id });
  return rows.length;
}

/**
 * Marks the account's unused recovery code with this hash used at `at`; true only when this call
 * used it.
 */
export async function consumeRecoveryCode(
  ctx: OrganisationContext,
  accountId: string,
  codeHash: Buffer,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(recoveryCodes)
    .set({ usedAt: at })
    .where(
      and(
        eq(recoveryCodes.accountId, accountId),
        eq(recoveryCodes.codeHash, codeHash),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .returning({ id: recoveryCodes.id });
  return rows.length > 0;
}
