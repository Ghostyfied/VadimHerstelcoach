import {
  createTranslator,
  type ErrorCode,
  type ExerciseResponse,
  type Language,
  type MeResponse,
} from '@herstelcoach/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  exerciseAnswer,
  exerciseListAnswer,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const exerciseId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const exercisePath = `/api/exercises/${exerciseId}`;

function practitionerIn(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Sam Proef',
    role: 'practitioner',
    isOwner: false,
    language,
  };
}

const kneeBend: ExerciseResponse = {
  id: exerciseId,
  name: 'Kniebuiging',
  measure: 'weighted_repetitions',
  instructions: 'Sta rechtop.\nBuig langzaam door de knieën.',
  creatorName: 'Kees Kracht',
  createdAt: '2026-12-01T09:00:00.000Z',
  archived: false,
  favourite: false,
  canChange: true,
  video: null,
};

/**
 * The exercise `exerciseId` opened by a practitioner whose account is in `language`, for a
 * browser that prefers the other language; `t` gives the texts in the account's language.
 */
async function opened(language: Language, ...answers: Answer[]) {
  return openedWith(language, undefined, answers);
}

/** As `opened`, in English, with `state` as the history state the link that opened it handed it. */
async function openedFrom(state: unknown, ...answers: Answer[]) {
  return openedWith('en', state, answers);
}

async function openedWith(language: Language, state: unknown, answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp(
    { pathname: `/library/${exerciseId}`, state },
    { preferred: language === 'nl' ? 'en' : 'nl' },
  );
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t, user: userEvent.setup() };
}

/** The requests after the session's two, as sent. */
function afterSession(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(2);
}

const load = { method: 'GET', path: exercisePath, body: undefined };

type Translate = ReturnType<typeof createTranslator>['t'];

function starOf(main: HTMLElement, t: Translate) {
  return within(main).getByRole('button', {
    name: t('library.favourite', { name: kneeBend.name }),
  });
}

