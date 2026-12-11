import type { Context } from 'hono';
import type { Background } from '../background.ts';
import type { Clock } from '../clock.ts';
import type { Config } from '../config.ts';
import type { AttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import type { Identity } from '../db/identity.ts';
import type { Log } from '../log.ts';
import type { Mailer } from '../mail/mailer.ts';

export type AppEnv = { Variables: { requestId: string } };

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RouteKind = 'public';

/**
 * The settings a handler is given: what a rule or a link needs. Not the database's address or
 * the mail server's password, which only `server.ts` uses.
 */
export type HandlerSettings = Pick<
  Config,
  'appEnv' | 'publicBaseUrl' | 'secondStepKey' | 'addressHashKey'
>;

/** What every handler is given: made once, in `server.ts`, and passed through `buildApp`. */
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

export type RouteHandler = (
  c: Context<AppEnv>,
  deps: RouteDependencies,
) => Response | Promise<Response>;

export type RouteDefinition = {
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly kind: RouteKind;
  readonly handler: RouteHandler;
};

/** A route as `createApp` registered it, with its full path under `/api`. */
export type RegisteredRoute = {
  readonly method: HttpMethod;
  readonly path: string;
  readonly kind: RouteKind;
};

export type RouteSet = {
  readonly routes: readonly RouteDefinition[];
  public(method: HttpMethod, path: `/${string}`, handler: RouteHandler): RouteSet;
};

/**
 * A set of routes, each recorded with the kind of caller it accepts. `createApp` mounts the set
 * under `/api`; a route reaches the app no other way.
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
  };
  return set;
}
