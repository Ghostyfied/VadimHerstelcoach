import {
  type TodayView,
  updatesSeenInputSchema,
  type WorkoutForTraining,
} from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { markSeen, today, workoutForTraining } from './me.service.ts';

/**
 * The client's own screens, for a full session of the client themself: each asks
 * `authorise.clientSelf` before it opens the organisation's transaction, so a practitioner, the
 * owner included, is answered `not_allowed` having read and changed nothing.
 * `GET /me/today`: today's workouts of the newest schema, the next training day and what changed.
 * `POST /me/updates/seen`: marks the updates seen up to `upTo`; 204. The body is read first and
 * parsed with the shared `updatesSeenInputSchema`, but a refused caller is answered so whatever it
 * holds.
 * `GET /me/workouts/:workoutKey`: a workout of the newest schema, to train; `not_found` for a key of
 * none.
 */
export const meRoutes = defineRoutes()
  .full('GET', '/me/today', async (c, { db, clock }, actor) => {
    const scope = authorise.clientSelf(actor);
    const body: TodayView = await db.inOrganisation(actor, (ctx) => today(ctx, scope, clock));
    return c.json(body);
  })
  .full('POST', '/me/updates/seen', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, updatesSeenInputSchema);
    const scope = authorise.clientSelf(actor);
    const upTo = new Date(input().upTo);
    await db.inOrganisation(actor, (ctx) => markSeen(ctx, scope, upTo, clock));
    return c.body(null, 204);
  })
  .full('GET', '/me/workouts/:workoutKey', async (c, { db, clock }, actor) => {
    const scope = authorise.clientSelf(actor);
    const body: WorkoutForTraining = await db.inOrganisation(actor, (ctx) =>
      workoutForTraining(ctx, scope, c.req.param('workoutKey') ?? '', clock),
    );
    return c.json(body);
  });
