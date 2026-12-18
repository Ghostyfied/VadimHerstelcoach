import type { RoleLabel } from '@herstelcoach/shared';
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { isAccountId } from '../access/access.rules.ts';
import {
  type ClientScope,
  type ClientTeamScope,
  checkTeamTarget,
  isClientScope,
  isClientTeamScope,
  isOwnerScope,
  isPractitionerScope,
  type OwnerScope,
  type OwnerTeamTarget,
  type PractitionerScope,
} from '../access/authorise.ts';
import type { OrganisationContext, Transaction } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { accounts } from '../db/schema.ts';
import { NotFoundError } from '../errors.ts';

type AccountRow = typeof accounts.$inferSelect;

/** A practitioner of the organisation, as an owner action on one needs them. */
export type Practitioner = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly language: AccountRow['language'];
  readonly state: AccountRow['state'];
  readonly isOwner: boolean;
};

/** A practitioner as the owner's list of practitioners shows them. */
export type ListedPractitioner = {
  readonly id: string;
  readonly name: string;
  readonly roleLabel: RoleLabel;
  readonly email: string;
  readonly state: AccountRow['state'];
  readonly isOwner: boolean;
};

/** An active practitioner, as a practitioner choosing whom to add to a team sees them. */
export type ActivePractitioner = {
  readonly id: string;
  readonly name: string;
  readonly roleLabel: RoleLabel;
};

// Known to this file only, so nothing else can pass the constructor's check.
const lockedClientKey = Symbol('lockClient');

let makeLockedClient: (
  tx: Transaction,
  clientId: string,
  actingAccountId: string,
  organisationId: string,
) => LockedClient;
let wasLockedIn: (value: unknown, tx: Transaction) => boolean;

/**
 * A client whose account row the transaction holds locked, given only by `lockClient`: the
 * client's id, the account acting on the client's team — the practitioner of a `ClientTeamScope`
 * or the owner — and the organisation's id as the locked row gives it. Made unforgeable as the
 * scopes are: a private field makes the type its own, the constructor refuses every caller but this
 * file, and an instance is frozen. That private field is the transaction that holds the lock, so
 * that one kept after its transaction ended can be told from one whose lock still stands.
 */
export class LockedClient {
  readonly #tx: Transaction;
  readonly clientId: string;
  readonly actingAccountId: string;
  readonly organisationId: string;

  private constructor(
    key: symbol,
    tx: Transaction,
    clientId: string,
    actingAccountId: string,
    organisationId: string,
  ) {
    if (key !== lockedClientKey) {
      throw new Error('Only lockClient makes a locked client.');
    }
    this.#tx = tx;
    this.clientId = clientId;
    this.actingAccountId = actingAccountId;
    this.organisationId = organisationId;
    Object.freeze(this);
  }

  static {
    makeLockedClient = (tx, clientId, actingAccountId, organisationId) =>
      new LockedClient(lockedClientKey, tx, clientId, actingAccountId, organisationId);
    wasLockedIn = (value, tx) =>
      typeof value === 'object' && value !== null && #tx in value && value.#tx === tx;
  }
}

/**
 * Whether `value` is a `LockedClient` that `lockClient` gave in the transaction of `ctx`, where
 * its lock is held; false for a copy or a cast, and for one given in another transaction.
 */
export function isLockedClient(value: unknown, ctx: OrganisationContext): value is LockedClient {
  return wasLockedIn(value, ctx.tx);
}

const isPractitioner = eq(accounts.role, 'practitioner');

/** A practitioner's role label: the table gives every practitioner one. */
function labelOf(roleLabel: AccountRow['roleLabel']): RoleLabel {
  if (roleLabel === null) {
    throw new Error('A practitioner without a role label.');
  }
  return roleLabel;
}

/**
 * The practitioner `id` of the organisation, in whatever state; null for a client's id and any
 * other id the context cannot read. The caller has checked the id's form.
 */
export async function practitionerById(
  ctx: OrganisationContext,
  id: string,
): Promise<Practitioner | null> {
  const [row] = await ctx.tx
    .select({
      id: accounts.id,
      name: accounts.name,
      email: accounts.email,
      language: accounts.language,
      state: accounts.state,
      isOwner: accounts.isOwner,
    })
    .from(accounts)
    .where(and(eq(accounts.id, id), isPractitioner));
  return row ?? null;
}

/**
 * Whom an email to the account goes to: its address as stored, its name and its language; null
 * when the context cannot read it. Under a host context the account's id alone bounds the read.
 */
export async function recipientOf(
  ctx: OrganisationContext | HostContext,
  accountId: string,
): Promise<Pick<AccountRow, 'email' | 'name' | 'language'> | null> {
  const [row] = await ctx.tx
    .select({ email: accounts.email, name: accounts.name, language: accounts.language })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return row ?? null;
}

/**
 * Makes the organisation's withdrawn practitioner with the address `email` invited again, with the
 * name, role label and language given, by one conditional update, and answers that account's id;
 * null, changing nothing, for any other address — a client's, a practitioner's in another state,
 * one the context cannot read, or one no account has. The statement itself refuses an account
 * that carries the owner mark, a password or a second-step secret: a withdrawn account never held
 * one, and one that somehow does is not handed to the next person. The caller passes the address
 * in its one stored form, which is what the update compares with.
 */
