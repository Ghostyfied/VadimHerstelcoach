import {
  type createTranslator,
  type Language,
  type MeResponse,
  type TodayView,
  type TrainingEdit,
  type TrainingView,
  trainingEditSchema,
} from '@herstelcoach/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  pendingAnswer,
  requestsTo,
  runningTrajectory,
  sessionAnswer,
  todayAnswer,
  trainingAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayOf, momentOf, timeOf } from '../client-home/when.ts';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Chris Cliënt',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const trainingId = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const address = `/trainings/${trainingId}`;
const apiPath = `/api/me/trainings/${trainingId}`;

const lineKeys = {
  squat: '8b3f4e5d-6c7b-4a1f-9e2d-3c4d5e6f7a80',
  plank: '9c4a5f6e-7d8c-4b2a-8f3e-4d5e6f7a8b90',
};

/**
 * "Training A" as stored: a squat, three sets of 10 at 12.5 kg prescribed — the first set as
 * prescribed, the second heavier with fewer repetitions, the third not done — effort 7 and less
 * pain; and a plank, two sets of 30 seconds prescribed, the second held 25, with no effort or pain;
 * and a note.
 */
const stored: TrainingView = {
  id: trainingId,
  loggedAt: '2026-12-17T08:05:00.000Z',
  loggedOn: '2026-12-17',
  editedAt: null,
  workoutName: 'Training A',
  note: 'Knie voelde stijf',
  lines: [
    {
      lineKey: lineKeys.squat,
      exerciseName: 'Squat',
      measure: 'weighted_repetitions',
      prescribed: { sets: 3, amount: 10, weightKg: 12.5 },
      effort: 7,
      pain: 'less',
      sets: [
        { amount: 10, weightKg: 12.5, done: true, asPrescribed: true },
        { amount: 8, weightKg: 15, done: true, asPrescribed: false },
        { amount: null, weightKg: null, done: false, asPrescribed: false },
      ],
    },
    {
      lineKey: lineKeys.plank,
      exerciseName: 'Plank',
      measure: 'seconds',
      prescribed: { sets: 2, amount: 30, weightKg: null },
      effort: null,
      pain: null,
      sets: [
        { amount: 30, weightKg: null, done: true, asPrescribed: true },
        { amount: 25, weightKg: null, done: true, asPrescribed: false },
      ],
    },
  ],
};

/** The client's today while their trajectory runs, as the page reads it after a conflict. */
const runningToday: TodayView = {
  date: '2026-12-18',
  weekday: 5,
  schema: null,
  nextTrainingDate: null,
  updates: [],
  trajectory: runningTrajectory,
};

const editedAt = '2026-12-17T19:00:00.000Z';
const editedElsewhereAt = '2026-12-18T07:15:00.000Z';
const editedOnAThirdAt = '2026-12-18T08:30:00.000Z';

/** `training` as edited at `at`, with the first set of its squat done with `firstReps` repetitions. */
function editedVersion(training: TrainingView, at: string, firstReps: number): TrainingView {
  const [squat, plank] = training.lines;
  const [first, ...rest] = squat.sets;
  return {
    ...training,
    editedAt: at,
    lines: [
      { ...squat, sets: [{ ...first, amount: firstReps, asPrescribed: false }, ...rest] },
      plank,
    ],
  };
}

/** The edit "Training A" sends when the client changed only the squat's first set to 9 repetitions. */
function firstSetToNine(basedOnEditedAt: string | null): TrainingEdit {
  return {
    basedOnEditedAt,
    note: 'Knie voelde stijf',
    lines: [
      {
        lineKey: lineKeys.squat,
        effort: 7,
        pain: 'less',
        sets: [
          { amount: 9, weightKg: 12.5, done: true },
          { amount: 8, weightKg: 15, done: true },
          { amount: null, weightKg: null, done: false },
        ],
      },
      {
        lineKey: lineKeys.plank,
        effort: null,
        pain: null,
        sets: [
          { amount: 30, weightKg: null, done: true },
          { amount: 25, weightKg: null, done: true },
        ],
      },
    ],
  };
}

/**
 * The page of `training` in `language`, opened by a client, with `more` answering what the page
 * asks after the training.
 */
async function openedTraining(language: Language, training: TrainingView, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...me, language }),
    trainingAnswer(200, training),
    ...more,
  );
  const { router, t } = renderApp(address, { preferred: language });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: training.workoutName });
  return { fake, router, main, t, user: userEvent.setup() };
}

