import {
  type ClientOverview,
  type ClientSummaryResponse,
  createTranslator,
  type FeedPage,
  type Language,
  type MeResponse,
  type OpenItem,
} from '@herstelcoach/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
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
import { AlertIcon } from '../../ui/alert-icon.tsx';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';
import { teamTrainingAddress } from './team-training-address.ts';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const overviewPath = `/api/clients/${clientId}/overview`;
const feedPath = `/api/clients/${clientId}/feed?limit=30`;
const handledPath = `/api/clients/${clientId}/handled`;
const markId = '6d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a';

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

/** Logged yesterday evening and edited this morning, with more pain on one exercise. */
const editedWithPain: OpenItem = {
  kind: 'training',
  id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  workoutName: 'Training A',
  loggedAt: '2026-12-17T18:05:11.000Z',
  editedAt: '2026-12-18T09:15:42.120Z',
  itemTime: '2026-12-18T09:15:42.120Z',
  morePain: true,
};

/** Logged yesterday afternoon, not edited, no more pain. */
const loggedPlain: OpenItem = {
  kind: 'training',
  id: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
  workoutName: 'Training B',
  loggedAt: '2026-12-17T14:30:00.250Z',
  editedAt: null,
  itemTime: '2026-12-17T14:30:00.250Z',
  morePain: false,
};

const nothing: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

/** Two trainings open, the newest first, as the server orders them; never marked handled. */
const twoOpen: ClientOverview = { ...nothing, openItems: [editedWithPain, loggedPlain] };

const markedAt = '2026-12-18T10:02:00.000Z';
const undoneAt = '2026-12-18T10:04:00.000Z';

/** Sam's mark of both trainings, which may still be undone. */
const handledBySam: ClientOverview = {
  ...nothing,
  handled: {
    markId,
    by: sam,
    at: markedAt,
    upTo: editedWithPain.itemTime,
    undone: null,
    canUndo: true,
  },
};

const noActivity: FeedPage = { items: [], hasMore: false };

/**
 * The client's page for Sam, whose account is in `language`, once the client's summary is shown;
 * the overview and the activity are answered with `overview` and `feed`, and what is asked after
 * them with `more`.
 */
async function pageOf(
  language: Language,
  overview: Answer,
  feed: Answer = feedAnswer(noActivity),
  ...more: Answer[]
) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(samIn(language)),
    clientSummaryAnswer(summary),
    overview,
    feed,
    ...more,
  );
  const { router } = renderApp(`/clients/${clientId}`, {
    preferred: language === 'nl' ? 'en' : 'nl',
  });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: 'Chris Cliënt' });
  return { router, fake, main, t: createTranslator(language).t, user: userEvent.setup() };
}

