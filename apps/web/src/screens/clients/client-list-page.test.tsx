import {
  accountStates,
  type ClientListResponse,
  type ClientRowOverview,
  createTranslator,
  type ErrorCode,
  type Language,
  type MeResponse,
} from '@herstelcoach/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientListAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { AlertIcon } from '../../ui/alert-icon.tsx';
import { dayWithYearOf } from '../client-home/when.ts';

const leakedMessage = 'A developer message that must never reach the screen';

function practitionerIn(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Sam Proef',
    role: 'practitioner',
    isOwner: false,
    language,
  };
}

const nothingOn: ClientRowOverview = { openItems: 0, signals: [], trajectory: null, next: null };

const twoClients: ClientListResponse = {
  clients: [
    {
      id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      name: 'Chris Cliënt',
      state: 'active',
      overview: {
        openItems: 2,
        signals: [{ kind: 'morePain' }],
        trajectory: { state: 'running', startDate: '2026-12-07', week: { number: 3, of: 13 } },
        next: null,
      },
    },
    {
      id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      name: 'Dana Nieuw',
      state: 'invited',
      overview: nothingOn,
    },
  ],
};

/**
 * The client list of a practitioner whose account is in `language`, for a browser that prefers the
 * other language, once the session is known; `t` gives the texts in the account's language.
 */
async function clientList(language: Language, ...answers: Answer[]) {
  return clientListAt('/clients', language, ...answers);
}

