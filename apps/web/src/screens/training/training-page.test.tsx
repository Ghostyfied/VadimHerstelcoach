import {
  createTranslator,
  idSchema,
  type Language,
  type MeResponse,
  playerAddress,
  type TodayView,
  type TrainingInput,
  type TrainingView,
  trainingInputSchema,
  type WorkoutForTraining,
} from '@herstelcoach/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  todayAnswer,
  trainingAnswer,
  workoutAnswer,
} from '../../../test-support/fake-api.ts';
import { keptInBrowser } from '../../../test-support/kept-in-browser.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';
import formStyles from './training-form.module.css';
import trainingStyles from './training-page.module.css';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Chris Cliënt',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const keys = {
  workout: '6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e60',
  otherWorkout: '7a2e3d4c-5b6a-4f9e-8d1c-2b3c4d5e6f70',
  warmUp: '8b3f4e5d-6c7b-4a1f-9e2d-3c4d5e6f7a80',
  strength: '9c4a5f6e-7d8c-4b2a-8f3e-4d5e6f7a8b90',
  bridge: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
  squat: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
  plank: 'c3d4e5f6-a7b8-4c9d-8e1f-2a3b4c5d6e7f',
};

const exerciseIds = {
  bridge: 'd4e5f6a7-b8c9-4d0e-9f2a-3b4c5d6e7f80',
  squat: 'e5f6a7b8-c9d0-4e1f-8a3b-4c5d6e7f8091',
  plank: 'f6a7b8c9-d0e1-4f2a-9b4c-5d6e7f8091a2',
};

const youtube = { site: 'youtube', ref: 'dQw4w9WgXcQ' } as const;

/**
 * Version 3 of the schema's "Training A": a warm-up with a bridge, linked on YouTube, two sets of 12;
 * then strength, with a weighed squat, an uploaded video, three sets of 10 at 12.5 kg, and a plank
 * with no video, three sets of 30 seconds.
 */
const opened: WorkoutForTraining = {
  versionNumber: 3,
  workout: {
    key: keys.workout,
    name: 'Training A',
    blocks: [
      {
        key: keys.warmUp,
        name: 'Warming-up',
        lines: [
          {
            key: keys.bridge,
            exercise: {
              id: exerciseIds.bridge,
              name: 'Bruggetje',
              instructions: 'Billen aanspannen.\n\n  <b>Rug recht</b>  \r\nRustig zakken.',
              video: { kind: 'link', ...youtube },
            },
            measure: 'repetitions',
            sets: 2,
            amount: 12,
            weightKg: null,
          },
        ],
      },
      {
        key: keys.strength,
        name: 'Kracht',
        lines: [
          {
            key: keys.squat,
            exercise: {
              id: exerciseIds.squat,
              name: 'Squat',
              instructions: null,
              video: { kind: 'upload' },
            },
            measure: 'weighted_repetitions',
            sets: 3,
            amount: 10,
            weightKg: 12.5,
          },
          {
            key: keys.plank,
            exercise: {
              id: exerciseIds.plank,
              name: 'Plank',
              instructions: 'Houd je lichaam recht.',
              video: null,
            },
            measure: 'seconds',
            sets: 3,
            amount: 30,
            weightKg: null,
          },
        ],
      },
    ],
  },
};

/** Another workout of the same version, with one exercise. */
const openedOther: WorkoutForTraining = {
  versionNumber: 3,
  workout: {
    key: keys.otherWorkout,
    name: 'Training B',
    blocks: [{ key: keys.warmUp, name: 'Mobiliteit', lines: [opened.workout.blocks[0].lines[0]] }],
  },
};

/** What the server answers a save with; the page reads nothing of it but that it is a training. */
const stored: TrainingView = {
  id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  loggedAt: '2026-12-17T09:30:00.000Z',
  loggedOn: '2026-12-17',
  editedAt: null,
  workoutName: 'Training A',
  note: null,
  lines: [
    {
      lineKey: keys.bridge,
      exerciseName: 'Bruggetje',
      measure: 'repetitions',
      prescribed: { sets: 2, amount: 12, weightKg: null },
      effort: null,
      pain: null,
      sets: [
        { amount: 12, weightKg: null, done: true, asPrescribed: true },
        { amount: 12, weightKg: null, done: true, asPrescribed: true },
      ],
    },
  ],
};

