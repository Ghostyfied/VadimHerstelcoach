import type { InvitationLookup } from '../db/identity.ts';

type Link = Pick<InvitationLookup['link'], 'usedAt' | 'endedAt' | 'expiresAt'>;
type AccountState = InvitationLookup['account']['state'];

/**
 * Whether a link can be used at `now`: it has not been used, it has not been ended, `now` is
 * before its expiry — at the expiry itself it is over — and its account is in the state the
 * link's purpose needs.
 */
export function isUsableLink(
  link: Link,
  account: { readonly state: AccountState },
  now: Date,
  neededState: AccountState,
): boolean {
  return (
    link.usedAt === null &&
    link.endedAt === null &&
    now.getTime() < link.expiresAt.getTime() &&
    account.state === neededState
  );
}
