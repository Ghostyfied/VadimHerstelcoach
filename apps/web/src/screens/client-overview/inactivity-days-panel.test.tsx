import {
  type ClientOverview,
  createTranslator,
  type Language,
  MAX_INACTIVITY_DAYS,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientOverviewAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  feedAnswer,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const daysPath = `/api/clients/${clientId}/inactivity-days`;
const sam = { id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', name: 'Sam Proef' };

const followsPractice: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

const ownTen: ClientOverview = { ...followsPractice, days: { own: 10, practice: 7 } };

const reloads = [
  { method: 'GET', path: `/api/clients/${clientId}/overview`, body: undefined },
  { method: 'GET', path: `/api/clients/${clientId}/feed?limit=30`, body: undefined },
];

/**
 * The client's page for Sam, whose account is in `language`, once the inactivity days' panel is
 * shown for `overview`; what is asked after the page's first five requests is answered with `more`.
 */
async function pageOf(language: Language, overview: ClientOverview, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...sam, role: 'practitioner', isOwner: false, language }),
    clientSummaryAnswer({
      name: 'Chris Cliënt',
      state: 'active',
      team: [{ ...sam, roleLabel: 'physio', active: true }],
    }),
    clientOverviewAnswer(overview),
    feedAnswer({ items: [], hasMore: false }),
    ...more,
  );
  renderApp(`/clients/${clientId}`, { preferred: language === 'nl' ? 'en' : 'nl' });
  const { t } = createTranslator(language);
  const main = await screen.findByRole('main');
  const panel = await within(main).findByRole('region', { name: t('clientDays.heading') });
  return {
    fake,
    panel,
    field: within(panel).getByLabelText(t('clientDays.label')),
    save: within(panel).getByRole('button', { name: t('clientDays.save') }),
    t,
    user: userEvent.setup(),
  };
}

type Page = Awaited<ReturnType<typeof pageOf>>;

async function saveDays({ field, save, user }: Page, text: string) {
  await user.clear(field);
  if (text !== '') {
    await user.type(field, text);
  }
  await user.click(save);
}

