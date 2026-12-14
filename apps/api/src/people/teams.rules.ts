import type { TeamMember } from '../access/membership.data.ts';

/** What the team rule answers about removing one practitioner from a client's treatment team. */
export type Removal = 'ok' | 'not_member' | 'last_active';

/**
 * Whether the practitioner `practitionerId` may be removed from `team`, the open members of a
 * client's treatment team: `not_member` when they are not one of them, `last_active` when no
 * active member would remain, and `ok` otherwise.
 */
export function canRemove(
  team: readonly Pick<TeamMember, 'practitionerId' | 'active'>[],
  practitionerId: string,
): Removal {
  if (!team.some((member) => member.practitionerId === practitionerId)) {
    return 'not_member';
  }
  const remaining = team.filter((member) => member.practitionerId !== practitionerId);
  return remaining.some((member) => member.active) ? 'ok' : 'last_active';
}
