import { eq } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import { accounts } from '../db/schema.ts';

type AccountRow = typeof accounts.$inferSelect;

/**
 * The account's state, role and owner mark, with its row locked until the transaction ends; null
 * when the organisation has no account with this id.
 */
export async function lockAccount(
  ctx: OrganisationContext,
  accountId: string,
): Promise<{ state: AccountRow['state']; role: AccountRow['role']; isOwner: boolean } | null> {
  const [row] = await ctx.tx
    .select({ state: accounts.state, role: accounts.role, isOwner: accounts.isOwner })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .for('update');
  return row ?? null;
}

export async function setAccountState(
  ctx: OrganisationContext,
  accountId: string,
  state: AccountRow['state'],
): Promise<void> {
  await ctx.tx.update(accounts).set({ state }).where(eq(accounts.id, accountId));
}
