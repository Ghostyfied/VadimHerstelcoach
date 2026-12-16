import type { Context, MiddlewareHandler } from 'hono';
import { NotAllowedError } from '../errors.ts';
import type { AppEnv, StreamBody } from './routes.ts';

// Messages for developers; never built from a request value.
const notJsonMessage = 'A request that is not a GET or HEAD must have the JSON content type.';
const notStreamTypeMessage = 'A request to this route must have a content type the route declares.';
const notOwnOriginMessage =
  "A request that is not a GET or HEAD must come from the app's own address.";

const unchecked = new Set(['GET', 'HEAD']);

// One or more of the characters a token may hold (RFC 9110, section 5.6.2), in lower case.
const token = "[a-z0-9!#$%&'*+.^_`|~-]+";
// A media type, `type/subtype`, each part a token.
const mediaTypePattern = new RegExp(`^${token}/${token}$`);
// The start of a media type a stream body may declare: a whole type and its slash.
const mediaTypePrefixPattern = new RegExp(`^${token}/$`);

/** Whether `value` is a whole media type, `type/subtype`, in lower case. */
export function isMediaType(value: string): boolean {
  return mediaTypePattern.test(value);
}

/** Whether `value` is a whole type and its slash, `type/`, in lower case. */
export function isMediaTypePrefix(value: string): boolean {
  return mediaTypePrefixPattern.test(value);
}

/** The media type of a content type: before any parameter, trimmed, in lower case. */
function mediaTypeOf(contentType: string | undefined): string | undefined {
  return contentType?.split(';', 1)[0]?.trim().toLowerCase();
}

function isJson(contentType: string | undefined): boolean {
  return mediaTypeOf(contentType) === 'application/json';
}

/**
 * Whether `contentType` is one a stream body declares: its media type, read as the JSON rule
 * reads one — parameters and case set aside — is a whole `type/subtype` that starts with the
 * prefix or is one of the exact values. Anything else, a missing content type included, is not.
 */
export function acceptsContentType(
  { prefix, exact }: StreamBody['contentTypes'],
  contentType: string | undefined,
): boolean {
  const type = mediaTypeOf(contentType);
  return (
    type !== undefined && isMediaType(type) && (exact.includes(type) || type.startsWith(prefix))
  );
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
 * it `Sec-Fetch-Site: same-origin`. The request's own `Host` plays no part. A request answered by
 * a stream route, which `streamBodyOf` names, is held to its stream body's content types in place
 * of JSON, and to the same origin.
 */
export function crossSiteCheck(
  publicBaseUrl: string,
  streamBodyOf: (c: Context<AppEnv>) => StreamBody | undefined,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!unchecked.has(c.req.method)) {
      const contentType = c.req.header('Content-Type');
      const stream = streamBodyOf(c);
      if (stream === undefined && !isJson(contentType)) {
        throw new NotAllowedError(notJsonMessage);
      }
      if (stream !== undefined && !acceptsContentType(stream.contentTypes, contentType)) {
        throw new NotAllowedError(notStreamTypeMessage);
      }
      if (!comesFrom(publicBaseUrl, c.req.header('Origin'), c.req.header('Sec-Fetch-Site'))) {
        throw new NotAllowedError(notOwnOriginMessage);
      }
    }
    await next();
  };
}
