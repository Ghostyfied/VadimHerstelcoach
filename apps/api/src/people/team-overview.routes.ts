import { type TeamOverviewResponse, teamMemberAddRequestSchema } from '@herstelcoach/shared';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { overview, ownerAddMember, ownerRemoveMember } from './teams.service.ts';

/**
 * The owner's team overview, the one way to a client's team without being on it; a change asks
 * for a fresh code, and each change is recorded in the audit log.
 * `GET /team-overview`: every client of the organisation with id, name and the open members of
 * their team — each with the practitioner's id, name, role label and whether active — and whether
 * the client has no active member; nothing else about the client, and changes nothing.
 * `POST /team-overview/:clientId/members`: an active practitioner of the organisation, the owner
 * included, added to the client's team; 204. A practitioner who is not active, or already a member,
 * is a conflict.
 * `DELETE /team-overview/:clientId/members/:practitionerId`: the practitioner's membership of the
 * client's team ended, the last active member's included; 204.
 * A client id that is not a client of the organisation is `not_found`, and so is a practitioner id
 * that is not a practitioner of it, or not a member when removing one; a text that is no id
 * included.
 */
export const teamOverviewRoutes = defineRoutes()
  .ownerRead('GET', '/team-overview', async (c, { db }, actor, scope) => {
    const clients = await db.inOrganisation(actor, (ctx) => overview(ctx, scope));
    const body: TeamOverviewResponse = {
      clients: clients.map(({ id, name, team, hasActiveMember }) => ({
        id,
        name,
        team: team.map((member) => ({
          id: member.practitionerId,
          name: member.name,
          roleLabel: member.roleLabel,
          active: member.active,
        })),
        noActiveMember: !hasActiveMember,
      })),
    };
    return c.json(body);
  })
  .ownerChange(
    'POST',
    '/team-overview/:clientId/members',
    async (c, { db, clock }, actor, scope) => {
      const { practitionerId } = await requestBody(c, teamMemberAddRequestSchema);
      await db.inOrganisation(actor, (ctx) =>
        ownerAddMember(ctx, scope, c.req.param('clientId') ?? '', practitionerId, clock),
      );
      return c.body(null, 204);
    },
  )
  .ownerChange(
    'DELETE',
    '/team-overview/:clientId/members/:practitionerId',
    async (c, { db, clock }, actor, scope) => {
      await db.inOrganisation(actor, (ctx) =>
        ownerRemoveMember(
          ctx,
          scope,
          c.req.param('clientId') ?? '',
          c.req.param('practitionerId') ?? '',
          clock,
        ),
      );
      return c.body(null, 204);
    },
  );
