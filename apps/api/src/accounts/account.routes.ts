import {
  codeRequestSchema,
  languageChangeRequestSchema,
  type MeResponse,
  passwordChangeRequestSchema,
} from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import {
  type AppError,
  CodeNotAcceptedError,
  CurrentPasswordWrongError,
  NotSignedInError,
} from '../errors.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import {
  changeLanguage,
  changePassword,
  currentAccount,
  onePasswordChangeAtATime,
} from './account.service.ts';
import { codeNotAccepted, reconfirm } from './second-step.service.ts';
import type { SessionCheck } from './sessions.service.ts';

const currentPasswordWrong = 'The current password is not right.';
const sessionOver = 'The session has ended.';

/**
 * Answers a check made on the session once its transaction has committed, so that a wrong
 * answer stays counted: a wrong one is `wrong`, one after which the session is over
 * `not_signed_in`.
 */
function answer(outcome: SessionCheck, wrong: () => AppError): void {
  if (outcome === 'session_over') {
    throw new NotSignedInError(sessionOver);
  }
  if (outcome === 'wrong') {
    throw wrong();
  }
}

/**
 * The account routes, about the signed-in person themself; each takes a full session, and acts on
 * the account and the session of the gate's `Actor`, never on one a request names.
 * `GET /me`: the person's account id, name, role, owner mark and language, and nothing else.
 * `PUT /me/language`: the language of the next answer and the next email; 204.
 * `POST /me/password`: a new password, given the current one; 204, and the cookie stays. One
 * change of an account runs at a time; another sent meanwhile is `too_many_attempts`, uncounted.
 * `POST /me/reconfirm`: the owner's authenticator code, which makes the session's second step
 * fresh; 204. Anyone else is `not_allowed`, before the body is read or anything is counted.
 * A wrong password or code is counted on the session, one count for both routes, and the fifth
 * ends the session and is answered `not_signed_in`.
 */
export const accountRoutes = defineRoutes()
  .full('GET', '/me', (c, _deps, actor) => {
    const body: MeResponse = currentAccount(actor.account);
    return c.json(body);
  })
  .full('PUT', '/me/language', async (c, { db }, actor) => {
    const { language } = await requestBody(c, languageChangeRequestSchema);
    await db.inOrganisation(actor, (ctx) => changeLanguage(ctx, actor.account.id, language));
    return c.body(null, 204);
  })
  .full('POST', '/me/password', async (c, { db, clock }, actor) => {
    const passwords = await requestBody(c, passwordChangeRequestSchema);
    const outcome = await onePasswordChangeAtATime(actor.account.id, () =>
      db.inOrganisation(actor, (ctx) =>
        changePassword(
          ctx,
          { accountId: actor.account.id, sessionId: actor.session.id },
          passwords,
          clock,
        ),
      ),
    );
    answer(outcome, () => new CurrentPasswordWrongError(currentPasswordWrong));
    return c.body(null, 204);
  })
  .full('POST', '/me/reconfirm', async (c, { db, clock, config, log }, actor) => {
    const owner = authorise.owner(actor);
    const { code } = await requestBody(c, codeRequestSchema);
    const outcome = await db.inOrganisation(owner, (ctx) =>
      reconfirm(
        ctx,
        owner,
        actor.session.id,
        code,
        { secondStepKey: config.secondStepKey, log },
        clock,
      ),
    );
    answer(outcome, () => new CodeNotAcceptedError(codeNotAccepted));
    return c.body(null, 204);
  });
