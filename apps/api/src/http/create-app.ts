import type { ErrorEnvelope } from '@herstelcoach/shared';
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import { AppError, InvalidInputError, statusOf } from '../errors.ts';
import type { Log } from '../log.ts';
import { crossSiteCheck } from './cross-site-check.ts';
import { requestId } from './request-id.ts';
import { requestLog } from './request-log.ts';
import type { AppEnv, RegisteredRoute, RouteDefinition, RouteSet } from './routes.ts';

export type AppDependencies = {
  readonly config: Config;
  readonly db: Database;
  readonly log: Log;
  readonly routeSets: readonly RouteSet[];
};

const apiPrefix = '/api';

// Messages for developers, not for users: the web app shows a translated text chosen by the code.
const unexpectedMessage = 'An unexpected error occurred.';
const notFoundMessage = 'No route matches this request.';
const tooLargeMessage = 'The request body is larger than 100 kilobytes.';

const maxBodyBytes = 100 * 1024;

/** Stands in for a thrown value that is not an `Error`, which Hono would not pass to `onError`. */
class NonErrorThrown extends Error {
  constructor() {
    super('A value that is not an error was thrown.');
  }
}

/** Turns a value thrown further in that is not an `Error` into one, so that `onError` answers it. */
function errorsOnly(): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    try {
      await next();
    } catch (thrown) {
      throw thrown instanceof Error ? thrown : new NonErrorThrown();
    }
  };
}

// A code as PostgreSQL and Node.js give one (`23505`, `ECONNREFUSED`): short, and of capitals,
// digits and underscores only, so that nothing written by a person can pass as one.
const shortCode = /^[A-Z0-9_]{1,40}$/;

function codeOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('code' in value)) {
    return undefined;
  }
  return typeof value.code === 'string' && shortCode.test(value.code) ? value.code : undefined;
}

function envelope(code: ErrorEnvelope['error']['code'], message: string): ErrorEnvelope {
  return { error: { code, message } };
}

/**
 * The Hono app with the request id, the request log, the body limit, the cross-site request
 * check, every route set mounted under `/api`, and the one place errors and unmatched requests
 * are answered; and the list of registered routes.
 */
export function createApp(deps: AppDependencies): {
  app: Hono<AppEnv>;
  routes: readonly RegisteredRoute[];
} {
  const { config, db, log, routeSets } = deps;
  const definitions: RouteDefinition[] = routeSets.flatMap((set) => set.routes);
  const routes: RegisteredRoute[] = definitions.map(({ method, path, kind }) => ({
    method,
    path: `${apiPrefix}${path}`,
    kind,
  }));

  const app = new Hono<AppEnv>();
  app.use(requestId());
  app.use(requestLog(log, routes));
  app.use(errorsOnly());
  // A declared length is compared with the limit; a body sent without one is counted as it arrives.
  app.use(
    bodyLimit({
      maxSize: maxBodyBytes,
      onError: () => {
        throw new InvalidInputError(tooLargeMessage);
      },
    }),
  );
  app.use(crossSiteCheck(config.publicBaseUrl));

  for (const { method, path, handler } of definitions) {
    app.on(method, `${apiPrefix}${path}`, (c) => handler(c, { db }));
  }

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json(envelope(error.code, error.message), statusOf(error.code));
    }
    // The class and a short code, its own or that of the error it wraps; never the message: a
    // database error's message carries the statement and its values.
    const code = codeOf(error) ?? codeOf(error.cause);
    log({
      requestId: c.get('requestId'),
      error: error.constructor.name,
      ...(code === undefined ? {} : { code }),
    });
    return c.json(envelope('unexpected', unexpectedMessage), statusOf('unexpected'));
  });

  app.notFound((c) => c.json(envelope('not_found', notFoundMessage), statusOf('not_found')));

  return { app, routes };
}
