import type { Language } from '@herstelcoach/shared';
import type { Clock } from '../clock.ts';
import type { AttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import type { AccountLookup, Identity } from '../db/identity.ts';
import { SignInFailedError, TooManyAttemptsError } from '../errors.ts';
import { errorClass, errorCode, type Log } from '../log.ts';
import { lockAccount } from './accounts.data.ts';
import { addressForm, addressHash } from './hashing.ts';
import { check, withSlot } from './passwords.ts';
import { sendSetupLink } from './second-step.service.ts';
import {
  createSession,
  endSession,
  type NewSession,
  type SessionHolder,
} from './sessions.service.ts';

export type SignInDependencies = {
  readonly db: Database;
  readonly identity: Pick<Identity, 'accountByEmail'>;
  readonly attempts: AttemptStore;
  readonly addressHashKey: Buffer;
  readonly log: Log;
};

/** The session the request's cookie names, of whatever kind, with its account and organisation. */
export type CookieSession = SessionHolder & { readonly session: { readonly id: string } };

/** A setup link to email: whom to, in which language, and the token its address carries. */
export type SetupLinkEmail = {
  readonly to: string;
  readonly toName: string;
  readonly language: Language;
  readonly token: string;
};

export type SignInOutcome =
  | { readonly next: 'home' | 'second-step'; readonly session: NewSession }
  /** `email` is null when a link was sent in the 5 minutes before. */
  | { readonly next: 'setup-link-sent'; readonly email: SetupLinkEmail | null };

const signInFailed = 'The address or the password is not right.';

/** An account whose password was found right, with the hash it was checked against. */
type Checked = {
  readonly found: AccountLookup;
  readonly passwordHash: string;
  readonly attemptId: string;
};

/**
 * Runs `work` on the attempt store after a correct password; a failure is logged by its class
 * and code and the sign-in goes on, the attempts then staying counted.
 */
async function afterwards(log: Log, event: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    const code = errorCode(error) ?? errorCode(error instanceof Error ? error.cause : undefined);
    log({ event, error: errorClass(error), ...(code === undefined ? {} : { code }) });
  }
}

/**
 * Holds one password slot for recording the attempt, the lookup and the check, and answers the
 * account whose password was right; null for a wrong password, an unknown address, and an
 * account that is not active, which are told apart nowhere. One password check runs in every
 * case: against the dummy hash when there is no active account's hash to check.
 */
function checkPassword(
  { identity, attempts, addressHashKey }: SignInDependencies,
  email: string,
  password: string,
  clock: Clock,
): Promise<Checked | null> {
  return withSlot(async () => {
    // Read once the slot is held, so that the window counted is the one this attempt is in.
    const recorded = await attempts.recordFirst(addressHash(email, addressHashKey), clock.now());
    if (!recorded.allowed) {
      throw new TooManyAttemptsError('Too many sign-in attempts for this address.');
    }
    const found = await identity.accountByEmail(addressForm(email));
    const stored = found?.account.state === 'active' ? found.account.passwordHash : null;
    const correct = await check(stored, password);
    return found !== null && stored !== null && correct
      ? { found, passwordHash: stored, attemptId: recorded.attemptId }
      : null;
  });
}

/**
 * Ends the session the request's cookie names, in its own organisation's transaction — it may be
 * another account's, of another organisation — with that account's row locked first.
 */
async function endCookieSession(db: Database, current: CookieSession, clock: Clock): Promise<void> {
  await db.inOrganisation(current, async (ctx) => {
    await lockAccount(ctx, current.account.id);
    await endSession(ctx, current.session.id, clock);
  });
}

/**
 * Signs in with an address and a password. A wrong password, an unknown address and an account
 * that is not active are one answer, `sign_in_failed`, and each counts one attempt against the
 * address typed; the sixth attempt in 15 minutes is `too_many_attempts` before anything is looked
 * up, and so is a sign-in that finds no password slot within 2 seconds. A correct password
 * removes its own attempt, ends the session the request's cookie names, and then, with the
 * account's row locked and its password hash still the one checked: a client gets a full session
 * and the address's attempts are removed; a practitioner with a confirmed second step gets a
 * second-step session; one without gets no session and a setup link, unless one was made in the
 * last 5 minutes. A practitioner's earlier failures stay.
 */
export async function signIn(
  deps: SignInDependencies,
  { email, password }: { readonly email: string; readonly password: string },
  current: CookieSession | null,
  clock: Clock,
): Promise<SignInOutcome> {
  const checked = await checkPassword(deps, email, password, clock);
  if (checked === null) {
    throw new SignInFailedError(signInFailed);
  }
  const { found, passwordHash, attemptId } = checked;
  await afterwards(deps.log, 'sign-in attempt not forgotten', () =>
    deps.attempts.forget(attemptId),
  );
  if (current !== null) {
    await endCookieSession(deps.db, current, clock);
  }
  const outcome = await deps.db.inOrganisation(found, async (ctx): Promise<SignInOutcome> => {
    const account = await lockAccount(ctx, found.account.id);
    // A password change or reset may have been committed since the password was checked.
    if (account?.state !== 'active' || account.passwordHash !== passwordHash) {
      throw new SignInFailedError(signInFailed);
    }
    if (account.role === 'client') {
      return { next: 'home', session: await createSession(ctx, found, 'full', {}, clock) };
    }
    if (account.secondStepConfirmed) {
      const session = await createSession(ctx, found, 'second_step', {}, clock);
      return { next: 'second-step', session };
    }
    const link = await sendSetupLink(ctx, found, clock);
    const { email: to, name, language } = found.account;
    return {
      next: 'setup-link-sent',
      email: link === null ? null : { to, toName: name, language, token: link.token },
    };
  });
  if (outcome.next === 'home') {
    await afterwards(deps.log, 'sign-in attempts not cleared', () =>
      deps.attempts.clear(addressHash(email, deps.addressHashKey)),
    );
  }
  return outcome;
}
