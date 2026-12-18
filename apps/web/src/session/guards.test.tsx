import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MeResponse, TodayView } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isValidElement } from 'react';
import type { RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientListAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  quietClientPageAnswers,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  signedOutAnswer,
  teamOverviewAnswer,
  todayAnswer,
} from '../../test-support/fake-api.ts';
import { renderApp } from '../../test-support/render-app.tsx';
import { routes } from '../router.tsx';
import { type Audience, addressFor, isFor, RequireRole } from './guards.tsx';

const person: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: false,
  language: 'nl',
};

const people = {
  client: { ...person, name: 'Chris Cliënt', role: 'client' },
  practitioner: person,
  owner: { ...person, name: 'Olga Eigenaar', isOwner: true },
} satisfies Record<string, MeResponse>;

type Who = keyof typeof people;

/** The answers with which the session provider learns of each state. */
const answersFor: Record<'signed-out' | 'second-step' | 'setup' | 'full', Answer[]> = {
  'signed-out': [signedOutAnswer],
  'second-step': [sessionAnswer({ kind: 'second-step' })],
  setup: [sessionAnswer({ kind: 'setup' })],
  // The person is a practitioner, who is sent on to the client list, which asks for the clients.
  full: [sessionAnswer({ kind: 'full' }), meAnswer(person), clientListAnswer({ clients: [] })],
};

/**
 * A full session of `who`, and the answer of the start page they reach: the client list for a
 * practitioner, the client's own summary for a client.
 */
function fullSessionOf(who: Who): Answer[] {
  return [
    sessionAnswer({ kind: 'full' }),
    meAnswer(people[who]),
    ...(who === 'client'
      ? [
          todayAnswer(noSchemaToday),
          clientSummaryAnswer({ name: people.client.name, state: 'active', team: [] }),
        ]
      : [clientListAnswer({ clients: [] })]),
  ];
}

/** A client's today with no schema. */
const noSchemaToday: TodayView = {
  date: '2026-12-17',
  weekday: 4,
  schema: null,
  nextTrainingDate: null,
  updates: [],
  trajectory: runningTrajectory,
};

/**
 * The address of every page of the table that sits under a `RequireRole` for `audience`, at any
 * depth, with the paths of the routes above it joined in front of its own.
 */
function addressesFor(
  audience: Audience,
  table: RouteObject[],
  above = '',
  under = false,
): string[] {
  return table.flatMap((route) => {
    const element = isValidElement<{ audience: Audience }>(route.element) ? route.element : null;
    const inside = under || (element?.type === RequireRole && element.props.audience === audience);
    const address = route.path === undefined ? above : `${above}/${route.path}`;
    const isPage =
      (route.index === true || route.path !== undefined) && route.children === undefined;
    return [
      ...(inside && isPage ? [address === '' ? '/' : address] : []),
      ...addressesFor(audience, route.children ?? [], address, inside),
    ];
  });
}

/** `address` with an id in place of each of its parameters. */
function filledIn(address: string): string {
  return address.replace(/:[A-Za-z]+/g, '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4f');
}

// Every address a person reaches only with a session, the list the browser tests read too.
const protectedAddresses: string[] = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', '..', '..', 'e2e', 'protected-addresses.json'),
    'utf8',
  ),
);

// The pages of a full session open to every role, and those of the other kinds of session.
const forEveryRole = ['/', '/settings', '/setup', '/sign-in/code'];

const clientAddresses = addressesFor('client', routes);
const practitionerAddresses = addressesFor('practitioner', routes);
const ownerAddresses = addressesFor('owner', routes);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('addressFor', () => {
  it.each([
    ['signed-out', '/sign-in'],
    ['second-step', '/sign-in/code'],
    ['setup', '/setup'],
    ['full', '/'],
  ] as const)('sends a person whose session is %s to %s', (status, address) => {
    expect(addressFor(status)).toBe(address);
  });
});