const noSchemaToday: TodayView = {
  date: '2026-12-17',
  weekday: 4,
  schema: null,
  nextTrainingDate: null,
  updates: [],
  trajectory: runningTrajectory,
};

/** The answers of the client's home, where the page goes after a save: today, then the team. */
const homeAnswers: Answer[] = [
  todayAnswer(noSchemaToday),
  clientSummaryAnswer({ name: me.name, state: 'active', team: [] }),
];

const trainingAddress = `/training/${keys.workout}`;

/** The prescription untouched, as sent: every set done as prescribed, no effort, pain or note. */
function untouched(requestId: string): TrainingInput {
  return {
    requestId,
    versionNumber: 3,
    workoutKey: keys.workout,
    note: null,
    lines: [
      {
        lineKey: keys.bridge,
        effort: null,
        pain: null,
        sets: Array.from({ length: 2 }, () => ({ amount: 12, weightKg: null, done: true })),
      },
      {
        lineKey: keys.squat,
        effort: null,
        pain: null,
        sets: Array.from({ length: 3 }, () => ({ amount: 10, weightKg: 12.5, done: true })),
      },
      {
        lineKey: keys.plank,
        effort: null,
        pain: null,
        sets: Array.from({ length: 3 }, () => ({ amount: 30, weightKg: null, done: true })),
      },
    ],
  };
}

/**
 * The training page of "Training A" in `language`, opened by a client, with `more` answering what
 * the page asks after the workout.
 */
async function training(language: Language, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...me, language }),
    workoutAnswer(opened),
    ...more,
  );
  const { router } = renderApp(trainingAddress, { preferred: language });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: 'Training A' });
  return { fake, router, main, t: createTranslator(language).t, user: userEvent.setup() };
}

/** The row of an exercise: the button that opens it. */
function rowOf(main: HTMLElement, name: string): HTMLElement {
  return within(main).getByRole('button', { name: new RegExp(`^${name}\\b`) });
}

/** The bodies the page sent to save a training, in order, each parsed with the shared schema. */
function savesIn(fake: ReturnType<typeof fakeApi>): TrainingInput[] {
  return requestsTo(fake)
    .filter(({ path, method }) => path === '/api/me/trainings' && method === 'POST')
    .map(({ body }) => trainingInputSchema.parse(body));
}

/** The note's field. */
function noteIn(main: HTMLElement, t: (key: string) => string): HTMLElement {
  return within(main).getByRole('textbox', {
    name: `${t('training.note')} ${t('training.optional')}`,
  });
}

