import { createTranslator, type Language } from '@herstelcoach/shared';
import { render } from '@testing-library/react';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import { LanguageProvider } from '../src/language/language-provider.tsx';
import { routes } from '../src/router.tsx';
import { SessionProvider } from '../src/session/session-provider.tsx';

/**
 * Renders the app as `main.tsx` puts it together — language, session, routes — at `address`, for a
 * browser that prefers `preferred`. Returns the router, to read the address it ends at, and the
 * texts in the preferred language.
 */
export function renderApp(
  address: string,
  { preferred = 'nl', table = routes }: { preferred?: Language; table?: RouteObject[] } = {},
) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([preferred]);
  const router = createMemoryRouter(table, { initialEntries: [address] });
  render(
    <LanguageProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </LanguageProvider>,
  );
  return { router, t: createTranslator(preferred).t };
}
