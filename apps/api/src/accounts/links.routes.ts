import { type SetupLinkOpenResponse, tokenRequestSchema } from '@herstelcoach/shared';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { setSessionCookie } from '../http/session.ts';
import { openSetupLink } from './second-step.service.ts';

/**
 * The public routes that open a link from an email; the token comes from the body alone.
 * `POST /links/setup/open`: uses a second-step setup link and answers with the cookie of the
 * setup session it gives, set last.
 */
export const linksRoutes = defineRoutes().public(
  'POST',
  '/links/setup/open',
  async (c, { db, identity, clock }) => {
    const { token } = await requestBody(c, tokenRequestSchema);
    const session = await openSetupLink({ db, identity }, token, clock);
    const body: SetupLinkOpenResponse = { next: 'setup' };
    setSessionCookie(c, session, clock);
    return c.json(body);
  },
);
