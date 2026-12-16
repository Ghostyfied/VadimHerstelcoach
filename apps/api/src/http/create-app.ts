import type { ErrorEnvelope } from '@herstelcoach/shared';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AppError, InvalidInputError, statusOf } from '../errors.ts';
import { errorClass, errorCode } from '../log.ts';
import { crossSiteCheck } from './cross-site-check.ts';
import { requestId } from './request-id.ts';
import { requestLog } from './request-log.ts';
import type {
  AppEnv,
  PendingDependencies,
  RegisteredRoute,
  RouteDefinition,
  RouteDependencies,
  RouteSet,
  SignedInDependencies,
} from './routes.ts';
import { anySession, fullSession, pendingSession, sessionResolution } from './session.ts';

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
 * The route's own handler behind its gate: a route that is not public runs only for a session of
 * its kind, and is given the part of the dependencies its kind may hold, named one by one.
 */
function gated(
  route: RouteDefinition,
  deps: RouteDependencies,
): (c: Context<AppEnv>) => Response | Promise<Response> {
  const { db, identity, attempts, clock, mailer, background, log } = deps;
  // Every request of a kind is handed the same object, so each is frozen, with the settings: a
  // handler that wrote to one would change it for every later request.
  const config = Object.freeze({ ...deps.config });
  const signedIn: SignedInDependencies = Object.freeze({
    db,
    clock,
    mailer,
    background,
    config,
    log,
  });
  const pending: PendingDependencies = Object.freeze({ ...signedIn, attempts });
  switch (route.kind) {
    case 'public': {
      const all: RouteDependencies = Object.freeze({ ...pending, identity });
      return (c) => route.handler(c, all);
    }
    case 'full':
      return (c) => route.handler(c, signedIn, fullSession(c));
    case 'secondStep':
      return (c) => route.handler(c, pending, pendingSession(c, 'second_step'));
    case 'setup':
      return (c) => route.handler(c, pending, pendingSession(c, 'setup'));
    case 'anySession':
      return (c) => route.handler(c, signedIn, anySession(c));
  }
}

/**
 * The Hono app with the request id, `no-store` on every answer, the request log, the body limit,
 * the cross-site request check, session resolution, every route set mounted under `/api` behind
 * its gate, and the one place errors and unmatched requests are answered; and the list of
 * registered routes, an owner route marked with what it is for.
 */
export function createApp(deps: AppDependencies): {
  app: Hono<AppEnv>;
  routes: readonly RegisteredRoute[];
} {
  const { routeSets, ...routeDeps } = deps;
  const { config, log } = routeDeps;
  const definitions: RouteDefinition[] = routeSets.flatMap((set) => set.routes);
  const routes: RegisteredRoute[] = definitions.map((route) => ({
    method: route.method,
    path: `${apiPrefix}${route.path}`,
    kind: route.kind,
    ...('owner' in route ? { owner: route.owner } : {}),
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
  app.use(sessionResolution(routeDeps.identity, routeDeps.clock));

  for (const route of definitions) {
    app.on(route.method, `${apiPrefix}${route.path}`, gated(route, routeDeps));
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
