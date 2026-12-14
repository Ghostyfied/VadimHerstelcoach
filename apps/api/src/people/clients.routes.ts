import {
  type ActivePractitionerListResponse,
  type ClientCreateResponse,
  type ClientInvitationResendResponse,
  type ClientListResponse,
  type ClientSummaryResponse,
  clientCreateRequestSchema,
  invitationResendRequestSchema,
  teamMemberAddRequestSchema,
} from '@herstelcoach/shared';
import type { Context } from 'hono';
import type { z } from 'zod';
import { authorise } from '../access/authorise.ts';
import { sendInvitationEmail } from '../accounts/invitation-email.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { activePractitioners, create, list, resendInvitation, summary } from './clients.service.ts';
import { addMember, removeMember } from './teams.service.ts';

/**
 * The request's body parsed with `schema`, read before the transaction opens and handed over once
 * the access check has answered: a caller the route refuses is answered so whatever they sent, and
 * a refused body is `invalid_input` only for a caller the route allows. Reading it first also means
 * that a body which arrives slowly holds no database connection.
 */
async function bodyOf<Schema extends z.ZodType>(
  c: Context,
  schema: Schema,
): Promise<() => z.infer<Schema>> {
  return requestBody(c, schema).then(
    (input) => () => input,
    (refusal: unknown) => () => {
      throw refusal;
    },
  );
}

/**
 * The clients routes, for a full session; each opens the organisation's transaction and asks the
 * shared access check before it reads or changes anything.
 * `GET /clients`: the clients on whose team the practitioner is an active member — the owner
 * alike — each with id, name and state.
 * `POST /clients`: invites a client, the practitioner their team's one member; 201 with the
 * client's id and whether the email was sent.
 * `GET /clients/:clientId`: for a member of the client's team and for the client themself, the
 * client's name and state and the open members of the team, each with the practitioner's id, name,
 * role label and whether active.
 * `POST /clients/:clientId/invitation`: for a member, a new link to an invited client, at a
 * corrected address when one is given; whether the email was sent. A client who is not invited is a
 * conflict.
 * `POST /clients/:clientId/team-members`: for a member, an active practitioner of the organisation
 * added to the client's team; 204. A practitioner who is not active, or already a member, is a
 * conflict.
 * `DELETE /clients/:clientId/team-members/:practitionerId`: for a member, the practitioner's
 * membership of the team ended, the member's own included; 204. The removal that would leave the
 * team no active member is a conflict.
 * `GET /active-practitioners`: the organisation's active practitioners, with id, name and role
 * label.
 * A client is not allowed the routes about no one client; anyone who may not reach a client is
 * answered `not_found` about them, a text that is no id included. An invitation's email is sent
 * once the transaction has returned; neither its token nor its recipient is in the answer.
 */
export const clientsRoutes = defineRoutes()
  .full('GET', '/clients', async (c, { db }, actor) => {
    const clients = await db.inOrganisation(actor, async (ctx) =>
      list(ctx, authorise.practitioner(actor)),
    );
    const body: ClientListResponse = {
      clients: clients.map(({ id, name, state }) => ({ id, name, state })),
    };
    return c.json(body);
  })
  .full('POST', '/clients', async (c, deps, actor) => {
    const input = await bodyOf(c, clientCreateRequestSchema);
    const created = await deps.db.inOrganisation(actor, async (ctx) => {
      const scope = authorise.practitioner(actor);
      return create(ctx, scope, input(), deps.clock);
    });
    const body: ClientCreateResponse = {
      id: created.accountId,
      emailSent: await sendInvitationEmail(
        { mailer: deps.mailer, publicBaseUrl: deps.config.publicBaseUrl },
        created,
      ),
    };
    return c.json(body, 201);
  })
  .full('GET', '/clients/:clientId', async (c, { db }, actor) => {
    const found = await db.inOrganisation(actor, async (ctx) =>
      summary(ctx, await authorise.client(ctx, actor, c.req.param('clientId') ?? '')),
    );
    const body: ClientSummaryResponse = {
      name: found.name,
      state: found.state,
      team: found.team.map(({ practitionerId, name, roleLabel, active }) => ({
        id: practitionerId,
        name,
        roleLabel,
        active,
      })),
    };
    return c.json(body);
  })
  .full('POST', '/clients/:clientId/invitation', async (c, deps, actor) => {
    const input = await bodyOf(c, invitationResendRequestSchema);
    const invitation = await deps.db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      const { correctedEmail } = input();
      return resendInvitation(
        ctx,
        scope,
        correctedEmail === undefined ? {} : { correctedEmail },
        deps.clock,
      );
    });
    const body: ClientInvitationResendResponse = {
      emailSent: await sendInvitationEmail(
        { mailer: deps.mailer, publicBaseUrl: deps.config.publicBaseUrl },
        invitation,
      ),
    };
    return c.json(body);
  })
  .full('POST', '/clients/:clientId/team-members', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, teamMemberAddRequestSchema);
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await addMember(ctx, scope, input().practitionerId, clock);
    });
    return c.body(null, 204);
  })
  .full(
    'DELETE',
    '/clients/:clientId/team-members/:practitionerId',
    async (c, { db, clock }, actor) => {
      await db.inOrganisation(actor, async (ctx) => {
        const scope = await authorise.clientAsPractitioner(
          ctx,
          actor,
          c.req.param('clientId') ?? '',
        );
        await removeMember(ctx, scope, c.req.param('practitionerId') ?? '', clock);
      });
      return c.body(null, 204);
    },
  )
  .full('GET', '/active-practitioners', async (c, { db }, actor) => {
    const practitioners = await db.inOrganisation(actor, async (ctx) =>
      activePractitioners(ctx, authorise.practitioner(actor)),
    );
    const body: ActivePractitionerListResponse = {
      practitioners: practitioners.map(({ id, name, roleLabel }) => ({ id, name, roleLabel })),
    };
    return c.json(body);
  });
