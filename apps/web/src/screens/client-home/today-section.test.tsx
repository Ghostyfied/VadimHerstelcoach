import {
  type ClientSummaryResponse,
  createTranslator,
  type Language,
  type MeResponse,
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
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  todayAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';
import { dayOf, dayWithYearOf, timeOf } from './when.ts';

const leakedMessage = 'A developer message that must never reach the screen';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Chris Cliënt',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const summary: ClientSummaryResponse = {
  name: 'Chris Cliënt',
  state: 'active',
  team: [
    {
      id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      name: 'Pim Fysio',
      roleLabel: 'physio',
      active: true,
    },
  ],
};

const keys = {
  a: '6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e60',
  b: '7a2e3d4c-5b6a-4f9e-8d1c-2b3c4d5e6f70',
  c: '8b3f4e5d-6c7b-4a1f-9e2d-3c4d5e6f7a80',
};

type Workout = NonNullable<TodayView['schema']>['workouts'][number];
type Translate = ReturnType<typeof createTranslator>['t'];

const workoutA: Workout = {
  key: keys.a,
  name: 'Training A',
  weekdays: [4],
  exerciseCount: 3,
  today: true,
  loggedTodayAt: null,
};
const workoutB: Workout = {
  key: keys.b,
  name: 'Training B',
  weekdays: [1, 5],
  exerciseCount: 1,
  today: false,
  loggedTodayAt: null,
};
const workoutC: Workout = {
  key: keys.c,
  name: 'Mobiliteit',
  weekdays: [],
  exerciseCount: 5,
  today: false,
  loggedTodayAt: null,
};

/** Thursday 17 December 2026, with `workouts` in version 2 of the schema; the next training on Friday. */
function todayWith(workouts: Workout[], fields: Partial<TodayView> = {}): TodayView {
  return {
    date: '2026-12-17',
    weekday: 4,
    schema: { versionNumber: 2, workouts },
    nextTrainingDate: '2026-12-18',
    updates: [],
    trajectory: runningTrajectory,
    ...fields,
  };
}

/**
 * The client's home in `language`, for a browser that prefers the other language, with `today` as
 * the first answer after the session and the team's summary as the second; `t` gives the texts in
 * the account's language.
 */
async function home(language: Language, today: Answer, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...me, language }),
    today,
    clientSummaryAnswer(summary),
    ...more,
  );
  const { router } = renderApp('/', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  return { fake, router, main, t: createTranslator(language).t };
}

