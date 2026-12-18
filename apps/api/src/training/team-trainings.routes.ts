import type { TrainingView } from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { defineRoutes } from '../http/routes.ts';
import { clientTrainingView } from './me.service.ts';

/**
 * A client's training, for a full session of an active member of the client's team and of the
 * client themself; anyone else who may not reach the client is answered `not_found`, a text that
 * is no id included. It opens the organisation's transaction and asks `authorise.client` before
 * it reads anything.
 * `GET /clients/:clientId/trainings/:trainingId`: the training as stored, as the client reads it;
 * `not_found` for a training that is not this client's.
 */
export const teamTrainingsRoutes = defineRoutes().full(
  'GET',
  '/clients/:clientId/trainings/:trainingId',
  async (c, { db }, actor) => {
    const body: TrainingView = await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.client(ctx, actor, c.req.param('clientId') ?? '');
      return clientTrainingView(ctx, scope, c.req.param('trainingId') ?? '');
    });
    return c.json(body);
  },
);
