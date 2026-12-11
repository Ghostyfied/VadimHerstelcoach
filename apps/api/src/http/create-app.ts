import type { ErrorEnvelope } from '@herstelcoach/shared';
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AppError, InvalidInputError, statusOf } from '../errors.ts';
import { errorClass, errorCode } from '../log.ts';
import { crossSiteCheck } from './cross-site-check.ts';
import { requestId } from './request-id.ts';
import { requestLog } from './request-log.ts';
import type {
  AppEnv,
  RegisteredRoute,
  RouteDefinition,
  RouteDependencies,
  RouteSet,
} from './routes.ts';

export type AppDependencies = RouteDependencies & { readonly routeSets: readonly RouteSet[] };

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

/**
 * Marks every answer `Cache-Control: no-store` once there is one, whoever made it — a handler,
 * `onError` or `notFound` — over any value a handler set: an answer may hold a person's data.
 */
function noStore(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  };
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

function envelope(code: ErrorEnvelope['error']['code'], message: string): ErrorEnvelope {
  return { error: { code, message } };
}

/**
 * The Hono app with the request id, `no-store` on every answer, the request log, the body limit,
 * the cross-site request check, every route set mounted under `/api`, and the one place errors and unmatched requests
 * are answered; and the list of registered routes.
 */
export function createApp(deps: AppDependencies): {
  app: Hono<AppEnv>;
  routes: readonly RegisteredRoute[];
} {
  const { routeSets, ...routeDeps } = deps;
  const { config, log } = routeDeps;
  const definitions: RouteDefinition[] = routeSets.flatMap((set) => set.routes);
  const routes: RegisteredRoute[] = definitions.map(({ method, path, kind }) => ({
    method,
    path: `${apiPrefix}${path}`,
    kind,
  }));

  const app = new Hono<AppEnv>();
  app.use(requestId());
  app.use(noStore());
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
    app.on(method, `${apiPrefix}${path}`, (c) => handler(c, routeDeps));
  }

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json(envelope(error.code, error.message), statusOf(error.code));
    }
    // The class and a short code, its own or that of the error it wraps; never the message: a
    // database error's message carries the statement and its values.
    const code = errorCode(error) ?? errorCode(error.cause);
    log({
      requestId: c.get('requestId'),
      error: errorClass(error),
      ...(code === undefined ? {} : { code }),
    });
    return c.json(envelope('unexpected', unexpectedMessage), statusOf('unexpected'));
  });

  app.notFound((c) => c.json(envelope('not_found', notFoundMessage), statusOf('not_found')));

  return { app, routes };
}