/** The card of a workout: the block holding its heading. */
async function cardOf(main: HTMLElement, name: string): Promise<HTMLElement> {
  const heading = await within(main).findByRole('heading', { level: 2, name });
  const card = heading.closest('section');
  if (card === null) {
    throw new Error(`The heading ${name} is in no section.`);
  }
  return card;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the today screen', () => {
  it.each(['nl', 'en'] as const)(
    'shows today’s workout as a card with its name, its number of exercises and "start training", which opens its training, in %s',
    async (language) => {
      const { main, fake, t } = await home(language, todayAnswer(todayWith([workoutA, workoutB])));

      const card = await cardOf(main, 'Training A');
      expect(within(card).getByText(t('today.todaysWorkout'))).toBeVisible();
      expect(within(card).getByText(t('today.exercises', { count: 3 }))).toBeVisible();
      const start = within(card).getByRole('link', { name: t('today.start') });
      expect(start).toHaveAttribute('href', `/training/${keys.a}`);
      expect(start).toHaveClass(buttonStyles.large ?? '', buttonStyles.primary ?? '');
      // The play icon before the words, hidden from a screen reader.
      expect(start.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(start.firstElementChild).toHaveAttribute('aria-hidden', 'true');
      expect(within(card).getByRole('heading', { level: 2 }).querySelector('svg')).toBeNull();
      expect(within(card).queryByText(t('today.logAgain'))).toBeNull();
      // The workout of another day is no card of today.
      expect(within(main).queryByRole('heading', { name: 'Training B' })).toBeNull();
      expect(within(main).queryByText(t('today.restDay'))).toBeNull();
      // The team panel stays below.
      const headings = within(main).getAllByRole('heading', { level: 2 });
      expect(headings.at(-1)).toHaveTextContent(t('home.team'));
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: '/api/me/today', body: undefined },
        { method: 'GET', path: `/api/clients/${me.id}`, body: undefined },
      ]);
    },
  );

  it('counts one exercise in the singular, and every other number in the plural', async () => {
    const { main, t } = await home(
      'en',
      todayAnswer(
        todayWith([
          { ...workoutA, exerciseCount: 1 },
          { ...workoutB, today: true },
        ]),
      ),
    );

    expect(within(await cardOf(main, 'Training A')).getByText('1 exercise')).toBeVisible();
    expect(
      within(await cardOf(main, 'Training B')).getByText(t('today.exercises', { count: 1 })),
    ).toBeVisible();
  });

  it('shows a card for each workout of today', async () => {
    const { main, t } = await home(
      'en',
      todayAnswer(todayWith([workoutA, { ...workoutB, today: true }, workoutC])),
    );

    for (const [name, key] of [
      ['Training A', keys.a],
      ['Training B', keys.b],
    ] as const) {
      expect(
        within(await cardOf(main, name)).getByRole('link', { name: t('today.start') }),
      ).toHaveAttribute('href', `/training/${key}`);
    }
    expect(within(main).queryByRole('heading', { name: 'Mobiliteit' })).toBeNull();
  });

  it.each(['nl', 'en'] as const)(
    'shows a workout logged today as done at its time, with a check, and "log again" in place of "start training", in %s',
    async (language) => {
      const loggedAt = '2026-12-17T08:05:00.000Z';
      const { main, t } = await home(
        language,
        todayAnswer(todayWith([{ ...workoutA, loggedTodayAt: loggedAt }])),
      );

      const card = await cardOf(main, 'Training A');
      const done = within(card).getByText(t('today.doneAt', { time: timeOf(loggedAt, language) }));
      expect(done).toBeVisible();
      expect(done).toHaveTextContent(/\d\d:\d\d/);
      // The check stands in the heading's line, beside the name, which stays the heading's name.
      const heading = within(card).getByRole('heading', { level: 2, name: 'Training A' });
      expect(heading.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(done.querySelector('svg')).toBeNull();
      const again = within(card).getByRole('link', { name: t('today.logAgain') });
      expect(again).toHaveAttribute('href', `/training/${keys.a}`);
      expect(again).toHaveClass(buttonStyles.large ?? '', buttonStyles.secondary ?? '');
      expect(again.querySelector('svg')).toBeNull();
      expect(within(card).queryByRole('link', { name: t('today.start') })).toBeNull();
    },
  );

  it.each([
    ['nl', 'Volgende training: vrijdag 18 december'],
    ['en', 'Next training: Friday 18 December'],
  ] as const)(
    'names the next training day on a rest day, with no "start training", in %s',
    async (language, next) => {
      const { main, t } = await home(language, todayAnswer(todayWith([workoutB, workoutC])));

      expect(await within(main).findByText(t('today.restDay'))).toBeVisible();
      expect(within(main).getByRole('heading', { level: 2, name: next })).toBeVisible();
      expect(within(main).queryByRole('link', { name: t('today.start') })).toBeNull();
      expect(within(main).queryByText(t('today.noTrainingDays'))).toBeNull();
      expect(within(main).getByText(t('today.restDayHint'))).toBeVisible();
      expect(within(main).getByRole('button', { name: t('today.logTraining') })).toBeVisible();
    },
  );

  it.each(['nl', 'en'] as const)(
    'opens the list of every workout from the rest day’s "log a training", and moves to it, in %s',
    async (language) => {
      const user = userEvent.setup();
      const { main, t } = await home(language, todayAnswer(todayWith([workoutB, workoutC])));
      const card = await cardOf(
        main,
        t('today.nextTraining', { day: dayOf('2026-12-18', language) }),
      );
      const logTraining = within(card).getByRole('button', { name: t('today.logTraining') });
      expect(logTraining).toHaveClass(buttonStyles.large ?? '', buttonStyles.secondary ?? '');
      expect(within(main).queryByRole('list', { name: t('today.logAnother') })).toBeNull();

      await user.click(logTraining);

      const list = within(main).getByRole('list', { name: t('today.logAnother') });
      expect(list).toHaveFocus();
      expect(
        within(list)
          .getAllByRole('link')
          .map((link) => link.getAttribute('href')),
      ).toEqual([`/training/${keys.b}`, `/training/${keys.c}`]);
      expect(within(main).getByRole('button', { name: t('today.logAnother') })).toHaveAttribute(
        'aria-expanded',
        'true',
      );

      // Closed with the toggle, the list opens again from "log a training", which moves to it once more.
      await user.click(within(main).getByRole('button', { name: t('today.logAnother') }));
      expect(within(main).queryByRole('list', { name: t('today.logAnother') })).toBeNull();
      await user.click(logTraining);
      expect(within(main).getByRole('list', { name: t('today.logAnother') })).toHaveFocus();
    },
  );

  it('keeps the list open and moves to it again when "log a training" is pressed with the list already open', async () => {
    const user = userEvent.setup();
    const { main, t } = await home('en', todayAnswer(todayWith([workoutB, workoutC])));
    const logTraining = await within(main).findByRole('button', { name: t('today.logTraining') });
    const toggle = within(main).getByRole('button', { name: t('today.logAnother') });
    await user.click(logTraining);
    expect(within(main).getByRole('list', { name: t('today.logAnother') })).toHaveFocus();
    // The focus moves on, away from the list.
    await user.tab();
    expect(within(main).getByRole('list', { name: t('today.logAnother') })).not.toHaveFocus();

    await user.click(logTraining);

    expect(within(main).getByRole('list', { name: t('today.logAnother') })).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves the focus on "log another workout" when the list is opened with it, also after an open from "log a training"', async () => {
    const user = userEvent.setup();
    const { main, t } = await home('en', todayAnswer(todayWith([workoutB, workoutC])));
    const logTraining = await within(main).findByRole('button', { name: t('today.logTraining') });
    const toggle = within(main).getByRole('button', { name: t('today.logAnother') });
    await user.click(logTraining);
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(main).queryByRole('list', { name: t('today.logAnother') })).toBeNull();

    await user.click(toggle);

    const list = within(main).getByRole('list', { name: t('today.logAnother') });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveFocus();
    expect(list).not.toHaveFocus();
  });

  it('takes a day with a workout marked today for no rest day, though the next training day is answered too', async () => {
    const { main, t } = await home(
      'en',
      todayAnswer(todayWith([workoutA, workoutB], { nextTrainingDate: '2026-12-18' })),
    );

    await cardOf(main, 'Training A');
    expect(within(main).queryByText(t('today.restDay'))).toBeNull();
    expect(within(main).queryByText(/Friday 18 December/)).toBeNull();
  });

  it.each(['nl', 'en'] as const)(
    'names no next training day on a rest day when no workout has a weekday, in %s',
    async (language) => {
      const { main, t } = await home(
        language,
        todayAnswer(todayWith([workoutC], { nextTrainingDate: null })),
      );

      expect(await within(main).findByText(t('today.restDay'))).toBeVisible();
      expect(
        within(main).getByRole('heading', { level: 2, name: t('today.noTrainingDays') }),
      ).toBeVisible();
      expect(within(main).getByText(t('today.restDayHint'))).toBeVisible();
      expect(within(main).getByRole('button', { name: t('today.logTraining') })).toBeVisible();
    },
  );

  it.each(['nl', 'en'] as const)(
    'lists every workout under "log another workout", each opening its training, and links "my trainings" to the list, in %s',
    async (language) => {
      const user = userEvent.setup();
      const { main, t } = await home(
        language,
        todayAnswer(todayWith([workoutA, workoutB, workoutC])),
      );
      await cardOf(main, 'Training A');
      expect(within(main).getByRole('link', { name: t('today.myTrainings') })).toHaveAttribute(
        'href',
        '/trainings',
      );
      const toggle = within(main).getByRole('button', { name: t('today.logAnother') });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(within(main).queryByRole('link', { name: /Mobiliteit/ })).toBeNull();

      await user.click(toggle);

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const list = within(main).getByRole('list', { name: t('today.logAnother') });
      const links = within(list).getAllByRole('link');
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        `/training/${keys.a}`,
        `/training/${keys.b}`,
        `/training/${keys.c}`,
      ]);
      expect(links[2]).toHaveTextContent('Mobiliteit');
      expect(links[2]).toHaveTextContent(t('today.exercises', { count: 5 }));

      await user.click(toggle);

      expect(within(main).queryByRole('list', { name: t('today.logAnother') })).toBeNull();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    },
  );

  it.each(['nl', 'en'] as const)(
    'says the team has not set the schema yet, with nothing to start, log or open, in %s',
    async (language) => {
      const { main, t } = await home(
        language,
        todayAnswer(todayWith([], { schema: null, nextTrainingDate: null })),
      );

      expect(await within(main).findByText(t('today.noSchema'))).toBeVisible();
      expect(within(main).queryByText(t('today.restDay'))).toBeNull();
      expect(within(main).queryByRole('link')).toBeNull();
      expect(within(main).queryByRole('button')).toBeNull();
      expect(await within(main).findByText('Pim Fysio')).toBeVisible();
    },
  );

  it('offers "log another workout", and says a training can be logged anyway, only when the schema has a workout', async () => {
    const { main, t } = await home('en', todayAnswer(todayWith([], { nextTrainingDate: null })));

    expect(await within(main).findByText(t('today.restDay'))).toBeVisible();
    expect(within(main).queryByRole('button', { name: t('today.logAnother') })).toBeNull();
    expect(within(main).queryByText(t('today.restDayHint'))).toBeNull();
    expect(within(main).queryByRole('button', { name: t('today.logTraining') })).toBeNull();
    expect(within(main).getByRole('link', { name: t('today.myTrainings') })).toBeVisible();
  });

  it('shows that today is being loaded, the greeting already, while the answer is awaited', async () => {
    const { main, t } = await home('nl', pendingAnswer);

    expect(await within(main).findByText(t('today.loading'))).toBeVisible();
    expect(
      within(main).getByRole('heading', { level: 1, name: t('home.greeting', { name: me.name }) }),
    ).toBeVisible();
    expect(await within(main).findByText('Pim Fysio')).toBeVisible();
  });

  it.each(['unexpected', 'unreachable'] as const)(
    'shows the text for %s, never the envelope’s message, keeps the team, and loads today again on "try again"',
    async (code) => {
      const user = userEvent.setup();
      const failure = code === 'unreachable' ? noAnswer : errorOf(code, leakedMessage);
      const { main, fake, t } = await home('en', failure, todayAnswer(todayWith([workoutA])));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(await within(main).findByText('Pim Fysio')).toBeVisible();

      await user.click(within(main).getByRole('button', { name: t('home.retry') }));

      await cardOf(main, 'Training A');
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(requestsTo(fake).filter(({ path }) => path === '/api/me/today')).toHaveLength(2);
    },
  );
});