/** The buttons of a question: effort's steps by number, pain's choices by name. */
function choiceIn(main: HTMLElement, question: string, name: string): HTMLElement {
  return within(within(main).getByRole('group', { name: question })).getByRole('button', { name });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the training page', () => {
  it.each([
    ['nl', '12,5'],
    ['en', '12.5'],
  ] as const)(
    'shows the blocks as headings and each exercise as a row with its prescription, the first one open, in %s',
    async (language, weight) => {
      const { main, fake, t } = await training(language);

      expect(within(main).getByRole('heading', { level: 2, name: 'Warming-up' })).toBeVisible();
      expect(within(main).getByRole('heading', { level: 2, name: 'Kracht' })).toBeVisible();
      for (const [name, prescription] of [
        ['Bruggetje', '2 × 12'],
        ['Squat', `3 × 10 @ ${weight} kg`],
        ['Plank', '3 × 30 sec'],
      ] as const) {
        const row = rowOf(main, name);
        expect(within(row).getByText(prescription)).toBeVisible();
        // Under the blocks' level-2 headings, each exercise's row is a level-3 heading.
        expect(row.parentElement).toBe(
          within(main).getByRole('heading', { level: 3, name: new RegExp(`^${name}\\b`) }),
        );
        expect(row).toHaveAttribute('aria-expanded', name === 'Bruggetje' ? 'true' : 'false');
      }
      expect(
        within(main).getByRole('textbox', {
          name: t('training.fields.repetitions', { number: 1 }),
        }),
      ).toHaveValue('12');
      for (const field of ['kg', 'seconds']) {
        expect(
          within(main).queryByRole('textbox', {
            name: t(`training.fields.${field}`, { number: 1 }),
          }),
        ).toBeNull();
      }
      expect(requestsTo(fake).at(-1)?.path).toBe(`/api/me/workouts/${keys.workout}`);
    },
  );

  it('shows an open row’s instructions as text, one per line, and a field per set filled with the prescription; another row closes it, and a second tap closes a row', async () => {
    const { main, user, t } = await training('nl');

    expect(rowOf(main, 'Bruggetje')).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(main)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Billen aanspannen.', '<b>Rug recht</b>', 'Rustig zakken.']);
    expect(main.querySelector('b')).toBeNull();
    for (const number of [1, 2]) {
      expect(
        within(main).getByRole('textbox', { name: t('training.fields.repetitions', { number }) }),
      ).toHaveValue('12');
    }
    expect(
      within(main).queryByRole('textbox', {
        name: t('training.fields.repetitions', { number: 3 }),
      }),
    ).toBeNull();

    await user.click(rowOf(main, 'Squat'));

    expect(rowOf(main, 'Bruggetje')).toHaveAttribute('aria-expanded', 'false');
    for (const number of [1, 2, 3]) {
      expect(
        within(main).getByRole('textbox', { name: t('training.fields.kg', { number }) }),
      ).toHaveValue('12,5');
      expect(
        within(main).getByRole('textbox', { name: t('training.fields.repetitions', { number }) }),
      ).toHaveValue('10');
    }

    await user.click(rowOf(main, 'Plank'));

    expect(
      within(main).getByRole('textbox', { name: t('training.fields.seconds', { number: 1 }) }),
    ).toHaveValue('30');
    expect(
      within(main).queryByRole('textbox', { name: t('training.fields.kg', { number: 1 }) }),
    ).toBeNull();

    await user.click(rowOf(main, 'Plank'));

    expect(rowOf(main, 'Plank')).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(main).queryByRole('textbox', { name: t('training.fields.seconds', { number: 1 }) }),
    ).toBeNull();
  });

  it('places a linked video’s player only once the client taps it', async () => {
    const { main, user, t } = await training('nl');

    expect(main.querySelector('iframe')).toBeNull();
    expect(main.querySelector('video')).toBeNull();

    await user.click(within(main).getByRole('button', { name: t('videoPlayer.play') }));

    const frames = main.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    expect(frames[0]).toHaveAttribute('src', playerAddress(youtube));
  });

  it('plays a ready uploaded video from the client’s own file route', async () => {
    const { main, user, t } = await training('nl');

    await user.click(rowOf(main, 'Squat'));

    const video = main.querySelector('video');
    expect(video?.getAttribute('src')).toBe(`/api/me/exercises/${exerciseIds.squat}/video-file`);
    expect(video?.parentElement).toHaveClass(trainingStyles.media ?? '');
    expect(main.querySelector('iframe')).toBeNull();
    expect(within(main).queryByRole('button', { name: t('videoPlayer.play') })).toBeNull();
  });

  it('shows no video for an exercise without one', async () => {
    const { main, user, t } = await training('nl');

    await user.click(rowOf(main, 'Plank'));

    expect(within(main).getByText('Houd je lichaam recht.')).toBeVisible();
    expect(main.querySelector('video')).toBeNull();
    expect(main.querySelector('iframe')).toBeNull();
    expect(within(main).queryByRole('button', { name: t('videoPlayer.play') })).toBeNull();
  });

  it.each(['nl', 'en'] as const)(
    'saves the prescription untouched as done, with no effort, pain or note, and goes back to today, in %s',
    async (language) => {
      const { main, user, fake, router, t } = await training(
        language,
        trainingAnswer(201, stored),
        ...homeAnswers,
      );
      const save = within(main).getByRole('button', { name: t('training.save') });
      expect(save).toHaveClass(buttonStyles.large ?? '', buttonStyles.primary ?? '');

      await user.click(save);

      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
      const [sent] = savesIn(fake);
      expect(sent).toEqual(untouched(sent?.requestId ?? ''));
      expect(idSchema.safeParse(sent?.requestId).success).toBe(true);
      expect(await screen.findByText(t('today.noSchema'))).toBeVisible();
    },
  );

  it('sends the values the client changed, and a set not done with no amount or weight unless one was typed', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );
    const field = (name: string, number: number) =>
      within(main).getByRole('textbox', { name: t(`training.fields.${name}`, { number }) });
    const notDone = (number: number) =>
      within(main).getByRole('button', { name: t('training.setNotDoneLabel', { number }) });

    await user.click(rowOf(main, 'Squat'));
    await user.clear(field('kg', 1));
    await user.type(field('kg', 1), '17,5');
    await user.click(notDone(2));
    await user.clear(field('repetitions', 3));
    await user.type(field('repetitions', 3), '6');
    await user.click(notDone(3));

    expect(notDone(2)).toHaveAttribute('aria-pressed', 'true');
    expect(field('repetitions', 2)).toHaveValue('');
    expect(field('repetitions', 2)).toHaveAttribute('placeholder', '10');
    expect(field('kg', 2)).toHaveValue('');
    expect(field('repetitions', 3)).toHaveValue('6');

    await user.click(rowOf(main, 'Plank'));
    const lineNotDone = within(main).getByRole('button', { name: t('training.lineNotDone') });
    await user.click(lineNotDone);

    expect(lineNotDone).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const [sent] = savesIn(fake);
    expect(sent?.lines).toEqual([
      untouched('').lines[0],
      {
        lineKey: keys.squat,
        effort: null,
        pain: null,
        sets: [
          { amount: 10, weightKg: 17.5, done: true },
          { amount: null, weightKg: null, done: false },
          { amount: 6, weightKg: null, done: false },
        ],
      },
      {
        lineKey: keys.plank,
        effort: null,
        pain: null,
        sets: Array.from({ length: 3 }, () => ({ amount: null, weightKg: null, done: false })),
      },
    ]);
  });

  it('marks a whole exercise done again when it is tapped a second time', async () => {
    const { main, user, t } = await training('nl');

    await user.click(rowOf(main, 'Plank'));
    const lineNotDone = within(main).getByRole('button', { name: t('training.lineNotDone') });
    await user.click(lineNotDone);
    await user.click(lineNotDone);

    expect(lineNotDone).toHaveAttribute('aria-pressed', 'false');
    for (const number of [1, 2, 3]) {
      expect(
        within(main).getByRole('button', { name: t('training.setNotDoneLabel', { number }) }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(
        within(main).getByRole('textbox', { name: t('training.fields.seconds', { number }) }),
      ).toHaveValue('30');
    }
  });

  it('starts effort and pain unset, and sends them only for the exercises where the client left them set', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );
    const effortOf = (value: number) =>
      within(within(main).getByRole('group', { name: t('training.effort') })).getByRole('button', {
        name: String(value),
      });
    const painOf = (pain: string) =>
      within(within(main).getByRole('group', { name: t('training.pain') })).getByRole('button', {
        name: t(`training.pains.${pain}`),
      });

    for (const value of [0, 5, 10]) {
      expect(effortOf(value)).toHaveAttribute('aria-pressed', 'false');
    }
    for (const pain of ['less', 'same', 'more']) {
      expect(painOf(pain)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(
      within(main).getByText(t('training.effortReading', { label: t('training.effortNotSet') })),
    ).toBeVisible();

    await user.click(effortOf(7));
    await user.click(painOf('more'));

    expect(effortOf(7)).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(main).getByText(t('training.effortReading', { label: t('training.effortScale.7') })),
    ).toBeVisible();
    expect(painOf('more')).toHaveAttribute('aria-pressed', 'true');

    await user.click(rowOf(main, 'Squat'));
    await user.click(effortOf(4));
    await user.click(effortOf(4));
    await user.click(painOf('less'));
    await user.click(painOf('same'));
    await user.click(painOf('same'));

    expect(effortOf(4)).toHaveAttribute('aria-pressed', 'false');
    expect(painOf('less')).toHaveAttribute('aria-pressed', 'false');
    expect(painOf('same')).toHaveAttribute('aria-pressed', 'false');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const [sent] = savesIn(fake);
    expect(sent?.lines.map(({ lineKey, effort, pain }) => ({ lineKey, effort, pain }))).toEqual([
      { lineKey: keys.bridge, effort: 7, pain: 'more' },
      { lineKey: keys.squat, effort: null, pain: null },
      { lineKey: keys.plank, effort: null, pain: null },
    ]);
  });

  it('sends an effort of 0 as 0, and clears it on a second tap', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );
    const zero = () => choiceIn(main, t('training.effort'), '0');
    const reading = (label: string) => t('training.effortReading', { label });
    // The large number of the effort chosen.
    const value = () =>
      within(main)
        .getByRole('group', { name: t('training.effort') })
        .querySelector(`.${formStyles.value}`);

    await user.click(zero());

    expect(zero()).toHaveAttribute('aria-pressed', 'true');
    expect(value()).toHaveTextContent(/^0$/);
    expect(within(main).getByText(reading(t('training.effortScale.0')))).toBeVisible();

    await user.click(zero());

    expect(zero()).toHaveAttribute('aria-pressed', 'false');
    expect(value()).toHaveTextContent(t('training.noValue'));
    expect(within(main).getByText(reading(t('training.effortNotSet')))).toBeVisible();

    await user.click(zero());
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.lines[0]?.effort).toBe(0);
  });

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'keeps every value when the save fails because %s, and "try again" sends the same request id and values',
    async (_, failure, code) => {
      const { main, user, fake, router, t } = await training(
        'nl',
        failure,
        trainingAnswer(200, stored),
        ...homeAnswers,
      );
      const note = noteIn(main, t);

      const reps = within(main).getByRole('textbox', {
        name: t('training.fields.repetitions', { number: 1 }),
      });
      await user.clear(reps);
      await user.type(reps, '9');
      await user.click(within(main).getByRole('button', { name: '6' }));
      await user.type(note, 'Knie voelde stijf');
      await user.click(within(main).getByRole('button', { name: t('training.save') }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(router.state.location.pathname).toBe(trainingAddress);
      expect(note).toHaveValue('Knie voelde stijf');
      expect(reps).toHaveValue('9');
      expect(within(main).getByRole('button', { name: '6' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await user.click(within(main).getByRole('button', { name: t('training.tryAgain') }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
      const [first, retry] = savesIn(fake);
      expect(first?.note).toBe('Knie voelde stijf');
      expect(first?.lines[0]).toEqual({
        lineKey: keys.bridge,
        effort: 6,
        pain: null,
        sets: [
          { amount: 9, weightKg: null, done: true },
          { amount: 12, weightKg: null, done: true },
        ],
      });
      expect(retry).toEqual(first);
    },
  );

  it.each(['nl', 'en'] as const)(
    'reads today again on a conflict, and when the trajectory is not running says so, keeps everything entered and offers no "try again", in %s',
    async (language) => {
      const ended: TodayView = {
        ...noSchemaToday,
        trajectory: {
          state: 'ended',
          startDate: '2026-09-07',
          endDate: '2026-12-27',
          endedOn: '2026-12-17',
        },
      };
      const { main, user, fake, router, t } = await training(
        language,
        errorOf('conflict'),
        todayAnswer(ended),
        trainingAnswer(201, stored),
        ...homeAnswers,
      );
      const reps = within(main).getByRole('textbox', {
        name: t('training.fields.repetitions', { number: 1 }),
      });
      await user.clear(reps);
      await user.type(reps, '9');
      await user.click(choiceIn(main, t('training.effort'), '6'));
      await user.click(choiceIn(main, t('training.pain'), t('training.pains.more')));
      await user.type(noteIn(main, t), 'Knie voelde stijf');
      await user.click(within(main).getByRole('button', { name: t('training.save') }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.notRunning'));
      expect(within(main).queryByRole('button', { name: t('training.tryAgain') })).toBeNull();
      expect(router.state.location.pathname).toBe(trainingAddress);
      expect(reps).toHaveValue('9');
      expect(choiceIn(main, t('training.effort'), '6')).toHaveAttribute('aria-pressed', 'true');
      expect(choiceIn(main, t('training.pain'), t('training.pains.more'))).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(noteIn(main, t)).toHaveValue('Knie voelde stijf');
      expect(requestsTo(fake).slice(3)).toEqual([
        expect.objectContaining({ method: 'POST', path: '/api/me/trainings' }),
        { method: 'GET', path: '/api/me/today', body: undefined },
      ]);

      // Once the team starts a trajectory, the same training is sent again, with its request id.
      await user.click(within(main).getByRole('button', { name: t('training.save') }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
      const [first, second] = savesIn(fake);
      expect(first?.note).toBe('Knie voelde stijf');
      expect(first?.lines[0]).toEqual({
        lineKey: keys.bridge,
        effort: 6,
        pain: 'more',
        sets: [
          { amount: 9, weightKg: null, done: true },
          { amount: 12, weightKg: null, done: true },
        ],
      });
      expect(second).toEqual(first);
    },
  );

  it('keeps its own handling of a conflict when today cannot be read after it: the conflict’s text and "try again"', async () => {
    const { main, user, fake, router, t } = await training('nl', errorOf('conflict'), noAnswer);

    await user.type(noteIn(main, t), 'Knie voelde stijf');
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.conflict'));
    expect(within(main).getByRole('button', { name: t('training.tryAgain') })).toBeVisible();
    expect(within(main).queryByText(t('training.notRunning'))).toBeNull();
    expect(noteIn(main, t)).toHaveValue('Knie voelde stijf');
    expect(router.state.location.pathname).toBe(trainingAddress);
    expect(requestsTo(fake).at(-1)).toEqual({
      method: 'GET',
      path: '/api/me/today',
      body: undefined,
    });
  });

  it('keeps its own handling of a conflict while the trajectory runs: the conflict’s text and "try again"', async () => {
    const { main, user, fake, router, t } = await training(
      'en',
      errorOf('conflict'),
      todayAnswer(noSchemaToday),
    );

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.conflict'));
    expect(within(main).queryByText(t('training.notRunning'))).toBeNull();
    expect(within(main).getByRole('button', { name: t('training.tryAgain') })).toBeVisible();
    expect(router.state.location.pathname).toBe(trainingAddress);
    expect(requestsTo(fake).at(-1)).toEqual({
      method: 'GET',
      path: '/api/me/today',
      body: undefined,
    });
  });

  it('makes a new request id for a training opened after a save', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
      workoutAnswer(opened),
      trainingAnswer(201, stored),
    );

    await user.click(within(main).getByRole('button', { name: t('training.save') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await screen.findByText(t('today.noSchema'));
    await router.navigate(trainingAddress);
    await user.click(await screen.findByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(savesIn(fake)).toHaveLength(2));
    const [first, second] = savesIn(fake);
    expect(second).toEqual(untouched(second?.requestId ?? ''));
    expect(idSchema.safeParse(second?.requestId).success).toBe(true);
    expect(second?.requestId).not.toBe(first?.requestId);
  });

  it('answers values the server refused with the hint to check them, not with "try again", and keeps them', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      errorOf('invalid_input'),
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    await user.type(noteIn(main, t), 'Knie voelde stijf');
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.notAccepted'));
    expect(within(main).queryByRole('button', { name: t('training.tryAgain') })).toBeNull();
    expect(noteIn(main, t)).toHaveValue('Knie voelde stijf');
    expect(router.state.location.pathname).toBe(trainingAddress);

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const [first, second] = savesIn(fake);
    expect(second).toEqual(first);
  });

  it('keeps the request id and what the client filled in in the page’s memory only, after a failed and a successful save', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      noAnswer,
      trainingAnswer(201, stored),
      ...homeAnswers,
    );
    // Four digits, which the router's random location keys are all but sure not to hold.
    await user.click(rowOf(main, 'Plank'));
    const seconds = within(main).getByRole('textbox', {
      name: t('training.fields.seconds', { number: 1 }),
    });
    await user.clear(seconds);
    await user.type(seconds, '2637');
    await user.click(choiceIn(main, t('training.effort'), '9'));
    await user.click(choiceIn(main, t('training.pain'), t('training.pains.more')));
    await user.type(noteIn(main, t), 'Knie voelde stijf');
    await user.click(within(main).getByRole('button', { name: t('training.save') }));
    await within(main).findByRole('alert');

    const [sent] = savesIn(fake);
    const kept = [sent?.requestId ?? '', '2637', 'Knie voelde stijf', '"more"'];
    for (const value of kept) {
      expect(keptInBrowser(router)).not.toContain(value);
    }

    await user.click(within(main).getByRole('button', { name: t('training.tryAgain') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));

    expect(sent?.lines[2]).toMatchObject({ effort: 9, pain: 'more' });
    expect(sent?.lines[2]?.sets[0]?.amount).toBe(2637);
    for (const value of kept) {
      expect(keptInBrowser(router)).not.toContain(value);
    }
  });

  it.each([
    ['repetitions', 'Bruggetje', '300', '301'],
    ['seconds', 'Plank', '3600', '3601'],
  ] as const)(
    'refuses %s above the measure’s limit, and sends the limit itself',
    async (unit, exercise, limit, above) => {
      const { main, user, fake, router, t } = await training(
        'nl',
        trainingAnswer(201, stored),
        ...homeAnswers,
      );
      if (exercise !== 'Bruggetje') {
        await user.click(rowOf(main, exercise));
      }
      const field = within(main).getByRole('textbox', {
        name: t(`training.fields.${unit}`, { number: 1 }),
      });

      await user.clear(field);
      await user.type(field, above);
      await user.click(within(main).getByRole('button', { name: t('training.save') }));

      expect(within(main).getByRole('alert')).toHaveTextContent(t('training.checkValues'));
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(savesIn(fake)).toEqual([]);

      await user.clear(field);
      await user.type(field, limit);
      await user.click(within(main).getByRole('button', { name: t('training.save') }));

      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
      const line = savesIn(fake)[0]?.lines.find(({ lineKey }) =>
        exercise === 'Bruggetje' ? lineKey === keys.bridge : lineKey === keys.plank,
      );
      expect(line?.sets[0]?.amount).toBe(Number(limit));
    },
  );

  it('sends a note of more than one line as it was typed', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    await user.type(noteIn(main, t), 'Knie voelde stijf.{Enter}Na set 2 beter.');
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.note).toBe('Knie voelde stijf.\nNa set 2 beter.');
  });

  it('turns a pasted tab in the note into a space', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    await user.click(noteIn(main, t));
    await user.paste('Squat\t3 x 10');

    expect(noteIn(main, t)).toHaveValue('Squat 3 x 10');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.note).toBe('Squat 3 x 10');
  });

  it('says at the note that it holds a character it may not, sends nothing, and stops saying so once the note is fixed', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    // A control character no keyboard types, as a paste from another program may bring.
    fireEvent.change(noteIn(main, t), { target: { value: 'Knie\u0007stijf' } });

    expect(within(main).getByRole('alert')).toHaveTextContent(t('training.noteRefused'));
    expect(noteIn(main, t)).toHaveAttribute('aria-invalid', 'true');
    expect(noteIn(main, t)).toHaveAccessibleDescription(t('training.noteRefused'));
    expect(noteIn(main, t)).toHaveClass(formStyles.wrong ?? '');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(savesIn(fake)).toEqual([]);

    await user.clear(noteIn(main, t));
    await user.type(noteIn(main, t), 'Knie stijf');

    expect(within(main).queryByRole('alert')).toBeNull();
    expect(noteIn(main, t)).toHaveAttribute('aria-invalid', 'false');
    expect(noteIn(main, t)).not.toHaveClass(formStyles.wrong ?? '');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.note).toBe('Knie stijf');
  });

  it('refuses to send a set whose value is no number, outlines it and opens its exercise', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    await user.click(rowOf(main, 'Squat'));
    const reps = within(main).getByRole('textbox', {
      name: t('training.fields.repetitions', { number: 2 }),
    });
    await user.clear(reps);
    await user.type(reps, 'tien');
    await user.click(rowOf(main, 'Plank'));
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(within(main).getByRole('alert')).toHaveTextContent(t('training.checkValues'));
    expect(savesIn(fake)).toEqual([]);
    expect(rowOf(main, 'Squat')).toHaveAttribute('aria-expanded', 'true');
    const wrong = within(main).getByRole('textbox', {
      name: t('training.fields.repetitions', { number: 2 }),
    });
    expect(wrong).toHaveAttribute('aria-invalid', 'true');
    expect(wrong).toHaveValue('tien');

    await user.clear(wrong);
    await user.type(wrong, '8');
    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.lines[1]?.sets[1]).toEqual({ amount: 8, weightKg: 12.5, done: true });
  });

  it('outlines a weight off the half-kilo steps and not the repetitions beside it, and sends the weight once it is fixed', async () => {
    const { main, user, fake, router, t } = await training(
      'nl',
      trainingAnswer(201, stored),
      ...homeAnswers,
    );

    await user.click(rowOf(main, 'Squat'));
    const weight = within(main).getByRole('textbox', {
      name: t('training.fields.kg', { number: 1 }),
    });
    const reps = within(main).getByRole('textbox', {
      name: t('training.fields.repetitions', { number: 1 }),
    });
    await user.clear(weight);
    await user.type(weight, '12,3');

    expect(weight).toHaveAttribute('aria-invalid', 'true');
    expect(reps).toHaveAttribute('aria-invalid', 'false');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    expect(within(main).getByRole('alert')).toHaveTextContent(t('training.checkValues'));
    expect(savesIn(fake)).toEqual([]);

    await user.clear(weight);
    await user.type(weight, '12,0');

    expect(weight).toHaveAttribute('aria-invalid', 'false');

    await user.click(within(main).getByRole('button', { name: t('training.save') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(savesIn(fake)[0]?.lines[1]?.sets[0]).toEqual({ amount: 10, weightKg: 12, done: true });
  });

  it('opens another workout as another page, with nothing held from the one before', async () => {
    const { main, user, router, t } = await training('nl', workoutAnswer(openedOther));
    const noteName = `${t('training.note')} ${t('training.optional')}`;

    await user.type(within(main).getByRole('textbox', { name: noteName }), 'Knie voelde stijf');
    await router.navigate(`/training/${keys.otherWorkout}`);

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training B' }),
    ).toBeVisible();
    expect(within(main).getByRole('textbox', { name: noteName })).toHaveValue('');
  });

  it('shows the not-found text for a workout the client does not have', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me), errorOf('not_found'));
    const { t } = renderApp(trainingAddress);

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByRole('button', { name: t('training.save') })).toBeNull();
    expect(within(main).getByRole('link', { name: t('training.toToday') })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('shows a failed load with "try again", which asks for the workout again', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      noAnswer,
      workoutAnswer(opened),
    );
    const { t } = renderApp(trainingAddress);

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));

    await user.click(within(main).getByRole('button', { name: t('training.retry') }));

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training A' }),
    ).toBeVisible();
    expect(requestsTo(fake).map(({ path }) => path)).toEqual([
      '/api/auth/session',
      '/api/me',
      `/api/me/workouts/${keys.workout}`,
      `/api/me/workouts/${keys.workout}`,
    ]);
  });
});
