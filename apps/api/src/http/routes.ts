import type { Context } from 'hono';
import type { Database } from '../db/database.ts';

export type AppEnv = { Variables: { requestId: string } };

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RouteKind = 'public';

export type RouteDependencies = { readonly db: Database };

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
