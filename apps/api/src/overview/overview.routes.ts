import { inactivityDaysInputSchema } from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { setDays } from './overview.service.ts';

/**
 * A client's overview, for a full session of an active member of the client's team; the client
 * themself is not allowed, and anyone else who may not reach the client is answered `not_found`, a
 * text that is no id included. Each reads its body first, opens the organisation's transaction and
 * asks `authorise.clientAsPractitioner` before it reads or changes anything, so a refused caller is
 * answered so whatever the body holds.
 * `PUT /clients/:clientId/inactivity-days`: `{ days }`, the client's own inactivity days, a whole
 * number from 1 to 90, or null to follow the practice's; 204.
 */
export const overviewRoutes = defineRoutes().full(
  'PUT',
  '/clients/:clientId/inactivity-days',
  async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, inactivityDaysInputSchema);
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await setDays(ctx, scope, input().days, clock);
    });
    return c.body(null, 204);
  },
);
