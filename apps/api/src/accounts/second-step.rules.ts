import type { LockedAccount } from './accounts.data.ts';

type Account = Pick<LockedAccount, 'state' | 'role' | 'secondStepConfirmed'>;

/**
 * Whether an account may be sent a setup link, open one, and start or confirm a setup: an active
 * practitioner whose second step is not confirmed.
 */
export function needsSetup(account: Account): boolean {
  return (
    account.state === 'active' && account.role === 'practitioner' && !account.secondStepConfirmed
  );
}

/**
 * Whether an account may give a code on the second screen: an active practitioner whose second
 * step is confirmed.
 */
export function givesCodes(account: Account): boolean {
  return (
    account.state === 'active' && account.role === 'practitioner' && account.secondStepConfirmed
  );
}

/**
 * Whether an account may re-confirm its second step on a full session: the owner — an active
 * practitioner with the owner mark — whose second step is confirmed.
 */
export function mayReconfirm(account: Account & Pick<LockedAccount, 'isOwner'>): boolean {
  return givesCodes(account) && account.isOwner;
}
