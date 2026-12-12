import type { Language } from '@herstelcoach/shared';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Background } from '../background.ts';
import type { Clock } from '../clock.ts';
import type { Database, OrganisationContext } from '../db/database.ts';
import type { Identity, TimedLinkLookup } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { LinkInvalidError, SignInFailedError } from '../errors.ts';
import type { Mailer } from '../mail/mailer.ts';
import { type LockedAccount, lockAccount } from './accounts.data.ts';
import { isUsableLink } from './links.rules.ts';
import { linkTo } from './links.ts';
import {
  consumeSecondStepLink,
  endOpenSecondStepLinks,
  insertSecondStepLink,
  secondStepLinkMadeAfter,
} from './second-step-links.data.ts';
import { createSession, type NewSession, type SessionHolder } from './sessions.service.ts';

type LinkDependencies = {
  readonly db: Database;
  readonly identity: Pick<Identity, 'secondStepLinkByTokenHash'>;
};

const setupLinkLifetimeMs = 60 * 60 * 1000;
// A sign-in this soon after the last link was made sends none.
const setupLinkIntervalMs = 5 * 60 * 1000;

const linkInvalid = 'The link is not valid.';

/** Whether an account may be sent, or open, a setup link: an active practitioner without one. */
function needsSetup(account: Pick<LockedAccount, 'state' | 'role' | 'secondStepConfirmed'>) {
  return (
    account.state === 'active' && account.role === 'practitioner' && !account.secondStepConfirmed
  );
}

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
