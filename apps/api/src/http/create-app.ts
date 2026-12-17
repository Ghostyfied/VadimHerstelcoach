import type { ErrorEnvelope } from '@herstelcoach/shared';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';
import { AppError, BodyTooSlowError, InvalidInputError, statusOf } from '../errors.ts';
import { errorClass, errorCode } from '../log.ts';
import { bodyDeadline, defaultBodyDeadlineMs } from './body-deadline.ts';
import { crossSiteCheck } from './cross-site-check.ts';
import { requestId } from './request-id.ts';
import { requestLog } from './request-log.ts';
import {
  type AppEnv,
  checkedStreamBody,
  type PendingDependencies,
  type RegisteredRoute,
  type RouteDefinition,
  type RouteDependencies,
  type RouteSet,
  type SignedInDependencies,
  type StreamBody,
} from './routes.ts';
import { anySession, fullSession, pendingSession, sessionResolution } from './session.ts';

export type AppDependencies = RouteDependencies & {
  readonly routeSets: readonly RouteSet[];
  /** The time a request has for its whole body; 30 seconds unless a test gives a shorter one. */
  readonly bodyDeadlineMs?: number;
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
 * The Hono app with the request id, `no-store` on every answer, the request log, the time limit
 * on a body (`bodyDeadlineMs`, 30 seconds unless given), the body limit, the cross-site request
 * check, session resolution, every route set mounted under `/api` behind its gate, and the one
 * place errors and unmatched requests are answered; and the list of registered routes, an owner
 * route marked with what it is for, a stream route with its stream body.
 *
 * A request Hono answers with a stream route is held neither to the time limit on a body nor to
 * the body limit, and is held by the cross-site request check to the route's content types in
 * place of JSON; its body is left unread for the handler. Every other request, the same path with
 * another method included, is held to the time limit, the body limit and JSON. A stream route is held again to the rules `fullStream` holds it to (`checkedStreamBody`),
 * and `createApp` throws for one that breaks them, so a route set built by hand gets no further.
 */
export function createApp(deps: AppDependencies): {
  app: Hono<AppEnv>;
  routes: readonly RegisteredRoute[];
} {
  const { routeSets, bodyDeadlineMs = defaultBodyDeadlineMs, ...routeDeps } = deps;
  const { config, log } = routeDeps;
  // A route set may be built by hand, past `fullStream`: each stream route is held again to its
  // rules, and its stream body replaced with the checked, frozen copy.
  const definitions: RouteDefinition[] = routeSets
    .flatMap((set) => set.routes)
    .map((route) =>
      'streamBody' in route
        ? { ...route, streamBody: checkedStreamBody(route.method, route.kind, route.streamBody) }
        : route,
    );
  const routes: RegisteredRoute[] = definitions.map((route) => ({
    method: route.method,
    path: `${apiPrefix}${route.path}`,
    kind: route.kind,
    ...('owner' in route ? { owner: route.owner } : {}),
    ...('streamBody' in route ? { streamBody: route.streamBody } : {}),
  }));

  // The handler of each registered route, and the stream body of each stream route's handler.
  const routeHandlers = new Set<unknown>();
  const streamBodies = new Map<unknown, StreamBody>();
  // The stream body of the route that answers the request, if that is a stream route: the first
  // registered route among those Hono matched, which is the one Hono runs.
  const streamBodyOf = (c: Context<AppEnv>): StreamBody | undefined => {
    const answering = matchedRoutes(c).find(({ handler }) => routeHandlers.has(handler));
    return answering === undefined ? undefined : streamBodies.get(answering.handler);
  };

  const app = new Hono<AppEnv>();
  app.use(requestId());
  app.use(noStore());
  app.use(requestLog(log, routes));
  app.use(errorsOnly());
  app.use(bodyDeadline(bodyDeadlineMs, (c) => streamBodyOf(c) !== undefined));
  // A declared length is compared with the limit; a body sent without one is counted as it arrives.
  const limitBody = bodyLimit({
    maxSize: maxBodyBytes,
    onError: () => {
      throw new InvalidInputError(tooLargeMessage);
    },
  });
  app.use((c, next) => (streamBodyOf(c) === undefined ? limitBody(c, next) : next()));
  app.use(crossSiteCheck(config.publicBaseUrl, streamBodyOf));
  app.use(sessionResolution(routeDeps.identity, routeDeps.clock));

  for (const route of definitions) {
    const handler = gated(route, routeDeps);
    routeHandlers.add(handler);
    if ('streamBody' in route) {
      streamBodies.set(handler, route.streamBody);
    }
    app.on(route.method, `${apiPrefix}${route.path}`, handler);
  }

  app.onError((error, c) => {
    // A stream route's body is not read once it is refused: the connection ends with the answer,
    // whichever step refused it.
    if (streamBodyOf(c) !== undefined) {
      c.header('Connection', 'close');
    }
    if (error instanceof AppError) {
      // The rest of a body that came too slowly is not waited for: the connection ends here.
      if (error instanceof BodyTooSlowError) {
        c.header('Connection', 'close');
      }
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
