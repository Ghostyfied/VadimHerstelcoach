import {
  type ClientOverview,
  type ClientSummaryResponse,
  createTranslator,
  type FeedItem,
  type Language,
  type MeResponse,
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
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';
import { teamTrainingAddress } from './team-training-address.ts';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const feedPath = (limit: number) => `/api/clients/${clientId}/feed?limit=${limit}`;
const overviewPath = `/api/clients/${clientId}/overview`;
const trainingId = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

const sam = { id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', name: 'Sam Proef' };
const kees = { id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b', name: 'Kees Kracht' };

function samIn(language: Language): MeResponse {
  return { ...sam, role: 'practitioner', isOwner: false, language };
}

const summary: ClientSummaryResponse = {
  name: 'Chris Cliënt',
  state: 'active',
  team: [{ ...sam, roleLabel: 'physio', active: true }],
};

const nothing: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

/** One item of every kind, newest first, as the server orders them. */
const everyKind: FeedItem[] = [
  { kind: 'trajectoryEnded', by: kees, at: '2026-12-18T12:00:00.000Z' },
  { kind: 'undone', by: sam, at: '2026-12-18T11:00:00.000Z' },
  { kind: 'handled', by: kees, at: '2026-12-18T10:00:00.000Z' },
  {
    kind: 'trainingEdited',
    trainingId,
    workoutName: 'Training A',
    at: '2026-12-18T09:15:42.120Z',
  },
  {
    kind: 'trainingLogged',
    trainingId,
    workoutName: 'Training A',
    at: '2026-12-17T18:05:11.000Z',
    morePain: true,
  },
  {
    kind: 'trajectoryChanged',
    by: sam,
    at: '2026-12-10T08:00:00.000Z',
    from: { startDate: '2026-12-07', endDate: '2027-02-28' },
    to: { startDate: '2026-12-07', endDate: '2027-03-07' },
  },
  {
    kind: 'trajectoryStarted',
    by: kees,
    at: '2026-12-09T08:00:00.000Z',
    slot: 'next',
    startDate: '2027-03-08',
    endDate: '2027-05-30',
  },
  {
    kind: 'trajectoryStarted',
    by: sam,
    at: '2026-12-07T08:00:00.000Z',
    slot: 'current',
    startDate: '2026-12-07',
    endDate: '2027-02-28',
  },
];

/** `count` handled marks by Sam, one a minute, newest first. */
function marks(count: number): FeedItem[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: 'handled' as const,
    by: sam,
    at: new Date(Date.UTC(2026, 11, 18, 12, 0) - index * 60_000).toISOString(),
  }));
}

/**
 * The client's page for Sam, whose account is in `language`, once the client's summary is shown;
 * the overview is answered with `overview`, the activity with `feed`, and what is asked after
 * them with `more`.
 */
async function pageOf(
  language: Language,
  feed: Answer,
  overview: ClientOverview,
  ...more: Answer[]
) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(samIn(language)),
    clientSummaryAnswer(summary),
    clientOverviewAnswer(overview),
    feed,
    ...more,
  );
  const { router } = renderApp(`/clients/${clientId}`, {
    preferred: language === 'nl' ? 'en' : 'nl',
  });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: 'Chris Cliënt' });
  const { t } = createTranslator(language);
  const activity = await within(main).findByRole('region', { name: t('feed.heading') });
  return { router, fake, main, activity, t, user: userEvent.setup() };
}

