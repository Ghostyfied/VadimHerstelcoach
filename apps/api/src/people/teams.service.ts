import { isAccountId } from '../access/access.rules.ts';
import type {
  ClientTeamScope,
  OwnerChangeScope,
  OwnerScope,
  OwnerTeamTarget,
} from '../access/authorise.ts';
import { allTeams, type ClientTeam, type TeamMember, teamOf } from '../access/membership.data.ts';
import { requirePractitioner } from '../accounts/account-states.service.ts';
import { type LockedClient, lockClient } from '../accounts/accounts.data.ts';
import { appendAuditEntry } from '../audit/audit.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { isUniqueViolation } from '../db/unique-violation.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { addMember as addMembership, endMember } from './team-members.data.ts';
import { canRemove, type Removal } from './teams.rules.ts';

const noSuchClient = 'No such client.';
const noSuchMember = 'No such member.';
const alreadyAMember = 'The practitioner is already a member of the team.';

/**
 * Locks the row of the client the target names and reads the client's team under that lock. A
 * target that is not a real `ClientTeamScope` or owner's team target is refused with a plain error
 * by the lock; an id that is not a client of the organisation is `not_found`, before the team is
 * read.
 */
async function lockedTeam(
  ctx: OrganisationContext,
  target: ClientTeamScope | OwnerTeamTarget,
): Promise<{ locked: LockedClient; team: TeamMember[] }> {
  const locked = await lockClient(ctx, target);
  const team = await teamOf(ctx, target);
  return { locked, team };
}

/**
 * The locked team of a member's scope. The scope was given before the lock was held, so the member
 * is looked up again in the team read: a practitioner who is by then no active member of it is
 * answered as someone the client does not exist for.
 */
async function lockedTeamOfMember(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<{ locked: LockedClient; team: TeamMember[] }> {
  const { locked, team } = await lockedTeam(ctx, scope);
  if (!team.some((member) => member.practitionerId === locked.actingAccountId && member.active)) {
    throw new NotFoundError(noSuchClient);
  }
  return { locked, team };
}

/**
 * The locked team of the client `clientId`, for the owner, who need not be on it. The owner's team
 * target is made here and frozen, so the lock and the team read are handed the same values.
 */
function lockedTeamOfOwner(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  clientId: string,
): Promise<{ locked: LockedClient; team: TeamMember[] }> {
  const target: OwnerTeamTarget = Object.freeze({ owner: scope, clientId });
  return lockedTeam(ctx, target);
}

/**
 * The id of the practitioner `practitionerId` to add to `team`, the team read under the lock: a
 * client's id, an unknown id, another organisation's and a text that is no id are `not_found`; a
 * practitioner who is not `active`, or already a member, is a conflict.
 */
async function practitionerToAdd(
  ctx: OrganisationContext,
  team: readonly TeamMember[],
  practitionerId: string,
): Promise<string> {
  const practitioner = await requirePractitioner(ctx, practitionerId);
  if (practitioner.state !== 'active') {
    throw new ConflictError('Only an active practitioner joins a team.');
  }
  if (team.some((member) => member.practitionerId === practitioner.id)) {
    throw new ConflictError(alreadyAMember);
  }
  return practitioner.id;
}

/**
 * The open membership of the practitioner `practitionerId` in `team`, the team read under the
 * lock, and what the team rule says of removing them. Someone who is not a member, a text that is
 * no id among them, is `not_found`.
 */
function membershipToEnd(
  team: readonly TeamMember[],
  practitionerId: string,
): { membershipId: string; removal: Exclude<Removal, 'not_member'> } {
  if (!isAccountId(practitionerId)) {
    throw new NotFoundError(noSuchMember);
  }
  const removal = canRemove(team, practitionerId);
  const member = team.find((entry) => entry.practitionerId === practitionerId);
  if (removal === 'not_member' || member === undefined) {
    throw new NotFoundError(noSuchMember);
  }
  return { membershipId: member.membershipId, removal };
}

/**
 * Turns the refusal of a second open membership of one practitioner by the database's unique
 * index into a conflict, carrying nothing of the database's error; any other error passes as it is.
 */
async function oneOpenMembership(work: Promise<void>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (isUniqueViolation(error, 'team_memberships_one_open')) {
      throw new ConflictError(alreadyAMember);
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
  const added = await practitionerToAdd(ctx, team, practitionerId);
  await oneOpenMembership(addMembership(ctx, locked, added, clock.now()));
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
  const { membershipId, removal } = membershipToEnd(team, practitionerId);
  if (removal === 'last_active') {
    throw new ConflictError('A team keeps one active member.');
  }
  await endMember(ctx, locked, membershipId, clock.now());
}

/**
 * The owner adds the practitioner `practitionerId` — themself included — to the treatment team of
 * the client `clientId`, whose team they need not be on, and the audit log records it: the
 * membership and the entry take the one clock time read once the client's row is held and the
 * checks have passed, in the caller's transaction, so that neither is kept without the other. A
 * client id that is not a client of the organisation is `not_found`; the practitioner is checked
 * as on a member's path.
 */
export async function ownerAddMember(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  clientId: string,
  practitionerId: string,
  clock: Clock,
): Promise<void> {
  const { locked, team } = await lockedTeamOfOwner(ctx, scope, clientId);
  const added = await practitionerToAdd(ctx, team, practitionerId);
  const now = clock.now();
  await oneOpenMembership(addMembership(ctx, locked, added, now));
  await appendAuditEntry(
    scope,
    ctx,
    { action: 'team_member_added', clientId: locked.clientId, subjectId: added },
    now,
  );
}

/**
 * The owner removes the practitioner `practitionerId` from the treatment team of the client
 * `clientId` — any member, the last active one included — and the audit log records it, as
 * `ownerAddMember` records an addition. A client id that is not a client of the organisation, and
 * someone who is not a member, are `not_found`.
 */
export async function ownerRemoveMember(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  clientId: string,
  practitionerId: string,
  clock: Clock,
): Promise<void> {
  const { locked, team } = await lockedTeamOfOwner(ctx, scope, clientId);
  const { membershipId } = membershipToEnd(team, practitionerId);
  const now = clock.now();
  await endMember(ctx, locked, membershipId, now);
  await appendAuditEntry(
    scope,
    ctx,
    { action: 'team_member_removed', clientId: locked.clientId, subjectId: practitionerId },
    now,
  );
}

/** Every client of the organisation with the open members of their treatment team, for the owner. */
export function overview(ctx: OrganisationContext, scope: OwnerScope): Promise<ClientTeam[]> {
  return allTeams(ctx, scope);
}
