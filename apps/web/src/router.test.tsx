import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator, type MeResponse } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { isValidElement } from 'react';
import type { RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clientListAnswer,
  fakeApi,
  meAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../test-support/fake-api.ts';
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

/**
 * The address of every page of the table that sits under a guard asking for a session, with the
 * paths of the routes above it joined in front of its own.
 */
function guardedAddresses(table: RouteObject[], above = '', guarded = false): string[] {
  return table.flatMap((route) => {
    const element = isValidElement<{ status: SettledStatus }>(route.element) ? route.element : null;
    const under =
      guarded || (element?.type === RequireSession && element.props.status !== 'signed-out');
    const address = route.path === undefined ? above : `${above}/${route.path}`;
    const isPage =
      (route.index === true || route.path !== undefined) && route.children === undefined;
    return [
      ...(under && isPage ? [address === '' ? '/' : address] : []),
      ...guardedAddresses(route.children ?? [], address, under),
    ];
  });
}

// The one list of the addresses a person reaches only with a session. The browser tests open each
// of them signed out (`e2e/settings.spec.ts`), and read the list from the same file.
const protectedAddresses: string[] = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'e2e', 'protected-addresses.json'),
    'utf8',
  ),
);

describe('the pages under a guard for a session', () => {
  it('are found under a guard at any depth, with the paths above them, and not under the guard for signed-out people', () => {
    const table: RouteObject[] = [
      {
        element: <RequireSession status="full" />,
        children: [
          { index: true, element: null },
          {
            path: 'clients',
            children: [
              { index: true, element: null },
              { path: ':clientId', element: null },
              { path: ':clientId/notes', element: null },
            ],
          },
        ],
      },
      { path: 'open', children: [{ path: 'page', element: null }] },
      {
        element: <RequireSession status="signed-out" />,
        children: [{ path: 'sign-in', element: null }],
      },
    ];

    expect(guardedAddresses(table)).toEqual([
      '/',
      '/clients',
      '/clients/:clientId',
      '/clients/:clientId/notes',
    ]);
  });

  it('are, in the app’s route table, exactly the addresses the browser tests open signed out', () => {
    expect(guardedAddresses(routes).sort()).toEqual([...protectedAddresses].sort());
  });
});

describe('the route table', () => {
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

describe('the team’s training page', () => {
  it('is for practitioners: a client is sent to their home, and the training is never asked for', async () => {
    const clientId = '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e';
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer({
        id: clientId,
        name: 'Chris Cliënt',
        role: 'client',
        isOwner: false,
        language: 'en',
      }),
    );

    const { router } = renderApp(
      `/clients/${clientId}/trainings/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d`,
    );

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(requestsTo(fake).map(({ path }) => path)).not.toContainEqual(
      expect.stringContaining('/trainings/'),
    );
  });
});

describe('the practice settings', () => {
  const practitioner: MeResponse = {
    id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
    name: 'Kees Kracht',
    role: 'practitioner',
    isOwner: false,
    language: 'en',
  };

  it('are at /practice for the owner only: another practitioner is sent to the client list, and nothing is asked of them', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitioner),
      clientListAnswer({ clients: [] }),
    );

    const { router } = renderApp('/practice', { preferred: 'en' });

    await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
    expect(requestsTo(fake).map(({ path }) => path)).not.toContain('/api/practice-settings');
  });

  it('leave /settings the signed-in person’s own page, also for the owner', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer({ ...practitioner, isOwner: true }),
    );
    const { t } = createTranslator('en');

    renderApp('/settings', { preferred: 'en' });

    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('heading', { level: 1, name: t('settings.heading') }),
    ).toBeVisible();
    expect(within(main).queryByText(t('practiceSettings.inactivityDays'))).toBeNull();
    expect(requestsTo(fake).map(({ path }) => path)).not.toContain('/api/practice-settings');
  });
});
