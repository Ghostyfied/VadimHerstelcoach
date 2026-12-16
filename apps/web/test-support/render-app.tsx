import { createTranslator, type Language } from '@herstelcoach/shared';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, type InitialEntry, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import { routes } from '../src/router.tsx';
import { SessionProvider } from '../src/session/session-provider.tsx';

/**
 * Renders the app as `main.tsx` puts it together — the session, which holds the language, and the
 * routes — at `address`, with the history state a link handed it when given as a location, for a
 * browser that prefers `preferred`. Returns the router, to read the address it ends at, and the
 * texts in the preferred language. With `strict`, inside React's `StrictMode` as `main.tsx` has
 * it: in development every effect then runs twice as a component mounts, which the built app the
 * browser tests open never does.
 */
export function renderApp(
  address: InitialEntry,
  {
    preferred = 'nl',
    table = routes,
    strict = false,
  }: { preferred?: Language; table?: RouteObject[]; strict?: boolean } = {},
) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([preferred]);
  const router = createMemoryRouter(table, { initialEntries: [address] });
  const app = (
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  );
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  return { router, t: createTranslator(preferred).t };
}