/** As `clientList`, opened at `address`. */
async function clientListAt(address: string, language: Language, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp(address, { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the client list', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in the account’s language %s, each client’s name and state, the name linked to their summary',
    async (language) => {
      const { main, fake, t } = await clientList(language, clientListAnswer(twoClients));

      expect(
        within(main).getByRole('heading', { level: 1, name: t('clients.heading') }),
      ).toBeVisible();
      const rows = await within(main).findAllByRole('listitem');
      expect(rows).toHaveLength(2);
      const [chris, dana] = rows as [HTMLElement, HTMLElement];
      expect(within(chris).getByRole('link', { name: 'Chris Cliënt' })).toHaveAttribute(
        'href',
        '/clients/0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      );
      expect(within(chris).getByText(t('accountStates.active'))).toBeVisible();
      expect(within(dana).getByRole('link', { name: 'Dana Nieuw' })).toHaveAttribute(
        'href',
        '/clients/7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      );
      expect(within(dana).getByText(t('accountStates.invited'))).toBeVisible();
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: '/api/clients', body: undefined },
      ]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'has a text of its own for every state of an account, in %s',
    (language) => {
      const { t } = createTranslator(language);

      const texts = accountStates.map((state) => t(`accountStates.${state}`));
      expect(new Set(texts).size).toBe(accountStates.length);
    },
  );

  it('opens a client’s summary from their name', async () => {
    const user = userEvent.setup();
    const { main, router } = await clientList('en', clientListAnswer(twoClients));

    await user.click(await within(main).findByRole('link', { name: 'Dana Nieuw' }));

    expect(router.state.location.pathname).toBe('/clients/7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b');
  });

  it('puts a client’s id in the address as one part of it, whatever it holds', async () => {
    const { main } = await clientList(
      'en',
      clientListAnswer({
        clients: [{ id: 'a/b?c#d', name: 'Eva Vreemd', state: 'active', overview: nothingOn }],
      }),
    );

    expect(await within(main).findByRole('link', { name: 'Eva Vreemd' })).toHaveAttribute(
      'href',
      '/clients/a%2Fb%3Fc%23d',
    );
  });

  it.each(['nl', 'en'] as const)(
    'says so, in %s, when the practitioner is on no client’s team',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer({ clients: [] }));

      expect(await within(main).findByText(t('clients.empty'))).toBeVisible();
      expect(within(main).queryByRole('list')).toBeNull();
    },
  );

  it('shows that the clients are being loaded, and no list, while the answer is awaited', async () => {
    const { main, t } = await clientList('nl', pendingAnswer);

    expect(await within(main).findByText(t('clients.loading'))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
    expect(within(main).queryByText(t('clients.empty'))).toBeNull();
    expect(within(main).queryByRole('group', { name: t('clients.filters') })).toBeNull();
  });

  it.each(['unexpected', 'not_allowed'] satisfies ErrorCode[])(
    'shows the text for %s, never the envelope’s message, and loads again on "try again"',
    async (code) => {
      const user = userEvent.setup();
      const { main, fake, t } = await clientList(
        'en',
        errorOf(code, leakedMessage),
        clientListAnswer(twoClients),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

      await user.click(within(main).getByRole('button', { name: t('clients.retry') }));

      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(requestsTo(fake).filter(({ path }) => path === '/api/clients')).toHaveLength(2);
    },
  );

  it('shows the text for unreachable when no answer came', async () => {
    const { main, t } = await clientList('en', noAnswer);

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
  });

  it('asks for the session again when it is over (not_signed_in), and the guard sends the person to sign in', async () => {
    const { router, fake } = await clientList('en', errorOf('not_signed_in'), signedOutAnswer);

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(2)).toEqual([
      { method: 'GET', path: '/api/clients', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the clients once where React runs effects twice, and shows what was answered', async () => {
    const me = practitionerIn('en');
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      meAnswer(me),
      clientListAnswer(twoClients),
      clientListAnswer({ clients: [] }),
    );
    renderApp('/clients', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
    expect(requestsTo(fake).filter(({ path }) => path === '/api/clients')).toHaveLength(1);
  });
});

/** A client list entry; `overview` as the shared schema has it, nothing on unless given. */
function entry(
  id: number,
  name: string,
  overview: Partial<ClientRowOverview> = {},
  state: ClientListResponse['clients'][number]['state'] = 'active',
): ClientListResponse['clients'][number] {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    name,
    state,
    overview: { ...nothingOn, ...overview },
  };
}

/**
 * Five clients, by name as the server answers them: three with open items (Anna, Chris, Eef),
 * two with a signal on (Anna, Chris), one in each state of a trajectory and one without.
 */
const practiceList: ClientListResponse = {
  clients: [
    entry(1, 'Anna Actief', {
      openItems: 2,
      signals: [{ kind: 'morePain' }],
      trajectory: { state: 'running', startDate: '2026-12-07', week: { number: 3, of: 13 } },
      next: { startDate: '2027-03-08' },
    }),
    entry(2, 'Bram Begint', {
      trajectory: { state: 'planned', startDate: '2027-01-04', week: null },
    }),
    entry(3, 'Chris Stil', {
      openItems: 1,
      signals: [
        { kind: 'nothingLogged', days: 9 },
        { kind: 'endDatePassed', endDate: '2026-12-10' },
      ],
      trajectory: { state: 'running', startDate: '2026-11-01', week: { number: 6, of: 6 } },
    }),
    entry(4, 'Dana Nieuw', {}, 'invited'),
    entry(5, 'Eef Klaar', {
      openItems: 1,
      trajectory: { state: 'ended', startDate: '2026-09-01', week: null },
    }),
  ],
};

/** The names of the rows shown, in their order. */
function namesIn(main: HTMLElement): string[] {
  return within(main)
    .getAllByRole('listitem')
    .map((row) => within(row).getAllByRole('link')[0]?.textContent ?? '');
}

/** The row of the client called `name`. */
function rowOf(main: HTMLElement, name: string): HTMLElement {
  const row = within(main).getByRole('link', { name }).closest('li');
  if (row === null) {
    throw new Error(`No row for ${name}`);
  }
  return row;
}

type Translate = ReturnType<typeof createTranslator>['t'];

function filtersIn(main: HTMLElement, t: Translate) {
  return within(main).getByRole('group', { name: t('clients.filters') });
}

/** The filter button of `filter`, its name its label and its count. */
function filterButton(
  main: HTMLElement,
  t: Translate,
  filter: 'all' | 'open' | 'attention',
  count: number,
) {
  return within(filtersIn(main, t)).getByRole('button', {
    name: `${t(`clients.filter.${filter}`)} ${count}`,
  });
}

describe('the client list’s filters', () => {
  it.each(['nl', 'en'] as const)(
    'offers All, Open items and Needs attention as one group, in %s, each with its count of the list, All chosen at first',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer(practiceList));
      await within(main).findAllByRole('listitem');

      const buttons = within(filtersIn(main, t)).getAllByRole('button');
      expect(buttons).toEqual([
        filterButton(main, t, 'all', 5),
        filterButton(main, t, 'open', 3),
        filterButton(main, t, 'attention', 2),
      ]);
      expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
        'true',
        'false',
        'false',
      ]);
      expect(namesIn(main)).toEqual([
        'Anna Actief',
        'Bram Begint',
        'Chris Stil',
        'Dana Nieuw',
        'Eef Klaar',
      ]);
    },
  );

  it.each([
    ['open', 3, ['Anna Actief', 'Chris Stil', 'Eef Klaar']],
    ['attention', 2, ['Anna Actief', 'Chris Stil']],
  ] as const)(
    'shows for the filter %s only its clients, by name, from the list it loaded, kept in the address by replacing it',
    async (filter, count, names) => {
      const user = userEvent.setup();
      const { main, fake, router, t } = await clientList('en', clientListAnswer(practiceList));
      await within(main).findAllByRole('listitem');

      await user.click(filterButton(main, t, filter, count));

      expect(namesIn(main)).toEqual(names);
      expect(within(filtersIn(main, t)).getAllByRole('button', { pressed: true })).toEqual([
        filterButton(main, t, filter, count),
      ]);
      expect([router.state.location.pathname, router.state.location.search]).toEqual([
        '/clients',
        `?filter=${filter}`,
      ]);
      expect(router.state.historyAction).toBe('REPLACE');
      expect(requestsTo(fake).filter(({ path }) => path === '/api/clients')).toHaveLength(1);
    },
  );

  it('takes the filter out of the address when All is chosen again', async () => {
    const user = userEvent.setup();
    const { main, router, t } = await clientListAt(
      '/clients?filter=open',
      'en',
      clientListAnswer(practiceList),
    );
    await within(main).findAllByRole('listitem');

    await user.click(filterButton(main, t, 'all', 5));

    expect(namesIn(main)).toHaveLength(5);
    expect([router.state.location.pathname, router.state.location.search]).toEqual([
      '/clients',
      '',
    ]);
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('opens with the filter its address holds chosen', async () => {
    const { main, t } = await clientListAt(
      '/clients?filter=attention',
      'en',
      clientListAnswer(practiceList),
    );

    await within(main).findAllByRole('listitem');
    expect(namesIn(main)).toEqual(['Anna Actief', 'Chris Stil']);
    expect(filterButton(main, t, 'attention', 2)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['an unknown filter', '/clients?filter=everything'],
    ['an empty filter', '/clients?filter='],
    ['a filter in capitals', '/clients?filter=OPEN'],
  ])('reads %s in its address as All', async (_case, address) => {
    const { main, t } = await clientListAt(address, 'en', clientListAnswer(practiceList));

    await within(main).findAllByRole('listitem');
    expect(namesIn(main)).toHaveLength(5);
    expect(filterButton(main, t, 'all', 5)).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['open', 'clients.noneOpen'],
    ['attention', 'clients.noneAttention'],
  ] as const)(
    'says so when no client is under the filter %s, with the filters still there',
    async (filter, key) => {
      const { main, t } = await clientListAt(
        `/clients?filter=${filter}`,
        'en',
        clientListAnswer({ clients: [entry(2, 'Bram Begint'), entry(4, 'Dana Nieuw')] }),
      );

      expect(await within(main).findByText(t(key))).toBeVisible();
      expect(within(main).queryByRole('list')).toBeNull();
      expect(within(filtersIn(main, t)).getAllByRole('button')).toEqual([
        filterButton(main, t, 'all', 2),
        filterButton(main, t, 'open', 0),
        filterButton(main, t, 'attention', 0),
      ]);
    },
  );

  it('offers no filters when the list holds no client', async () => {
    const { main, t } = await clientList('en', clientListAnswer({ clients: [] }));

    expect(await within(main).findByText(t('clients.empty'))).toBeVisible();
    expect(within(main).queryByRole('group', { name: t('clients.filters') })).toBeNull();
  });
});

describe('a row of the client list', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in %s, the number of open items as a badge, read out with what it counts, and none without one',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer(practiceList));
      await within(main).findAllByRole('listitem');

      const anna = rowOf(main, 'Anna Actief');
      expect(within(anna).getByText('2')).toBeVisible();
      expect(within(anna).getByText(t('clients.openItems', { count: 2 }))).toBeInTheDocument();
      const chris = rowOf(main, 'Chris Stil');
      expect(within(chris).getByText('1')).toBeVisible();
      expect(within(chris).getByText(t('clients.openItems', { count: 1 }))).toBeInTheDocument();
      // A row without open items holds its name, state and trajectory, and nothing more.
      expect(rowOf(main, 'Bram Begint').textContent).toBe(
        `Bram Begint${t('accountStates.active')}${t('clients.trajectory.planned', { date: dayWithYearOf('2027-01-04', language) })}`,
      );
      expect(rowOf(main, 'Dana Nieuw').textContent).toBe(`Dana Nieuw${t('accountStates.invited')}`);
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows, in %s, each signal on as a flag under the name, and none for a client without one',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer(practiceList));
      await within(main).findAllByRole('listitem');

      expect(
        within(rowOf(main, 'Anna Actief')).getByText(t('clients.signal.morePain')),
      ).toBeVisible();
      const chris = rowOf(main, 'Chris Stil');
      expect(
        within(chris).getByText(t('clients.signal.nothingLogged', { count: 9 })),
      ).toBeVisible();
      expect(within(chris).getByText(t('clients.signal.endDatePassed'))).toBeVisible();
      for (const name of ['Bram Begint', 'Dana Nieuw', 'Eef Klaar']) {
        const row = rowOf(main, name);
        expect(within(row).queryByText(t('clients.signal.morePain'))).toBeNull();
        expect(within(row).queryByText(t('clients.signal.endDatePassed'))).toBeNull();
      }
    },
  );

  it('draws each flag’s alert triangle as the shared AlertIcon, 14 pixels and hidden from screen readers', async () => {
    const { main, t } = await clientList('en', clientListAnswer(practiceList));
    await within(main).findAllByRole('listitem');
    const { container } = render(<AlertIcon size={14} />);
    const shared = container.querySelector('svg')?.outerHTML;

    const flags = [
      within(rowOf(main, 'Anna Actief')).getByText(t('clients.signal.morePain')),
      within(rowOf(main, 'Chris Stil')).getByText(t('clients.signal.nothingLogged', { count: 9 })),
      within(rowOf(main, 'Chris Stil')).getByText(t('clients.signal.endDatePassed')),
    ];
    for (const flag of flags) {
      const icons = flag.querySelectorAll('svg');
      expect(icons).toHaveLength(1);
      expect(icons[0]?.outerHTML).toBe(shared);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
      expect(icons[0]).toHaveAttribute('width', '14');
    }
  });

  it.each([
    ['nl', '1 dag niets gelogd', '2 dagen niets gelogd'],
    ['en', 'Nothing logged for 1 day', 'Nothing logged for 2 days'],
  ] as const)(
    'says "nothing logged" for one day in the singular and for more in the plural, in %s',
    async (language, one, two) => {
      const { main } = await clientList(
        language,
        clientListAnswer({
          clients: [
            entry(1, 'Anna Een', { signals: [{ kind: 'nothingLogged', days: 1 }] }),
            entry(2, 'Bram Twee', { signals: [{ kind: 'nothingLogged', days: 2 }] }),
          ],
        }),
      );
      await within(main).findAllByRole('listitem');

      expect(within(rowOf(main, 'Anna Een')).getByText(one)).toBeVisible();
      expect(within(rowOf(main, 'Bram Twee')).getByText(two)).toBeVisible();
    },
  );

  it('words a row in English as written here, its dates as the day, the date, the month and the year', async () => {
    const { main } = await clientList('en', clientListAnswer(practiceList));
    await within(main).findAllByRole('listitem');

    expect(rowOf(main, 'Anna Actief').textContent).toBe(
      'Anna ActiefActiveWeek 3 of 13Next from Monday, 8 March 2027More pain reported22 open items',
    );
    expect(rowOf(main, 'Bram Begint').textContent).toBe(
      'Bram BegintActiveStarts Monday, 4 January 2027',
    );
    expect(rowOf(main, 'Chris Stil').textContent).toBe(
      'Chris StilActiveWeek 6 of 6Nothing logged for 9 daysEnd date passed11 open item',
    );
    expect(rowOf(main, 'Eef Klaar').textContent).toBe(
      'Eef KlaarActiveTrajectory ended11 open item',
    );
  });

  it('shows no trajectory text, and no empty place for one, for a running trajectory without its week', async () => {
    const { main, t } = await clientList(
      'en',
      clientListAnswer({
        clients: [
          entry(1, 'Anna Actief', {
            trajectory: { state: 'running', startDate: '2026-12-07', week: null },
          }),
        ],
      }),
    );
    await within(main).findAllByRole('listitem');

    const row = rowOf(main, 'Anna Actief');
    expect(row.textContent).toBe(`Anna Actief${t('accountStates.active')}`);
    expect(row.querySelectorAll(':empty')).toHaveLength(0);
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, a next trajectory’s start day for a client with no current trajectory',
    async (language) => {
      const { main, t } = await clientList(
        language,
        clientListAnswer({
          clients: [entry(1, 'Anna Actief', { next: { startDate: '2027-03-08' } })],
        }),
      );
      await within(main).findAllByRole('listitem');

      expect(rowOf(main, 'Anna Actief').textContent).toBe(
        `Anna Actief${t('accountStates.active')}${t('clients.trajectory.next', { date: dayWithYearOf('2027-03-08', language) })}`,
      );
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows, in %s, the trajectory as its week while running, its start day while planned, ended once ended, and the next one’s start day',
    async (language) => {
      const { main, t } = await clientList(language, clientListAnswer(practiceList));
      await within(main).findAllByRole('listitem');

      const anna = rowOf(main, 'Anna Actief');
      expect(
        within(anna).getByText(t('clients.trajectory.running', { number: 3, of: 13 })),
      ).toBeVisible();
      expect(
        within(anna).getByText(
          t('clients.trajectory.next', { date: dayWithYearOf('2027-03-08', language) }),
        ),
      ).toBeVisible();
      expect(
        within(rowOf(main, 'Bram Begint')).getByText(
          t('clients.trajectory.planned', { date: dayWithYearOf('2027-01-04', language) }),
        ),
      ).toBeVisible();
      expect(
        within(rowOf(main, 'Chris Stil')).getByText(
          t('clients.trajectory.running', { number: 6, of: 6 }),
        ),
      ).toBeVisible();
      expect(
        within(rowOf(main, 'Eef Klaar')).getByText(t('clients.trajectory.ended')),
      ).toBeVisible();
      const dana = rowOf(main, 'Dana Nieuw');
      expect(within(dana).queryByText(t('clients.trajectory.ended'))).toBeNull();
      expect(dana.textContent).toBe(`Dana Nieuw${t('accountStates.invited')}`);
    },
  );
});