describe('isFor', () => {
  it.each([
    ['client', 'client', true],
    ['client', 'practitioner', false],
    ['client', 'owner', false],
    ['practitioner', 'client', false],
    ['practitioner', 'practitioner', true],
    ['practitioner', 'owner', true],
    ['owner', 'client', false],
    ['owner', 'practitioner', false],
    ['owner', 'owner', true],
  ] as const)('shows a page for the %s to the %s: %s', (audience, who, shown) => {
    expect(isFor(audience, people[who])).toBe(shown);
  });

  it('shows no owner’s page to a client, whatever mark the answer holds', () => {
    expect(isFor('owner', { ...people.client, isOwner: true })).toBe(false);
  });
});

describe('the guards', () => {
  it.each([
    ['signed-out', '/', '/sign-in'],
    ['signed-out', '/sign-in/code', '/sign-in'],
    ['signed-out', '/sign-in', '/sign-in'],
    ['second-step', '/', '/sign-in/code'],
    ['second-step', '/sign-in', '/sign-in/code'],
    ['second-step', '/sign-in/code', '/sign-in/code'],
    ['setup', '/', '/setup'],
    ['setup', '/sign-in', '/setup'],
    ['setup', '/sign-in/code', '/setup'],
    ['full', '/sign-in', '/clients'],
    ['full', '/sign-in/code', '/clients'],
    ['full', '/', '/clients'],
  ] as const)('send a %s person from %s to %s', async (status, from, to) => {
    fakeApi(...answersFor[status]);

    const { router } = renderApp(from);

    await waitFor(() => expect(router.state.location.pathname).toBe(to));
  });

  it.each(['/', '/sign-in', '/sign-in/code'])(
    'show that the session is being checked at %s, and not the page, while the answer is awaited',
    (address) => {
      fakeApi(pendingAnswer);

      const { router, t } = renderApp(address);

      const main = screen.getByRole('main');
      expect(within(main).getByText(t('session.checking'))).toBeVisible();
      expect(within(main).queryByRole('heading')).toBeNull();
      expect(router.state.location.pathname).toBe(address);
    },
  );

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'show the error notice and "try again" when %s, and go on once an answer comes',
    async (_, failure, code) => {
      const user = userEvent.setup();
      const fake = fakeApi(failure, signedOutAnswer);
      const { router, t } = renderApp('/');

      const main = await screen.findByRole('main');
      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(router.state.location.pathname).toBe('/');

      await user.click(within(main).getByRole('button', { name: t('session.retry') }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
      expect(fake).toHaveBeenCalledTimes(2);
    },
  );

  it('leave the not-found page to anyone', async () => {
    fakeApi(...answersFor.full);

    const { router, t } = renderApp('/no-such-page');

    expect(await screen.findByRole('heading', { name: t('notFound.heading') })).toBeVisible();
    expect(router.state.location.pathname).toBe('/no-such-page');
  });
});

describe('the guards by role', () => {
  it('show a client the client home screen at /, with no client list', async () => {
    const fake = fakeApi(...fullSessionOf('client'));

    const { router, t } = renderApp('/');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: t('home.greeting', { name: people.client.name }),
      }),
    ).toBeVisible();
    expect(await screen.findByText(t('home.noTeam'))).toBeVisible();
    expect(await screen.findByText(t('today.noSchema'))).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/me',
      '/api/me/today',
      `/api/clients/${people.client.id}`,
    ]);
  });

  it.each(clientAddresses)('leave a client at %s, which is for clients', async (address) => {
    const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(people.client), pendingAnswer);

    const { router } = renderApp(filledIn(address));

    await waitFor(() => expect(requestsTo(fake)).toHaveLength(3));
    expect(router.state.location.pathname).toBe(filledIn(address));
    // The page asked for what it shows; the client's home, which asks for today, was not shown.
    expect(requestsTo(fake).map(({ path }) => path)).not.toContain('/api/me/today');
  });

  it.each(
    clientAddresses.flatMap((address) => [
      ['practitioner', address] as const,
      ['owner', address] as const,
    ]),
  )(
    'send a %s from %s, which is for clients, to the client list, never opening it',
    async (who, address) => {
      const fake = fakeApi(...fullSessionOf(who));

      const { router } = renderApp(filledIn(address));

      await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
      await waitFor(() => expect(requestsTo(fake)).toHaveLength(3));
      expect(requestsTo(fake).map(({ path }) => path)).toEqual([
        '/api/auth/session',
        '/api/me',
        '/api/clients',
      ]);
    },
  );

  it('find the pages under a role’s guard at any depth, with the paths above them, and a group inside another under both', () => {
    const table: RouteObject[] = [
      { index: true, element: null },
      {
        element: <RequireRole audience="practitioner" />,
        children: [
          { path: 'clients', children: [{ path: ':clientId', element: null }] },
          {
            element: <RequireRole audience="owner" />,
            children: [{ path: 'practitioners', element: null }],
          },
        ],
      },
      { path: 'settings', element: null },
    ];

    expect(addressesFor('practitioner', table)).toEqual(['/clients/:clientId', '/practitioners']);
    expect(addressesFor('owner', table)).toEqual(['/practitioners']);
    expect(addressesFor('client', table)).toEqual([]);
  });

  it('keep every page that needs a full session under the clients’ or the practitioners’ guard, but for those open to every role', () => {
    expect([...practitionerAddresses].sort()).toEqual(
      protectedAddresses
        .filter((address) => !forEveryRole.includes(address) && !clientAddresses.includes(address))
        .sort(),
    );
    expect([...clientAddresses].sort()).toEqual(
      ['/training/:workoutKey', '/trainings', '/trainings/:id'].sort(),
    );
    expect(protectedAddresses).toEqual(expect.arrayContaining(clientAddresses));
    expect(ownerAddresses.length).toBeGreaterThan(0);
    expect(practitionerAddresses).toEqual(expect.arrayContaining(ownerAddresses));
  });

  it.each(practitionerAddresses)(
    'send a client from %s, which is for practitioners, to their home',
    async (address) => {
      fakeApi(...fullSessionOf('client'));

      const { router } = renderApp(filledIn(address));

      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    },
  );

  it.each(ownerAddresses)(
    'send a practitioner from %s, which is for the owner, to the client list',
    async (address) => {
      fakeApi(...fullSessionOf('practitioner'));

      const { router } = renderApp(filledIn(address));

      await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
    },
  );

  it.each(['practitioner', 'owner'] as const)(
    'leave a %s at a client’s summary, inside the signed-in layout',
    async (who) => {
      const address = '/clients/3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4f';
      const fake = fakeApi(
        sessionAnswer({ kind: 'full' }),
        meAnswer(people[who]),
        clientSummaryAnswer({ name: 'Chris Cliënt', state: 'active', team: [] }),
        ...quietClientPageAnswers(),
      );

      const { router, t } = renderApp(address);

      const main = await screen.findByRole('main');
      expect(
        await within(main).findByRole('heading', { level: 1, name: 'Chris Cliënt' }),
      ).toBeVisible();
      expect(screen.getByRole('navigation', { name: t('rail.label') })).toBeVisible();
      expect(router.state.location.pathname).toBe(address);
      expect(requestsTo(fake)[2]?.path).toBe(`/api${address}`);
    },
  );

  it('leave the owner at the team overview, inside the signed-in layout', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(people.owner),
      teamOverviewAnswer({ clients: [] }),
    );

    const { router, t } = renderApp('/team-overview');

    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('heading', { level: 1, name: t('teamOverview.heading') }),
    ).toBeVisible();
    expect(within(screen.getByRole('banner')).getByText(people.owner.name)).toBeVisible();
    expect(screen.getByRole('navigation', { name: t('rail.label') })).toBeVisible();
    expect(router.state.location.pathname).toBe('/team-overview');
    expect(requestsTo(fake).at(-1)?.path).toBe('/api/team-overview');
  });
});
