import type { MiddlewareHandler } from 'hono';
import { matchedRoutes } from 'hono/route';
import type { Log } from '../log.ts';
import type { AppEnv, RegisteredRoute } from './routes.ts';

const unmatched = 'unmatched';

/**
 * Logs every request once, after its answer: method, route pattern, status, duration and request
 * id. Never the path, the query, a header or the body, which can carry personal data.
 */
export function requestLog(
  log: Log,
  registered: readonly RegisteredRoute[],
): MiddlewareHandler<AppEnv> {
  const known = new Set(registered.map(({ method, path }) => `${method} ${path}`));
  return async (c, next) => {
    const start = performance.now();
    await next();
    // The last route Hono matched: a registered route, or the middleware on every path when none was.
    const last = matchedRoutes(c).at(-1);
    const route = last && known.has(`${last.method} ${last.path}`) ? last.path : unmatched;
    log({
      requestId: c.get('requestId'),
      method: c.req.method,
      route,
      status: c.res.status,
      durationMs: Math.round(performance.now() - start),
    });
  };
}
