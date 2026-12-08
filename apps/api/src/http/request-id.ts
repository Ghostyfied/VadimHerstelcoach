import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './routes.ts';

export const requestIdHeader = 'X-Request-Id';

/**
 * Gives every request an id of the server's own making, and puts it on the answer once there is
 * one, whoever made it: a handler, `onError` or `notFound`. An id the caller sends is ignored.
 */
export function requestId(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const id = randomUUID();
    c.set('requestId', id);
    await next();
    c.header(requestIdHeader, id);
  };
}
