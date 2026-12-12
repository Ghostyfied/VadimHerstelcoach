import type { Clock } from '../clock.ts';
import type { AttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import type { AccountLookup, Identity } from '../db/identity.ts';
import {
  CodeNotAcceptedError,
  NotSignedInError,
  SignInFailedError,
  TooManyAttemptsError,
} from '../errors.ts';
import type { PendingSession } from '../http/session.ts';
import { errorClass, errorCode, type Log } from '../log.ts';
import {
  acceptAuthenticatorStep,
  type LockedAccount,
  lockAccount,
  lockAccountWithPasswordHash,
  lockAccountWithSecondStep,
} from './accounts.data.ts';
import { kindOf } from './codes.rules.ts';
import { addressForm, addressHash, recoveryCodeHash } from './hashing.ts';
import { checkWithinSlot, withSlot } from './passwords.ts';
import { consumeRecoveryCode } from './recovery-codes.data.ts';
import {
  checkStoredCode,
  codeNotAccepted,
  type SecondStepKey,
  type SetupLinkEmail,
  sendSetupLink,
  sessionCannotGoOn,
} from './second-step.service.ts';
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

export type SignInOutcome =
  | { readonly next: 'home' | 'second-step'; readonly session: NewSession }
  /** `email` is null when a link was sent in the 5 minutes before. */
  | { readonly next: 'setup-link-sent'; readonly email: SetupLinkEmail | null };

const signInFailed = 'The address or the password is not right.';
// One text for every refusal of too many attempts, whatever the cause: the address's count, or
// no password slot in time. The answer does not tell a busy server from a blocked address.
const tooManyAttempts = 'Too many attempts. Try again later.';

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
      throw new TooManyAttemptsError(tooManyAttempts);
    }
    const found = await identity.accountByEmail(addressForm(email));
    const stored = found?.account.state === 'active' ? found.account.passwordHash : null;
    const correct = await checkWithinSlot(stored, password);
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
    const account = await lockAccountWithPasswordHash(ctx, found.account.id);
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
    await clearAttempts(deps, email);
  }
  return outcome;
}

/**
 * Removes the address's failed attempts, once a full session has been made and its transaction
 * has returned. A failure is logged by its class and code, and the sign-in stands: the attempts
 * then stay counted.
 */
export function clearAttempts(
  deps: Pick<SignInDependencies, 'attempts' | 'addressHashKey' | 'log'>,
  email: string,
): Promise<void> {
  return afterwards(deps.log, 'sign-in attempts not cleared', () =>
    deps.attempts.clear(addressHash(email, deps.addressHashKey)),
  );
}

export type SecondStepDependencies = {
  readonly db: Database;
  readonly attempts: AttemptStore;
  readonly addressHashKey: Buffer;
  readonly secondStepKey: SecondStepKey;
  readonly log: Log;
};

/**
 * Whether the account may give a code on the second screen: an active practitioner whose second
 * step is confirmed.
 */
function givesCodes(account: Pick<LockedAccount, 'state' | 'role' | 'secondStepConfirmed'>) {
  return (
    account.state === 'active' && account.role === 'practitioner' && account.secondStepConfirmed
  );
}

/**
 * Completes a sign-in on the second screen with an authenticator code or a recovery code, for the
 * account of the second-step session the gate handed over — never an account the request names.
 * The attempt is recorded first against that account's address, sharing the count of failed
 * sign-ins but not the password slots; the sixth in 15 minutes is `too_many_attempts`, before
 * any code is checked. Then, in one transaction, with the account's row locked: the account must
 * still be an active practitioner with a confirmed second step, else `not_signed_in`; the code is
 * accepted by one conditional update — an authenticator code within one step of the clock, of a
 * later step than the last accepted one; a recovery code not used before — else
 * `code_not_accepted`, which stays counted; the second-step session is ended by a conditional
 * update, else `not_signed_in`; and a full session is made, recording the clock's time for an
 * authenticator code and none for a recovery code. After the transaction the attempt is
 * forgotten and the address's attempts cleared.
 */
export async function completeSecondStep(
  deps: SecondStepDependencies,
  pending: PendingSession,
  code: string,
  clock: Clock,
): Promise<NewSession> {
  const { db, attempts, log } = deps;
  const accountId = pending.account.id;
  // Read just before the attempt is recorded, so that the window counted is the one it is in.
  const at = clock.now();
  const recorded = await attempts.recordFirst(
    addressHash(pending.account.email, deps.addressHashKey),
    at,
  );
  if (!recorded.allowed) {
    throw new TooManyAttemptsError(tooManyAttempts);
  }
  const kind = kindOf(code);
  if (kind === 'malformed') {
    throw new CodeNotAcceptedError(codeNotAccepted);
  }
  const session = await db.inOrganisation(pending, async (ctx) => {
    const account = await lockAccountWithSecondStep(ctx, accountId);
    if (account === null || !givesCodes(account)) {
      throw new NotSignedInError(sessionCannotGoOn);
    }
    if (kind === 'authenticator') {
      const check = await checkStoredCode(deps, accountId, account, code, at);
      if (!check.accepted || !(await acceptAuthenticatorStep(ctx, accountId, check.step))) {
        throw new CodeNotAcceptedError(codeNotAccepted);
      }
    } else if (!(await consumeRecoveryCode(ctx, accountId, recoveryCodeHash(code), at))) {
      throw new CodeNotAcceptedError(codeNotAccepted);
    }
    if (!(await endSession(ctx, pending.session.id, clock))) {
      throw new NotSignedInError(sessionCannotGoOn);
    }
    const secondStepAt = kind === 'authenticator' ? { secondStepAt: at } : {};
    return createSession(ctx, pending, 'full', secondStepAt, clock);
  });
  await afterwards(log, 'sign-in attempt not forgotten', () => attempts.forget(recorded.attemptId));
  await clearAttempts(deps, pending.account.email);
  return session;
}
