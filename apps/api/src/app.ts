import { createApp } from './http/create-app.ts';
import { healthRoutes } from './http/health.routes.ts';
import type { RouteDependencies } from './http/routes.ts';

/** The server's app: `createApp` with every route set the server offers. */
export function buildApp(deps: RouteDependencies): ReturnType<typeof createApp> {
  return createApp({ ...deps, routeSets: [healthRoutes] });
}
