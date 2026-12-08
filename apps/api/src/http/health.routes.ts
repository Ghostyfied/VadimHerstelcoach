import type { HealthResponse } from '@herstelcoach/shared';
import { defineRoutes } from './routes.ts';

/**
 * `GET /health`: 200 when the database answers, 503 when it does not. The 503 is a health
 * answer like the 200, not an error: nothing is thrown.
 */
export const healthRoutes = defineRoutes().public('GET', '/health', async (c, { db }) => {
  const reachable = await db.isReachable();
  const body: HealthResponse = { database: reachable ? 'reachable' : 'unreachable' };
  return c.json(body, reachable ? 200 : 503);
});
