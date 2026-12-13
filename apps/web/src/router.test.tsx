import { screen, within } from '@testing-library/react';
import { isValidElement } from 'react';
import type { RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, signedOutAnswer } from '../test-support/fake-api.ts';
import { renderApp } from '../test-support/render-app.tsx';
import { routes } from './router.tsx';
import { RequireSession, type SettledStatus } from './session/guards.tsx';

const thrownMessage = 'A thrown error’s own message';

/** The route table with one more page beside those under each route that holds an error boundary. */
function withPageUnderTheBoundary(table: RouteObject[], page: RouteObject): RouteObject[] {
  return table.map((route): RouteObject => {
    if (route.index === true) {
      return route;
    }
    if (route.errorElement !== undefined) {
      return { ...route, children: [page, ...(route.children ?? [])] };
    }
    return { ...route, children: route.children && withPageUnderTheBoundary(route.children, page) };
  });
}

function throwingPage(): never {
  throw new Error(thrownMessage);
}

beforeEach(() => {
  localStorage.clear();
  fakeApi(signedOutAnswer);
  // React and the router report a thrown error on the console; the test reads the page instead.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Each page of the table, by its address, with the status its guard asks for, or none. */
function addressesOf(
  table: RouteObject[],
  guard: SettledStatus | null = null,
): Array<[string, SettledStatus | null]> {
  return table.flatMap((route): Array<[string, SettledStatus | null]> => {
    const element = isValidElement<{ status: SettledStatus }>(route.element) ? route.element : null;
    const inner = element?.type === RequireSession ? element.props.status : guard;
    if (route.index === true) {
      return [['/', inner]];
    }
    if (route.path !== undefined) {
      return [[`/${route.path}`, inner]];
    }
    return addressesOf(route.children ?? [], inner);
  });
}

// The addresses the browser tests open, signed out, to see each send the person to sign in
// (`e2e/settings.spec.ts`); a page added under a guard for a session joins both lists.
const protectedAddresses = ['/', '/settings', '/setup', '/sign-in/code'];

describe('the route table', () => {
  it('has exactly these addresses under a guard for a session, and every other page open without one', () => {
    const addresses = addressesOf(routes);

    expect(
      addresses
        .filter(([, guard]) => guard !== null && guard !== 'signed-out')
        .map(([address]) => address)
        .sort(),
    ).toEqual(protectedAddresses);
    expect(
      addresses
        .filter(([, guard]) => guard === null || guard === 'signed-out')
        .map(([address]) => address)
        .sort(),
    ).toEqual([
      '/*',
      '/forgot-password',
      '/invitation',
      '/reset-password',
      '/setup-link',
      '/sign-in',
    ]);
  });

  it.each(protectedAddresses)(
    'sends a person who is not signed in from %s to sign in',
    async (address) => {
      const { router, t } = renderApp(address);

      // The signed-in pages have a layout of their own, so the page's main region is replaced.
      expect(
        await screen.findByRole('heading', { level: 1, name: t('signIn.heading') }),
      ).toBeVisible();
      expect(router.state.location.pathname).toBe('/sign-in');
    },
  );

  it.each([
    ['its loader', { path: 'throws', loader: throwingPage, element: null }],
    ['its rendering', { path: 'throws', Component: throwingPage }],
  ] satisfies Array<[string, RouteObject]>)(
    'shows the error notice for unexpected inside the layout when a page throws in %s',
    async (_, page) => {
      const { t } = renderApp('/throws', {
        preferred: 'en',
        table: withPageUnderTheBoundary(routes, page),
      });

      const main = await screen.findByRole('main');
      expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
      expect(within(screen.getByRole('banner')).getByText(t('app.title'))).toBeVisible();
      expect(screen.queryByText(thrownMessage, { exact: false })).toBeNull();
    },
  );
});
