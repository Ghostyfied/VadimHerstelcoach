import type { Actor } from '../access/actor.ts';
import { isUsable, lifetimeOf, type SessionKind } from '../access/session.rules.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext, OrganisationSource } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { ConflictError, NotFoundError, SignInFailedError } from '../errors.ts';
import { lockAccount, setAccountState } from './accounts.data.ts';
import { endsSession } from './codes.rules.ts';
import {
  addFailedCheck,
  endOpenSession,
  endOpenSessionsOfAccount,
  insertSession,
  lockSession,
  sessionStanding,
} from './sessions.data.ts';

/**
 * The account a session is made for, with its organisation beside it: what every identity
 * lookup returns, and what an actor or a pending session is turned into. Its state and role are
 * read from its row when the session is made, never taken from here.
 */
export type SessionHolder = OrganisationSource & { readonly account: { readonly id: string } };

/** A session just made. `token` is its only copy: the database holds the token's hash alone. */
export type NewSession = { readonly id: string; readonly token: string; readonly expiresAt: Date };

/**
 * Makes a session of `kind` for the holder's account, expiring `lifetimeOf(kind, role)` after the
 * clock's time. The account's row is locked first and must be active: a deactivation under way
 * elsewhere has either finished, and the session is refused as a failed sign-in, or waits for
 * this transaction and then ends the session with the others. A client has full sessions only.
 * `secondStepAt`, the time an authenticator code was accepted, goes only on a practitioner's
 * full session and is never later than the clock's time.
 */
export async function createSession(
  ctx: OrganisationContext,
  holder: SessionHolder,
  kind: SessionKind,
  { secondStepAt }: { readonly secondStepAt?: Date },
  clock: Clock,
): Promise<NewSession> {
  const account = await lockAccount(ctx, holder.account.id);
  if (account?.state !== 'active') {
    throw new SignInFailedError('The account is not active.');
  }
  const { role } = account;
  if (role === 'client' && kind !== 'full') {
    throw new Error('A client has only full sessions.');
  }
  const now = clock.now().getTime();
  if (
    secondStepAt !== undefined &&
    !(kind === 'full' && role === 'practitioner' && secondStepAt.getTime() <= now)
  ) {
    throw new Error(
      "A second-step time goes only on a practitioner's full session and is never later than now.",
    );
  }
  const token = newToken();
  const expiresAt = new Date(now + lifetimeOf(kind, role));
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
 * `except` names; answers how many it ended. Under a host context the account's id alone bounds
 * it: the sessions of that one account, in whichever organisation it is.
 */
export function endAllSessions(
  ctx: OrganisationContext | HostContext,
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

/**
 * Whether the actor's session may still be used at `now`, read again in the organisation's
 * context: it has not ended, it has not expired, and its account is still active — `isUsable`, the
 * rule the session gate applies. It takes no lock, so it stands outside the order in which this
 * module locks an account's row before its sessions.
 */
export async function sessionStillUsable(
  ctx: OrganisationContext,
  actor: Actor,
  now: Date,
): Promise<boolean> {
  const standing = await sessionStanding(ctx, actor.account.id, actor.session.id);
  return standing !== null && isUsable(standing, { state: standing.accountState }, now);
}

/**
 * What a password or a code given on a signed-in session came to: right; wrong, and counted; or
 * the session is over — it had ended or reached five wrong answers before anything was checked,
 * or this wrong answer was its fifth and ended it. The service returns it once its work is done,
 * so that the count is committed with the transaction, and the route answers it.
 */
export type SessionCheck = 'right' | 'wrong' | 'session_over';

/**
 * With the account's row locked by the caller: locks the session's row and answers whether the
 * session may still be asked for a password or a code — it is the account's, it has not ended,
 * and it has fewer wrong answers than end a session. Read under the lock, so that answers sent
 * at once are judged one after the other, each on the count the one before left.
 */
export async function lockSessionForAnswers(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
): Promise<boolean> {
  const session = await lockSession(ctx, accountId, sessionId);
  return session?.open === true && !endsSession(session.failedChecks);
}

/**
 * Counts a wrong answer on the account's session, whose row the caller holds through
 * `lockSessionForAnswers`;
 * the answer that brings the count to five ends the session, in the same transaction.
 */
export async function countWrongAnswer(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
  clock: Clock,
): Promise<Exclude<SessionCheck, 'right'>> {
  if (!endsSession(await addFailedCheck(ctx, accountId, sessionId))) {
    return 'wrong';
  }
  await endOpenSession(ctx, sessionId, clock.now());
  return 'session_over';
}