/** The edits the page sent, in order, each parsed with the shared schema. */
function editsIn(fake: ReturnType<typeof fakeApi>): TrainingEdit[] {
  return requestsTo(fake)
    .filter(({ path, method }) => path === apiPath && method === 'PUT')
    .map(({ body }) => trainingEditSchema.parse(body));
}

/** The text of each set of an exercise as the training shows it, its white space made single. */
function setTexts(main: HTMLElement, exercise: string): string[] {
  const line = within(main).getByRole('region', { name: new RegExp(`^${exercise}\\b`) });
  return within(line)
    .getAllByRole('listitem')
    .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim());
}

/** A field of a set of the opened exercise. */
function fieldIn(main: HTMLElement, name: string): HTMLElement {
  return within(main).getByRole('textbox', { name });
}

/** The buttons of a question: effort's steps by number, pain's choices by name. */
function choiceIn(main: HTMLElement, question: string, name: string): HTMLElement {
  return within(within(main).getByRole('group', { name: question })).getByRole('button', { name });
}

/** Opens the form, and changes the squat's first set to 9 repetitions. */
async function changeFirstSet(
  main: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  t: ReturnType<typeof createTranslator>['t'],
) {
  await user.click(within(main).getByRole('button', { name: t('trainings.change') }));
  const reps = fieldIn(main, t('training.fields.repetitions', { number: 1 }));
  await user.clear(reps);
  await user.type(reps, '9');
  return reps;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a stored training', () => {
  it.each([
    ['nl', '12,5'],
    ['en', '12.5'],
  ] as const)(
    'shows each exercise with what was prescribed beside what was done, effort, pain and the note, in %s',
    async (language, twelveAndAHalf) => {
      const { main, fake, t } = await openedTraining(language, stored);

      expect(requestsTo(fake).at(-1)).toMatchObject({ method: 'GET', path: apiPath });
      expect(
        within(main).getByText(
          t('trainings.loggedAt', {
            day: dayOf(stored.loggedOn, language),
            time: timeOf(stored.loggedAt, language),
          }),
        ),
      ).toBeVisible();

      const squat = within(main).getByRole('region', { name: /^Squat\b/ });
      expect(within(squat).getByRole('heading', { level: 2 })).toHaveTextContent(
        t('training.prescription.weighted_repetitions', {
          sets: 3,
          amount: 10,
          weight: twelveAndAHalf,
        }),
      );
      const kg = (weight: string) => t('trainings.weight', { weight });
      const reps = (amount: number) => t('trainings.amount.repetitions', { amount });
      expect(setTexts(main, 'Squat')).toEqual([
        `${t('training.set', { number: 1 })} ${kg(twelveAndAHalf)} ${reps(10)}`,
        `${t('training.set', { number: 2 })} ${kg('15')} ${reps(8)}`,
        `${t('training.set', { number: 3 })} ${t('training.noValue')} ${t('training.noValue')} ${t('training.setNotDone')}`,
      ]);
      expect(within(squat).getByText(t('training.effort')).nextElementSibling).toHaveTextContent(
        t('trainings.effortValue', { effort: 7, label: t('training.effortScale.7') }),
      );
      expect(within(squat).getByText(t('training.pain')).nextElementSibling).toHaveTextContent(
        t('training.pains.less'),
      );

      const plank = within(main).getByRole('region', { name: /^Plank\b/ });
      expect(within(plank).getByRole('heading', { level: 2 })).toHaveTextContent(
        t('training.prescription.seconds', { sets: 2, amount: 30 }),
      );
      const seconds = (amount: number) => t('trainings.amount.seconds', { amount });
      expect(setTexts(main, 'Plank')).toEqual([
        `${t('training.set', { number: 1 })} ${seconds(30)}`,
        `${t('training.set', { number: 2 })} ${seconds(25)}`,
      ]);
      expect(within(plank).getByText(t('training.effort')).nextElementSibling).toHaveTextContent(
        t('trainings.notGiven'),
      );
      expect(within(plank).getByText(t('training.pain')).nextElementSibling).toHaveTextContent(
        t('trainings.notGiven'),
      );

      expect(within(main).getByText('Knie voelde stijf')).toBeVisible();
      expect(within(main).getByRole('button', { name: t('trainings.change') })).toBeVisible();
      const editedPrefix = t('trainings.editedAt', { when: '' }).trim();
      expect(within(main).queryByText((text) => text.startsWith(editedPrefix))).toBeNull();
      expect(within(main).getByRole('link', { name: t('trainings.toList') })).toHaveAttribute(
        'href',
        '/trainings',
      );
    },
  );

  it.each(['nl', 'en'] as const)('says when it was edited, in %s', async (language) => {
    const { main, t } = await openedTraining(language, { ...stored, editedAt });

    expect(
      within(main).getByText(t('trainings.editedAt', { when: momentOf(editedAt, language) })),
    ).toBeVisible();
  });

  it('says it is loading the training while the answer is awaited', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me), pendingAnswer);
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');

    expect(await within(main).findByText(t('trainings.trainingLoading'))).toBeVisible();
    expect(
      within(main).getByRole('heading', { level: 1, name: t('trainings.trainingHeading') }),
    ).toBeVisible();
  });

  it('shows a failed load with "try again", which asks for the training again', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      errorOf('unexpected'),
      trainingAnswer(200, stored),
    );
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');
    const user = userEvent.setup();

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    await user.click(within(main).getByRole('button', { name: t('trainings.retry') }));

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training A' }),
    ).toBeVisible();
    expect(requestsTo(fake).filter(({ path }) => path === apiPath)).toHaveLength(2);
  });

  it('shows the not-found text for a training the client does not have', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me), errorOf('not_found'));
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByRole('button', { name: t('trainings.change') })).toBeNull();
  });
});

