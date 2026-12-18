import type { Language, MeResponse, TrainingView } from '@herstelcoach/shared';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  meAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  trainingAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayOf, momentOf, timeOf } from '../client-home/when.ts';

const practitioner: MeResponse = {
  id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
  name: 'Kees Kracht',
  role: 'practitioner',
  isOwner: false,
  language: 'nl',
};

const clientId = '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e';
const trainingId = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const address = `/clients/${clientId}/trainings/${trainingId}`;
const apiPath = `/api/clients/${clientId}/trainings/${trainingId}`;

/**
 * "Training A" as the client stored it: a squat, three sets of 10 at 12.5 kg prescribed — the
 * second heavier with fewer repetitions, the third not done — effort 7 and less pain; a plank, two
 * sets of 30 seconds prescribed, with no effort or pain; and a note.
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
      lineKey: '8b3f4e5d-6c7b-4a1f-9e2d-3c4d5e6f7a80',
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
      lineKey: '9c4a5f6e-7d8c-4b2a-8f3e-4d5e6f7a8b90',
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

/**
 * The page of `training`, opened by a practitioner of the client's team whose account is in
 * `language`, with `more` answering what is asked after the training.
 */
async function openedTraining(language: Language, training: TrainingView, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...practitioner, language }),
    trainingAnswer(200, training),
    ...more,
  );
  const { router, t } = renderApp(address, { preferred: language });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: training.workoutName });
  return { fake, router, main, t };
}

/** The text of each set of an exercise as the training shows it, its white space made single. */
function setTexts(main: HTMLElement, exercise: string): string[] {
  const line = within(main).getByRole('region', { name: new RegExp(`^${exercise}\\b`) });
  return within(line)
    .getAllByRole('listitem')
    .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim());
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the team’s training page', () => {
  it.each([
    ['nl', '12,5'],
    ['en', '12.5'],
  ] as const)(
    'shows the client’s training read-only — when, each exercise with its sets, effort and pain, and the note — with no way to change it, in %s',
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
      expect(within(main).queryByRole('button')).toBeNull();
      expect(within(main).queryByRole('textbox')).toBeNull();
      expect(within(main).getByRole('link', { name: t('teamTraining.toClient') })).toHaveAttribute(
        'href',
        `/clients/${clientId}`,
      );
    },
  );

  it.each(['nl', 'en'] as const)('says when the training was edited, in %s', async (language) => {
    const editedAt = '2026-12-17T19:00:00.000Z';
    const { main, t } = await openedTraining(language, { ...stored, editedAt });

    expect(
      within(main).getByText(t('trainings.editedAt', { when: momentOf(editedAt, language) })),
    ).toBeVisible();
  });

  it('shows a training with no note without the note’s heading or an empty text', async () => {
    const { main, t } = await openedTraining('nl', { ...stored, note: null });

    expect(within(main).queryByRole('heading', { name: t('training.note') })).toBeNull();
    expect(within(main).getAllByRole('region')).toEqual([
      within(main).getByRole('region', { name: /^Squat\b/ }),
      within(main).getByRole('region', { name: /^Plank\b/ }),
    ]);
    for (const paragraph of main.querySelectorAll('p')) {
      expect(paragraph.textContent?.trim()).not.toBe('');
    }
  });

  it('opens another training of the client as another page, with nothing held from the one before', async () => {
    const otherId = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
    const other: TrainingView = { ...stored, id: otherId, workoutName: 'Training B' };
    const { fake, router, main } = await openedTraining('nl', stored, trainingAnswer(200, other));

    await router.navigate(`/clients/${clientId}/trainings/${otherId}`);

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training B' }),
    ).toBeVisible();
    expect(within(main).queryByText('Training A')).toBeNull();
    expect(requestsTo(fake).at(-1)).toMatchObject({
      method: 'GET',
      path: `/api/clients/${clientId}/trainings/${otherId}`,
    });
  });

  it('opens the same training id under another client as another page, which the server answers not_found', async () => {
    const otherClientId = '5e7a9c1b-3d5f-4a7b-9c1d-2e3f4a5b6c7d';
    const { fake, router, main, t } = await openedTraining('nl', stored, errorOf('not_found'));

    await router.navigate(`/clients/${otherClientId}/trainings/${trainingId}`);

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByText('Training A')).toBeNull();
    expect(requestsTo(fake).at(-1)).toMatchObject({
      method: 'GET',
      path: `/api/clients/${otherClientId}/trainings/${trainingId}`,
    });
  });

  it('says it is loading the training while the answer is awaited', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(practitioner), pendingAnswer);
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');

    expect(await within(main).findByText(t('teamTraining.loading'))).toBeVisible();
    expect(
      within(main).getByRole('heading', { level: 1, name: t('teamTraining.heading') }),
    ).toBeVisible();
  });

  it('shows a failed load with "try again", which asks for the training again', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitioner),
      errorOf('unexpected'),
      trainingAnswer(200, stored),
    );
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    await userEvent
      .setup()
      .click(within(main).getByRole('button', { name: t('teamTraining.retry') }));

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Training A' }),
    ).toBeVisible();
    expect(requestsTo(fake).filter(({ path }) => path === apiPath)).toHaveLength(2);
  });

  it('shows the not-found text and nothing of a training the server answers not_found, with the way back to the client', async () => {
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(practitioner), errorOf('not_found'));
    const { t } = renderApp(address);
    const main = await screen.findByRole('main');

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByRole('region')).toBeNull();
    expect(within(main).queryByRole('button')).toBeNull();
    expect(within(main).getByRole('link', { name: t('teamTraining.toClient') })).toHaveAttribute(
      'href',
      `/clients/${clientId}`,
    );
  });
});
