import { and, eq, sql } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { accounts } from '../db/schema.ts';

type AccountRow = typeof accounts.$inferSelect;

/** An account to insert in the state `invited`, with no password. */
export type NewAccountRow = {
  readonly email: string;
  readonly name: string;
  readonly role: AccountRow['role'];
  readonly roleLabel: AccountRow['roleLabel'];
  readonly language: AccountRow['language'];
  readonly isOwner: boolean;
};

/** An account as it stands with its row locked. */
export type LockedAccount = {
  readonly organisationId: string;
  readonly state: AccountRow['state'];
  readonly role: AccountRow['role'];
  readonly isOwner: boolean;
  readonly secondStepConfirmed: boolean;
};

const lockedFields = {
  organisationId: accounts.organisationId,
  state: accounts.state,
  role: accounts.role,
  isOwner: accounts.isOwner,
  secondStepConfirmed: sql<boolean>`${accounts.secondStepConfirmedAt} is not null`,
};

/**
 * The account's organisation, state, role, owner mark and whether its second step is confirmed,
 * with its row locked until the transaction ends; null when there is no account with this id
 * that the context may read. Under a host context that is any organisation's account: the caller
 * finds the account itself, in the same transaction.
 */
export async function lockAccount(
  ctx: OrganisationContext | HostContext,
  accountId: string,
): Promise<LockedAccount | null> {
  const [row] = await ctx.tx
    .select(lockedFields)
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .for('update');
  return row ?? null;
}

/**
 * `lockAccount`, with the stored password hash beside the rest: for a caller that must see the
 * hash unchanged since it checked a password against it, and for no other, so that the hash
 * travels no further than it has to.
 */
export async function lockAccountWithPasswordHash(
  ctx: OrganisationContext,
  accountId: string,
): Promise<(LockedAccount & { readonly passwordHash: string | null }) | null> {
  const [row] = await ctx.tx
    .select({ ...lockedFields, passwordHash: accounts.passwordHash })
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

/** Inserts an invited account of the organisation `organisationId` and returns its id. */
export async function insertInvitedAccount(
  ctx: OrganisationContext | HostContext,
  organisationId: string,
  account: NewAccountRow,
): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(accounts)
    .values({ organisationId, ...account, state: 'invited' })
    .returning({ id: accounts.id });
  if (row === undefined) {
    throw new Error('The account was not stored.');
  }
  return row;
}

/** Sets the password of an invited account and makes it active; false when it was not invited. */
export async function activateInvitedAccount(
  ctx: OrganisationContext,
  accountId: string,
  passwordHash: string,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ passwordHash, state: 'active' })
    .where(and(eq(accounts.id, accountId), eq(accounts.state, 'invited')))
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/** Sets the account's address; the caller passes it in its one stored form. */
export async function setAccountEmail(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  email: string,
): Promise<void> {
  await ctx.tx.update(accounts).set({ email }).where(eq(accounts.id, accountId));
}