function itemsIn(activity: HTMLElement): HTMLElement[] {
  return within(activity).queryAllByRole('listitem');
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the activity on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in %s, the feed newest first, each item’s text by its kind, who did it and when',
    async (language) => {
      const { activity, t } = await pageOf(
        language,
        feedAnswer({ items: everyKind, hasMore: false }),
        nothing,
      );
      const day = (date: string) => dayWithYearOf(date, language);
      const when = (at: string) => momentOf(at, language);

      await waitFor(() => expect(itemsIn(activity)).toHaveLength(everyKind.length));
      expect(itemsIn(activity).map((item) => item.textContent)).toEqual([
        `${t('feed.trajectoryEnded', { name: 'Kees Kracht' })}${when('2026-12-18T12:00:00.000Z')}`,
        `${t('feed.undone', { name: 'Sam Proef' })}${when('2026-12-18T11:00:00.000Z')}`,
        `${t('feed.handled', { name: 'Kees Kracht' })}${when('2026-12-18T10:00:00.000Z')}`,
        `${t('feed.trainingEdited')}Training A${when('2026-12-18T09:15:42.120Z')}`,
        `${t('feed.trainingLogged')}Training A${t('feed.morePain')}${when('2026-12-17T18:05:11.000Z')}`,
        `${t('feed.trajectoryChanged', { name: 'Sam Proef' })}${t('feed.datesChanged', {
          fromStart: day('2026-12-07'),
          fromEnd: day('2027-02-28'),
          toStart: day('2026-12-07'),
          toEnd: day('2027-03-07'),
        })}${when('2026-12-10T08:00:00.000Z')}`,
        `${t('feed.nextTrajectoryStarted', { name: 'Kees Kracht' })}${t('feed.dates', {
          start: day('2027-03-08'),
          end: day('2027-05-30'),
        })}${when('2026-12-09T08:00:00.000Z')}`,
        `${t('feed.trajectoryStarted', { name: 'Sam Proef' })}${t('feed.dates', {
          start: day('2026-12-07'),
          end: day('2027-02-28'),
        })}${when('2026-12-07T08:00:00.000Z')}`,
      ]);
      expect(within(activity).queryByRole('button', { name: t('feed.showMore') })).toBeNull();
    },
  );

  it('words the items in English as written here', async () => {
    const { activity } = await pageOf(
      'en',
      feedAnswer({ items: everyKind, hasMore: false }),
      nothing,
    );

    await waitFor(() => expect(itemsIn(activity)).toHaveLength(everyKind.length));
    const titles = itemsIn(activity).map((item) => item.querySelector('p')?.textContent);
    expect(titles).toEqual([
      'Trajectory ended by Kees Kracht',
      'Handled mark undone by Sam Proef',
      'Marked handled by Kees Kracht',
      'Training edited',
      'Training logged',
      'Trajectory dates changed by Sam Proef',
      'Next trajectory set up by Kees Kracht',
      'Trajectory started by Sam Proef',
    ]);
    const details = itemsIn(activity)
      .slice(5)
      .map((item) => item.querySelectorAll('p')[1]?.textContent);
    expect(details).toEqual([
      'Was Monday, 7 December 2026 to Sunday, 28 February 2027, now Monday, 7 December 2026 to Sunday, 7 March 2027',
      'Monday, 8 March 2027 to Sunday, 30 May 2027',
      'Monday, 7 December 2026 to Sunday, 28 February 2027',
    ]);
  });

  it('opens a logged and an edited training on the team’s training page, at the address teamTrainingAddress gives', async () => {
    const { activity, router, fake, user } = await pageOf(
      'en',
      feedAnswer({ items: everyKind, hasMore: false }),
      nothing,
      pendingAnswer,
    );
    await waitFor(() => expect(itemsIn(activity)).toHaveLength(everyKind.length));
    const links = within(activity).getAllByRole('link', { name: 'Training A' });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', teamTrainingAddress(clientId, trainingId));
    }

    await user.click(links[1] as HTMLElement);

    expect(router.state.location.pathname).toBe(`/clients/${clientId}/trainings/${trainingId}`);
    await waitFor(() =>
      expect(requestsTo(fake).at(-1)?.path).toBe(
        `/api/clients/${clientId}/trainings/${trainingId}`,
      ),
    );
  });

  it.each(['nl', 'en'] as const)('says, in %s, when there is no activity yet', async (language) => {
    const { activity, t } = await pageOf(
      language,
      feedAnswer({ items: [], hasMore: false }),
      nothing,
    );

    expect(await within(activity).findByText(t('feed.none'))).toBeVisible();
    expect(itemsIn(activity)).toHaveLength(0);
  });

  it('shows that the activity is being loaded while the answer is awaited', async () => {
    const { activity, t } = await pageOf('en', pendingAnswer, nothing);

    expect(within(activity).getByText(t('feed.loading'))).toBeVisible();
  });

  it('shows the text for a failed load, never the envelope’s message, and loads again on "try again"', async () => {
    const { activity, fake, t, user } = await pageOf(
      'en',
      errorOf('unexpected', leakedMessage),
      nothing,
      feedAnswer({ items: everyKind, hasMore: false }),
    );

    expect(await within(activity).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    await user.click(within(activity).getByRole('button', { name: t('feed.retry') }));

    await waitFor(() => expect(itemsIn(activity)).toHaveLength(everyKind.length));
    expect(within(activity).queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(4)).toEqual([
      { method: 'GET', path: feedPath(30), body: undefined },
      { method: 'GET', path: feedPath(30), body: undefined },
    ]);
  });
});

