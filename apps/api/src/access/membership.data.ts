import type { RoleLabel } from '@herstelcoach/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, teamMemberships } from '../db/schema.ts';
import { isAccountId } from './access.rules.ts';
// A circular import, on purpose: `authorise.ts` imports `isActiveMember` from this file. It holds
// only while each file uses the other's exports inside functions, never while the module loads.
import {
  type ClientScope,
  type ClientTeamScope,
  isClientScope,
  isClientTeamScope,
  isOwnerChangeScope,
  isOwnerScope,
  isPractitionerScope,
  type OwnerScope,
  type OwnerTeamTarget,
  type PractitionerScope,
} from './authorise.ts';

type AccountRow = typeof accounts.$inferSelect;

const clients = alias(accounts, 'clients');
const practitioners = alias(accounts, 'practitioners');

// The two conditions of a treatment team, written here and nowhere else: a membership is open
// while it has no end, and its practitioner is an active member while it is open and their
// account is active.
const isOpen = sql`${teamMemberships.endedAt} is null`;
const isActive = sql<boolean>`(${isOpen} and ${practitioners.state} = 'active')`;

/** One open member of a client's treatment team. */
export type TeamMember = {
  readonly membershipId: string;
  readonly practitionerId: string;
  readonly name: string;
  readonly roleLabel: RoleLabel;
  /** Whether they count as an active member: their account is active. */
  readonly active: boolean;
};

/** A client of the organisation with the open members of their treatment team. */
export type ClientTeam = {
  readonly id: string;
  readonly name: string;
  readonly team: readonly TeamMember[];
  readonly hasActiveMember: boolean;
};

const memberFields = {
  membershipId: teamMemberships.id,
  practitionerId: practitioners.id,
  name: practitioners.name,
  roleLabel: practitioners.roleLabel,
  active: isActive,
};

const practitionerOfMembership = eq(practitioners.id, teamMemberships.practitionerAccountId);

type MemberRow = Omit<TeamMember, 'roleLabel'> & { readonly roleLabel: AccountRow['roleLabel'] };

/** A row of a membership as a team member: a practitioner always has a role label. */
function memberOf({ roleLabel, ...row }: MemberRow): TeamMember {
  if (roleLabel === null) {
    throw new Error('A team member without a role label.');
  }
  return { ...row, roleLabel };
}

/**
 * Whether the practitioner `practitionerId` is an active member of the treatment team of the
 * client `clientId`. Both ids are canonical: the caller has checked them.
 */
export async function isActiveMember(
  ctx: OrganisationContext,
  practitionerId: string,
  clientId: string,
): Promise<boolean> {
  const rows = await ctx.tx
    .select({ id: teamMemberships.id })
    .from(teamMemberships)
    .innerJoin(practitioners, practitionerOfMembership)
    .where(
      and(
        eq(teamMemberships.clientAccountId, clientId),
        eq(teamMemberships.practitionerAccountId, practitionerId),
        isActive,
      ),
    )
    .limit(1);
  return rows.length === 1;
}

/** The id, name and state of each client the scope's practitioner is an active member of, by name. */
export async function clientsOf(
  ctx: OrganisationContext,
  scope: PractitionerScope,
): Promise<{ id: string; name: string; state: AccountRow['state'] }[]> {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  return ctx.tx
    .select({ id: clients.id, name: clients.name, state: clients.state })
    .from(teamMemberships)
    .innerJoin(clients, eq(clients.id, teamMemberships.clientAccountId))
    .innerJoin(practitioners, practitionerOfMembership)
    .where(and(eq(teamMemberships.practitionerAccountId, scope.practitionerId), isActive))
    .orderBy(asc(clients.name), asc(clients.id));
}

function clientOf(target: ClientScope | ClientTeamScope | OwnerTeamTarget): string {
  if (isClientScope(target) || isClientTeamScope(target)) {
    return target.clientId;
  }
  if ('owner' in target && isOwnerChangeScope(target.owner)) {
    return target.clientId;
  }
  throw new Error('Not a scope of a team.');
}

/** The open members of the client's treatment team, by name, each with whether they are active. */
export async function teamOf(
  ctx: OrganisationContext,
  target: ClientScope | ClientTeamScope | OwnerTeamTarget,
): Promise<TeamMember[]> {
  const clientId = clientOf(target);
  // The owner's target carries the id as it was sent; a text that is no id names nobody's team.
  if (!isAccountId(clientId)) {
    return [];
  }
  const rows = await ctx.tx
    .select(memberFields)
    .from(teamMemberships)
    .innerJoin(practitioners, practitionerOfMembership)
    .where(and(eq(teamMemberships.clientAccountId, clientId), isOpen))
    .orderBy(asc(practitioners.name), asc(practitioners.id));
  return rows.map(memberOf);
}

/**
 * Every client of the organisation, by name, with the open members of their treatment team in the
 * form `teamOf` gives, and whether any of them is active.
 */
export async function allTeams(ctx: OrganisationContext, scope: OwnerScope): Promise<ClientTeam[]> {
  if (!isOwnerScope(scope)) {
    throw new Error('Not an owner scope.');
  }
  const rows = await ctx.tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      membershipId: teamMemberships.id,
      practitionerId: practitioners.id,
      name: practitioners.name,
      roleLabel: practitioners.roleLabel,
      active: isActive,
    })
    .from(clients)
    .leftJoin(teamMemberships, and(eq(teamMemberships.clientAccountId, clients.id), isOpen))
    .leftJoin(practitioners, practitionerOfMembership)
    .where(eq(clients.role, 'client'))
    .orderBy(asc(clients.name), asc(clients.id), asc(practitioners.name), asc(practitioners.id));

  const teams: { id: string; name: string; team: TeamMember[] }[] = [];
  for (const {
    clientId,
    clientName,
    membershipId,
    practitionerId,
    name,
    roleLabel,
    active,
  } of rows) {
    let entry = teams.at(-1);
    if (entry?.id !== clientId) {
      entry = { id: clientId, name: clientName, team: [] };
      teams.push(entry);
    }
    if (membershipId !== null && practitionerId !== null && name !== null) {
      entry.team.push(memberOf({ membershipId, practitionerId, name, roleLabel, active }));
    }
  }
  return teams.map((entry) => ({
    ...entry,
    hasActiveMember: entry.team.some((member) => member.active),
  }));
}
