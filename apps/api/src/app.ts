import { type AppDependencies, createApp } from './http/create-app.ts';
import { healthRoutes } from './http/health.routes.ts';

/** The server's app: `createApp` with every route set the server offers. */
export function buildApp(deps: Omit<AppDependencies, 'routeSets'>): ReturnType<typeof createApp> {
  return createApp({ ...deps, routeSets: [healthRoutes] });
}
