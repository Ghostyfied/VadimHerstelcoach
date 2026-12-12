import type { Language, MeResponse } from '@herstelcoach/shared';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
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
  type SessionCheck,
  sessionTakesAnswers,
} from './sessions.service.ts';

/**
 * The signed-in person as `GET /me` answers them: their name, role, owner mark and language,
 * copied one by one, so that nothing else the account carries can reach the answer.
 */
export function currentAccount(account: MeResponse): MeResponse {
  const { name, role, isOwner, language } = account;
  return { name, role, isOwner, language };
}

/** Sets the language of the account's next screens and next emails. */
export function changeLanguage(
  ctx: OrganisationContext,
  accountId: string,
  language: Language,
): Promise<void> {
  return setAccountLanguage(ctx, accountId, language);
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
  if (account?.state !== 'active' || !(await sessionTakesAnswers(ctx, accountId, sessionId))) {
    return 'session_over';
  }
  if (!(await verify(account.passwordHash, current))) {
    return countWrongAnswer(ctx, sessionId, clock);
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
