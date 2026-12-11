import type { SessionResponse } from '@herstelcoach/shared';
import { isActor } from '../access/actor.ts';
import { defineRoutes } from '../http/routes.ts';
import { clearSessionCookie } from '../http/session.ts';
import { endSession } from './sessions.service.ts';

/**
 * `GET /auth/session`: the kind of the request's session, and nothing else.
 * `POST /auth/sign-out`: ends the request's session, of whatever kind, and clears the cookie.
 * Both take a session of any kind; without one they are answered `not_signed_in`.
 */
export const authRoutes = defineRoutes()
  .anySession('GET', '/auth/session', (c, _deps, session) => {
    const body: SessionResponse = {
      kind: isActor(session)
        ? 'full'
        : session.session.kind === 'second_step'
          ? 'second-step'
          : 'setup',
    };
    return c.json(body);
  })
  .anySession('POST', '/auth/sign-out', async (c, { db, clock }, session) => {
    await db.inOrganisation(session, (ctx) => endSession(ctx, session.session.id, clock));
    clearSessionCookie(c);
    return c.body(null, 204);
  });
