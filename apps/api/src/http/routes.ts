import type { Context } from 'hono';
import type { Actor } from '../access/actor.ts';
import type { Background } from '../background.ts';
import type { Clock } from '../clock.ts';
import type { Config } from '../config.ts';
import type { AttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import type { Identity } from '../db/identity.ts';
import type { Log } from '../log.ts';
import type { Mailer } from '../mail/mailer.ts';
import type { PendingSession, ResolvedSession } from './session.ts';

export type AppEnv = { Variables: { requestId: string; session: ResolvedSession } };

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * The session a route accepts: none needed (`public`), a full one (`full`), only a second-step
 * or only a setup session (`secondStep`, `setup`), or any of the three (`anySession`).
 */
export type RouteKind = 'public' | 'full' | 'secondStep' | 'setup' | 'anySession';

/**
 * The settings a handler is given: what a rule or a link needs. Not the database's address or
 * the mail server's password, which only `server.ts` uses.
 */
export type HandlerSettings = Pick<
  Config,
  'appEnv' | 'publicBaseUrl' | 'secondStepKey' | 'addressHashKey'
>;

/**
 * What a public handler is given: made once, in `server.ts`, and passed through `buildApp`. The
 * handlers of the other kinds are given a part of it.
 */
export type RouteDependencies = {
  readonly db: Database;
  readonly identity: Identity;
  readonly attempts: AttemptStore;
  readonly clock: Clock;
  readonly mailer: Mailer;
  readonly background: Background;
  readonly config: HandlerSettings;
  readonly log: Log;
};

/**
 * What a handler of a second-step or setup route is given: no identity lookups, which only the
 * routes before sign-in need; the attempt store stays, for the codes those routes count.
 */
export type PendingDependencies = Omit<RouteDependencies, 'identity'>;

/** What a handler of a full or any-session route is given: no identity lookups, no attempt store. */
export type SignedInDependencies = Omit<RouteDependencies, 'identity' | 'attempts'>;

type Answer = Response | Promise<Response>;

export type RouteHandler = (c: Context<AppEnv>, deps: RouteDependencies) => Answer;
export type FullHandler = (c: Context<AppEnv>, deps: SignedInDependencies, actor: Actor) => Answer;
export type PendingHandler = (
  c: Context<AppEnv>,
  deps: PendingDependencies,
  pending: PendingSession,
) => Answer;
export type AnySessionHandler = (
  c: Context<AppEnv>,
  deps: SignedInDependencies,
  session: Actor | PendingSession,
) => Answer;

type Route<Kind extends RouteKind, Handler> = {
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly kind: Kind;
  readonly handler: Handler;
};

export type RouteDefinition =
  | Route<'public', RouteHandler>
  | Route<'full', FullHandler>
  | Route<'secondStep' | 'setup', PendingHandler>
  | Route<'anySession', AnySessionHandler>;

/** A route as `createApp` registered it, with its full path under `/api`. */
export type RegisteredRoute = {
  readonly method: HttpMethod;
  readonly path: string;
  readonly kind: RouteKind;
};

type Path = `/${string}`;

export type RouteSet = {
  readonly routes: readonly RouteDefinition[];
  public(method: HttpMethod, path: Path, handler: RouteHandler): RouteSet;
  full(method: HttpMethod, path: Path, handler: FullHandler): RouteSet;
  secondStep(method: HttpMethod, path: Path, handler: PendingHandler): RouteSet;
  setup(method: HttpMethod, path: Path, handler: PendingHandler): RouteSet;
  anySession(method: HttpMethod, path: Path, handler: AnySessionHandler): RouteSet;
};

/**
 * A set of routes, each recorded with the kind of session it accepts. `createApp` mounts the set
 * under `/api`; a route reaches the app no other way, and a route that is not public is answered
 * `not_signed_in` before its handler runs unless the request's session is of its kind.
 *
 * A GET route changes nothing: the cross-site request check lets GET and HEAD through and holds
 * every other method to its rule, so a GET that changed something could be called from any site.
 */
export function defineRoutes(): RouteSet {
  const routes: RouteDefinition[] = [];
  const set: RouteSet = {
    routes,
    public(method, path, handler) {
      routes.push({ method, path, kind: 'public', handler });
      return set;
    },
    full(method, path, handler) {
      routes.push({ method, path, kind: 'full', handler });
      return set;
    },
    secondStep(method, path, handler) {
      routes.push({ method, path, kind: 'secondStep', handler });
      return set;
    },
    setup(method, path, handler) {
      routes.push({ method, path, kind: 'setup', handler });
      return set;
    },
    anySession(method, path, handler) {
      routes.push({ method, path, kind: 'anySession', handler });
      return set;
    },
  };
  return set;
}
