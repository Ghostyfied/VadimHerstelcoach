import {
  type ClientSummaryResponse,
  createTranslator,
  type ErrorCode,
  type Language,
  type MeResponse,
  roleLabels,
  type TodayView,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  signedOutAnswer,
  todayAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e';

function clientIn(language: Language, id = clientId): MeResponse {
  return { id, name: 'Chris Cliënt', role: 'client', isOwner: false, language };
}

const team: ClientSummaryResponse = {
  name: 'Chris Cliënt',
  state: 'active',
  team: [
    {
      id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      name: 'Pim Fysio',
      roleLabel: 'physio',
      active: true,
    },
    {
      id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      name: 'Kees Kracht',
      roleLabel: 'strength_trainer',
      active: false,
    },
  ],
};

/** A client's today with no schema; the today screen's own states are tested beside it. */
const noSchemaToday: TodayView = {
  date: '2026-12-17',
  weekday: 4,
  schema: null,
  nextTrainingDate: null,
  updates: [],
  trajectory: runningTrajectory,
};

const todayPath = '/api/me/today';

/**
 * The start page of a client whose account is in `language`, for a browser that prefers the other
 * language, once the session is known and today is answered, with no schema; `answers` answer the
 * requests after those. `t` gives the texts in the account's language.
 */
async function clientHome(language: Language, me: MeResponse, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(me),
    todayAnswer(noSchemaToday),
    ...answers,
  );
  const { router } = renderApp('/', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the client home screen', () => {
  it.each(['nl', 'en'] as const)(
    'greets the client by name and shows their team, each member’s name and role label, a member who is not active shown as such, in %s',
    async (language) => {
      const { main, fake, router, t } = await clientHome(
        language,
        clientIn(language),
        clientSummaryAnswer(team),
      );

      expect(
        within(main).getByRole('heading', {
          level: 1,
          name: t('home.greeting', { name: 'Chris Cliënt' }),
        }),
      ).toBeVisible();
      expect(router.state.location.pathname).toBe('/');
      const members = await within(main).findAllByRole('listitem');
      expect(members).toHaveLength(2);
      const [pim, kees] = members as [HTMLElement, HTMLElement];
      expect(within(pim).getByText('Pim Fysio')).toBeVisible();
      expect(within(pim).getByText(t('roleLabels.physio'))).toBeVisible();
      expect(within(pim).queryByText(t('home.inactive'))).toBeNull();
      expect(within(kees).getByText('Kees Kracht')).toBeVisible();
      expect(within(kees).getByText(t('roleLabels.strength_trainer'))).toBeVisible();
      expect(within(kees).getByText(t('home.inactive'))).toBeVisible();
      expect(within(main).getByRole('heading', { level: 2, name: t('home.team') })).toBeVisible();
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: todayPath, body: undefined },
        { method: 'GET', path: `/api/clients/${clientId}`, body: undefined },
      ]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'has a text of its own for every role label and for a member who is not active, in %s',
    (language) => {
      const { t } = createTranslator(language);

      const keys = [...roleLabels.map((label) => `roleLabels.${label}`), 'home.inactive'];
      const texts = keys.map((key) => t(key));
      expect(new Set(texts).size).toBe(keys.length);
      expect(texts.filter((text, at) => text === keys[at])).toEqual([]);
    },
  );

  it('shows the summary’s answer and nothing more: no state, no button in the page', async () => {
    const { main, t } = await clientHome('en', clientIn('en'), clientSummaryAnswer(team));

    await within(main).findAllByRole('listitem');
    expect(within(main).queryByText(t('accountStates.active'))).toBeNull();
    expect(within(main).queryByRole('button')).toBeNull();
  });

  it('puts the client’s id in the address as one part of it, whatever it holds', async () => {
    const { fake } = await clientHome('en', clientIn('en', 'a/b?c#d'), clientSummaryAnswer(team));

    await waitFor(() =>
      expect(requestsTo(fake).slice(3)).toEqual([
        { method: 'GET', path: '/api/clients/a%2Fb%3Fc%23d', body: undefined },
      ]),
    );
  });

  it.each(['nl', 'en'] as const)(
    'says so, in %s, when nobody is on the client’s team',
    async (language) => {
      const { main, t } = await clientHome(
        language,
        clientIn(language),
        clientSummaryAnswer({ ...team, team: [] }),
      );

      expect(await within(main).findByText(t('home.noTeam'))).toBeVisible();
      expect(within(main).queryByRole('list')).toBeNull();
    },
  );

  it('shows that the team is being loaded, the greeting already, and no list while the answer is awaited', async () => {
    const { main, t } = await clientHome('nl', clientIn('nl'), pendingAnswer);

    expect(await within(main).findByText(t('home.loading'))).toBeVisible();
    expect(
      within(main).getByRole('heading', {
        level: 1,
        name: t('home.greeting', { name: 'Chris Cliënt' }),
      }),
    ).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
    expect(within(main).queryByText(t('home.noTeam'))).toBeNull();
  });

  it.each(['unexpected', 'not_found'] satisfies ErrorCode[])(
    'shows the text for %s, never the envelope’s message, keeps the greeting, and loads again on "try again"',
    async (code) => {
      const user = userEvent.setup();
      const { main, fake, t } = await clientHome(
        'en',
        clientIn('en'),
        errorOf(code, leakedMessage),
        clientSummaryAnswer(team),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(within(main).queryByRole('list')).toBeNull();
      expect(
        within(main).getByRole('heading', {
          level: 1,
          name: t('home.greeting', { name: 'Chris Cliënt' }),
        }),
      ).toBeVisible();

      await user.click(within(main).getByRole('button', { name: t('home.retry') }));

      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(
        requestsTo(fake).filter(({ path }) => path === `/api/clients/${clientId}`),
      ).toHaveLength(2);
    },
  );

  it('shows the text for unreachable when no answer came', async () => {
    const { main, t } = await clientHome('en', clientIn('en'), noAnswer);

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
  });

  it('asks for the session again when it is over (not_signed_in), and the guard sends the person to sign in', async () => {
    const { router, fake } = await clientHome(
      'en',
      clientIn('en'),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(3)).toEqual([
      { method: 'GET', path: `/api/clients/${clientId}`, body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for today and the team once each where React runs effects twice, and shows what was answered', async () => {
    const me = clientIn('en');
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      meAnswer(me),
      todayAnswer(noSchemaToday),
      clientSummaryAnswer(team),
      clientSummaryAnswer({ ...team, team: [] }),
    );
    renderApp('/', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
    expect(requestsTo(fake).filter(({ path }) => path === `/api/clients/${clientId}`)).toHaveLength(
      1,
    );
    expect(requestsTo(fake).filter(({ path }) => path === todayPath)).toHaveLength(1);
  });
});
