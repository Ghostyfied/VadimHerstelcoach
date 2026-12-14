import type { Language, RoleLabel } from '@herstelcoach/shared';
import { isOwnerChangeScope, type OwnerChangeScope, type OwnerScope } from '../access/authorise.ts';
import {
  reactivate as reactivateAccount,
  requirePractitioner,
  withdraw as withdrawAccount,
} from '../accounts/account-states.service.ts';
import { type ListedPractitioner, listPractitioners } from '../accounts/accounts.data.ts';
import {
  type InvitedAccount,
  inviteAccount,
  issueNewInvitation,
  type Recipient,
} from '../accounts/invitations.service.ts';
import { resetSecondStep as resetAccountSecondStep } from '../accounts/second-step.service.ts';
import { deactivateAccount } from '../accounts/sessions.service.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError } from '../errors.ts';

/** Whom the owner invites as a practitioner. */
export type PractitionerInvite = {
  readonly name: string;
  readonly email: string;
  readonly roleLabel: RoleLabel;
  readonly language: Language;
};

/** A new link to an invited practitioner: its token and whom to send it to. */
export type NewInvitation = { readonly token: string; readonly recipient: Recipient };

const ownAccount = 'The owner does not act on their own account here.';

function checkScope(scope: OwnerChangeScope): void {
  if (!isOwnerChangeScope(scope)) {
    throw new Error('Not an owner change scope.');
  }
}

/**
 * The practitioner `id` of the scope's organisation, given by `requirePractitioner` — a client's
 * id, an unknown id, another organisation's and a text that is not an id are `not_found` — and
 * never the owner's own account, which is a conflict. What the account functions are handed.
 */
async function otherPractitioner(ctx: OrganisationContext, scope: OwnerChangeScope, id: string) {
  checkScope(scope);
  const practitioner = await requirePractitioner(ctx, id);
  if (practitioner.id === scope.account.id) {
    throw new ConflictError(ownAccount);
  }
  return practitioner;
}

/** Every practitioner of the organisation, the owner included, in every state. */
export async function list(
  ctx: OrganisationContext,
  scope: OwnerScope,
): Promise<ListedPractitioner[]> {
  return listPractitioners(ctx, scope);
}

/**
 * Invites a practitioner, or reopens a withdrawn one at that address; answers the account's id, the
 * link's token and the recipient, for the route to send once the transaction has committed.
 */
export async function invite(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  input: PractitionerInvite,
  clock: Clock,
): Promise<InvitedAccount> {
  checkScope(scope);
  return inviteAccount(ctx, scope, { role: 'practitioner', ...input }, clock);
}

/**
 * A new link to an invited practitioner, the earlier ones ended, at the corrected address when one
 * is given; answers its token and the recipient.
 */
export async function resendInvitation(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  id: string,
  { correctedEmail }: { readonly correctedEmail?: string },
  clock: Clock,
): Promise<NewInvitation> {
  const practitioner = await otherPractitioner(ctx, scope, id);
  return issueNewInvitation(
    ctx,
    practitioner.id,
    correctedEmail === undefined ? {} : { correctedEmail },
    clock,
  );
}

/** Withdraws an invited practitioner's invitation. */
export async function withdraw(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  id: string,
  clock: Clock,
): Promise<void> {
  const practitioner = await otherPractitioner(ctx, scope, id);
  await withdrawAccount(ctx, practitioner.id, clock);
}

/** Deactivates an active practitioner and ends every session of theirs. */
export async function deactivate(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  id: string,
  clock: Clock,
): Promise<void> {
  const practitioner = await otherPractitioner(ctx, scope, id);
  await deactivateAccount(ctx, practitioner.id, clock);
}

/** Makes a deactivated practitioner active again. */
export async function reactivate(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  id: string,
  clock: Clock,
): Promise<void> {
  const practitioner = await otherPractitioner(ctx, scope, id);
  await reactivateAccount(ctx, practitioner.id, clock);
}

/**
 * Resets an active practitioner's second step: it is cleared and every session of theirs ended, so
 * that their next correct password sends a setup link. Any other state is a conflict.
 */
export async function resetSecondStep(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  id: string,
  clock: Clock,
): Promise<void> {
  const practitioner = await otherPractitioner(ctx, scope, id);
  if (practitioner.state !== 'active') {
    throw new ConflictError('Only an active practitioner has a second step to reset.');
  }
  await resetAccountSecondStep(ctx, practitioner.id, clock);
}
