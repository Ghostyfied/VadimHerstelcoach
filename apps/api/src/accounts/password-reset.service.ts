import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../db/database.ts';
import type { Identity, TimedLinkLookup } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { InvalidInputError, LinkInvalidError, PasswordTooCommonError } from '../errors.ts';
import type { Mailer } from '../mail/mailer.ts';
import { lockAccount, setActiveAccountPassword } from './accounts.data.ts';
import { addressForm } from './hashing.ts';
import { isUsableLink } from './links.rules.ts';
import { linkTo } from './links.ts';
import {
  consumePasswordReset,
  endOpenPasswordResets,
  insertPasswordReset,
  passwordResetMadeAfter,
} from './password-resets.data.ts';
import { checkNewPassword } from './passwords.rules.ts';
import { commonPasswords, hash } from './passwords.ts';
import { endOpenSecondStepLinks } from './second-step-links.data.ts';
import { endAllSessions } from './sessions.service.ts';

const resetLinkLifetimeMs = 60 * 60 * 1000;
// A request this soon after the account's last link was made sends none.
const resetLinkIntervalMs = 5 * 60 * 1000;

const linkInvalid = 'The link is not valid.';

/** What the queued work of a reset request needs: no attempt store, no settings but the base. */
export type ResetRequestDependencies = {
  readonly db: Database;
  readonly identity: Pick<Identity, 'accountByEmail'>;
  readonly mailer: Mailer;
  readonly publicBaseUrl: string;
};

/**
 * The work of a reset request, run by the queue after the request has been answered. The address
 * is looked up in its stored form; for an account that is active, in its organisation's one
 * transaction and with its row locked first, a link of one hour is made — unless a link of the
 * account, used, ended or expired or not, was made in the 5 minutes before the clock's time — and
 * stored as its token's hash; after the commit the email goes to the account's stored address, in
 * its language, with the token after `#`. An unknown address and an account in any other state
 * make nothing and send nothing. Earlier links are left working: a stranger can ask for a reset,
 * so asking must not cancel the link a person holds. A send that fails is logged by the mailer,
 * and the link stays stored; nothing here logs the address.
 */
export async function requestReset(
  { db, identity, mailer, publicBaseUrl }: ResetRequestDependencies,
  email: string,
  clock: Clock,
): Promise<void> {
  const found = await identity.accountByEmail(addressForm(email));
  if (found === null || found.account.state !== 'active') {
    return;
  }
  const token = await db.inOrganisation(found, async (ctx) => {
    const account = await lockAccount(ctx, found.account.id);
    if (account?.state !== 'active') {
      return null;
    }
    const now = clock.now().getTime();
    if (await passwordResetMadeAfter(ctx, found.account.id, new Date(now - resetLinkIntervalMs))) {
      return null;
    }
    const made = newToken();
    await insertPasswordReset(ctx, organisationIdOf(found.organisation), {
      accountId: found.account.id,
      tokenHash: tokenHash(made),
      createdAt: new Date(now),
      expiresAt: new Date(now + resetLinkLifetimeMs),
    });
    return made;
  });
  if (token === null) {
    return;
  }
  await mailer.send({
    to: found.account.email,
    toName: found.account.name,
    template: 'password-reset',
    language: found.account.language,
    link: linkTo(publicBaseUrl, 'reset-password', token),
  });
}

/** What completing a reset needs: the database and the one lookup of a reset link by its token. */
export type ResetLinkDependencies = {
  readonly db: Database;
  readonly identity: Pick<Identity, 'passwordResetByTokenHash'>;
};

/**
 * The reset link `token` names, when it can be used at `now` and its account is active;
 * otherwise `link_invalid`. A text that is not a token's shape is refused without being hashed or
 * looked up.
 */
async function usableReset(
  identity: Pick<Identity, 'passwordResetByTokenHash'>,
  token: string,
  now: Date,
): Promise<TimedLinkLookup> {
  const found = isTokenText(token)
    ? await identity.passwordResetByTokenHash(tokenHash(token))
    : null;
  if (found === null || !isUsableLink(found.link, found.account, now, 'active')) {
    throw new LinkInvalidError(linkInvalid);
  }
  return found;
}

/**
 * Completes a password reset. The link is judged before anything else, then the new password's
 * rules (`password_too_common`; `invalid_input` for a length outside 12 to 128 or a text that is
 * not well-formed Unicode), and only then is the password hashed, outside any transaction. In
 * the organisation's one transaction: the account's row is locked first and must still be active,
 * the link used by one conditional update, the password set, and the account's other open reset
 * links, its open second-step setup links and all its sessions ended. A link that cannot be used
 * — also one used by another completion meanwhile, or whose account changed while this one waited
 * for its row — is `link_invalid`, and nothing is changed. Answers the account's address, whose
 * failed attempts the caller clears once this has returned. The second step is left as it is.
 */
export async function completeReset(
  { db, identity }: ResetLinkDependencies,
  { token, password }: { readonly token: string; readonly password: string },
  clock: Clock,
): Promise<{ email: string }> {
  const found = await usableReset(identity, token, clock.now());
  const verdict = checkNewPassword(password, commonPasswords);
  if (verdict === 'too_common') {
    throw new PasswordTooCommonError('The password is too common.');
  }
  if (verdict !== 'ok') {
    throw new InvalidInputError('The password does not meet the rules.');
  }
  const passwordHash = await hash(password);
  await db.inOrganisation(found, async (ctx) => {
    const accountId = found.account.id;
    const account = await lockAccount(ctx, accountId);
    const at = clock.now();
    if (
      account?.state !== 'active' ||
      !(await consumePasswordReset(ctx, found.link.id, at)) ||
      !(await setActiveAccountPassword(ctx, accountId, passwordHash))
    ) {
      throw new LinkInvalidError(linkInvalid);
    }
    await endOpenPasswordResets(ctx, accountId, at);
    await endOpenSecondStepLinks(ctx, accountId, at);
    await endAllSessions(ctx, accountId, {}, clock);
  });
  return { email: found.account.email };
}
