import { and, eq, isNull } from 'drizzle-orm';
import { isPractitionerScope, type PractitionerScope } from '../access/authorise.ts';
import { isLockedClient, type LockedClient } from '../accounts/accounts.data.ts';
import { isNewClient, type NewClient } from '../accounts/invitations.service.ts';
import type { OrganisationContext } from '../db/database.ts';
import { teamMemberships } from '../db/schema.ts';
import { NotFoundError } from '../errors.ts';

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

/**
 * Makes the practitioner `practitionerId` an open member of the locked client's treatment team, in
 * the organisation the locked row gives, started at `now` and added by the account acting on the
 * team. A value that is not a `LockedClient` given in this transaction is refused with a plain
 * error before any statement. A second open membership of the same practitioner is refused by the
 * database's unique index on open memberships.
 */
export async function addMember(
  ctx: OrganisationContext,
  locked: LockedClient,
  practitionerId: string,
  now: Date,
): Promise<void> {
  if (!isLockedClient(locked, ctx)) {
    throw new Error('Not a locked client.');
  }
  await ctx.tx.insert(teamMemberships).values({
    organisationId: locked.organisationId,
    clientAccountId: locked.clientId,
    practitionerAccountId: practitionerId,
    startedAt: now,
    addedBy: locked.actingAccountId,
  });
}

/**
 * Ends the open membership `membershipId` of the locked client's treatment team at `now`, ended by
 * the account acting on the team, by one update; the row is kept. A membership that is not an open
 * one of that client — ended already, another client's, one the context cannot read — is
 * `not_found`, and nothing is changed. A value that is not a `LockedClient` given in this
 * transaction is refused with a plain error before any statement.
 */
export async function endMember(
  ctx: OrganisationContext,
  locked: LockedClient,
  membershipId: string,
  now: Date,
): Promise<void> {
  if (!isLockedClient(locked, ctx)) {
    throw new Error('Not a locked client.');
  }
  const ended = await ctx.tx
    .update(teamMemberships)
    .set({ endedAt: now, endedBy: locked.actingAccountId })
    .where(
      and(
        eq(teamMemberships.id, membershipId),
        eq(teamMemberships.clientAccountId, locked.clientId),
        isNull(teamMemberships.endedAt),
      ),
    )
    .returning({ id: teamMemberships.id });
  if (ended.length !== 1) {
    throw new NotFoundError('No such member.');
  }
}
