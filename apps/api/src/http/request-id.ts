import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './routes.ts';

export const requestIdHeader = 'X-Request-Id';

/**
 * Gives every request an id of the server's own making, before the handler runs, so an error
 * answer and a not-found answer carry it too. An id the caller sends is ignored.
 */
export function requestId(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const id = randomUUID();
    c.set('requestId', id);
    c.header(requestIdHeader, id);
    await next();
  };
}