describe('the trajectory on the today screen', () => {
  it.each(['nl', 'en'] as const)(
    'shows the running trajectory’s week with a bar of it, below today’s workout, in %s',
    async (language) => {
      const { main, t } = await home(language, todayAnswer(todayWith([workoutA, workoutB])));

      const card = await cardOf(main, 'Training A');
      expect(within(card).getByRole('link', { name: t('today.start') })).toBeVisible();
      const week = within(main).getByText(t('today.week', { number: 2, of: 12 }));
      expect(week).toBeVisible();
      const bar = within(main).getByRole('progressbar', {
        name: t('today.week', { number: 2, of: 12 }),
      });
      expect(bar).toHaveAttribute('max', '12');
      expect(bar).toHaveAttribute('value', '2');
      // Below the workout's card, and above "log another workout" and "my trainings".
      expect(card.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(
        bar.compareDocumentPosition(
          within(main).getByRole('link', { name: t('today.myTrainings') }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(within(main).getByRole('button', { name: t('today.logAnother') })).toBeVisible();
    },
  );

  it('shows the week of a running trajectory beside a schema the team has not set yet', async () => {
    const { main, t } = await home(
      'en',
      todayAnswer(
        todayWith([], {
          schema: null,
          nextTrainingDate: null,
          trajectory: {
            state: 'running',
            startDate: '2026-12-14',
            endDate: '2027-01-24',
            week: { number: 1, of: 6 },
          },
        }),
      ),
    );

    expect(await within(main).findByText(t('today.noSchema'))).toBeVisible();
    expect(
      within(main).getByRole('progressbar', { name: t('today.week', { number: 1, of: 6 }) }),
    ).toHaveAttribute('max', '6');
  });

  const notRunning = [
    [
      'planned',
      { state: 'planned', startDate: '2027-01-04', endDate: '2027-03-28' },
      (t: Translate, language: Language) =>
        t('today.trajectoryStarts', { date: dayWithYearOf('2027-01-04', language) }),
    ],
    [
      'ended',
      { state: 'ended', startDate: '2026-09-07', endDate: '2026-12-27', endedOn: '2026-12-15' },
      (t: Translate, language: Language) =>
        t('today.trajectoryEnded', { date: dayWithYearOf('2026-12-15', language) }),
    ],
    ['none', { state: 'none' }, (t: Translate) => t('today.noTrajectory')],
  ] as const;

  it.each(
    notRunning.flatMap(([state, trajectory, line]) =>
      (['nl', 'en'] as const).map((language) => [state, language, trajectory, line] as const),
    ),
  )(
    'with a trajectory %s, says so in one line, offers nothing to start or log, and keeps "my trainings", in %s',
    async (_, language, trajectory, line) => {
      const { main, t } = await home(
        language,
        todayAnswer(todayWith([workoutA, workoutB], { trajectory })),
      );

      expect(await within(main).findByText(line(t, language))).toBeVisible();
      expect(within(main).getByRole('link', { name: t('today.myTrainings') })).toHaveAttribute(
        'href',
        '/trainings',
      );
      expect(within(main).queryByRole('heading', { name: 'Training A' })).toBeNull();
      expect(within(main).queryByRole('link', { name: t('today.start') })).toBeNull();
      expect(within(main).queryByRole('button', { name: t('today.logAnother') })).toBeNull();
      expect(within(main).queryByRole('progressbar')).toBeNull();
      // "My trainings" is the one action of today.
      const today = within(main).getAllByRole('link');
      expect(today).toHaveLength(1);
      expect(within(main).queryByRole('button')).toBeNull();
      expect(await within(main).findByText('Pim Fysio')).toBeVisible();
    },
  );

  it('offers nothing to log on a rest day either while the trajectory is not running', async () => {
    const { main, t } = await home(
      'en',
      todayAnswer(todayWith([workoutB], { trajectory: { state: 'none' } })),
    );

    expect(await within(main).findByText(t('today.noTrajectory'))).toBeVisible();
    expect(within(main).queryByText(t('today.restDay'))).toBeNull();
    expect(within(main).queryByRole('button', { name: t('today.logTraining') })).toBeNull();
  });

  it('says only that the trajectory has not started when the schema is not set either', async () => {
    const { main, t } = await home(
      'nl',
      todayAnswer(
        todayWith([], { schema: null, nextTrainingDate: null, trajectory: { state: 'none' } }),
      ),
    );

    expect(await within(main).findByText(t('today.noTrajectory'))).toBeVisible();
    expect(within(main).queryByText(t('today.noSchema'))).toBeNull();
    expect(within(main).queryByRole('link')).toBeNull();
  });
});

describe('the updates list', () => {
  const older = '2026-12-10T09:30:00.000Z';
  const newer = '2026-12-16T12:00:00.000Z';
  const updates: TodayView['updates'] = [
    { kind: 'schema', savedAt: older, savedBy: { name: 'Kees Kracht' } },
    { kind: 'schema', savedAt: newer, savedBy: { name: 'Pim Fysio' } },
  ];

  it.each(['nl', 'en'] as const)(
    'shows who saved each version and when, in %s',
    async (language) => {
      const { main, t } = await home(language, todayAnswer(todayWith([workoutA], { updates })));

      const list = await within(main).findByRole('list', { name: t('today.updates') });
      const items = within(list).getAllByRole('listitem');
      expect(items).toHaveLength(2);
      const month = language === 'nl' ? 'december' : 'December';
      const [first, second] = items as [HTMLElement, HTMLElement];
      expect(first).toHaveTextContent('Kees Kracht');
      expect(first).toHaveTextContent(`10 ${month}`);
      expect(first).toHaveTextContent(timeOf(older, language));
      expect(second).toHaveTextContent('Pim Fysio');
      expect(second).toHaveTextContent(`16 ${month}`);
      expect(second).toHaveTextContent(timeOf(newer, language));
    },
  );

  it('shows no updates list when nothing changed', async () => {
    const { main, t } = await home('en', todayAnswer(todayWith([workoutA])));

    await cardOf(main, 'Training A');
    expect(within(main).queryByText(t('today.updates'))).toBeNull();
    expect(within(main).queryByRole('button', { name: t('today.gotIt') })).toBeNull();
  });

  it('sends the newest time the list showed on "got it", wherever it stands in the list, then shows today as answered again', async () => {
    const user = userEvent.setup();
    const between = '2026-12-12T15:00:00.000Z';
    // The newest neither first nor last, so neither end of the list stands in for it.
    const unordered: TodayView['updates'] = [
      { kind: 'schema', savedAt: between, savedBy: { name: 'Kees Kracht' } },
      { kind: 'schema', savedAt: newer, savedBy: { name: 'Pim Fysio' } },
      { kind: 'schema', savedAt: older, savedBy: { name: 'Kees Kracht' } },
    ];
    const { main, fake, t } = await home(
      'en',
      todayAnswer(todayWith([workoutA], { updates: unordered })),
      noContentAnswer(204),
      todayAnswer(todayWith([workoutA])),
    );
    await within(main).findByRole('list', { name: t('today.updates') });

    await user.click(within(main).getByRole('button', { name: t('today.gotIt') }));

    await waitFor(() =>
      expect(within(main).queryByRole('list', { name: t('today.updates') })).toBeNull(),
    );
    expect(requestsTo(fake).slice(4)).toEqual([
      { method: 'POST', path: '/api/me/updates/seen', body: { upTo: newer } },
      { method: 'GET', path: '/api/me/today', body: undefined },
    ]);
    expect(within(main).getByRole('heading', { level: 2, name: 'Training A' })).toBeVisible();
  });

  it('keeps a version saved after the time it sent on the list, as answered again', async () => {
    const user = userEvent.setup();
    const later = {
      kind: 'schema',
      savedAt: '2026-12-17T07:00:00.000Z',
      savedBy: { name: 'Pim Fysio' },
    } as const;
    const { main, t } = await home(
      'en',
      todayAnswer(todayWith([workoutA], { updates })),
      noContentAnswer(204),
      todayAnswer(todayWith([workoutA], { updates: [later] })),
    );
    await within(main).findByRole('list', { name: t('today.updates') });

    await user.click(within(main).getByRole('button', { name: t('today.gotIt') }));

    await waitFor(() =>
      expect(
        within(within(main).getByRole('list', { name: t('today.updates') })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(1),
    );
  });

  it('keeps the list and says why when "got it" fails, and sends nothing more', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await home(
      'en',
      todayAnswer(todayWith([workoutA], { updates })),
      errorOf('unexpected', leakedMessage),
    );
    await within(main).findByRole('list', { name: t('today.updates') });

    await user.click(within(main).getByRole('button', { name: t('today.gotIt') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(
      within(within(main).getByRole('list', { name: t('today.updates') })).getAllByRole('listitem'),
    ).toHaveLength(2);
    expect(requestsTo(fake)).toHaveLength(5);
  });
});
