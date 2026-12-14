import { isAccountId } from '../access/access.rules.ts';
import type { ClientTeamScope } from '../access/authorise.ts';
import { type TeamMember, teamOf } from '../access/membership.data.ts';
import { requirePractitioner } from '../accounts/account-states.service.ts';
import { type LockedClient, lockClient } from '../accounts/accounts.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { addMember as addMembership, endMember } from './team-members.data.ts';
import { canRemove } from './teams.rules.ts';

const noSuchClient = 'No such client.';

/**
 * Locks the client of a member's scope and reads the client's team under that lock. The scope was
 * given before the lock was held, so the member is looked up again in the team read: a practitioner
 * who is by then no active member of it is answered as someone the client does not exist for. A
 * value that is not a real `ClientTeamScope` is refused with a plain error by the lock.
 */
async function lockedTeamOfMember(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<{ locked: LockedClient; team: TeamMember[] }> {
  const locked = await lockClient(ctx, scope);
  const team = await teamOf(ctx, scope);
  if (!team.some((member) => member.practitionerId === locked.actingAccountId && member.active)) {
    throw new NotFoundError(noSuchClient);
  }
  return { locked, team };
}

/**
 * Turns the refusal of a second open membership of one practitioner by the database's unique
 * index into a conflict, carrying nothing of the database's error; any other error passes as it is.
 */
async function oneOpenMembership(work: Promise<void>): Promise<void> {
  try {
    await work;
  } catch (error) {
    const reasons = [error, error instanceof Error ? error.cause : undefined];
    if (
      reasons.some(
        (reason) =>
          typeof reason === 'object' &&
          reason !== null &&
          'code' in reason &&
          reason.code === '23505' &&
          'constraint' in reason &&
          reason.constraint === 'team_memberships_one_open',
      )
    ) {
      throw new ConflictError('The practitioner is already a member of the team.');
    }
    throw error;
  }
}

/**
 * A member adds the practitioner `practitionerId` to the client's treatment team, started at the
 * clock's time read once the client's row is held and the checks have passed. A client's id, an
 * unknown id, another organisation's and a text that is no id are `not_found`; a practitioner who
 * is not `active`, or already a member, is a conflict.
 */
export async function addMember(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  practitionerId: string,
  clock: Clock,
): Promise<void> {
  const { locked, team } = await lockedTeamOfMember(ctx, scope);
  const practitioner = await requirePractitioner(ctx, practitionerId);
  if (practitioner.state !== 'active') {
    throw new ConflictError('Only an active practitioner joins a team.');
  }
  if (team.some((member) => member.practitionerId === practitioner.id)) {
    throw new ConflictError('The practitioner is already a member of the team.');
  }
  await oneOpenMembership(addMembership(ctx, locked, practitioner.id, clock.now()));
}

/**
 * A member removes the practitioner `practitionerId` from the client's treatment team — themself
 * included — ending the membership at the clock's time read once the client's row is held and the
 * checks have passed; the row is kept. The acting member is looked up again in the team before the
 * team rule is applied, so a member removed by a colleague a moment before is answered `not_found`
 * and never learns what the rule would say. Someone who is not a member, a text that is no id
 * among them, is `not_found`; the removal that would leave no active member is a conflict.
 */
export async function removeMember(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  practitionerId: string,
  clock: Clock,
): Promise<void> {
  const { locked, team } = await lockedTeamOfMember(ctx, scope);
  if (!isAccountId(practitionerId)) {
    throw new NotFoundError('No such member.');
  }
  const removal = canRemove(team, practitionerId);
  const member = team.find((entry) => entry.practitionerId === practitionerId);
  if (removal === 'not_member' || member === undefined) {
    throw new NotFoundError('No such member.');
  }
  if (removal === 'last_active') {
    throw new ConflictError('A team keeps one active member.');
  }
  await endMember(ctx, locked, member.membershipId, clock.now());
}
