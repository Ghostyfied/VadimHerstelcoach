import {
  type InvitationAcceptResponse,
  type InvitationInspectResponse,
  type SetupLinkOpenResponse,
  tokenPasswordRequestSchema,
  tokenRequestSchema,
} from '@herstelcoach/shared';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { setSessionCookie } from '../http/session.ts';
import { acceptInvitation, inspectInvitation } from './invitations.service.ts';
import { openSetupLink } from './second-step.service.ts';
import { clearAttempts } from './sign-in.service.ts';

/**
 * The public routes that open a link from an email; the token comes from the body alone.
 * `POST /links/invitation/inspect`: the invited account's name and language, and nothing else;
 * uses nothing up.
 * `POST /links/invitation/accept`: sets the new password and uses the invitation; a client is
 * answered `next: home` with a full session, whose address's failed attempts are then cleared,
 * and a practitioner `next: setup` with a setup session, which clears nothing.
 * `POST /links/setup/open`: uses a second-step setup link and answers with the cookie of the
 * setup session it gives.
 * The cookie is set last. A session the browser held before is not ended by either: its cookie is
 * replaced, and it expires by itself.
 */
export const linksRoutes = defineRoutes()
  .public('POST', '/links/invitation/inspect', async (c, { identity, clock }) => {
    const { token } = await requestBody(c, tokenRequestSchema);
    const { name, language } = await inspectInvitation({ identity }, token, clock);
    const body: InvitationInspectResponse = { name, language };
    return c.json(body);
  })
  .public('POST', '/links/invitation/accept', async (c, deps) => {
    const { db, identity, attempts, clock, config, log } = deps;
    const { token, password } = await requestBody(c, tokenPasswordRequestSchema);
    const accepted = await acceptInvitation({ db, identity }, { token, password }, clock);
    if (accepted.kind === 'full') {
      await clearAttempts({ attempts, addressHashKey: config.addressHashKey, log }, accepted.email);
    }
    const body: InvitationAcceptResponse = { next: accepted.kind === 'full' ? 'home' : 'setup' };
    setSessionCookie(c, accepted.session, clock);
    return c.json(body);
  })
  .public('POST', '/links/setup/open', async (c, { db, identity, clock }) => {
    const { token } = await requestBody(c, tokenRequestSchema);
    const session = await openSetupLink({ db, identity }, token, clock);
    const body: SetupLinkOpenResponse = { next: 'setup' };
    setSessionCookie(c, session, clock);
    return c.json(body);
  });
