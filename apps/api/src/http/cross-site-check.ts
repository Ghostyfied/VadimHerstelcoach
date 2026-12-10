import type { MiddlewareHandler } from 'hono';
import { NotAllowedError } from '../errors.ts';
import type { AppEnv } from './routes.ts';

// Messages for developers; never built from a request value.
const notJsonMessage = 'A request that is not a GET or HEAD must have the JSON content type.';
const notOwnOriginMessage =
  "A request that is not a GET or HEAD must come from the app's own address.";

const unchecked = new Set(['GET', 'HEAD']);

function isJson(contentType: string | undefined): boolean {
  const type = contentType?.split(';', 1)[0]?.trim().toLowerCase();
  return type === 'application/json';
}

function comesFrom(
  publicBaseUrl: string,
  origin: string | undefined,
  fetchSite: string | undefined,
): boolean {
  // `Origin: null` is the text "null", which no configured address equals.
  return origin === undefined ? fetchSite === 'same-origin' : origin === publicBaseUrl;
}

/**
 * Refuses every request that is not a GET or HEAD unless it has the JSON content type and comes
 * from `publicBaseUrl`: its `Origin` is that address, or it has no `Origin` and the browser marks
 * it `Sec-Fetch-Site: same-origin`. The request's own `Host` plays no part.
 */
export function crossSiteCheck(publicBaseUrl: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!unchecked.has(c.req.method)) {
      if (!isJson(c.req.header('Content-Type'))) {
        throw new NotAllowedError(notJsonMessage);
      }
      if (!comesFrom(publicBaseUrl, c.req.header('Origin'), c.req.header('Sec-Fetch-Site'))) {
        throw new NotAllowedError(notOwnOriginMessage);
      }
    }
    await next();
  };
}