/** The open items' panel, once shown. */
async function openItemsIn(main: HTMLElement, t: (key: string) => string) {
  return within(main).findByRole('region', { name: t('overview.items') });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the open items on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in %s, how many items are open and what they are, with "Handled", and each item: its workout, when, "edited" and "more pain"',
    async (language) => {
      const { main, fake, t } = await pageOf(language, clientOverviewAnswer(twoOpen));

      const items = await openItemsIn(main, t);
      const bar = within(main)
        .getByText(t('overview.open', { count: 2 }))
        .closest('div');
      expect(bar).not.toBeNull();
      expect(bar).toHaveTextContent(
        t('overview.openWhat', { what: t('overview.kinds.training', { count: 2 }) }),
      );
      expect(
        within(bar as HTMLElement).getByRole('button', { name: t('overview.handle') }),
      ).toBeVisible();
      const [first, second] = within(items).getAllByRole('listitem') as [HTMLElement, HTMLElement];
      expect(within(first).getByRole('link', { name: 'Training A' })).toBeVisible();
      expect(first).toHaveTextContent(
        t('overview.item.logged', { when: momentOf(editedWithPain.loggedAt, language) }),
      );
      expect(within(first).getByText(t('overview.item.edited'))).toBeVisible();
      expect(within(first).getByText(t('overview.item.morePain'))).toBeVisible();
      expect(within(second).getByRole('link', { name: 'Training B' })).toBeVisible();
      expect(second).toHaveTextContent(
        t('overview.item.logged', { when: momentOf(loggedPlain.loggedAt, language) }),
      );
      expect(within(second).queryByText(t('overview.item.edited'))).toBeNull();
      expect(within(second).queryByText(t('overview.item.morePain'))).toBeNull();
      expect(requestsTo(fake).slice(3)).toEqual([
        { method: 'GET', path: overviewPath, body: undefined },
        { method: 'GET', path: feedPath, body: undefined },
      ]);
    },
  );

  it('words the open bar in English as written here, one item in the singular', async () => {
    const { main } = await pageOf(
      'en',
      clientOverviewAnswer({ ...nothing, openItems: [loggedPlain] }),
    );

    const count = await within(main).findByText('1 item is open:');
    expect(count.closest('div')).toHaveTextContent(
      '1 item is open: 1 training. Seen and answered where needed? Then click Handled.',
    );
  });

  it('words the open bar in Dutch as the concept does, more items in the plural', async () => {
    const { main } = await pageOf('nl', clientOverviewAnswer(twoOpen));

    const count = await within(main).findByText('2 meldingen staan open:');
    expect(count.closest('div')).toHaveTextContent(
      '2 meldingen staan open: 2 trainingen. Bekeken en zo nodig beantwoord? Klik dan op Afgehandeld.',
    );
    expect(within(main).getByRole('button', { name: 'Afgehandeld' })).toBeVisible();
  });

  it('words the open bar in Dutch as the concept does, one item in the singular', async () => {
    const { main } = await pageOf(
      'nl',
      clientOverviewAnswer({ ...nothing, openItems: [loggedPlain] }),
    );

    const count = await within(main).findByText('1 melding staat open:');
    expect(count.closest('div')).toHaveTextContent(
      '1 melding staat open: 1 training. Bekeken en zo nodig beantwoord? Klik dan op Afgehandeld.',
    );
  });

  it('offers no "Handled", and shows no open items, while nothing is open and nothing was marked', async () => {
    const { main, fake, t } = await pageOf('en', clientOverviewAnswer(nothing));
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(5));

    expect(within(main).queryByRole('button', { name: t('overview.handle') })).toBeNull();
    expect(within(main).queryByRole('region', { name: t('overview.items') })).toBeNull();
    expect(within(main).queryByText(t('overview.open', { count: 0 }))).toBeNull();
  });

  it('opens an item’s training on the team’s training page, at the address teamTrainingAddress gives', async () => {
    const { main, fake, router, t, user } = await pageOf(
      'en',
      clientOverviewAnswer(twoOpen),
      feedAnswer(noActivity),
      pendingAnswer,
    );
    const items = await openItemsIn(main, t);

    await user.click(within(items).getByRole('link', { name: 'Training B' }));

    expect(router.state.location.pathname).toBe(teamTrainingAddress(clientId, loggedPlain.id));
    expect(router.state.location.pathname).toBe(`/clients/${clientId}/trainings/${loggedPlain.id}`);
    await waitFor(() =>
      expect(requestsTo(fake).at(-1)).toEqual({
        method: 'GET',
        path: `/api/clients/${clientId}/trainings/${loggedPlain.id}`,
        body: undefined,
      }),
    );
  });

  it('shows that the open items are being loaded while the answer is awaited', async () => {
    const { main, t } = await pageOf('en', pendingAnswer);

    expect(await within(main).findByText(t('overview.loading'))).toBeVisible();
    expect(within(main).queryByRole('button', { name: t('overview.handle') })).toBeNull();
  });

  it('shows the text for a failed load, never the envelope’s message, and loads again on "try again"', async () => {
    const { main, fake, t, user } = await pageOf(
      'en',
      errorOf('unexpected', leakedMessage),
      feedAnswer(noActivity),
      clientOverviewAnswer(twoOpen),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    await user.click(within(main).getByRole('button', { name: t('overview.retry') }));

    expect(await within(main).findByRole('button', { name: t('overview.handle') })).toBeVisible();
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).filter(({ path }) => path === overviewPath)).toHaveLength(2);
  });
});

