import { accountRoutes } from './accounts/account.routes.ts';
import { authRoutes } from './accounts/auth.routes.ts';
import { linksRoutes } from './accounts/links.routes.ts';
import { createApp } from './http/create-app.ts';
import { healthRoutes } from './http/health.routes.ts';
import type { RouteDependencies, RouteSet } from './http/routes.ts';
import { exercisesRoutes } from './library/exercises.routes.ts';
import { clientsRoutes } from './people/clients.routes.ts';
import { practitionersRoutes } from './people/practitioners.routes.ts';
import { teamOverviewRoutes } from './people/team-overview.routes.ts';

/** Every route set the server offers, in the order they are mounted. */
export const appRouteSets: readonly RouteSet[] = [
  healthRoutes,
  authRoutes,
  linksRoutes,
  accountRoutes,
  practitionersRoutes,
  clientsRoutes,
  teamOverviewRoutes,
  exercisesRoutes,
];

/** The server's app: `createApp` with every route set the server offers. */
export function buildApp(deps: RouteDependencies): ReturnType<typeof createApp> {
  return createApp({ ...deps, routeSets: appRouteSets });
}