export async function reopenPractitioner(
  ctx: OrganisationContext,
  email: string,
  {
    name,
    roleLabel,
    language,
  }: {
    readonly name: string;
    readonly roleLabel: RoleLabel;
    readonly language: AccountRow['language'];
  },
): Promise<string | null> {
  const [row] = await ctx.tx
    .update(accounts)
    .set({ name, roleLabel, language, state: 'invited' })
    .where(
      and(
        eq(accounts.email, email),
        isPractitioner,
        eq(accounts.state, 'withdrawn'),
        eq(accounts.isOwner, false),
        isNull(accounts.passwordHash),
        isNull(accounts.secondStepSecret),
      ),
    )
    .returning({ id: accounts.id });
  return row?.id ?? null;
}

/** Every practitioner of the organisation, the owner included, in every state, by name. */
export async function listPractitioners(
  ctx: OrganisationContext,
  scope: OwnerScope,
): Promise<ListedPractitioner[]> {
  if (!isOwnerScope(scope)) {
    throw new Error('Not an owner scope.');
  }
  const rows = await ctx.tx
    .select({
      id: accounts.id,
      name: accounts.name,
      roleLabel: accounts.roleLabel,
      email: accounts.email,
      state: accounts.state,
      isOwner: accounts.isOwner,
    })
    .from(accounts)
    .where(isPractitioner)
    .orderBy(asc(accounts.name), asc(accounts.id));
  return rows.map(({ roleLabel, ...row }) => ({ ...row, roleLabel: labelOf(roleLabel) }));
}

/** Every active practitioner of the organisation, the owner included, by name. */
export async function listActivePractitioners(
  ctx: OrganisationContext,
  scope: PractitionerScope,
): Promise<ActivePractitioner[]> {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  const rows = await ctx.tx
    .select({ id: accounts.id, name: accounts.name, roleLabel: accounts.roleLabel })
    .from(accounts)
    .where(and(isPractitioner, eq(accounts.state, 'active')))
    .orderBy(asc(accounts.name), asc(accounts.id));
  return rows.map(({ roleLabel, ...row }) => ({ ...row, roleLabel: labelOf(roleLabel) }));
}

/**
 * The name and state of the client the scope names, for the client's summary and overview; null
 * when the context cannot read that client. A value that is not a real `ClientScope` or
 * `ClientTeamScope` is refused with a plain error before any query.
 */
export async function clientSummaryFields(
  ctx: OrganisationContext,
  scope: ClientScope | ClientTeamScope,
): Promise<{ name: string; state: AccountRow['state'] } | null> {
  if (!isClientScope(scope) && !isClientTeamScope(scope)) {
    throw new Error('Not a client scope or a client team scope.');
  }
  const [row] = await ctx.tx
    .select({ name: accounts.name, state: accounts.state })
    .from(accounts)
    .where(and(eq(accounts.id, scope.clientId), eq(accounts.role, 'client')));
  return row ?? null;
}

/**
 * The names of the organisation's practitioners among `ids`, in whatever state, by id: the authors
 * of the scope's client's record, which keeps a deactivated author's name. Any other id is left
 * out, and so, before any query, are a repeated id and a text that is not an id in the database's
 * form; none left answers an empty map without a query. A value that is not a real
 * `ClientTeamScope` is refused with a plain error before any query.
 */
export async function practitionerNames(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  ids: readonly string[],
): Promise<Map<string, { id: string; name: string }>> {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  const wanted = [...new Set(ids.filter(isAccountId))];
  if (wanted.length === 0) {
    return new Map();
  }
  const rows = await ctx.tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(and(inArray(accounts.id, wanted), isPractitioner));
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Moves the account `accountId` from the state `from` to `to` by one conditional update; true
 * only then, and false, changing nothing, when it is in another state or the context cannot read
 * it.
 */
export async function changeState(
  ctx: OrganisationContext,
  accountId: string,
  from: AccountRow['state'],
  to: AccountRow['state'],
): Promise<boolean> {
  const rows = await ctx.tx
    .update(accounts)
    .set({ state: to })
    .where(and(eq(accounts.id, accountId), eq(accounts.state, from)))
    .returning({ id: accounts.id });
  return rows.length === 1;
}

/**
 * Locks the row of the client the target names, until the transaction ends, and gives the
 * `LockedClient` that the writes to the client's team take, the acting account being the target's
 * practitioner or owner. A target that is not a real `ClientTeamScope` or owner's team target — a
 * `ClientScope` included, which may read a team and never change one — is refused with a plain
 * error before any query; an id that is not a client of the organisation is `not_found`, a text
 * that is no id among them, before any query.
 */
export async function lockClient(
  ctx: OrganisationContext,
  target: ClientTeamScope | OwnerTeamTarget,
): Promise<LockedClient> {
  const checked = checkTeamTarget(target);
  if (checked.kind === 'client') {
    throw new Error('A client scope may not change a team.');
  }
  const { clientId } = checked.target;
  const actingAccountId =
    checked.kind === 'owner' ? checked.target.owner.account.id : checked.target.practitionerId;
  if (!isAccountId(clientId)) {
    throw new NotFoundError('No such client.');
  }
  const [row] = await ctx.tx
    .select({ organisationId: accounts.organisationId })
    .from(accounts)
    .where(and(eq(accounts.id, clientId), eq(accounts.role, 'client')))
    .for('update');
  if (row === undefined) {
    throw new NotFoundError('No such client.');
  }
  return makeLockedClient(ctx.tx, clientId, actingAccountId, row.organisationId);
}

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
