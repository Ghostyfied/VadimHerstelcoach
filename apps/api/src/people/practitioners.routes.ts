import {
  invitationResendRequestSchema,
  type PractitionerInvitationResendResponse,
  type PractitionerInviteResponse,
  type PractitionerListResponse,
  practitionerInviteRequestSchema,
} from '@herstelcoach/shared';
import { linkTo } from '../accounts/links.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes, type SignedInDependencies } from '../http/routes.ts';
import {
  deactivate,
  invite,
  list,
  type NewInvitation,
  reactivate,
  resendInvitation,
  resetSecondStep,
  withdraw,
} from './practitioners.service.ts';

/**
 * Sends an invitation's link to its recipient; answers whether the mailer handed it on. Called
 * once the transaction that stored the link has committed, so a failed send leaves it stored.
 */
function sendInvitation(
  { mailer, config }: Pick<SignedInDependencies, 'mailer' | 'config'>,
  { token, recipient }: NewInvitation,
): Promise<boolean> {
  return mailer.send({
    to: recipient.email,
    toName: recipient.name,
    template: 'invitation',
    language: recipient.language,
    link: linkTo(config.publicBaseUrl, 'invitation', token),
  });
}

/**
 * The owner's routes about the organisation's practitioners; a change asks for a fresh code.
 * `GET /practitioners`: every practitioner, with id, name, role label, address, state and owner
 * mark; changes nothing.
 * `POST /practitioners`: invites a practitioner, or reopens a withdrawn one at that address; 201
 * with the account's id and whether the email was sent.
 * `POST /practitioners/:id/invitation`: a new link to an invited practitioner, at a corrected
 * address when one is given; whether the email was sent.
 * `POST /practitioners/:id/withdraw`, `…/deactivate`, `…/reactivate`, `…/second-step/reset`: 204.
 * An id that is not a practitioner of the organisation is `not_found`; the owner's own id, and a
 * practitioner in a state the action does not take, `conflict`. An invitation's email is sent once
 * the transaction has returned; neither its token nor its recipient is in the answer.
 */
export const practitionersRoutes = defineRoutes()
  .ownerRead('GET', '/practitioners', async (c, { db }, actor, scope) => {
    const practitioners = await db.inOrganisation(actor, (ctx) => list(ctx, scope));
    const body: PractitionerListResponse = {
      practitioners: practitioners.map(({ id, name, roleLabel, email, state, isOwner }) => ({
        id,
        name,
        roleLabel,
        email,
        state,
        isOwner,
      })),
    };
    return c.json(body);
  })
  .ownerChange('POST', '/practitioners', async (c, deps, actor, scope) => {
    const input = await requestBody(c, practitionerInviteRequestSchema);
    const invited = await deps.db.inOrganisation(actor, (ctx) =>
      invite(ctx, scope, input, deps.clock),
    );
    const body: PractitionerInviteResponse = {
      id: invited.accountId,
      emailSent: await sendInvitation(deps, invited),
    };
    return c.json(body, 201);
  })
  .ownerChange('POST', '/practitioners/:id/invitation', async (c, deps, actor, scope) => {
    const { correctedEmail } = await requestBody(c, invitationResendRequestSchema);
    const invitation = await deps.db.inOrganisation(actor, (ctx) =>
      resendInvitation(
        ctx,
        scope,
        c.req.param('id') ?? '',
        correctedEmail === undefined ? {} : { correctedEmail },
        deps.clock,
      ),
    );
    const body: PractitionerInvitationResendResponse = {
      emailSent: await sendInvitation(deps, invitation),
    };
    return c.json(body);
  })
  .ownerChange('POST', '/practitioners/:id/withdraw', async (c, { db, clock }, actor, scope) => {
    await db.inOrganisation(actor, (ctx) => withdraw(ctx, scope, c.req.param('id') ?? '', clock));
    return c.body(null, 204);
  })
  .ownerChange('POST', '/practitioners/:id/deactivate', async (c, { db, clock }, actor, scope) => {
    await db.inOrganisation(actor, (ctx) => deactivate(ctx, scope, c.req.param('id') ?? '', clock));
    return c.body(null, 204);
  })
  .ownerChange('POST', '/practitioners/:id/reactivate', async (c, { db, clock }, actor, scope) => {
    await db.inOrganisation(actor, (ctx) => reactivate(ctx, scope, c.req.param('id') ?? '', clock));
    return c.body(null, 204);
  })
  .ownerChange(
    'POST',
    '/practitioners/:id/second-step/reset',
    async (c, { db, clock }, actor, scope) => {
      await db.inOrganisation(actor, (ctx) =>
        resetSecondStep(ctx, scope, c.req.param('id') ?? '', clock),
      );
      return c.body(null, 204);
    },
  );
