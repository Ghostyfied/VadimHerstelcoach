import type { Language } from '@herstelcoach/shared';
import { isOwnerScope, type OwnerScope } from '../access/authorise.ts';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Background } from '../background.ts';
import type { Clock } from '../clock.ts';
import type { Database, OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import type { Identity, TimedLinkLookup } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import {
  CodeNotAcceptedError,
  LinkInvalidError,
  NotFoundError,
  NotSignedInError,
  SignInFailedError,
} from '../errors.ts';
import type { PendingSession } from '../http/session.ts';
import { errorClass, type Log } from '../log.ts';
import type { Mailer } from '../mail/mailer.ts';
import {
  acceptAuthenticatorStep,
  clearSecondStep,
  confirmSecondStep,
  lockAccount,
  lockAccountWithSecondStep,
  type StoredSecondStep,
  storeSecondStepSecret,
} from './accounts.data.ts';
import {
  authenticatorAddress,
  type CodeCheck,
  checkAuthenticatorCode,
  newAuthenticatorSecret,
} from './authenticator.ts';
import { kindOf } from './codes.rules.ts';
import { newRecoveryCode, recoveryCodeHash } from './hashing.ts';
import { isUsableLink } from './links.rules.ts';
import { linkTo } from './links.ts';
import { deleteRecoveryCodes, insertRecoveryCodes } from './recovery-codes.data.ts';
import { mayReconfirm, needsSetup } from './second-step.rules.ts';
import {
  consumeSecondStepLink,
  endOpenSecondStepLinks,
  insertSecondStepLink,
  secondStepLinkMadeAfter,
} from './second-step-links.data.ts';
import { decryptSecret, encryptSecret } from './second-step-secret.ts';
import { endOpenSessionsOfKind, lockSession, recordSecondStep } from './sessions.data.ts';
import {
  countWrongAnswer,
  createSession,
  endAllSessions,
  endSession,
  lockSessionForAnswers,
  type NewSession,
  type SessionCheck,
  type SessionHolder,
} from './sessions.service.ts';

type LinkDependencies = {
  readonly db: Database;
  readonly identity: Pick<Identity, 'secondStepLinkByTokenHash'>;
};

const setupLinkLifetimeMs = 60 * 60 * 1000;
// A sign-in this soon after the last link was made sends none.
const setupLinkIntervalMs = 5 * 60 * 1000;

const linkInvalid = 'The link is not valid.';

/**
 * Makes a setup link of one hour for an active practitioner without a confirmed second step and
 * returns its token, which the database holds only as its hash; null, making nothing, when a
 * link of the account was made in the 5 minutes before the clock's time. The account's row is
 * locked first, so two sign-ins at once make one link. Making a link ends the account's earlier
 * open ones, as a new invitation does, so that one link at a time can be used (the owner's
 * ruling). Any other account is refused as a failed sign-in; `signIn`, the one caller, has
 * judged the account under the same lock, so it never meets that refusal.
 */
export async function sendSetupLink(
  ctx: OrganisationContext,
  holder: SessionHolder,
  clock: Clock,
): Promise<{ token: string } | null> {
  const account = await lockAccount(ctx, holder.account.id);
  if (account === null || !needsSetup(account)) {
    throw new SignInFailedError('The account is not sent a setup link.');
  }
  const now = clock.now().getTime();
  if (await secondStepLinkMadeAfter(ctx, holder.account.id, new Date(now - setupLinkIntervalMs))) {
    return null;
  }
  await endOpenSecondStepLinks(ctx, holder.account.id, new Date(now));
  const token = newToken();
  await insertSecondStepLink(ctx, organisationIdOf(holder.organisation), {
    accountId: holder.account.id,
    tokenHash: tokenHash(token),
    createdAt: new Date(now),
    expiresAt: new Date(now + setupLinkLifetimeMs),
  });
  return { token };
}

/** A setup link to email: whom to, in which language, and the token its address carries. */
export type SetupLinkEmail = {
  readonly to: string;
  readonly toName: string;
  readonly language: Language;
  readonly token: string;
};

/**
 * Queues the email that carries a setup link, so that the request that made the link does not
 * wait for the mail server. The job waits for the send alone, which has a deadline of its own;
 * the mailer logs a send that fails, and the link stays stored. The link's address is built
 * from the configured base, never from anything a request carries.
 */
export function queueSetupLinkEmail(
  {
    mailer,
    background,
    publicBaseUrl,
  }: { readonly mailer: Mailer; readonly background: Background; readonly publicBaseUrl: string },
  email: SetupLinkEmail,
): void {
  background.run('second-step-setup-link', async () => {
    await mailer.send({
      to: email.to,
      toName: email.toName,
      template: 'second-step-setup',
      language: email.language,
      link: linkTo(publicBaseUrl, 'setup-link', email.token),
    });
  });
}

/**
 * The setup link `token` names, when it can be used at `now` and its account is an active
 * practitioner without a confirmed second step; otherwise `link_invalid`. A text that is not a
 * token's shape is refused without being hashed or looked up.
 */
async function usableSetupLink(
  { identity }: LinkDependencies,
  token: string,
  now: Date,
): Promise<TimedLinkLookup> {
  const found = isTokenText(token)
    ? await identity.secondStepLinkByTokenHash(tokenHash(token))
    : null;
  if (
    found === null ||
    !isUsableLink(found.link, found.account, now, 'active') ||
    !needsSetup(found.account)
  ) {
    throw new LinkInvalidError(linkInvalid);
  }
  return found;
}

/**
 * Opens a setup link: in the organisation's one transaction, the account's row is locked and
 * judged again, the link used by one conditional update, the account's other open setup links
 * ended, and a setup session made, which is returned for the route to set as the cookie. A link
 * that cannot be used — also one used by another open meanwhile, or whose account changed while
 * this one waited for its row — is `link_invalid`.
 */
export async function openSetupLink(
  deps: LinkDependencies,
  token: string,
  clock: Clock,
): Promise<NewSession> {
  const found = await usableSetupLink(deps, token, clock.now());
  return deps.db.inOrganisation(found, async (ctx) => {
    const account = await lockAccount(ctx, found.account.id);
    if (
      account === null ||
      !needsSetup(account) ||
      !(await consumeSecondStepLink(ctx, found.link.id, clock.now()))
    ) {
      throw new LinkInvalidError(linkInvalid);
    }
    await endOpenSecondStepLinks(ctx, found.account.id, clock.now());
    return createSession(ctx, found, 'setup', {}, clock);
  });
}

/** The key second-step secrets are encrypted with, and the id stored beside each secret. */
export type SecondStepKey = { readonly id: string; readonly key: Buffer };

/** What a service that checks a code against the stored secret needs besides the context. */
export type CodeCheckDependencies = { readonly secondStepKey: SecondStepKey; readonly log: Log };

export const codeNotAccepted = 'The code was not accepted.';
// The account the pending session stands for can no longer do what the session is for: it was
// deactivated, or its second step changed, since the session was resolved.
export const sessionCannotGoOn = 'The session cannot go on.';

/**
 * Refuses, as `not_signed_in`, a pending session that is not of the kind the service is for. The
 * gate hands each route a session of its own kind; a caller that hands over another is stopped
 * here, before anything is read or counted.
 */
export function requireKind(
  pending: PendingSession,
  kind: PendingSession['session']['kind'],
): void {
  if (pending.session.kind !== kind) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
}

const recoveryCodesMade = 10;

const refused: CodeCheck = { accepted: false, clockBehind: false };

/**
 * Checks a typed authenticator code at `at` against the account's stored secret, decrypted with
 * the key its stored key id names. No stored secret is a refusal. A secret that cannot be read —
 * no key with its id, or a key it does not decrypt under — and a check that fails are refusals
 * too, each logged as a fixed line, a failure by its class and never its message; so is a
 * refusal because the clock is behind the last accepted step, with no step, time or address.
 */
export async function checkStoredCode(
  { secondStepKey, log }: CodeCheckDependencies,
  accountId: string,
  stored: StoredSecondStep,
  code: string,
  at: Date,
): Promise<CodeCheck> {
  const { secondStepSecret, secondStepKeyId, secondStepLastCounter } = stored;
  if (secondStepSecret === null || secondStepKeyId === null) {
    return refused;
  }
  if (secondStepKeyId !== secondStepKey.id) {
    log({ event: 'second-step key not found' });
    return refused;
  }
  let check: CodeCheck;
  try {
    const secret = decryptSecret(secondStepSecret, secondStepKey.key, accountId);
    check = await checkAuthenticatorCode({ secret, code, at, lastStep: secondStepLastCounter });
  } catch (error) {
    log({ event: 'second-step code not checked', error: errorClass(error) });
    return refused;
  }
  if (!check.accepted && check.clockBehind) {
    log({ event: 'second-step clock behind' });
  }
  return check;
}

/**
 * Starts setting up the second step for a setup session's account: makes a new secret and stores
 * it encrypted under the key, the account's id bound in, in place of an unconfirmed one; returns
 * the `otpauth://` address an authenticator app scans and the secret as text to type in. With the
 * account's row locked, an account that is no longer an active practitioner without a confirmed
 * second step, and a setup session that has ended since the gate let it through, are
 * `not_signed_in`, and nothing is stored.
 */
export async function startSetup(
  ctx: OrganisationContext,
  pending: PendingSession,
  secondStepKey: SecondStepKey,
): Promise<{ uri: string; key: string }> {
  requireKind(pending, 'setup');
  const accountId = pending.account.id;
  const account = await lockAccount(ctx, accountId);
  if (
    account === null ||
    !needsSetup(account) ||
    (await lockSession(ctx, accountId, pending.session.id))?.open !== true
  ) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
  const secret = newAuthenticatorSecret();
  const stored = await storeSecondStepSecret(ctx, accountId, {
    secret: encryptSecret(secret, secondStepKey.key, accountId),
    keyId: secondStepKey.id,
  });
  if (!stored) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
  return { uri: authenticatorAddress(pending.account.email, secret), key: secret };
}

/**
 * Confirms the second step of a setup session's account with a code of the secret `startSetup`
 * stored, in the context's one transaction: with the account's row locked, the code is checked
 * and the second step confirmed by one conditional update that also stores the code's step, so
 * the same code is refused at the next sign-in; the account's recovery codes are replaced by ten
 * new ones, stored as hashes; this setup session and the account's other ones are ended, and its
 * open setup links; and a full session is made that records the code's time. Answers the session
 * and the ten codes, which are returned here once and stored nowhere as text. A wrong code, or no
 * secret to check it against, is `code_not_accepted` and changes nothing; an account that is no
 * longer an active practitioner without a confirmed second step, or a setup session that has
 * ended meanwhile, is `not_signed_in`.
 *
 * A wrong code here counts toward nothing, and nothing bounds how many are tried. That is safe
 * only while this holds: whoever holds a setup session can read the secret itself, through
 * `startSetup`, so a guessed code gives them nothing they could not compute. A change that shows
 * the secret once only, or lets a setup session confirm a secret it cannot read, must bound the
 * wrong codes here first.
 */
export async function confirmSetup(
  ctx: OrganisationContext,
  pending: PendingSession,
  code: string,
  deps: CodeCheckDependencies,
  clock: Clock,
): Promise<{ session: NewSession; recoveryCodes: string[] }> {
  requireKind(pending, 'setup');
  const at = clock.now();
  const accountId = pending.account.id;
  const account = await lockAccountWithSecondStep(ctx, accountId);
  if (account === null || !needsSetup(account)) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
  const check = await checkStoredCode(deps, accountId, account, code, at);
  if (!check.accepted || account.secondStepSecret === null) {
    throw new CodeNotAcceptedError(codeNotAccepted);
  }
  const confirmed = await confirmSecondStep(ctx, accountId, {
    secret: account.secondStepSecret,
    step: check.step,
    at,
  });
  if (!confirmed) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
  const recoveryCodes = Array.from({ length: recoveryCodesMade }, newRecoveryCode);
  await deleteRecoveryCodes(ctx, accountId);
  await insertRecoveryCodes(
    ctx,
    organisationIdOf(pending.organisation),
    accountId,
    recoveryCodes.map(recoveryCodeHash),
  );
  if (!(await endSession(ctx, pending.session.id, clock))) {
    throw new NotSignedInError(sessionCannotGoOn);
  }
  await endOpenSessionsOfKind(ctx, accountId, 'setup', at);
  await endOpenSecondStepLinks(ctx, accountId, at);
  const session = await createSession(ctx, pending, 'full', { secondStepAt: at }, clock);
  return { session, recoveryCodes };
}

/**
 * Resets the account's second step, with its row locked first: clears the secret, its key id,
 * the confirmation and the last accepted step in one statement, removes the recovery codes, and
 * ends every session and open setup link of the account, so that its next correct password sends
 * a setup link. Under a host context the account's id alone bounds each statement. An id the
 * context cannot read is `not_found`, and nothing is changed: under an organisation context that
 * is an account of another organisation, under a host context only an id no account has.
 *
 * It checks nothing else about the account — not its role, its state or its owner mark — and
 * ends the caller's own session with the rest. Who may reset whose second step is the caller's
 * to decide before it calls: the owner's route by its scope, a host command by finding and
 * judging the account itself, in the same transaction.
 */
export async function resetSecondStep(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  clock: Clock,
): Promise<void> {
  if ((await lockAccount(ctx, accountId)) === null) {
    throw new NotFoundError('No such account.');
  }
  await clearSecondStep(ctx, accountId);
  await deleteRecoveryCodes(ctx, accountId);
  await endAllSessions(ctx, accountId, {}, clock);
  await endOpenSecondStepLinks(ctx, accountId, clock.now());
}

/**
 * Re-confirms the owner's second step on the owner's full session `sessionId` with an
 * authenticator code, in the context's one transaction: the account's row is locked first, with
 * the stored second step read under the lock, and must still be an owner whose second step is
 * confirmed; then the session's row, which must still be open with fewer than five wrong answers;
 * otherwise the session is over and nothing is checked. A current code of a later step than the
 * last accepted one is accepted by the same conditional update as at sign-in — so the same code,
 * or one used at sign-in, is refused — and the session records the clock's time as its second
 * step, with its count of wrong answers set to zero. Any other code — a recovery code, which is
 * not used up here, or a text that is no code — is a wrong answer, counted on the session, the
 * fifth ending it. Returns the outcome; the route answers it once the transaction has committed.
 */
export async function reconfirm(
  ctx: OrganisationContext,
  owner: OwnerScope,
  sessionId: string,
  code: string,
  deps: CodeCheckDependencies,
  clock: Clock,
): Promise<SessionCheck> {
  if (!isOwnerScope(owner)) {
    throw new Error('Not an owner scope.');
  }
  const at = clock.now();
  const accountId = owner.account.id;
  const account = await lockAccountWithSecondStep(ctx, accountId);
  if (
    account === null ||
    !mayReconfirm(account) ||
    !(await lockSessionForAnswers(ctx, accountId, sessionId))
  ) {
    return 'session_over';
  }
  if (kindOf(code) === 'authenticator') {
    const check = await checkStoredCode(deps, accountId, account, code, at);
    if (check.accepted && (await acceptAuthenticatorStep(ctx, accountId, check.step))) {
      await recordSecondStep(ctx, accountId, sessionId, at);
      return 'right';
    }
  }
  return countWrongAnswer(ctx, accountId, sessionId, clock);
}