function sentAfterLoading(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(5);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the inactivity days on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'says, in %s, that the practice’s days apply, shows them in the field with their unit, and offers no "Use the practice setting"',
    async (language) => {
      const { panel, field, t } = await pageOf(language, followsPractice);

      expect(within(panel).getByText(t('clientDays.practice', { count: 7 }))).toBeVisible();
      expect(field).toHaveValue('7');
      expect(within(panel).getByText(t('clientDays.unit', { count: 7 }))).toBeVisible();
      expect(within(panel).queryByRole('button', { name: t('clientDays.usePractice') })).toBeNull();
      expect(within(panel).queryByRole('alert')).toBeNull();
    },
  );

  it.each(['nl', 'en'] as const)(
    'says, in %s, that the client’s own days apply, and offers "Use the practice setting"',
    async (language) => {
      const { panel, field, t } = await pageOf(language, ownTen);

      expect(within(panel).getByText(t('clientDays.own', { count: 10 }))).toBeVisible();
      expect(field).toHaveValue('10');
      expect(
        within(panel).getByRole('button', { name: t('clientDays.usePractice') }),
      ).toBeVisible();
    },
  );

  it('says one day in the singular', async () => {
    const { panel, t } = await pageOf('en', {
      ...followsPractice,
      days: { own: 1, practice: 7 },
    });

    expect(within(panel).getByText(t('clientDays.own', { count: 1 }))).toBeVisible();
    expect(within(panel).getByText(t('clientDays.unit', { count: 1 }))).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'sets, in %s, the client’s own days as typed, then loads the overview and the activity again, which show them',
    async (language) => {
      const page = await pageOf(
        language,
        followsPractice,
        noContentAnswer(204),
        clientOverviewAnswer({ ...followsPractice, days: { own: 14, practice: 7 } }),
        feedAnswer({ items: [], hasMore: false }),
      );

      await saveDays(page, '14');

      expect(
        await within(page.panel).findByText(page.t('clientDays.own', { count: 14 })),
      ).toBeVisible();
      expect(within(page.panel).getByLabelText(page.t('clientDays.label'))).toHaveValue('14');
      expect(sentAfterLoading(page.fake)).toEqual([
        { method: 'PUT', path: daysPath, body: { days: 14 } },
        ...reloads,
      ]);
    },
  );

  it.each([
    ['1', 1],
    [String(MAX_INACTIVITY_DAYS), MAX_INACTIVITY_DAYS],
    [' 30 ', 30],
  ])('sends %j as %i', async (typed, days) => {
    const page = await pageOf(
      'en',
      followsPractice,
      noContentAnswer(204),
      clientOverviewAnswer(followsPractice),
      feedAnswer({ items: [], hasMore: false }),
    );

    await saveDays(page, typed);

    await waitFor(() => expect(sentAfterLoading(page.fake)).toHaveLength(3));
    expect(sentAfterLoading(page.fake)[0]).toEqual({
      method: 'PUT',
      path: daysPath,
      body: { days },
    });
  });

  it.each([
    ['0', 'below one'],
    [String(MAX_INACTIVITY_DAYS + 1), 'above the most'],
    ['7.5', 'not whole'],
    ['zeven', 'not a number'],
    ['', 'empty'],
  ])(
    'refuses %j (%s) before sending it, marks the field, and keeps what was typed',
    async (typed) => {
      const page = await pageOf('en', followsPractice);

      await saveDays(page, typed);

      expect(within(page.panel).getByRole('alert')).toHaveTextContent(
        page.t('clientDays.wrong', { max: MAX_INACTIVITY_DAYS }),
      );
      expect(page.field).toHaveAttribute('aria-invalid', 'true');
      expect(page.field).toHaveValue(typed);
      expect(sentAfterLoading(page.fake)).toEqual([]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'clears, in %s, the client’s own days on "Use the practice setting", after which the practice’s apply',
    async (language) => {
      const page = await pageOf(
        language,
        ownTen,
        noContentAnswer(204),
        clientOverviewAnswer(followsPractice),
        feedAnswer({ items: [], hasMore: false }),
      );

      await page.user.click(
        within(page.panel).getByRole('button', { name: page.t('clientDays.usePractice') }),
      );

      expect(
        await within(page.panel).findByText(page.t('clientDays.practice', { count: 7 })),
      ).toBeVisible();
      expect(within(page.panel).getByLabelText(page.t('clientDays.label'))).toHaveValue('7');
      expect(
        within(page.panel).queryByRole('button', { name: page.t('clientDays.usePractice') }),
      ).toBeNull();
      expect(sentAfterLoading(page.fake)).toEqual([
        { method: 'PUT', path: daysPath, body: { days: null } },
        ...reloads,
      ]);
    },
  );

  it.each([
    ['invalid_input', errorOf('invalid_input', leakedMessage)],
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s when the save fails, keeps the number typed, and loads nothing again',
    async (code, answer) => {
      const page = await pageOf('en', followsPractice, answer);

      await saveDays(page, '14');

      expect(await within(page.panel).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(page.field).toHaveValue('14');
      expect(sentAfterLoading(page.fake)).toEqual([
        { method: 'PUT', path: daysPath, body: { days: 14 } },
      ]);
    },
  );

  it('replaces the failure of a save with the notice about the number, once a wrong number is saved', async () => {
    const page = await pageOf('en', followsPractice, errorOf('unexpected', leakedMessage));
    await saveDays(page, '14');
    expect(await within(page.panel).findByRole('alert')).toHaveTextContent(
      page.t('errors.unexpected'),
    );

    await saveDays(page, '0');

    expect(
      within(page.panel)
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual([page.t('clientDays.wrong', { max: MAX_INACTIVITY_DAYS })]);
  });
});
