import { lifetimeOf, type Role, type SessionKind } from '../access/session.rules.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext, OrganisationSource } from '../db/database.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { lockAccount, setAccountState } from './accounts.data.ts';
import { newToken, tokenHash } from './hashing.ts';
import { endOpenSession, endOpenSessionsOfAccount, insertSession } from './sessions.data.ts';

/**
 * The account a session is made for, with its organisation beside it: what every identity
 * lookup returns, and what an actor or a pending session is turned into.
 */
export type SessionHolder = OrganisationSource & {
  readonly account: { readonly id: string; readonly role: Role };
};

/** A session just made. `token` is its only copy: the database holds the token's hash alone. */
export type NewSession = { readonly id: string; readonly token: string; readonly expiresAt: Date };

/**
 * Makes a session of `kind` for the holder's account, expiring `lifetimeOf(kind, role)` after the
 * clock's time. A client has full sessions only.
 */
export async function createSession(
  ctx: OrganisationContext,
  holder: SessionHolder,
  kind: SessionKind,
  { secondStepAt }: { readonly secondStepAt?: Date },
  clock: Clock,
): Promise<NewSession> {
  const { role } = holder.account;
  if (role === 'client' && kind !== 'full') {
    throw new Error('A client has only full sessions.');
  }
  const token = newToken();
  const expiresAt = new Date(clock.now().getTime() + lifetimeOf(kind, role));
  const { id } = await insertSession(ctx, organisationIdOf(holder.organisation), {
    accountId: holder.account.id,
    tokenHash: tokenHash(token),
    kind,
    expiresAt,
    secondStepAt: secondStepAt ?? null,
  });
  return { id, token, expiresAt };
}

/** Ends the session at the clock's time; true only when this call ended it. */
export function endSession(
  ctx: OrganisationContext,
  sessionId: string,
  clock: Clock,
): Promise<boolean> {
  return endOpenSession(ctx, sessionId, clock.now());
}

/**
 * Ends every session of the account that has not ended, at the clock's time, except the one
 * `except` names; answers how many it ended.
 */
export function endAllSessions(
  ctx: OrganisationContext,
  accountId: string,
  { except }: { readonly except?: string },
  clock: Clock,
): Promise<number> {
  return endOpenSessionsOfAccount(ctx, accountId, clock.now(), except);
}

/**
 * Deactivates an active account that is not the owner and ends its sessions, in the context's one
 * transaction. Any other account is refused with a conflict, and an id the organisation does not
 * have with not found; nothing is changed then.
 */
export async function deactivateAccount(
  ctx: OrganisationContext,
  accountId: string,
  clock: Clock,
): Promise<void> {
  const account = await lockAccount(ctx, accountId);
  if (account === null) {
    throw new NotFoundError('No such account.');
  }
  if (account.isOwner || account.state !== 'active') {
    throw new ConflictError('Only an active account that is not the owner can be deactivated.');
  }
  await setAccountState(ctx, accountId, 'deactivated');
  await endOpenSessionsOfAccount(ctx, accountId, clock.now());
}
