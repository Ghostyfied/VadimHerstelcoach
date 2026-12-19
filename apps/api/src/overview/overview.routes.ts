import {
  type ClientOverview,
  FEED_LIMIT_STEP,
  type FeedPage,
  feedLimitSchema,
  handledInputSchema,
  inactivityDaysInputSchema,
} from '@herstelcoach/shared';
import type { Context } from 'hono';
import { authorise } from '../access/authorise.ts';
import { InvalidInputError } from '../errors.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { clientOverview, feed, markHandled, setDays, undo } from './overview.service.ts';

/**
 * The feed's query: `limit` alone, given once, a multiple of 30 from 30 to 600, and 30 when it is
 * not given; `invalid_input` for any other key and for a limit that does not fit.
 */
function feedLimitOf(c: Context): number {
  const { limit = [String(FEED_LIMIT_STEP)], ...others } = c.req.queries();
  if (Object.keys(others).length > 0 || limit.length !== 1) {
    throw new InvalidInputError('The query is not valid.');
  }
  const parsed = feedLimitSchema.safeParse(limit[0]);
  if (!parsed.success) {
    throw new InvalidInputError('The query is not valid.');
  }
  return parsed.data;
}

/**
 * A client's overview, for a full session of an active member of the client's team; the client
 * themself is not allowed, and anyone else who may not reach the client is answered `not_found`, a
 * text that is no id included. Each opens the organisation's transaction and asks
 * `authorise.clientAsPractitioner` before it reads or changes anything, and reads its body or query
 * only after, so a refused caller is answered so whatever the request holds.
 * `GET /clients/:clientId/overview`: the client's signals, open items, newest "handled" mark,
 * trajectories and inactivity days.
 * `GET /clients/:clientId/feed?limit=`: the newest `limit` items of the client's feed, 30 when no
 * limit is given, and whether there are more.
 * `PUT /clients/:clientId/inactivity-days`: `{ days }`, the client's own inactivity days, a whole
 * number from 1 to 90, or null to follow the practice's; 204.
 * `POST /clients/:clientId/handled`: `{ upTo }`, marks the client handled up to the newest item time
 * the screen showed; 204. `conflict` when the time is not later than the client's handled time.
 * `POST /clients/:clientId/handled/:markId/undo`: undoes the client's newest mark; 204. `not_found`
 * for a text that is not the id of one of the client's marks, `conflict` for a mark that is not the
 * client's newest, or is undone. Its body is not read.
 */
export const overviewRoutes = defineRoutes()
  .full('GET', '/clients/:clientId/overview', async (c, { db, clock }, actor) => {
    const body: ClientOverview = await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      return clientOverview(ctx, scope, clock);
    });
    return c.json(body);
  })
  .full('GET', '/clients/:clientId/feed', async (c, { db }, actor) => {
    const body: FeedPage = await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      return feed(ctx, scope, feedLimitOf(c));
    });
    return c.json(body);
  })
  .full('PUT', '/clients/:clientId/inactivity-days', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, inactivityDaysInputSchema);
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await setDays(ctx, scope, input().days, clock);
    });
    return c.body(null, 204);
  })
  .full('POST', '/clients/:clientId/handled', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, handledInputSchema);
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await markHandled(ctx, scope, new Date(input().upTo), clock);
    });
    return c.body(null, 204);
  })
  .full('POST', '/clients/:clientId/handled/:markId/undo', async (c, { db, clock }, actor) => {
    await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      await undo(ctx, scope, c.req.param('markId') ?? '', clock);
    });
    return c.body(null, 204);
  });
