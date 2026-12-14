import { isAccountId } from '../access/access.rules.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { changeState, lockAccount, type Practitioner, practitionerById } from './accounts.data.ts';
import { endOpenInvitations } from './invitations.data.ts';
import { endOpenPasswordResets } from './password-resets.data.ts';
import { resetSecondStep } from './second-step.service.ts';
import { endOpenSecondStepLinks } from './second-step-links.data.ts';

/**
 * The practitioner `id` of the organisation, in whatever state, the owner included: what an
 * owner action on a practitioner checks its target with before anything else. A client's id, an
 * unknown id, an id of another organisation and a text that is no id are `not_found` — the last
 * before any query.
 */
export async function requirePractitioner(
  ctx: OrganisationContext,
  id: string,
): Promise<Practitioner> {
  if (!isAccountId(id)) {
    throw new NotFoundError('No such practitioner.');
  }
  const practitioner = await practitionerById(ctx, id);
  if (practitioner === null) {
    throw new NotFoundError('No such practitioner.');
  }
  return practitioner;
}

/**
 * Withdraws an invited account: `invited` to `withdrawn` by one conditional update, and its open
 * invitation links ended at the clock's time, in the context's one transaction. Any other account
 * — one in another state, or one the context cannot read — is a conflict, and nothing is changed.
 * The caller has found the id with `requirePractitioner` or taken it from a scope.
 */
export async function withdraw(
  ctx: OrganisationContext,
  accountId: string,
  clock: Clock,
): Promise<void> {
  if (!(await changeState(ctx, accountId, 'invited', 'withdrawn'))) {
    throw new ConflictError('Only an invited account can be withdrawn.');
  }
  await endOpenInvitations(ctx, accountId, clock.now());
}

/**
 * Reactivates a deactivated account: `deactivated` to `active` by one conditional update, and its
 * open password-reset and setup links ended at the clock's time, in the context's one
 * transaction, so that no link sent before the deactivation works again. Any other account — one
 * in another state, or one the context cannot read — is a conflict, and nothing is changed. The
 * caller has found the id with `requirePractitioner`.
 */
export async function reactivate(
  ctx: OrganisationContext,
  accountId: string,
  clock: Clock,
): Promise<void> {
  if (!(await changeState(ctx, accountId, 'deactivated', 'active'))) {
    throw new ConflictError('Only a deactivated account can be reactivated.');
  }
  const at = clock.now();
  await endOpenPasswordResets(ctx, accountId, at);
  await endOpenSecondStepLinks(ctx, accountId, at);
}

/**
 * Resets the second step of an active account: locks the account's row, and only when the state
 * read under that lock is `active` clears the second step, removes the recovery codes and ends
 * every session and open setup link, in the context's one transaction — so that a deactivation or
 * a withdrawal that commits first is seen. Any other account — one in another state, or one the
 * context cannot read — is a conflict, and nothing is changed. The caller has found the id with
 * `requirePractitioner`.
 */
export async function resetActiveSecondStep(
  ctx: OrganisationContext,
  accountId: string,
  clock: Clock,
): Promise<void> {
  const account = await lockAccount(ctx, accountId);
  if (account?.state !== 'active') {
    throw new ConflictError('Only an active account has a second step to reset.');
  }
  await resetSecondStep(ctx, accountId, clock);
}
