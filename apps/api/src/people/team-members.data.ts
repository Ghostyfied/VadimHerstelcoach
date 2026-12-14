import { isPractitionerScope, type PractitionerScope } from '../access/authorise.ts';
import { isNewClient, type NewClient } from '../accounts/invitations.service.ts';
import type { OrganisationContext } from '../db/database.ts';
import { teamMemberships } from '../db/schema.ts';

/**
 * Makes the practitioner of `scope` the first member of the treatment team of the client just
 * created, in the organisation the `NewClient` names, started and added by them at `now`. Each value
 * is checked before any statement: a `NewClient` that is not the one `inviteAccount` gave in this
 * transaction, and a scope that is not a real `PractitionerScope`, are refused with a plain error.
 */
export async function addFirstMember(
  ctx: OrganisationContext,
  newClient: NewClient,
  scope: PractitionerScope,
  now: Date,
): Promise<void> {
  if (!isNewClient(newClient, ctx)) {
    throw new Error('Not a new client.');
  }
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  await ctx.tx.insert(teamMemberships).values({
    organisationId: newClient.organisationId,
    clientAccountId: newClient.clientId,
    practitionerAccountId: scope.practitionerId,
    startedAt: now,
    addedBy: scope.practitionerId,
  });
}
