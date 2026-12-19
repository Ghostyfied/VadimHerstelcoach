import { accountRoutes } from './accounts/account.routes.ts';
import { authRoutes } from './accounts/auth.routes.ts';
import { linksRoutes } from './accounts/links.routes.ts';
import { createApp } from './http/create-app.ts';
import { healthRoutes } from './http/health.routes.ts';
import type { RouteDependencies, RouteSet } from './http/routes.ts';
import { exercisesRoutes, type VideoParts } from './library/exercises.routes.ts';
import { videoFileRoutes } from './library/video-file.routes.ts';
import { overviewRoutes } from './overview/overview.routes.ts';
import { practiceSettingsRoutes } from './overview/practice-settings.routes.ts';
import { clientsRoutes } from './people/clients.routes.ts';
import { practitionersRoutes } from './people/practitioners.routes.ts';
import { teamOverviewRoutes } from './people/team-overview.routes.ts';
import { clientSchemaRoutes } from './training/client-schema.routes.ts';
import { meRoutes } from './training/me.routes.ts';
import { teamTrainingsRoutes } from './training/team-trainings.routes.ts';
import { trajectoriesRoutes } from './training/trajectories.routes.ts';

/**
 * What the server makes once for its app: every handler's dependencies, and the video parts, which
 * only the library's route sets are given.
 */
export type ServerDependencies = RouteDependencies & { readonly videoParts: VideoParts };

/** Every route set the server offers, in the order they are mounted, the library's on `videoParts`. */
export function appRouteSets(videoParts: VideoParts): readonly RouteSet[] {
  return [
    healthRoutes,
    authRoutes,
    linksRoutes,
    accountRoutes,
    practitionersRoutes,
    clientsRoutes,
    teamOverviewRoutes,
    exercisesRoutes(videoParts),
    videoFileRoutes(videoParts),
    clientSchemaRoutes,
    meRoutes,
    trajectoriesRoutes,
    teamTrainingsRoutes,
    practiceSettingsRoutes,
    overviewRoutes,
  ];
}

/** The server's app: `createApp` with every route set the server offers. */
export function buildApp(deps: ServerDependencies): ReturnType<typeof createApp> {
  const { videoParts, ...routeDeps } = deps;
  return createApp({ ...routeDeps, routeSets: appRouteSets(videoParts) });
}
