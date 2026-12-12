import { screen, within } from '@testing-library/react';
import type { RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, signedOutAnswer } from '../test-support/fake-api.ts';
import { renderApp } from '../test-support/render-app.tsx';
import { routes } from './router.tsx';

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

describe('the route table', () => {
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