describe('the edit of a training', () => {
  it('opens the form with the stored values: a set that differs with its own values, a set not done as not done, effort and pain as set, and the note', async () => {
    const { main, user, t } = await openedTraining('nl', stored);

    await user.click(within(main).getByRole('button', { name: t('trainings.change') }));

    // With no blocks, the exercises' rows sit right below the page's heading, one level down.
    for (const name of ['Squat', 'Plank']) {
      expect(
        within(main).getByRole('heading', { level: 2, name: new RegExp(`^${name}\\b`) }),
      ).toContainElement(within(main).getByRole('button', { name: new RegExp(`^${name}\\b`) }));
    }
    expect(within(main).queryByRole('heading', { level: 3 })).toBeNull();
    expect(fieldIn(main, t('training.fields.kg', { number: 1 }))).toHaveValue('12,5');
    expect(fieldIn(main, t('training.fields.repetitions', { number: 1 }))).toHaveValue('10');
    expect(fieldIn(main, t('training.fields.kg', { number: 2 }))).toHaveValue('15');
    expect(fieldIn(main, t('training.fields.repetitions', { number: 2 }))).toHaveValue('8');
    expect(fieldIn(main, t('training.fields.repetitions', { number: 3 }))).toHaveValue('');
    expect(
      within(main).getByRole('button', { name: t('training.setNotDoneLabel', { number: 3 }) }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(main).getByRole('button', { name: t('training.setNotDoneLabel', { number: 2 }) }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(choiceIn(main, t('training.effort'), '7')).toHaveAttribute('aria-pressed', 'true');
    expect(choiceIn(main, t('training.pain'), t('training.pains.less'))).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(main).getByRole('textbox', {
        name: `${t('training.note')} ${t('training.optional')}`,
      }),
    ).toHaveValue('Knie voelde stijf');

    await user.click(within(main).getByRole('button', { name: /^Plank\b/ }));

    expect(fieldIn(main, t('training.fields.seconds', { number: 2 }))).toHaveValue('25');
  });

  it('sends "save changes" with the editedAt it opened with, then shows the training as stored', async () => {
    const saved = editedVersion({ ...stored, editedAt }, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      { ...stored, editedAt },
      trainingAnswer(200, saved),
      trainingAnswer(200, saved),
    );

    await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake)).toEqual([firstSetToNine(editedAt)]);
    expect(setTexts(main, 'Squat')[0]).toContain(t('trainings.amount.repetitions', { amount: 9 }));
    expect(
      within(main).getByText(
        t('trainings.editedAt', { when: momentOf('2026-12-18T09:00:00.000Z', 'nl') }),
      ),
    ).toBeVisible();
  });

  it('keeps the form on a conflict, says the training was changed elsewhere, and "save mine over it" sends the same values with the newer editedAt', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const mine = editedVersion(elsewhere, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      todayAnswer(runningToday),
      trainingAnswer(200, elsewhere),
      trainingAnswer(200, mine),
      trainingAnswer(200, mine),
    );

    const reps = await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByText(t('trainings.editConflict'))).toBeVisible();
    expect(reps).toHaveValue('9');
    expect(within(main).queryByRole('button', { name: t('trainings.saveChanges') })).toBeNull();
    expect(within(main).getByRole('button', { name: t('trainings.discardMine') })).toBeVisible();

    await user.click(within(main).getByRole('button', { name: t('trainings.saveMineOver') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake)).toEqual([firstSetToNine(null), firstSetToNine(editedElsewhereAt)]);
    expect(setTexts(main, 'Squat')[0]).toContain(t('trainings.amount.repetitions', { amount: 9 }));
  });

  it('"try again" after "save mine over it" failed sends the edit over the newer copy again', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const mine = editedVersion(elsewhere, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      todayAnswer(runningToday),
      trainingAnswer(200, elsewhere),
      noAnswer,
      trainingAnswer(200, mine),
      trainingAnswer(200, mine),
    );

    await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));
    await user.click(
      await within(main).findByRole('button', { name: t('trainings.saveMineOver') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    expect(within(main).queryByText(t('trainings.editConflict'))).toBeNull();

    await user.click(within(main).getByRole('button', { name: t('training.tryAgain') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake).map(({ basedOnEditedAt }) => basedOnEditedAt)).toEqual([
      null,
      editedElsewhereAt,
      editedElsewhereAt,
    ]);
  });

  it('offers the choices again when "save mine over it" meets a third copy, and then sends it over that one', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const third = editedVersion(stored, editedOnAThirdAt, 12);
    const mine = editedVersion(third, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      todayAnswer(runningToday),
      trainingAnswer(200, elsewhere),
      errorOf('conflict'),
      todayAnswer(runningToday),
      trainingAnswer(200, third),
      trainingAnswer(200, mine),
      trainingAnswer(200, mine),
    );

    const reps = await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));
    await user.click(
      await within(main).findByRole('button', { name: t('trainings.saveMineOver') }),
    );
    await waitFor(() => expect(editsIn(fake)).toHaveLength(2));

    expect(await within(main).findByText(t('trainings.editConflict'))).toBeVisible();
    expect(reps).toHaveValue('9');

    await user.click(within(main).getByRole('button', { name: t('trainings.saveMineOver') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake)).toEqual([
      firstSetToNine(null),
      firstSetToNine(editedElsewhereAt),
      firstSetToNine(editedOnAThirdAt),
    ]);
  });

  it('keeps the edit and its conflict through a reading of the training that failed, and shows both once it is read again', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const mine = editedVersion(elsewhere, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      todayAnswer(runningToday),
      noAnswer,
      trainingAnswer(200, elsewhere),
      trainingAnswer(200, mine),
      trainingAnswer(200, mine),
    );

    await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));
    await user.click(await within(main).findByRole('button', { name: t('trainings.retry') }));

    expect(await within(main).findByText(t('trainings.editConflict'))).toBeVisible();
    expect(fieldIn(main, t('training.fields.repetitions', { number: 1 }))).toHaveValue('9');

    await user.click(within(main).getByRole('button', { name: t('trainings.saveMineOver') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake)).toEqual([firstSetToNine(null), firstSetToNine(editedElsewhereAt)]);
  });

  it('"discard mine" leaves the form and shows the training as changed elsewhere, and opening the form again offers no conflict', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      todayAnswer(runningToday),
      trainingAnswer(200, elsewhere),
    );

    await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));
    await user.click(await within(main).findByRole('button', { name: t('trainings.discardMine') }));

    expect(setTexts(main, 'Squat')[0]).toContain(t('trainings.amount.repetitions', { amount: 11 }));
    expect(
      within(main).getByText(t('trainings.editedAt', { when: momentOf(editedElsewhereAt, 'nl') })),
    ).toBeVisible();
    expect(editsIn(fake)).toHaveLength(1);

    await user.click(within(main).getByRole('button', { name: t('trainings.change') }));

    expect(fieldIn(main, t('training.fields.repetitions', { number: 1 }))).toHaveValue('11');
    expect(within(main).queryByText(t('trainings.editConflict'))).toBeNull();
    expect(within(main).getByRole('button', { name: t('trainings.saveChanges') })).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'reads today again on a conflict, and when the trajectory is not running says so and keeps every field as filled in, in %s',
    async (language) => {
      const saved = editedVersion(stored, '2026-12-18T09:00:00.000Z', 9);
      const { main, user, fake, t } = await openedTraining(
        language,
        stored,
        errorOf('conflict'),
        todayAnswer({
          ...runningToday,
          trajectory: { state: 'planned', startDate: '2027-01-04', endDate: '2027-03-28' },
        }),
        trainingAnswer(200, saved),
        trainingAnswer(200, saved),
      );
      const noteName = `${t('training.note')} ${t('training.optional')}`;

      await changeFirstSet(main, user, t);
      await user.click(choiceIn(main, t('training.effort'), '5'));
      await user.click(choiceIn(main, t('training.pain'), t('training.pains.more')));
      const note = within(main).getByRole('textbox', { name: noteName });
      await user.clear(note);
      await user.type(note, 'Knie beter');
      await user.click(within(main).getByRole('button', { name: /^Plank\b/ }));
      const seconds = fieldIn(main, t('training.fields.seconds', { number: 2 }));
      await user.clear(seconds);
      await user.type(seconds, '28');
      await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.notRunning'));
      expect(within(main).queryByText(t('trainings.editConflict'))).toBeNull();
      expect(within(main).queryByRole('button', { name: t('training.tryAgain') })).toBeNull();
      expect(requestsTo(fake).slice(3)).toEqual([
        expect.objectContaining({ method: 'PUT', path: apiPath }),
        { method: 'GET', path: '/api/me/today', body: undefined },
      ]);
      expect(seconds).toHaveValue('28');
      expect(within(main).getByRole('textbox', { name: noteName })).toHaveValue('Knie beter');
      await user.click(within(main).getByRole('button', { name: /^Squat\b/ }));
      expect(fieldIn(main, t('training.fields.repetitions', { number: 1 }))).toHaveValue('9');
      expect(choiceIn(main, t('training.effort'), '5')).toHaveAttribute('aria-pressed', 'true');
      expect(choiceIn(main, t('training.pain'), t('training.pains.more'))).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Once the trajectory runs, the same edit is sent again, on the copy it was made on.
      await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

      expect(
        await within(main).findByRole('button', { name: t('trainings.change') }),
      ).toBeVisible();
      const [first, second] = editsIn(fake);
      const [squat, plank] = firstSetToNine(null).lines;
      expect(first).toEqual({
        basedOnEditedAt: null,
        note: 'Knie beter',
        lines: [
          { ...squat, effort: 5, pain: 'more' },
          { ...plank, sets: [plank?.sets[0], { amount: 28, weightKg: null, done: true }] },
        ],
      });
      expect(second).toEqual(first);
      expect(within(main).queryByText(t('training.notRunning'))).toBeNull();
    },
  );

  it('keeps the edit conflict’s own handling when today cannot be read after a conflict', async () => {
    const elsewhere = editedVersion(stored, editedElsewhereAt, 11);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('conflict'),
      noAnswer,
      trainingAnswer(200, elsewhere),
    );

    const reps = await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByText(t('trainings.editConflict'))).toBeVisible();
    expect(within(main).getByRole('button', { name: t('trainings.saveMineOver') })).toBeVisible();
    expect(within(main).queryByText(t('training.notRunning'))).toBeNull();
    expect(within(main).queryByText(t('errors.unreachable'))).toBeNull();
    expect(reps).toHaveValue('9');
    expect(requestsTo(fake).slice(3)).toEqual([
      expect.objectContaining({ method: 'PUT', path: apiPath }),
      { method: 'GET', path: '/api/me/today', body: undefined },
      { method: 'GET', path: apiPath, body: undefined },
    ]);
  });

  it('answers values the server refused with the hint to check them, not with "try again", and keeps them', async () => {
    const saved = editedVersion(stored, '2026-12-18T09:00:00.000Z', 9);
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      errorOf('invalid_input'),
      trainingAnswer(200, saved),
      trainingAnswer(200, saved),
    );

    const reps = await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.notAccepted'));
    expect(within(main).queryByRole('button', { name: t('training.tryAgain') })).toBeNull();
    expect(reps).toHaveValue('9');

    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    const [first, second] = editsIn(fake);
    expect(first).toEqual(firstSetToNine(null));
    expect(second).toEqual(first);
  });

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'keeps every value when the save fails because %s, and "try again" sends the same edit',
    async (_, failure, code) => {
      const saved = editedVersion(stored, '2026-12-18T09:00:00.000Z', 9);
      const { main, user, fake, t } = await openedTraining(
        'en',
        stored,
        failure,
        trainingAnswer(200, saved),
        trainingAnswer(200, saved),
      );

      const reps = await changeFirstSet(main, user, t);
      await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(reps).toHaveValue('9');

      await user.click(within(main).getByRole('button', { name: t('training.tryAgain') }));

      expect(
        await within(main).findByRole('button', { name: t('trainings.change') }),
      ).toBeVisible();
      expect(editsIn(fake)).toEqual([firstSetToNine(null), firstSetToNine(null)]);
    },
  );

  it('refuses to send a set whose value is no number, outlines it, and sends nothing', async () => {
    const { main, user, fake, t } = await openedTraining('nl', stored);

    await user.click(within(main).getByRole('button', { name: t('trainings.change') }));
    const weight = fieldIn(main, t('training.fields.kg', { number: 2 }));
    await user.clear(weight);
    await user.type(weight, 'zwaar');
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.checkValues'));
    expect(weight).toHaveAttribute('aria-invalid', 'true');
    expect(editsIn(fake)).toEqual([]);
  });

  it('refuses a wrong value in an exercise that is closed, and opens that exercise', async () => {
    const { main, user, fake, t } = await openedTraining('nl', stored);

    await user.click(within(main).getByRole('button', { name: t('trainings.change') }));
    await user.click(within(main).getByRole('button', { name: /^Plank\b/ }));
    const seconds = fieldIn(main, t('training.fields.seconds', { number: 1 }));
    await user.clear(seconds);
    await user.type(seconds, 'lang');
    await user.click(within(main).getByRole('button', { name: /^Squat\b/ }));
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('training.checkValues'));
    expect(within(main).getByRole('button', { name: /^Plank\b/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(fieldIn(main, t('training.fields.seconds', { number: 1 }))).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(editsIn(fake)).toEqual([]);
  });

  it('says at the note that it holds a character it may not, sends nothing, and saves once the note is fixed', async () => {
    const saved = { ...stored, editedAt, note: 'Knie stijf' };
    const { main, user, fake, t } = await openedTraining(
      'nl',
      stored,
      trainingAnswer(200, saved),
      trainingAnswer(200, saved),
    );
    await user.click(within(main).getByRole('button', { name: t('trainings.change') }));
    const note = within(main).getByRole('textbox', {
      name: `${t('training.note')} ${t('training.optional')}`,
    });

    // A control character no keyboard types, as a paste from another program may bring.
    fireEvent.change(note, { target: { value: 'Knie\u0007stijf' } });
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(within(main).getByRole('alert')).toHaveTextContent(t('training.noteRefused'));
    expect(note).toHaveAttribute('aria-invalid', 'true');
    expect(editsIn(fake)).toEqual([]);

    await user.clear(note);
    await user.type(note, 'Knie stijf');
    await user.click(within(main).getByRole('button', { name: t('trainings.saveChanges') }));

    expect(await within(main).findByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(editsIn(fake).map((edit) => edit.note)).toEqual(['Knie stijf']);
  });

  it('opens another training as another page, with no edit held from the one before', async () => {
    const otherId = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
    const other = { ...stored, id: otherId, workoutName: 'Training B' };
    const { main, user, router, fake, t } = await openedTraining(
      'nl',
      stored,
      trainingAnswer(200, other),
    );

    await changeFirstSet(main, user, t);
    await router.navigate(`/trainings/${otherId}`);

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training B' }),
    ).toBeVisible();
    expect(within(main).getByRole('button', { name: t('trainings.change') })).toBeVisible();
    expect(within(main).queryByRole('textbox')).toBeNull();
    expect(requestsTo(fake).at(-1)?.path).toBe(`/api/me/trainings/${otherId}`);
  });

  it('leaves the form on "cancel" with nothing sent, and shows the training as stored', async () => {
    const { main, user, fake, t } = await openedTraining('nl', stored);

    await changeFirstSet(main, user, t);
    await user.click(within(main).getByRole('button', { name: t('trainings.cancel') }));

    await waitFor(() =>
      expect(within(main).getByRole('button', { name: t('trainings.change') })).toBeVisible(),
    );
    expect(setTexts(main, 'Squat')[0]).toContain(t('trainings.amount.repetitions', { amount: 10 }));
    expect(editsIn(fake)).toEqual([]);
  });
});
