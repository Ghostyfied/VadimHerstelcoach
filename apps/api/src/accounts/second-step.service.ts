import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import type { Database, OrganisationContext } from '../db/database.ts';
import type { Identity, TimedLinkLookup } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { LinkInvalidError, SignInFailedError } from '../errors.ts';
import { type LockedAccount, lockAccount } from './accounts.data.ts';
import { isUsableLink } from './links.rules.ts';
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
 * locked first, so two sign-ins at once make one link. Earlier links are left as they are. Any
 * other account is refused as a failed sign-in.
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
  const token = newToken();
  await insertSecondStepLink(ctx, organisationIdOf(holder.organisation), {
    accountId: holder.account.id,
    tokenHash: tokenHash(token),
    createdAt: new Date(now),
    expiresAt: new Date(now + setupLinkLifetimeMs),
  });
  return { token };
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
