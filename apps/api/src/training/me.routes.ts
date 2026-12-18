import {
  type TodayView,
  type TrainingList,
  type TrainingView,
  trainingEditSchema,
  trainingInputSchema,
  updatesSeenInputSchema,
  type WorkoutForTraining,
} from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import {
  editTraining,
  listTrainings,
  logTraining,
  markSeen,
  today,
  trainingView,
  workoutForTraining,
} from './me.service.ts';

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
 * `POST /me/trainings`: "done" on a workout of the version the page opened; 201 with the training as
 * stored, or 200 with the one already stored for its request id.
 * `GET /me/trainings`: the client's trainings, the latest first.
 * `GET /me/trainings/:id`: a training as stored; `not_found` for one not the client's.
 * `PUT /me/trainings/:id`: an edit of a training, answered with it as stored; `conflict` when it would
 * change a copy edited since the one it was made on.
 * The bodies of `POST` and `PUT` are read first and parsed with the shared `trainingInputSchema` and
 * `trainingEditSchema`, but a refused caller is answered so whatever they hold.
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
  })
  .full('POST', '/me/trainings', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, trainingInputSchema);
    const scope = authorise.clientSelf(actor);
    const parsed = input();
    const { training, created } = await db.inOrganisation(actor, (ctx) =>
      logTraining(ctx, scope, parsed, clock),
    );
    const body: TrainingView = training;
    return c.json(body, created ? 201 : 200);
  })
  .full('GET', '/me/trainings', async (c, { db }, actor) => {
    const scope = authorise.clientSelf(actor);
    const body: TrainingList = await db.inOrganisation(actor, (ctx) => listTrainings(ctx, scope));
    return c.json(body);
  })
  .full('GET', '/me/trainings/:id', async (c, { db }, actor) => {
    const scope = authorise.clientSelf(actor);
    const body: TrainingView = await db.inOrganisation(actor, (ctx) =>
      trainingView(ctx, scope, c.req.param('id') ?? ''),
    );
    return c.json(body);
  })
  .full('PUT', '/me/trainings/:id', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, trainingEditSchema);
    const scope = authorise.clientSelf(actor);
    const edit = input();
    const body: TrainingView = await db.inOrganisation(actor, (ctx) =>
      editTraining(ctx, scope, c.req.param('id') ?? '', edit, clock),
    );
    return c.json(body);
  });
