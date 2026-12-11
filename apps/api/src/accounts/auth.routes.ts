import {
  type SessionResponse,
  type SignInResponse,
  signInRequestSchema,
} from '@herstelcoach/shared';
import { isActor } from '../access/actor.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { clearSessionCookie, setSessionCookie } from '../http/session.ts';
import { linkTo } from './links.ts';
import { endSession } from './sessions.service.ts';
import { signIn } from './sign-in.service.ts';

/**
 * `POST /auth/sign-in`: public; the address and password come from the body alone. A full or
 * second-step session is answered with its cookie, set last; a setup link's email is queued, so
 * the answer does not wait for the mail server.
 * `GET /auth/session`: the kind of the request's session, and nothing else.
 * `POST /auth/sign-out`: ends the request's session, of whatever kind, and clears the cookie.
 * The last two take a session of any kind; without one they are answered `not_signed_in`.
 */
export const authRoutes = defineRoutes()
  .public('POST', '/auth/sign-in', async (c, deps) => {
    const { db, identity, attempts, clock, mailer, background, config, log } = deps;
    const credentials = await requestBody(c, signInRequestSchema);
    const outcome = await signIn(
      { db, identity, attempts, addressHashKey: config.addressHashKey, log },
      credentials,
      c.get('session'),
      clock,
    );
    const body: SignInResponse = { next: outcome.next };
    if (outcome.next === 'setup-link-sent') {
      const { email } = outcome;
      const { publicBaseUrl } = config;
      // The job waits for the send alone, which has a deadline of its own; the mailer logs a
      // send that fails, and the link stays stored.
      if (email !== null) {
        background.run('second-step-setup-link', async () => {
          await mailer.send({
            to: email.to,
            toName: email.toName,
            template: 'second-step-setup',
            language: email.language,
            link: linkTo(publicBaseUrl, 'setup-link', email.token),
          });
        });
      }
      return c.json(body);
    }
    setSessionCookie(c, outcome.session, clock);
    return c.json(body);
  })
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