/** The names of the actions the page offers, links and buttons, the star and the way back left out. */
function actionsIn(main: HTMLElement, t: Translate): string[] {
  const names = [
    ...within(main).queryAllByRole('link'),
    ...within(main).queryAllByRole('button'),
  ].map((element) => element.textContent ?? '');
  return names.filter((name) => name !== '' && name !== t('exercise.toLibrary')).sort();
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the exercise page', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in the account’s language %s, the name, whose it is, the measure, the instructions and the star',
    async (language) => {
      const { main, fake, t } = await opened(language, exerciseAnswer(kneeBend));

      expect(
        await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' }),
      ).toBeVisible();
      expect(within(main).getByText(t('library.by', { name: 'Kees Kracht' }))).toBeVisible();
      expect(within(main).getByText(t('measures.weighted_repetitions'))).toBeVisible();
      expect(
        within(main).getByRole('heading', { level: 2, name: t('exercise.instructions') }),
      ).toBeVisible();
      expect(within(main).getByText(/^Sta rechtop\./).textContent).toBe(kneeBend.instructions);
      expect(starOf(main, t)).toHaveAttribute('aria-pressed', 'false');
      expect(starOf(main, t)).toBeEnabled();
      expect(within(main).queryByText(t('exercise.archived'))).toBeNull();
      expect(afterSession(fake)).toEqual([load]);
    },
  );

  it('shows the name, the creator’s name and the instructions as text, never as markup, with their line breaks', async () => {
    const instructions = 'Eerst <b>dit</b>.\n<script>alert(1)</script>\nDan dat.';
    const { main } = await opened(
      'en',
      exerciseAnswer({
        ...kneeBend,
        name: '<i>Vet</i>',
        creatorName: '<u>Iemand</u>',
        instructions,
      }),
    );

    expect(
      await within(main).findByRole('heading', { level: 1, name: '<i>Vet</i>' }),
    ).toBeVisible();
    expect(within(main).getByText(/<u>Iemand<\/u>/)).toBeVisible();
    expect(within(main).getByText(/^Eerst <b>dit<\/b>\./).textContent).toBe(instructions);
    expect(main.querySelector('b, i, u, script')).toBeNull();
  });

  it('shows no instructions’ heading for an exercise without instructions', async () => {
    const { main, t } = await opened('en', exerciseAnswer({ ...kneeBend, instructions: null }));

    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
    expect(within(main).queryByText(t('exercise.instructions'))).toBeNull();
  });

  it.each([
    [
      'a YouTube link',
      { site: 'youtube', ref: 'aqz-KE-bpKQ' },
      'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    ],
    [
      'a Vimeo link with a key',
      { site: 'vimeo', ref: '76979871', key: '8272103f6e' },
      'https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e',
    ],
  ] as const)(
    'shows the player of %s at once, its frame built from the stored link the answer holds',
    async (_case, link, address) => {
      // The faked answer parses with the shared schema, `kind` and all, as the server's does.
      const { main, t } = await opened(
        'en',
        exerciseAnswer({ ...kneeBend, video: { kind: 'link', ...link } }),
      );

      await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
      const frames = main.querySelectorAll('iframe');
      expect(frames).toHaveLength(1);
      expect(frames[0]?.getAttribute('src')).toBe(address);
      expect(frames[0]).toHaveAttribute('title', t('videoPlayer.title'));
      expect(within(main).queryByRole('button', { name: t('videoPlayer.play') })).toBeNull();
    },
  );

  it.each([
    ['no video', null],
    ['an uploaded video', { kind: 'upload', state: 'ready' } as const],
  ])('holds no frame for an exercise with %s', async (_case, video) => {
    const { main } = await opened('en', exerciseAnswer({ ...kneeBend, video }));

    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('puts the exercise’s id in its request as one part of the path, whatever it holds', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      exerciseAnswer(kneeBend),
    );
    renderApp(`/library/${encodeURIComponent('a/b?c#d')}`);

    await waitFor(() =>
      expect(afterSession(fake)).toEqual([
        { method: 'GET', path: '/api/exercises/a%2Fb%3Fc%23d', body: undefined },
      ]),
    );
  });

  it('shows another exercise as a page of its own: it asks for that one and holds nothing of the first', async () => {
    const otherId = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
    const { main, router, fake } = await opened(
      'en',
      exerciseAnswer(kneeBend),
      exerciseAnswer({ ...kneeBend, id: otherId, name: 'Plank', instructions: null }),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    await act(async () => {
      await router.navigate(`/library/${otherId}`);
    });

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(within(main).queryByText(/^Sta rechtop\./)).toBeNull();
    expect(afterSession(fake)).toEqual([
      load,
      { method: 'GET', path: `/api/exercises/${otherId}`, body: undefined },
    ]);
  });
});

