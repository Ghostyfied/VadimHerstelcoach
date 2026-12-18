import type { Language, MeResponse, TrainingList } from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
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
  sessionAnswer,
  trainingListAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { dayOf, timeOf } from '../client-home/when.ts';

const me: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Chris Cliënt',
  role: 'client',
  isOwner: false,
  language: 'nl',
};

const ids = {
  latest: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  earlier: '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
  first: '2c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f',
};

/** Three trainings as the server lists them, the latest first; the middle one edited since. */
const listed: TrainingList = {
  trainings: [
    {
      id: ids.latest,
      loggedAt: '2026-12-17T17:45:00.000Z',
      loggedOn: '2026-12-17',
      workoutName: 'Training B',
      editedAt: null,
    },
    {
      id: ids.earlier,
      loggedAt: '2026-12-17T08:05:00.000Z',
      loggedOn: '2026-12-17',
      workoutName: 'Training A',
      editedAt: '2026-12-17T19:00:00.000Z',
    },
    {
      id: ids.first,
      loggedAt: '2026-12-14T09:30:00.000Z',
      loggedOn: '2026-12-14',
      workoutName: 'Training A',
      editedAt: null,
    },
  ],
};

/** The list of trainings in `language`, opened by a client, with `answers` for what it asks. */
async function trainings(language: Language, ...answers: Answer[]) {
  const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer({ ...me, language }), ...answers);
  const { router, t } = renderApp('/trainings', { preferred: language });
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', { level: 1, name: t('trainings.heading') });
  return { fake, router, main, t, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the list of trainings', () => {
  it.each(['nl', 'en'] as const)(
    'shows each training as the server lists it, the latest first, with its workout, its day and time, and "edited" only when edited, in %s',
    async (language) => {
      const { main, fake, t } = await trainings(language, trainingListAnswer(listed));

      const links = await within(main).findAllByRole('link', { name: /^Training/ });

      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        `/trainings/${ids.latest}`,
        `/trainings/${ids.earlier}`,
        `/trainings/${ids.first}`,
      ]);
      listed.trainings.forEach(({ workoutName, loggedOn, loggedAt, editedAt }, index) => {
        const link = links[index];
        expect(link).toHaveTextContent(workoutName);
        expect(link).toHaveTextContent(
          t('trainings.when', { day: dayOf(loggedOn, language), time: timeOf(loggedAt, language) }),
        );
        if (editedAt === null) {
          expect(link).not.toHaveTextContent(t('trainings.edited'));
        } else {
          expect(link).toHaveTextContent(t('trainings.edited'));
        }
      });
      expect(requestsTo(fake).at(-1)?.path).toBe('/api/me/trainings');
      expect(within(main).getByRole('link', { name: t('training.toToday') })).toHaveAttribute(
        'href',
        '/',
      );
    },
  );

  it('opens a training from the list', async () => {
    const { main, user, router } = await trainings('nl', trainingListAnswer(listed));

    await user.click(await within(main).findByRole('link', { name: /^Training B/ }));

    expect(router.state.location.pathname).toBe(`/trainings/${ids.latest}`);
  });

  it('says it is loading the trainings while the answer is awaited', async () => {
    const { main, t } = await trainings('nl', pendingAnswer);

    expect(await within(main).findByText(t('trainings.loading'))).toBeVisible();
  });

  it('says so when the client has logged no training yet', async () => {
    const { main, t } = await trainings('en', trainingListAnswer({ trainings: [] }));

    expect(await within(main).findByText(t('trainings.none'))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
  });

  it('shows a failed load with "try again", which asks for the list again', async () => {
    const { main, user, fake, t } = await trainings(
      'nl',
      noAnswer,
      errorOf('unexpected'),
      trainingListAnswer(listed),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    await user.click(within(main).getByRole('button', { name: t('trainings.retry') }));
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    await user.click(within(main).getByRole('button', { name: t('trainings.retry') }));

    await waitFor(() =>
      expect(within(main).getAllByRole('link', { name: /^Training/ })).toHaveLength(3),
    );
    expect(requestsTo(fake).filter(({ path }) => path === '/api/me/trainings')).toHaveLength(3);
  });
});
