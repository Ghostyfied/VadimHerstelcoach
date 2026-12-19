import {
  type TrajectoryStartResponse,
  trajectoryChangeSchema,
  trajectoryEndSchema,
  trajectoryInputSchema,
} from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { change, end, start } from './trajectories.service.ts';

/**
 * A client's trajectories, for a full session of an active member of the client's team; the
 * client themself is not allowed, and anyone else who may not reach the client is answered
 * `not_found`, a text that is no id included. Each reads its body first, opens the organisation's
 * transaction and asks `authorise.clientAsPractitioner` before it reads or changes anything, so a
 * refused caller is answered so whatever the body holds.
 * `POST /clients/:clientId/trajectories`: starts the current trajectory, or the next one while a
 * current one is open; 201 with its id and slot.
 * `PUT /clients/:clientId/trajectories/:trajectoryId`: new dates for an open trajectory still in
 * the slot the screen showed; 204.
 * `POST /clients/:clientId/trajectories/:trajectoryId/end`: ends an open trajectory still in the
 * slot the screen showed; ending the current one makes a waiting next the current one; 204.
 */
export const trajectoriesRoutes = defineRoutes()
  .full('POST', '/clients/:clientId/trajectories', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, trajectoryInputSchema);
    const started = await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      return start(ctx, scope, input(), clock);
    });
    const body: TrajectoryStartResponse = { id: started.id, slot: started.slot };
    return c.json(body, 201);
  })
  .full('PUT', '/clients/:clientId/trajectories/:trajectoryId', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, trajectoryChangeSchema);
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await change(ctx, scope, c.req.param('trajectoryId') ?? '', input(), clock);
    });
    return c.body(null, 204);
  })
  .full(
    'POST',
    '/clients/:clientId/trajectories/:trajectoryId/end',
    async (c, { db, clock }, actor) => {
      const input = await bodyOf(c, trajectoryEndSchema);
      await db.inOrganisation(actor, async (ctx) => {
        const scope = await authorise.clientAsPractitioner(
          ctx,
          actor,
          c.req.param('clientId') ?? '',
        );
        await end(ctx, scope, c.req.param('trajectoryId') ?? '', input(), clock);
      });
      return c.body(null, 204);
    },
  );