describe('"Handled" on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'sends, in %s, the newest item time shown, exactly as the server gave it, then shows who marked it and when, with "Undo"',
    async (language) => {
      const { main, fake, t, user } = await pageOf(
        language,
        clientOverviewAnswer(twoOpen),
        feedAnswer(noActivity),
        noContentAnswer(204),
        clientOverviewAnswer(handledBySam),
        feedAnswer(noActivity),
      );

      await user.click(await within(main).findByRole('button', { name: t('overview.handle') }));

      const done = await within(main).findByText(
        t('overview.handledBy', { name: 'Sam Proef', when: momentOf(markedAt, language) }),
      );
      expect(done).toBeVisible();
      expect(within(main).getByRole('button', { name: t('overview.undo') })).toBeVisible();
      expect(within(main).queryByRole('button', { name: t('overview.handle') })).toBeNull();
      expect(within(main).queryByRole('region', { name: t('overview.items') })).toBeNull();
      expect(requestsTo(fake).slice(5)).toEqual([
        { method: 'POST', path: handledPath, body: { upTo: '2026-12-18T09:15:42.120Z' } },
        { method: 'GET', path: overviewPath, body: undefined },
        { method: 'GET', path: feedPath, body: undefined },
      ]);
    },
  );

  it('sends the newest item time shown also when it is not the first one listed', async () => {
    const { main, fake, t, user } = await pageOf(
      'en',
      clientOverviewAnswer({ ...nothing, openItems: [loggedPlain, editedWithPain] }),
      feedAnswer(noActivity),
      noContentAnswer(204),
      clientOverviewAnswer(handledBySam),
      feedAnswer(noActivity),
    );

    await user.click(await within(main).findByRole('button', { name: t('overview.handle') }));

    await waitFor(() => expect(requestsTo(fake)).toHaveLength(8));
    expect(requestsTo(fake)[5]).toEqual({
      method: 'POST',
      path: handledPath,
      body: { upTo: editedWithPain.itemTime },
    });
  });

  it('shows its own text for a conflict, and loads the open items again, which show the colleague’s mark', async () => {
    const { main, fake, t, user } = await pageOf(
      'en',
      clientOverviewAnswer(twoOpen),
      feedAnswer(noActivity),
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({
        ...handledBySam,
        handled: { ...(handledBySam.handled as NonNullable<ClientOverview['handled']>), by: kees },
      }),
      feedAnswer(noActivity),
    );

    await user.click(await within(main).findByRole('button', { name: t('overview.handle') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('overview.conflict.handle'));
    expect(
      await within(main).findByText(
        t('overview.handledBy', { name: 'Kees Kracht', when: momentOf(markedAt, 'en') }),
      ),
    ).toBeVisible();
    expect(within(main).queryByRole('button', { name: t('overview.handle') })).toBeNull();
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(requestsTo(fake).slice(6)).toEqual([
      { method: 'GET', path: overviewPath, body: undefined },
      { method: 'GET', path: feedPath, body: undefined },
    ]);
  });

  it('shows the text for any other failure, loads nothing again, and keeps "Handled" to try again', async () => {
    const { main, fake, t, user } = await pageOf(
      'en',
      clientOverviewAnswer(twoOpen),
      feedAnswer(noActivity),
      errorOf('unexpected', leakedMessage),
    );

    await user.click(await within(main).findByRole('button', { name: t('overview.handle') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(within(main).getByRole('button', { name: t('overview.handle') })).toBeVisible();
    expect(within(main).getAllByRole('link', { name: /Training/ })).toHaveLength(2);
    expect(requestsTo(fake)).toHaveLength(6);
  });
});

describe('"Undo" on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'undoes, in %s, the newest mark, then shows the items open again and who undid it, with no "Undo"',
    async (language) => {
      const { main, fake, t, user } = await pageOf(
        language,
        clientOverviewAnswer(handledBySam),
        feedAnswer(noActivity),
        noContentAnswer(204),
        clientOverviewAnswer({
          ...twoOpen,
          handled: {
            ...(handledBySam.handled as NonNullable<ClientOverview['handled']>),
            undone: { by: sam, at: undoneAt },
            canUndo: false,
          },
        }),
        feedAnswer(noActivity),
      );

      await user.click(await within(main).findByRole('button', { name: t('overview.undo') }));

      expect(
        await within(main).findByText(
          t('overview.undoneBy', { name: 'Sam Proef', when: momentOf(undoneAt, language) }),
        ),
      ).toBeVisible();
      expect(within(main).getByRole('button', { name: t('overview.handle') })).toBeVisible();
      expect(within(main).queryByRole('button', { name: t('overview.undo') })).toBeNull();
      expect(requestsTo(fake).slice(5)).toEqual([
        { method: 'POST', path: `${handledPath}/${markId}/undo`, body: {} },
        { method: 'GET', path: overviewPath, body: undefined },
        { method: 'GET', path: feedPath, body: undefined },
      ]);
    },
  );

  it('offers "Undo" beside the items that came in since the mark, while the mark may be undone', async () => {
    const { main, t } = await pageOf(
      'en',
      clientOverviewAnswer({ ...handledBySam, openItems: [editedWithPain] }),
    );

    expect(await within(main).findByRole('button', { name: t('overview.handle') })).toBeVisible();
    expect(
      within(main).getByText(
        t('overview.handledBy', { name: 'Sam Proef', when: momentOf(markedAt, 'en') }),
      ),
    ).toBeVisible();
    expect(within(main).getByRole('button', { name: t('overview.undo') })).toBeVisible();
  });

  it.each([
    ['with nothing open, in the done bar', []],
    ['beside the items that came in since, in the line under the open bar', [editedWithPain]],
  ] as const)(
    'offers no "Undo" for a mark that may not be undone, %s',
    async (_where, openItems) => {
      const { main, fake, t } = await pageOf(
        'en',
        clientOverviewAnswer({
          ...handledBySam,
          openItems: [...openItems],
          handled: {
            ...(handledBySam.handled as NonNullable<ClientOverview['handled']>),
            canUndo: false,
          },
        }),
      );

      expect(
        await within(main).findByText(
          t('overview.handledBy', { name: 'Sam Proef', when: momentOf(markedAt, 'en') }),
        ),
      ).toBeVisible();
      await waitFor(() => expect(requestsTo(fake)).toHaveLength(5));
      expect(within(main).queryByRole('button', { name: t('overview.undo') })).toBeNull();
    },
  );

  it('shows its own text for a conflict, and loads the open items again', async () => {
    const { main, fake, t, user } = await pageOf(
      'en',
      clientOverviewAnswer(handledBySam),
      feedAnswer(noActivity),
      errorOf('conflict', leakedMessage),
      clientOverviewAnswer({ ...handledBySam, openItems: [editedWithPain] }),
      feedAnswer(noActivity),
    );

    await user.click(await within(main).findByRole('button', { name: t('overview.undo') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('overview.conflict.undo'));
    expect(await within(main).findByRole('button', { name: t('overview.handle') })).toBeVisible();
    expect(requestsTo(fake).slice(6)).toEqual([
      { method: 'GET', path: overviewPath, body: undefined },
      { method: 'GET', path: feedPath, body: undefined },
    ]);
  });
});

describe('the signals on the client’s page', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in %s, each signal as a card with the alert icon: nothing logged with the inactivity days expected, more pain, and the end date passed',
    async (language) => {
      const { main, t } = await pageOf(
        language,
        clientOverviewAnswer({
          ...nothing,
          signals: [
            { kind: 'nothingLogged', days: 9 },
            { kind: 'morePain' },
            { kind: 'endDatePassed', endDate: '2026-12-13' },
          ],
          days: { own: 5, practice: 7 },
        }),
      );
      const { container } = render(<AlertIcon size={18} />);
      const shared = container.querySelector('svg')?.outerHTML;

      const nothingLogged = await within(main).findByText(
        t('overview.signal.nothingLogged', { count: 9 }),
      );
      const cards = [
        nothingLogged,
        within(main).getByText(t('overview.signal.morePain')),
        within(main).getByText(
          t('overview.signal.endDatePassed', { date: dayWithYearOf('2026-12-13', language) }),
        ),
      ].map((text) => text.parentElement?.parentElement as HTMLElement);
      expect(cards[0]).toHaveTextContent(t('overview.signal.expected', { count: 5 }));
      expect(cards[1]).toHaveTextContent(t('overview.signal.morePainHelp'));
      expect(cards[2]).toHaveTextContent(t('overview.signal.endDatePassedHelp'));
      for (const card of cards) {
        const icons = card.querySelectorAll('svg');
        expect(icons).toHaveLength(1);
        expect(icons[0]?.outerHTML).toBe(shared);
      }
    },
  );

  it.each([
    ['nl', 'Geen training gelogd in 1 dag.', 'Verwacht: minstens elke dag.'],
    ['en', 'No training logged in 1 day.', 'Expected: at least every day.'],
  ] as const)(
    'says, in %s, "nothing logged" for one day in the singular, and the practice’s days when the client has none of their own',
    async (language, nothingLogged, expected) => {
      const { main } = await pageOf(
        language,
        clientOverviewAnswer({
          ...nothing,
          signals: [{ kind: 'nothingLogged', days: 1 }],
          days: { own: null, practice: 1 },
        }),
      );

      const text = await within(main).findByText(nothingLogged);
      expect(text.parentElement).toHaveTextContent(`${nothingLogged} ${expected}`);
    },
  );

  it('words the end date passed in English with its year, as it may be last year’s', async () => {
    const { main } = await pageOf(
      'en',
      clientOverviewAnswer({
        ...nothing,
        signals: [{ kind: 'endDatePassed', endDate: '2026-12-13' }],
      }),
    );

    expect(
      await within(main).findByText(
        "The trajectory's end date, Sunday, 13 December 2026, has passed.",
      ),
    ).toBeVisible();
  });

  it('shows no signal card for a client without signals', async () => {
    const { main, fake, t } = await pageOf('en', clientOverviewAnswer(twoOpen));
    await within(main).findByRole('button', { name: t('overview.handle') });
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(5));

    expect(within(main).queryByText(t('overview.signal.morePain'))).toBeNull();
    expect(within(main).queryByText(t('overview.signal.morePainHelp'))).toBeNull();
    expect(within(main).queryByText(t('overview.signal.endDatePassedHelp'))).toBeNull();
  });
});
