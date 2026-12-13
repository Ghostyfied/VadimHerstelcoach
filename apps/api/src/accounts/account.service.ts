import type { Language, MeResponse } from '@herstelcoach/shared';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { TooManyAttemptsError } from '../errors.ts';
import {
  lockAccountWithPasswordHash,
  setAccountLanguage,
  setActiveAccountPassword,
} from './accounts.data.ts';
import { endOpenPasswordResets } from './password-resets.data.ts';
import { hashNewPassword, verify } from './passwords.ts';
import { endOpenSecondStepLinks } from './second-step-links.data.ts';
import {
  countWrongAnswer,
  endAllSessions,
  lockSessionForAnswers,
  type SessionCheck,
} from './sessions.service.ts';

/**
 * The signed-in person as `GET /me` answers them: their account id, name, role, owner mark and
 * language, copied one by one, so that nothing else the account carries can reach the answer.
 */
export function currentAccount(account: MeResponse): MeResponse {
  const { id, name, role, isOwner, language } = account;
  return { id, name, role, isOwner, language };
}

/** Sets the language of the account's next screens and next emails. */
export function changeLanguage(
  ctx: OrganisationContext,
  accountId: string,
  language: Language,
): Promise<void> {
  return setAccountLanguage(ctx, accountId, language);
}

// The accounts whose password this process is changing at the moment.
const changingPassword = new Set<string>();

/**
 * Runs `change`, a change of the account's password, unless one for the same account is already
 * running in this process: that one is refused as too many attempts, before any transaction is
 * opened, with nothing checked or counted. Changes of one account would only wait on its row one
 * after the other, each holding a database connection while it waits, so that a person who sent
 * many at once could keep every connection of the server busy; one at a time holds one. The
 * bound is this process's own: several server processes each allow one. A re-confirmation is
 * left to wait on the row: its check hashes nothing, a wrong code is counted and the fifth ends
 * the session, and a right code can be used once.
 */
export async function onePasswordChangeAtATime<T>(
  accountId: string,
  change: () => Promise<T>,
): Promise<T> {
  if (changingPassword.has(accountId)) {
    throw new TooManyAttemptsError('Too many attempts. Try again later.');
  }
  changingPassword.add(accountId);
  try {
    return await change();
  } finally {
    changingPassword.delete(accountId);
  }
}

/** The signed-in account and its full session, from the gate's `Actor`. */
export type SignedInAccount = { readonly accountId: string; readonly sessionId: string };

/**
 * Changes the signed-in account's password, given the current one, in the context's one
 * transaction. The account's row is locked first, with its stored hash read under the lock, and
 * must still be active; then the session's row, which must still be open with fewer than five
 * wrong answers; otherwise the session is over and nothing is checked. The current password is
 * checked under both locks, in a slot of its own, so that answers sent at once are checked one
 * after the other. A wrong one is counted on the session, the fifth ending it. A right one leaves
 * the count as it is; the new password is then judged and hashed — `password_too_common`, or
 * `invalid_input` for one that is not well-formed Unicode, thrown and changing nothing — and set,
 * and the account's other sessions, its open reset links and its open second-step setup links are
 * ended. The caller's session stays. Returns the outcome; the route answers it once the
 * transaction has committed.
 */
export async function changePassword(
  ctx: OrganisationContext,
  { accountId, sessionId }: SignedInAccount,
  { current, next }: { readonly current: string; readonly next: string },
  clock: Clock,
): Promise<SessionCheck> {
  const account = await lockAccountWithPasswordHash(ctx, accountId);
  if (account?.state !== 'active' || !(await lockSessionForAnswers(ctx, accountId, sessionId))) {
    return 'session_over';
  }
  if (!(await verify(account.passwordHash, current))) {
    return countWrongAnswer(ctx, accountId, sessionId, clock);
  }
  const passwordHash = await hashNewPassword(next);
  if (!(await setActiveAccountPassword(ctx, accountId, passwordHash))) {
    throw new Error('The password of a locked, active account was not set.');
  }
  const at = clock.now();
  await endAllSessions(ctx, accountId, { except: sessionId }, clock);
  await endOpenPasswordResets(ctx, accountId, at);
  await endOpenSecondStepLinks(ctx, accountId, at);
  return 'right';
}
