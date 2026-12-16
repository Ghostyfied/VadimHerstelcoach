/**
 * How many handlers `createApp` puts on every path before any route: the request id, the
 * `no-store` header, the request log, the guard that turns a thrown value that is not an error
 * into one, the time limit on a body, the body limit, the cross-site request check and session
 * resolution.
 */
const createAppMiddleware = 8;

type ReportedRoute = { method: string; path: string };

/**
 * The routes Hono itself reports for an app `createApp` made, after the middleware `createApp`
 * starts with. Nothing else is left out: a handler put on every path later is reported too, so
 * a comparison with the app's own list of registered routes fails on it.
 */
export function routesHonoReports(app: { routes: readonly ReportedRoute[] }): ReportedRoute[] {
  const middleware = app.routes.slice(0, createAppMiddleware);
  if (
    middleware.length !== createAppMiddleware ||
    !middleware.every((route) => route.method === 'ALL' && route.path === '/*')
  ) {
    throw new Error(
      `The app does not start with the ${createAppMiddleware} handlers createApp puts on every path.`,
    );
  }
  return app.routes.slice(createAppMiddleware).map(({ method, path }) => ({ method, path }));
}
