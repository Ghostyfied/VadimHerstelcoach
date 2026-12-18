import { createTranslator, type MeResponse } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clientListAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  signedOutAnswer,
  todayAnswer,
} from '../../test-support/fake-api.ts';
import { renderApp } from '../../test-support/render-app.tsx';
import styles from './signed-in-layout.module.css';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: true,
  language: 'en',
};
const t = createTranslator('en').t;

/** The owner's signed-in page, the client list, once its clients have been asked for. */
async function signedInPage(...answers: Parameters<typeof fakeApi>) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(me),
    clientListAnswer({ clients: [] }),
    ...answers,
  );
  const { router } = renderApp('/', { preferred: 'nl' });
  const banner = screen.getByRole('banner');
  await within(banner).findByText(me.name);
  await within(screen.getByRole('main')).findByText(t('clients.empty'));
  return { fake, router, banner };
}

/** The entries of the navigation rail, by their text, or `null` when the page has no rail. */
function railEntries(): string[] | null {
  const rail = screen.queryByRole('navigation', { name: t('rail.label') });
  return (
    rail &&
    within(rail)
      .getAllByRole('link')
      .map((link) => link.textContent ?? '')
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SignedInLayout', () => {
  it('shows, in the top bar, the app’s name, the person’s name, settings and sign-out', async () => {
    const { banner } = await signedInPage();

    expect(within(banner).getByText(t('app.title'))).toBeVisible();
    expect(within(banner).getByRole('link', { name: t('signedIn.settings') })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(banner).getByRole('button', { name: t('signedIn.signOut') })).toBeVisible();
  });

  it('shows no language switch: the language is the account’s', async () => {
    const { banner } = await signedInPage();

    expect(within(banner).queryByRole('button', { name: t('language.switch') })).toBeNull();
    expect(
      within(banner).queryByRole('button', { name: createTranslator('nl').t('language.switch') }),
    ).toBeNull();
  });

  it.each([
    [
      'the owner',
      true,
      [
        'rail.clients',
        'rail.library',
        'rail.practitioners',
        'rail.teamOverview',
        'rail.practiceSettings',
      ],
    ],
    ['a practitioner', false, ['rail.clients', 'rail.library']],
  ] as const)(
    'shows %s the navigation rail beside the page, with its entries',
    async (_, isOwner, keys) => {
      fakeApi(sessionAnswer({ kind: 'full' }), meAnswer({ ...me, isOwner }));
      renderApp('/settings');

      expect(
        await screen.findByRole('heading', { level: 1, name: t('settings.heading') }),
      ).toBeVisible();
      expect(railEntries()).toEqual(keys.map((key) => t(key)));
      // The rail is beside the page's main region, not inside it or the top bar.
      const rail = screen.getByRole('navigation', { name: t('rail.label') });
      expect(screen.getByRole('main').contains(rail)).toBe(false);
      expect(screen.getByRole('banner').contains(rail)).toBe(false);
    },
  );

  it('shows a client the top bar and no navigation rail', async () => {
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer({ ...me, role: 'client', isOwner: false }),
      // The client's start page asks for the client's today, then for their own summary.
      todayAnswer({
        date: '2026-12-17',
        weekday: 4,
        schema: null,
        nextTrainingDate: null,
        updates: [],
        trajectory: runningTrajectory,
      }),
      clientSummaryAnswer({ name: me.name, state: 'active', team: [] }),
    );
    renderApp('/');

    expect(
      await screen.findByRole('heading', { level: 1, name: t('home.greeting', { name: me.name }) }),
    ).toBeVisible();
    await within(screen.getByRole('main')).findByText(t('home.noTeam'));
    expect(within(screen.getByRole('banner')).getByText(me.name)).toBeVisible();
    expect(railEntries()).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it.each([
    ['a practitioner’s page the wide column, for a screen at a desk', 'practitioner', true],
    ['a client’s page the narrow column, for a phone', 'client', false],
  ] as const)('gives %s', async (_, role, wide) => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer({ ...me, role, isOwner: false }));
    renderApp('/settings');

    await screen.findByRole('heading', { level: 1, name: t('settings.heading') });
    expect(
      screen
        .getByRole('main')
        .className.split(' ')
        .includes(styles.wide ?? 'no class'),
    ).toBe(wide);
  });

  it('shows no navigation rail while the session is being checked', () => {
    fakeApi(pendingAnswer);
    renderApp('/clients');

    expect(screen.getByText(createTranslator('nl').t('session.checking'))).toBeVisible();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('signs out, asks for the session again, and ends on the sign-in screen', async () => {
    const user = userEvent.setup();
    const { fake, router, banner } = await signedInPage(noContentAnswer(204), signedOutAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(fake).slice(3)).toEqual([
      { method: 'POST', path: '/api/auth/sign-out', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('ends on the sign-in screen when the session was already over at sign-out', async () => {
    const user = userEvent.setup();
    const { router, banner } = await signedInPage(errorOf('not_signed_in'), signedOutAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
  });

  it('shows the text when sign-out fails otherwise, and stays signed in', async () => {
    const user = userEvent.setup();
    const { router, banner } = await signedInPage(noAnswer);

    await user.click(within(banner).getByRole('button', { name: t('signedIn.signOut') }));

    expect(await within(screen.getByRole('main')).findByRole('alert')).toHaveTextContent(
      t('errors.unreachable'),
    );
    expect(router.state.location.pathname).toBe('/clients');
    expect(within(banner).getByText(me.name)).toBeVisible();
  });
});
