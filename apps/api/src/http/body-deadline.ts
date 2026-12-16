import { IncomingMessage } from 'node:http';
import type { Context, MiddlewareHandler } from 'hono';
import { BodyTooSlowError } from '../errors.ts';
import type { AppEnv } from './routes.ts';

// A message for developers, not for users: the web app shows a translated text chosen by the code.
const tooSlowMessage = 'The request body did not arrive in time.';

/** The time a request has for its whole body, from its start: 30 seconds. */
export const defaultBodyDeadlineMs = 30_000;

/** The Node.js request the adapter serves, which an in-process test request does not have. */
function incomingOf(env: unknown): IncomingMessage | undefined {
  if (typeof env !== 'object' || env === null || !('incoming' in env)) {
    return undefined;
  }
  return env.incoming instanceof IncomingMessage ? env.incoming : undefined;
}

/**
 * Answers a request that has not all arrived `limitMs` after it began with `BodyTooSlowError`.
 * What is timed is the request's arrival as Node.js reports it on the incoming request
 * (`complete`), not the handler: a request whose body arrived in time is never cut off while its
 * handler works, and a request without a body has arrived whole with its head. Not timed: a
 * request answered by a stream route (`isStream`, from the same match the body limit uses), and a
 * request with no Node.js request behind it — an in-process test request. Nothing waits for the
 * timer: the request goes on at once, and the timer ends with the answer, the body's end or the
 * request's close.
 */
export function bodyDeadline(
  limitMs: number,
  isStream: (c: Context<AppEnv>) => boolean,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const incoming = incomingOf(c.env);
    if (incoming === undefined || isStream(c)) {
      return next();
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        if (!incoming.complete) {
          reject(new BodyTooSlowError(tooSlowMessage));
        }
      }, limitMs);
    });
    // Once the body has ended or the request is gone, nothing is left to time.
    const stop = () => clearTimeout(timer);
    incoming.once('end', stop);
    incoming.once('close', stop);
    try {
      await Promise.race([next(), late]);
    } finally {
      stop();
      incoming.off('end', stop);
      incoming.off('close', stop);
    }
  };
}
