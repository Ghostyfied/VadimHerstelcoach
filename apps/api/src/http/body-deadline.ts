import { IncomingMessage, ServerResponse } from 'node:http';
import type { Context, MiddlewareHandler } from 'hono';
import { BodyTooSlowError } from '../errors.ts';
import type { AppEnv } from './routes.ts';

// A message for developers, not for users: the web app shows a translated text chosen by the code.
const tooSlowMessage = 'The request body did not arrive in time.';

/** The time a request has for its whole body, from its start: 30 seconds. */
export const defaultBodyDeadlineMs = 30_000;

type NodeExchange = { readonly incoming: IncomingMessage; readonly outgoing: ServerResponse };

/** The Node.js request and answer the adapter serves, which an in-process test request lacks. */
function nodeExchangeOf(env: unknown): NodeExchange | undefined {
  if (typeof env !== 'object' || env === null || !('incoming' in env) || !('outgoing' in env)) {
    return undefined;
  }
  const { incoming, outgoing } = env;
  return incoming instanceof IncomingMessage && outgoing instanceof ServerResponse
    ? { incoming, outgoing }
    : undefined;
}

/**
 * Ends a request whose body did not arrive in time, once its answer is written whole: the
 * connection closes, and a read of the body that is still waiting fails with `error` — also one
 * whose last bytes came in after the time — so that no handler goes on with the body.
 */
function endOnceAnswered({ incoming, outgoing }: NodeExchange, error: BodyTooSlowError): void {
  const end = () => incoming.destroy(error);
  if (outgoing.writableFinished) {
    end();
  } else {
    outgoing.once('finish', end);
  }
}

/**
 * Holds a request to `limitMs` for its whole body, from its start. What is timed is the request's
 * arrival as Node.js reports it on the incoming request (`complete`), not the handler: a request
 * whose body arrived in time is never cut off while its handler works, and a request without a
 * body has arrived whole with its head. A request not all arrived at the limit is answered with
 * `BodyTooSlowError` if it has no answer yet, and in any case ended once its answer is written:
 * the time runs on past an early answer, such as a 404 to a GET that goes on sending a body. Not
 * timed: a request answered by a stream route (`isStream`, from the same match the body limit
 * uses), and a request with no Node.js request behind it — an in-process test request. Nothing
 * waits for the timer: the request goes on at once, and the timer ends with the body's end, the
 * request's close or its connection's close, so that it never holds a request past its connection.
 */
export function bodyDeadline(
  limitMs: number,
  isStream: (c: Context<AppEnv>) => boolean,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const exchange = nodeExchangeOf(c.env);
    if (exchange === undefined || isStream(c)) {
      return next();
    }
    const { incoming } = exchange;
    const { socket } = incoming;
    let answering = true;
    let answerTooSlow: (error: BodyTooSlowError) => void = () => {};
    const late = new Promise<never>((_resolve, reject) => {
      answerTooSlow = reject;
    });
    const timer = setTimeout(() => {
      stop();
      if (incoming.complete) {
        return;
      }
      const error = new BodyTooSlowError(tooSlowMessage);
      if (answering) {
        answerTooSlow(error);
      }
      endOnceAnswered(exchange, error);
    }, limitMs);
    // Once the body has ended, or the request or its connection is gone, nothing is left to time.
    // The connection is watched apart from the request: when the adapter closes the connection of
    // a request answered before its body arrived, the request reports neither its end nor its
    // close. A connection serves many requests, so each one's listener goes when its timer stops.
    const stop = () => {
      clearTimeout(timer);
      incoming.off('end', stop);
      incoming.off('close', stop);
      socket.off('close', stop);
    };
    incoming.once('end', stop);
    incoming.once('close', stop);
    socket.once('close', stop);
    try {
      // After a too-slow answer `next()` is left running: its reads of the body fail once the
      // request is ended, so no handler finishes with the body.
      await Promise.race([next(), late]);
    } finally {
      answering = false;
      if (incoming.complete) {
        stop();
      }
    }
  };
}
