import {
  codeRequestSchema,
  type SecondStepResponse,
  type SessionResponse,
  type SetupConfirmResponse,
  type SetupStartResponse,
  type SignInResponse,
  signInRequestSchema,
} from '@herstelcoach/shared';
import { isActor } from '../access/actor.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { clearSessionCookie, setSessionCookie } from '../http/session.ts';
import { confirmSetup, queueSetupLinkEmail, startSetup } from './second-step.service.ts';
import { endSession } from './sessions.service.ts';
import { clearAttempts, completeSecondStep, signIn } from './sign-in.service.ts';

/**
 * `POST /auth/sign-in`: public; the address and password come from the body alone. A full or
 * second-step session is answered with its cookie, set last; a setup link's email is queued, so
 * the answer does not wait for the mail server.
 * `POST /auth/second-step`: a second-step session's code, from the body alone, turned into a full
 * session, whose cookie is set last.
 * `POST /auth/setup/start`: a setup session's new secret, as the address to scan and the key text.
 * `POST /auth/setup/confirm`: a setup session's code, from the body alone; answers the ten
 * recovery codes and sets the full session's cookie last.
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
    if (outcome.next !== 'setup-link-sent') {
      setSessionCookie(c, outcome.session, clock);
    } else if (outcome.email !== null) {
      queueSetupLinkEmail(
        { mailer, background, publicBaseUrl: config.publicBaseUrl },
        outcome.email,
      );
    }
    return c.json(body);
  })
  .secondStep('POST', '/auth/second-step', async (c, deps, pending) => {
    const { db, attempts, clock, config, log } = deps;
    const { code } = await requestBody(c, codeRequestSchema);
    const session = await completeSecondStep(
      {
        db,
        attempts,
        addressHashKey: config.addressHashKey,
        secondStepKey: config.secondStepKey,
        log,
      },
      pending,
      code,
      clock,
    );
    const body: SecondStepResponse = { next: 'home' };
    setSessionCookie(c, session, clock);
    return c.json(body);
  })
  .setup('POST', '/auth/setup/start', async (c, { db, config }, pending) => {
    const body: SetupStartResponse = await db.inOrganisation(pending, (ctx) =>
      startSetup(ctx, pending, config.secondStepKey),
    );
    return c.json(body);
  })
  .setup('POST', '/auth/setup/confirm', async (c, deps, pending) => {
    const { db, attempts, clock, config, log } = deps;
    const { code } = await requestBody(c, codeRequestSchema);
    const { session, recoveryCodes } = await db.inOrganisation(pending, (ctx) =>
      confirmSetup(ctx, pending, code, { secondStepKey: config.secondStepKey, log }, clock),
    );
    await clearAttempts(
      { attempts, addressHashKey: config.addressHashKey, log },
      pending.account.email,
    );
    const body: SetupConfirmResponse = { recoveryCodes };
    setSessionCookie(c, session, clock);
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