describe('"Show more" in the activity', () => {
  it.each(['nl', 'en'] as const)(
    'asks, in %s, again with 30 more and replaces the list, until there is no more',
    async (language) => {
      const { activity, fake, t, user } = await pageOf(
        language,
        feedAnswer({ items: marks(30), hasMore: true }),
        nothing,
        feedAnswer({ items: marks(60), hasMore: true }),
        feedAnswer({ items: marks(75), hasMore: false }),
      );
      await waitFor(() => expect(itemsIn(activity)).toHaveLength(30));

      await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));
      await waitFor(() => expect(itemsIn(activity)).toHaveLength(60));
      await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));
      await waitFor(() => expect(itemsIn(activity)).toHaveLength(75));

      expect(within(activity).queryByRole('button', { name: t('feed.showMore') })).toBeNull();
      expect(
        requestsTo(fake)
          .slice(4)
          .map(({ path }) => path),
      ).toEqual([feedPath(30), feedPath(60), feedPath(90)]);
    },
  );

  it('offers no "Show more" once the most the server gives at once is shown', async () => {
    const { activity, t } = await pageOf(
      'en',
      feedAnswer({ items: marks(600), hasMore: true }),
      nothing,
    );

    await waitFor(() => expect(itemsIn(activity)).toHaveLength(600));
    expect(within(activity).queryByRole('button', { name: t('feed.showMore') })).toBeNull();
  });

  it('offers "Show more" with 570 shown, which asks for the most the server gives, 600, also when pressed again before the answer, and then no more', async () => {
    const pages = Array.from({ length: 19 }, (_, index) =>
      feedAnswer({ items: marks(30 * (index + 1)), hasMore: true }),
    );
    const [first, ...more] = pages as [Answer, ...Answer[]];
    const { activity, fake, t, user } = await pageOf(
      'en',
      first,
      nothing,
      ...more,
      pendingAnswer,
      feedAnswer({ items: marks(600), hasMore: true }),
    );
    for (let shown = 30; shown <= 570; shown += 30) {
      await waitFor(() => expect(itemsIn(activity)).toHaveLength(shown));
      await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));
    }
    // The first ask for 600 is still unanswered: the 570 items and the button are still shown.
    await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));

    await waitFor(() => expect(itemsIn(activity)).toHaveLength(600));
    expect(within(activity).queryByRole('button', { name: t('feed.showMore') })).toBeNull();
    expect(
      requestsTo(fake)
        .slice(-3)
        .map(({ path }) => path),
    ).toEqual([feedPath(570), feedPath(600), feedPath(600)]);
  }, 30_000);

  it('shows the text for a failed "Show more", and "try again" asks again for 30 more', async () => {
    const { activity, fake, t, user } = await pageOf(
      'en',
      feedAnswer({ items: marks(30), hasMore: true }),
      nothing,
      errorOf('unexpected', leakedMessage),
      feedAnswer({ items: marks(60), hasMore: false }),
    );
    await waitFor(() => expect(itemsIn(activity)).toHaveLength(30));

    await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));

    expect(await within(activity).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    await user.click(within(activity).getByRole('button', { name: t('feed.retry') }));

    await waitFor(() => expect(itemsIn(activity)).toHaveLength(60));
    expect(within(activity).queryByRole('alert')).toBeNull();
    expect(
      requestsTo(fake)
        .slice(4)
        .map(({ path }) => path),
    ).toEqual([feedPath(30), feedPath(60), feedPath(60)]);
  });
});

describe('the activity after a change on the client’s page', () => {
  it('loads again after "Handled", with as many items as were shown, and shows the new mark', async () => {
    const markedAt = '2026-12-18T12:30:00.000Z';
    const { main, activity, fake, t, user } = await pageOf(
      'en',
      feedAnswer({ items: marks(30), hasMore: true }),
      {
        ...nothing,
        openItems: [
          {
            kind: 'training',
            id: trainingId,
            workoutName: 'Training A',
            loggedAt: '2026-12-18T12:20:00.000Z',
            editedAt: null,
            itemTime: '2026-12-18T12:20:00.000Z',
            morePain: false,
          },
        ],
      },
      feedAnswer({ items: marks(60), hasMore: true }),
      noContentAnswer(204),
      clientOverviewAnswer({
        ...nothing,
        handled: {
          markId: '6d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a',
          by: sam,
          at: markedAt,
          upTo: '2026-12-18T12:20:00.000Z',
          undone: null,
          canUndo: true,
        },
      }),
      feedAnswer({
        items: [{ kind: 'handled', by: sam, at: markedAt }, ...marks(59)],
        hasMore: true,
      }),
    );
    await waitFor(() => expect(itemsIn(activity)).toHaveLength(30));
    await user.click(within(activity).getByRole('button', { name: t('feed.showMore') }));
    await waitFor(() => expect(itemsIn(activity)).toHaveLength(60));

    await user.click(within(main).getByRole('button', { name: t('overview.handle') }));

    await waitFor(() =>
      expect(itemsIn(activity)[0]).toHaveTextContent(
        `${t('feed.handled', { name: 'Sam Proef' })}${momentOf(markedAt, 'en')}`,
      ),
    );
    expect(itemsIn(activity)).toHaveLength(60);
    expect(
      requestsTo(fake)
        .slice(4)
        .map(({ method, path }) => `${method} ${path}`),
    ).toEqual([
      `GET ${feedPath(30)}`,
      `GET ${feedPath(60)}`,
      `POST /api/clients/${clientId}/handled`,
      `GET ${overviewPath}`,
      `GET ${feedPath(60)}`,
    ]);
  });
});