describe('the actions on the exercise page', () => {
  it.each([
    {
      case: 'who may change it, on an exercise not archived',
      exercise: { canChange: true, archived: false },
      actions: ['exercise.edit', 'exercise.archive', 'exercise.copy'],
    },
    {
      case: 'who may not change it, on an exercise not archived',
      exercise: { canChange: false, archived: false },
      actions: ['exercise.copy'],
    },
    {
      case: 'who may change it, on an archived exercise',
      exercise: { canChange: true, archived: true },
      actions: ['exercise.unarchive'],
    },
    {
      case: 'who may not change it, on an archived exercise',
      exercise: { canChange: false, archived: true },
      actions: [],
    },
  ])('offers, to $case, the star and only these: $actions', async ({ exercise, actions }) => {
    const { main, t } = await opened(
      'en',
      exerciseAnswer({ ...kneeBend, ...exercise, favourite: true }),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    expect(actionsIn(main, t)).toEqual(actions.map((key) => t(key)).sort());
    expect(starOf(main, t)).toBeEnabled();
    if (exercise.archived) {
      expect(within(main).getByText(t('exercise.archived'))).toBeVisible();
    } else {
      expect(within(main).queryByText(t('exercise.archived'))).toBeNull();
    }
  });

  it('leads edit to the exercise’s form and "copy and adapt" to a new exercise from it', async () => {
    const { main, t } = await opened('en', exerciseAnswer(kneeBend));

    expect(await within(main).findByRole('link', { name: t('exercise.edit') })).toHaveAttribute(
      'href',
      `/library/${exerciseId}/edit`,
    );
    expect(within(main).getByRole('link', { name: t('exercise.copy') })).toHaveAttribute(
      'href',
      `/library/new?copy=${exerciseId}`,
    );
  });

  it.each([
    ['exercise.edit', `/library/${exerciseId}/edit`, ''],
    ['exercise.copy', '/library/new', `?copy=${exerciseId}`],
  ] as const)(
    'hands %s the library’s address it was opened from, its filter and search included',
    async (key, pathname, search) => {
      const library = '/library?filter=mine&search=knie';
      const { main, router, t, user } = await openedFrom(
        { library },
        exerciseAnswer(kneeBend),
        pendingAnswer,
      );

      await user.click(await within(main).findByRole('link', { name: t(key) }));

      await waitFor(() => expect(router.state.location.pathname).toBe(pathname));
      expect(router.state.location.search).toBe(search);
      expect(router.state.location.state).toEqual({ library });
    },
  );

  it('archives the exercise, and shows it archived as the server then holds it', async () => {
    const { main, fake, t, user } = await opened(
      'en',
      exerciseAnswer(kneeBend),
      noContentAnswer(204),
      exerciseAnswer({ ...kneeBend, archived: true }),
    );

    await user.click(await within(main).findByRole('button', { name: t('exercise.archive') }));

    expect(await within(main).findByText(t('exercise.archived'))).toBeVisible();
    expect(actionsIn(main, t)).toEqual([t('exercise.unarchive')]);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(afterSession(fake)).toEqual([
      load,
      { method: 'POST', path: `${exercisePath}/archive`, body: undefined },
      load,
    ]);
  });

  it('unarchives the exercise, and shows it as the server then holds it', async () => {
    const { main, fake, t, user } = await opened(
      'en',
      exerciseAnswer({ ...kneeBend, archived: true }),
      noContentAnswer(204),
      exerciseAnswer(kneeBend),
    );

    await user.click(await within(main).findByRole('button', { name: t('exercise.unarchive') }));

    expect(await within(main).findByRole('button', { name: t('exercise.archive') })).toBeVisible();
    expect(within(main).queryByText(t('exercise.archived'))).toBeNull();
    expect(afterSession(fake)).toEqual([
      load,
      { method: 'POST', path: `${exercisePath}/unarchive`, body: undefined },
      load,
    ]);
  });

  it.each([
    ['archive', false, true],
    ['unarchive', true, false],
  ] as const)(
    'shows the %s action’s own text for a conflict and loads the exercise again',
    async (action, archivedBefore, archivedNow) => {
      const { main, fake, t, user } = await opened(
        'en',
        exerciseAnswer({ ...kneeBend, archived: archivedBefore }),
        errorOf('conflict', leakedMessage),
        exerciseAnswer({ ...kneeBend, archived: archivedNow }),
      );

      await user.click(await within(main).findByRole('button', { name: t(`exercise.${action}`) }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(
        t(`exercise.conflict.${action}`),
      );
      await waitFor(() =>
        expect(within(main).queryByRole('button', { name: t(`exercise.${action}`) })).toBeNull(),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(within(main).queryByText(t('errors.conflict'))).toBeNull();
      expect(afterSession(fake)).toEqual([
        load,
        { method: 'POST', path: `${exercisePath}/${action}`, body: undefined },
        load,
      ]);
    },
  );

  it('shows the text for an action’s request that failed otherwise, and keeps the exercise', async () => {
    const { main, t, user } = await opened('en', exerciseAnswer(kneeBend), noAnswer);

    await user.click(await within(main).findByRole('button', { name: t('exercise.archive') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    expect(within(main).getByRole('heading', { level: 1, name: 'Kniebuiging' })).toBeVisible();
    expect(within(main).getByRole('button', { name: t('exercise.archive') })).toBeVisible();
  });
});

describe('the star on the exercise page', () => {
  it('marks and unmarks the exercise, loading it again after each', async () => {
    const { main, fake, t, user } = await opened(
      'en',
      exerciseAnswer(kneeBend),
      noContentAnswer(204),
      exerciseAnswer({ ...kneeBend, favourite: true }),
      noContentAnswer(204),
      exerciseAnswer(kneeBend),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    await user.click(starOf(main, t));
    await waitFor(() => expect(starOf(main, t)).toHaveAttribute('aria-pressed', 'true'));
    await user.click(starOf(main, t));
    await waitFor(() => expect(starOf(main, t)).toHaveAttribute('aria-pressed', 'false'));

    expect(afterSession(fake)).toEqual([
      load,
      { method: 'PUT', path: `${exercisePath}/favourite`, body: undefined },
      load,
      { method: 'DELETE', path: `${exercisePath}/favourite`, body: undefined },
      load,
    ]);
  });

  it('removes a mark made earlier on an archived exercise', async () => {
    const { main, fake, t, user } = await opened(
      'en',
      exerciseAnswer({ ...kneeBend, archived: true, favourite: true }),
      noContentAnswer(204),
      exerciseAnswer({ ...kneeBend, archived: true }),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    await user.click(starOf(main, t));

    await waitFor(() => expect(starOf(main, t)).toBeDisabled());
    expect(starOf(main, t)).toHaveAttribute('aria-pressed', 'false');
    expect(afterSession(fake)).toEqual([
      load,
      { method: 'DELETE', path: `${exercisePath}/favourite`, body: undefined },
      load,
    ]);
  });

  it('cannot mark an archived exercise that has no mark', async () => {
    const { main, t } = await opened('en', exerciseAnswer({ ...kneeBend, archived: true }));
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    expect(starOf(main, t)).toBeDisabled();
    expect(starOf(main, t)).toHaveAttribute('aria-pressed', 'false');
  });

  it('says so in its own words when the exercise was archived meanwhile, and loads it again', async () => {
    const { main, fake, t, user } = await opened(
      'en',
      exerciseAnswer(kneeBend),
      errorOf('conflict', leakedMessage),
      exerciseAnswer({ ...kneeBend, archived: true }),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    await user.click(starOf(main, t));

    expect(await within(main).findByRole('alert')).toHaveTextContent(
      t('exercise.conflict.favourite'),
    );
    await waitFor(() => expect(starOf(main, t)).toBeDisabled());
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(afterSession(fake).map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);
  });
});

describe('the way back, and an exercise that does not load', () => {
  it('leads back to the library as it was left, with its filter and search, when opened from it', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      exerciseListAnswer({
        exercises: [
          {
            id: exerciseId,
            name: 'Kniebuiging',
            measure: 'repetitions',
            creatorName: 'Kees Kracht',
            video: 'none',
            favourite: false,
            archived: false,
          },
        ],
      }),
      exerciseAnswer(kneeBend),
      exerciseListAnswer({ exercises: [] }),
    );
    const { router } = renderApp('/library?filter=mine&search=knie', { preferred: 'en' });
    const t = createTranslator('en').t;
    const main = await screen.findByRole('main');

    await user.click(await within(main).findByRole('link', { name: 'Kniebuiging' }));
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
    const back = within(main).getByRole('link', { name: t('exercise.toLibrary') });
    expect(back).toHaveAttribute('href', '/library?filter=mine&search=knie');
    await user.click(back);

    await waitFor(() =>
      expect(afterSession(fake).at(-1)).toEqual({
        method: 'GET',
        path: '/api/exercises?filter=mine&search=knie',
        body: undefined,
      }),
    );
    expect(router.state.location.pathname).toBe('/library');
  });

  it('leads back to the library with no filter when the page was not opened from it', async () => {
    const { main, t } = await opened('en', exerciseAnswer(kneeBend));

    expect(
      await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
    ).toHaveAttribute('href', '/library');
  });

  it.each([
    ['an address elsewhere', 'https://elsewhere.example/x'],
    ['an address on another host', '//x'],
    ['a page under the library', '/library/foo'],
    ['an address that only starts like the library', '/library//x'],
    ['no text', 42],
  ])(
    'leads back to the library with no filter when the history state holds %s',
    async (_case, library) => {
      const { main, t } = await openedFrom({ library }, exerciseAnswer(kneeBend));

      expect(
        await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
      ).toHaveAttribute('href', '/library');
    },
  );

  it.each(['/library', '/library?search=knie'])(
    'leads back to the library’s address %s when the history state holds it',
    async (library) => {
      const { main, t } = await openedFrom({ library }, exerciseAnswer(kneeBend));

      expect(
        await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
      ).toHaveAttribute('href', library);
    },
  );

  it('says the copy’s video was not copied when the form said so, and keeps only the way back in its history state', async () => {
    const library = '/library?filter=mine';
    const { main, t, router } = await openedFrom(
      { library, videoNotCopied: true },
      exerciseAnswer(kneeBend),
    );

    expect(await within(main).findByText(t('exercise.videoNotCopied'))).toBeVisible();
    await waitFor(() => expect(router.state.location.state).toEqual({ library }));
    expect(router.state.location.pathname).toBe(`/library/${exerciseId}`);
    expect(within(main).getByText(t('exercise.videoNotCopied'))).toBeVisible();
    expect(within(main).getByRole('link', { name: t('exercise.toLibrary') })).toHaveAttribute(
      'href',
      library,
    );
  });

  it.each([
    ['the library’s address alone', { library: '/library?filter=mine' }],
    ['a word that is not true', { library: '/library?filter=mine', videoNotCopied: 'true' }],
  ])(
    'says nothing of a video when the history state holds %s, and leaves that state be',
    async (_case, state) => {
      const { main, t, router } = await openedFrom(state, exerciseAnswer(kneeBend));

      expect(
        await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' }),
      ).toBeVisible();
      expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
      expect(router.state.location.state).toEqual(state);
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows, in %s, the not-found text inside the layout, nothing of an exercise, and the way back',
    async (language) => {
      const { main, router, t, user } = await opened(language, errorOf('not_found', leakedMessage));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(
        within(main).getByRole('heading', { level: 1, name: t('exercise.heading') }),
      ).toBeVisible();
      expect(screen.getByRole('navigation', { name: t('rail.label') })).toBeVisible();
      expect(within(main).queryByRole('button')).toBeNull();

      await user.click(within(main).getByRole('link', { name: t('exercise.toLibrary') }));

      expect(router.state.location.pathname).toBe('/library');
    },
  );

  it('shows that the exercise is being loaded while the answer is awaited', async () => {
    const { main, t } = await opened('nl', pendingAnswer);

    expect(await within(main).findByText(t('exercise.loading'))).toBeVisible();
    expect(within(main).queryByRole('button')).toBeNull();
  });

  it.each(['unexpected', 'not_allowed'] satisfies ErrorCode[])(
    'shows the error notice for %s, never the envelope’s message, and loads again on "try again"',
    async (code) => {
      const { main, fake, t, user } = await opened(
        'en',
        errorOf(code, leakedMessage),
        exerciseAnswer(kneeBend),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

      await user.click(within(main).getByRole('button', { name: t('exercise.retry') }));

      expect(
        await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' }),
      ).toBeVisible();
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(afterSession(fake)).toEqual([load, load]);
    },
  );
});

const preparing: ExerciseResponse = {
  ...kneeBend,
  video: { kind: 'upload', state: 'being_prepared' },
};
const ready: ExerciseResponse = { ...kneeBend, video: { kind: 'upload', state: 'ready' } };
const failed: ExerciseResponse = { ...kneeBend, video: { kind: 'upload', state: 'failed' } };

const videoFile = `${exercisePath}/video-file`;

/**
 * As `opened`, in English, with the two timers the page's asking again is made of faked, so that a
 * test lets the time pass itself. Testing Library's own waits rest on the same timer, so a test
 * with this clock waits for nothing: `settle` lets the answers already given arrive.
 */
async function openedWithClock(...answers: Answer[]) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const fake = fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(practitionerIn('en')), ...answers);
  const { router } = renderApp(`/library/${exerciseId}`, { preferred: 'nl' });
  await settle();
  return { router, fake, main: screen.getByRole('main'), t: createTranslator('en').t };
}

/** Lets every answer already given arrive, and what the page does with it, with no time passing. */
async function settle() {
  for (let turn = 0; turn < 10; turn += 1) {
    await act(() => vi.advanceTimersByTimeAsync(0));
  }
}

/** Lets `ms` milliseconds pass on the faked clock, and the answers that come meanwhile arrive. */
async function pass(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await settle();
}

describe('an uploaded video on the exercise page', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['an exercise', ready],
    ['an archived exercise, which keeps its video', { ...ready, archived: true }],
  ])(
    'shows the player of %s whose uploaded video is ready, and no frame',
    async (_case, exercise) => {
      const { main, t } = await opened('en', exerciseAnswer(exercise));

      await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
      const videos = main.querySelectorAll('video');
      expect(videos).toHaveLength(1);
      expect(videos[0]?.getAttribute('src')).toBe(videoFile);
      expect(videos[0]).toHaveAttribute('controls');
      expect(videos[0]).toHaveAttribute('playsinline');
      expect(videos[0]).toHaveAttribute('preload', 'metadata');
      expect(main.querySelector('iframe')).toBeNull();
      expect(within(main).queryByText(t('exercise.video.preparing'))).toBeNull();
    },
  );

  it('puts the exercise’s id in the player’s address on the practitioner’s route as one part of the path, whatever it holds', async () => {
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      exerciseAnswer({ ...ready, id: 'a/b?c#d' }),
    );
    renderApp(`/library/${encodeURIComponent('a/b?c#d')}`);
    const main = await screen.findByRole('main');

    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });
    expect(main.querySelector('video')?.getAttribute('src')).toBe(
      '/api/exercises/a%2Fb%3Fc%23d/video-file',
    );
  });

  it('says the video cannot be played, in place of the player, when its file cannot be loaded, and keeps the rest of the exercise', async () => {
    const { main, t } = await opened('en', exerciseAnswer(ready));
    await within(main).findByRole('heading', { level: 1, name: 'Kniebuiging' });

    fireEvent.error(main.querySelector('video') as HTMLVideoElement);

    expect(within(main).getByText(t('videoPlayer.cannotPlay'))).toBeVisible();
    expect(main.querySelector('video')).toBeNull();
    expect(within(main).getByText(t('measures.weighted_repetitions'))).toBeVisible();
    expect(within(main).getByRole('link', { name: t('exercise.edit') })).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'says, in %s, that the video is being prepared, with no player',
    async (language) => {
      const { main, t } = await opened(language, exerciseAnswer(preparing));

      expect(await within(main).findByText(t('exercise.video.preparing'))).toBeVisible();
      expect(main.querySelector('video')).toBeNull();
      expect(within(main).queryByText(t('exercise.video.failed'))).toBeNull();
    },
  );

  it('asks for the exercise again every 5 seconds while its video is being prepared, and shows the player as soon as it is ready, without an action', async () => {
    const { main, fake, t } = await openedWithClock(
      exerciseAnswer(preparing),
      exerciseAnswer(preparing),
      exerciseAnswer(ready),
    );
    expect(within(main).getByText(t('exercise.video.preparing'))).toBeVisible();
    expect(afterSession(fake)).toEqual([load]);

    await pass(4_999);
    expect(afterSession(fake)).toEqual([load]);

    await pass(1);
    expect(afterSession(fake)).toEqual([load, load]);
    expect(within(main).getByText(t('exercise.video.preparing'))).toBeVisible();

    await pass(5_000);
    expect(afterSession(fake)).toEqual([load, load, load]);
    expect(main.querySelector('video')?.getAttribute('src')).toBe(videoFile);
    expect(within(main).queryByText(t('exercise.video.preparing'))).toBeNull();
  });

  it('keeps the page as it is when a check fails, says nothing of it, and checks again 5 seconds later', async () => {
    const { main, fake, t } = await openedWithClock(
      exerciseAnswer(preparing),
      errorOf('unexpected', leakedMessage),
      noAnswer,
      exerciseAnswer(ready),
    );
    const unchanged = () => {
      expect(within(main).getByRole('heading', { level: 1, name: 'Kniebuiging' })).toBeVisible();
      expect(starOf(main, t)).toBeEnabled();
      expect(within(main).getByText(/^Sta rechtop\./)).toBeVisible();
      expect(actionsIn(main, t)).toEqual(
        ['exercise.edit', 'exercise.archive', 'exercise.copy'].map((key) => t(key)).sort(),
      );
      expect(within(main).getByText(t('exercise.video.preparing'))).toBeVisible();
      expect(within(main).queryByRole('alert')).toBeNull();
    };

    await pass(5_000);
    expect(afterSession(fake)).toEqual([load, load]);
    unchanged();

    await pass(4_999);
    expect(afterSession(fake)).toEqual([load, load]);
    await pass(1);
    expect(afterSession(fake)).toEqual([load, load, load]);
    unchanged();

    await pass(5_000);
    expect(afterSession(fake)).toEqual([load, load, load, load]);
    expect(main.querySelector('video')?.getAttribute('src')).toBe(videoFile);
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

    await pass(30_000);
    expect(afterSession(fake)).toEqual([load, load, load, load]);
  });

  it('checks again 5 seconds later when a check’s not_signed_in turns out wrong, the session still usable', async () => {
    const { main, fake, t } = await openedWithClock(
      exerciseAnswer(preparing),
      errorOf('not_signed_in'),
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      exerciseAnswer(ready),
    );

    await pass(5_000);
    expect(afterSession(fake)).toEqual([
      load,
      load,
      { method: 'GET', path: '/api/auth/session', body: undefined },
      { method: 'GET', path: '/api/me', body: undefined },
    ]);
    expect(within(main).getByText(t('exercise.video.preparing'))).toBeVisible();

    await pass(5_000);
    expect(afterSession(fake)).toHaveLength(5);
    expect(afterSession(fake).at(-1)).toEqual(load);
    expect(main.querySelector('video')?.getAttribute('src')).toBe(videoFile);
  });

  it.each([
    ['offers uploading again to who may change it', true],
    ['offers nothing to who may not change it', false],
  ])('says so when a check finds the video could not be used, and %s', async (_case, canChange) => {
    const { main, fake, t } = await openedWithClock(
      exerciseAnswer({ ...preparing, canChange }),
      exerciseAnswer({ ...failed, canChange }),
    );

    await pass(5_000);

    expect(afterSession(fake)).toEqual([load, load]);
    expect(within(main).getByText(t('exercise.video.failed'))).toBeVisible();
    expect(within(main).queryByText(t('exercise.video.preparing'))).toBeNull();
    expect(
      within(main).queryAllByRole('link', { name: t('exercise.video.uploadAgain') }),
    ).toHaveLength(canChange ? 1 : 0);
  });

  it.each([
    ['a ready video', ready],
    ['a video that could not be used', failed],
    ['no video', { ...kneeBend, video: null }],
  ])('asks no more once the answer holds %s', async (_case, now) => {
    const { fake } = await openedWithClock(exerciseAnswer(preparing), exerciseAnswer(now));

    await pass(5_000);
    expect(afterSession(fake)).toEqual([load, load]);

    await pass(30_000);
    expect(afterSession(fake)).toEqual([load, load]);
  });

  it.each([
    ['a ready video', ready],
    ['a video that could not be used', failed],
  ])('never asks again for an exercise that opens with %s', async (_case, exercise) => {
    const { fake } = await openedWithClock(exerciseAnswer(exercise));

    await pass(30_000);

    expect(afterSession(fake)).toEqual([load]);
  });

  it('asks no more once the page is left', async () => {
    const { router, fake } = await openedWithClock(
      exerciseAnswer(preparing),
      exerciseListAnswer({ exercises: [] }),
    );

    await act(async () => {
      await router.navigate('/library');
    });
    await pass(30_000);

    expect(afterSession(fake)).toEqual([
      load,
      { method: 'GET', path: '/api/exercises?filter=all', body: undefined },
    ]);
  });

  it.each(['nl', 'en'] as const)(
    'says, in %s, that the video could not be used, and offers uploading again to who may change the exercise, on its form',
    async (language) => {
      const { main, t } = await opened(language, exerciseAnswer(failed));

      expect(await within(main).findByText(t('exercise.video.failed'))).toBeVisible();
      expect(main.querySelector('video')).toBeNull();
      expect(
        within(main).getByRole('link', { name: t('exercise.video.uploadAgain') }),
      ).toHaveAttribute('href', `/library/${exerciseId}/edit`);
    },
  );

  it('hands uploading again the library’s address it was opened from', async () => {
    const library = '/library?filter=mine&search=knie';
    const { main, router, t, user } = await openedFrom(
      { library },
      exerciseAnswer(failed),
      pendingAnswer,
    );

    await user.click(
      await within(main).findByRole('link', { name: t('exercise.video.uploadAgain') }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/${exerciseId}/edit`));
    expect(router.state.location.state).toEqual({ library });
  });

  it.each([
    ['who may not change it', { canChange: false, archived: false }],
    [
      'who may change it, while it is archived and cannot be edited',
      { canChange: true, archived: true },
    ],
  ])(
    'offers %s no uploading again, and says the video could not be used',
    async (_case, exercise) => {
      const { main, t } = await opened('en', exerciseAnswer({ ...failed, ...exercise }));

      expect(await within(main).findByText(t('exercise.video.failed'))).toBeVisible();
      expect(
        within(main).queryByRole('link', { name: t('exercise.video.uploadAgain') }),
      ).toBeNull();
    },
  );
});
