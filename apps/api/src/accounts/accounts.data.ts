import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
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

/** The second step as an account's row stores it: the encrypted secret, its key id, the last step. */
export type StoredSecondStep = {
  readonly secondStepSecret: Buffer | null;
  readonly secondStepKeyId: string | null;
  readonly secondStepLastCounter: number | null;
};

/**
 * `lockAccount`, with the stored second step beside the rest: for the services that check a code
 * against the secret, which read it under the lock so that it cannot change before they act on it.
 */
export async function lockAccountWithSecondStep(
  ctx: OrganisationContext,
  accountId: string,
): Promise<(LockedAccount & StoredSecondStep) | null> {
  const [row] = await ctx.tx
    .select({
      ...lockedFields,
      secondStepSecret: accounts.secondStepSecret,
      secondStepKeyId: accounts.secondStepKeyId,
      secondStepLastCounter: accounts.secondStepLastCounter,
    })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .for('update');
  return row ?? null;
}

/**
 * Puts a new encrypted secret and its key id in place of the account's unconfirmed one, with no
 * last accepted step, since a step belongs to the secret it was accepted for; false, changing
 * nothing, when the account's second step is confirmed.
 */
export async function storeSecondStepSecret(
  ctx: OrganisationContext,
  accountId: string,
  { secret, keyId }: { readonly secret: Buffer; readonly keyId: string },
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ secondStepSecret: secret, secondStepKeyId: keyId, secondStepLastCounter: null })
    .where(and(eq(accounts.id, accountId), isNull(accounts.secondStepConfirmedAt)))
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/**
 * Confirms the account's second step at `at` and stores the step of the code that confirmed it,
 * when it is not confirmed and its secret is still `secret`; false, changing nothing, otherwise.
 */
export async function confirmSecondStep(
  ctx: OrganisationContext,
  accountId: string,
  { secret, step, at }: { readonly secret: Buffer; readonly step: number; readonly at: Date },
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ secondStepConfirmedAt: at, secondStepLastCounter: step })
    .where(
      and(
        eq(accounts.id, accountId),
        isNull(accounts.secondStepConfirmedAt),
        eq(accounts.secondStepSecret, secret),
      ),
    )
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/**
 * Stores `step` as the last accepted step of the account's confirmed second step when none is
 * stored or the stored one is earlier; true only then. This update is what accepts a code: the
 * same code sent twice, or by two requests at once, is accepted by one of them.
 */
export async function acceptAuthenticatorStep(
  ctx: OrganisationContext,
  accountId: string,
  step: number,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ secondStepLastCounter: step })
    .where(
      and(
        eq(accounts.id, accountId),
        isNotNull(accounts.secondStepConfirmedAt),
        or(isNull(accounts.secondStepLastCounter), lt(accounts.secondStepLastCounter, step)),
      ),
    )
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/**
 * Clears the account's secret, its key id, the confirmation and the last accepted step in one
 * statement: the table refuses any of them left without the secret. Under a host context the
 * account's id alone bounds it.
 */
export async function clearSecondStep(
  ctx: OrganisationContext | HostContext,
  accountId: string,
): Promise<void> {
  await ctx.tx
    .update(accounts)
    .set({
      secondStepSecret: null,
      secondStepKeyId: null,
      secondStepConfirmedAt: null,
      secondStepLastCounter: null,
    })
    .where(eq(accounts.id, accountId));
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

/**
 * Sets the password hash of an active account; false, changing nothing, when the account is in
 * any other state or the context cannot read it.
 */
export async function setActiveAccountPassword(
  ctx: OrganisationContext,
  accountId: string,
  passwordHash: string,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ passwordHash })
    .where(and(eq(accounts.id, accountId), eq(accounts.state, 'active')))
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/** Sets the language the account's screens and emails are in. */
export async function setAccountLanguage(
  ctx: OrganisationContext,
  accountId: string,
  language: AccountRow['language'],
): Promise<void> {
  await ctx.tx.update(accounts).set({ language }).where(eq(accounts.id, accountId));
}

/** The owner as a host command needs them: who they are, and where and how to write to them. */
export type OwnerAccount = {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly language: AccountRow['language'];
};

/**
 * The owner of the organisation `organisationId`, found by that organisation and the owner mark;
 * null when it has none. Under a host context nothing else bounds the read, so a command finds
 * the owner this way, in its own transaction, and never takes an account id from outside.
 */
export async function findOwner(
  ctx: HostContext,
  organisationId: string,
): Promise<OwnerAccount | null> {
  const [row] = await ctx.tx
    .select({
      id: accounts.id,
      email: accounts.email,
      name: accounts.name,
      language: accounts.language,
    })
    .from(accounts)
    .where(and(eq(accounts.organisationId, organisationId), eq(accounts.isOwner, true)));
  return row ?? null;
}

/** Sets the account's address; the caller passes it in its one stored form. */
export async function setAccountEmail(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  email: string,
): Promise<void> {
  await ctx.tx.update(accounts).set({ email }).where(eq(accounts.id, accountId));
}
