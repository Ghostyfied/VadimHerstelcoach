import {
  createTranslator,
  type ErrorCode,
  type ExerciseListResponse,
  exerciseFilters,
  type Language,
  type MeResponse,
  measures,
} from '@herstelcoach/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientSummaryAnswer,
  errorOf,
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

function practitionerIn(language: Language): MeResponse {
  return {
    id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
    name: 'Sam Proef',
    role: 'practitioner',
    isOwner: false,
    language,
  };
}

const kneeBend = {
  id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
  name: 'Kniebuiging',
  measure: 'repetitions',
  creatorName: 'Kees Kracht',
  video: 'link',
  favourite: true,
  archived: false,
} as const;

const plank = {
  id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
  name: 'Plank',
  measure: 'seconds',
  creatorName: 'Sam Proef',
  video: 'none',
  favourite: false,
  archived: false,
} as const;

const twoExercises: ExerciseListResponse = { exercises: [kneeBend, plank] };

/**
 * The library of a practitioner whose account is in `language`, for a browser that prefers the
 * other language, once the session is known; `t` gives the texts in the account's language.
 */
async function library(language: Language, ...answers: Answer[]) {
  return libraryAt('/library', language, ...answers);
}

/** As `library`, opened at `address`. */
async function libraryAt(address: string, language: Language, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp(address, { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t };
}

/** The filter and the search the page's address holds, as the router has it. */
function addressOf(router: Awaited<ReturnType<typeof library>>['router']) {
  const params = new URLSearchParams(router.state.location.search);
  return {
    pathname: router.state.location.pathname,
    filter: params.get('filter'),
    search: params.get('search'),
  };
}

/** The requests after the session's two, as sent. */
function afterSession(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(2);
}

const list = (filter: string, search?: string) => ({
  method: 'GET',
  path:
    search === undefined
      ? `/api/exercises?filter=${filter}`
      : `/api/exercises?filter=${filter}&search=${encodeURIComponent(search)}`,
  body: undefined,
});

function cardOf(main: HTMLElement, name: string): HTMLElement {
  const card = within(main)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('link', { name }) !== null);
  if (card === undefined) {
    throw new Error(`No card holds a link named ${name}.`);
  }
  return card;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the library page', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in the account’s language %s, each exercise as a card: its name linked to it, its creator, its measure, a mark for a video and its star',
    async (language) => {
      const { main, fake, t } = await library(language, exerciseListAnswer(twoExercises));

      expect(
        within(main).getByRole('heading', { level: 1, name: t('library.heading') }),
      ).toBeVisible();
      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);

      const knee = cardOf(main, 'Kniebuiging');
      expect(within(knee).getByRole('link', { name: 'Kniebuiging' })).toHaveAttribute(
        'href',
        '/library/0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
      );
      expect(within(knee).getByText(t('library.by', { name: 'Kees Kracht' }))).toBeVisible();
      expect(within(knee).getByText(t('measures.repetitions'))).toBeVisible();
      expect(within(knee).getByText(t('library.hasVideo'))).toBeVisible();
      expect(
        within(knee).getByRole('button', {
          name: t('library.favourite', { name: 'Kniebuiging' }),
        }),
      ).toHaveAttribute('aria-pressed', 'true');

      const plankCard = cardOf(main, 'Plank');
      expect(within(plankCard).getByText(t('library.by', { name: 'Sam Proef' }))).toBeVisible();
      expect(within(plankCard).getByText(t('measures.seconds'))).toBeVisible();
      expect(within(plankCard).queryByText(t('library.hasVideo'))).toBeNull();
      expect(
        within(plankCard).getByRole('button', { name: t('library.favourite', { name: 'Plank' }) }),
      ).toHaveAttribute('aria-pressed', 'false');

      expect(afterSession(fake)).toEqual([list('all')]);
    },
  );

  it('marks an exercise with an uploaded video, in whatever state, with the same mark as one with a link', async () => {
    const { main, t } = await library(
      'en',
      exerciseListAnswer({ exercises: [kneeBend, { ...plank, video: 'upload' }] }),
    );
    await within(main).findAllByRole('listitem');

    const markOf = (name: string) =>
      within(cardOf(main, name)).getByText(t('library.hasVideo')).outerHTML;
    expect(markOf('Plank')).toBe(markOf('Kniebuiging'));
  });

  it('holds no player and no frame in the list, a video’s mark being all it shows of one', async () => {
    const { main } = await library(
      'en',
      exerciseListAnswer({
        exercises: [kneeBend, { ...plank, video: 'upload' }],
      }),
    );

    await within(main).findAllByRole('listitem');
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.querySelector('video')).toBeNull();
  });

  it.each(['nl', 'en'] as const)(
    'has a text for every measure, each its own, in %s',
    (language) => {
      const { t } = createTranslator(language);

      const texts = measures.map((measure) => t(`measures.${measure}`));
      expect(new Set(texts).size).toBe(measures.length);
    },
  );

  it('shows a name and a creator’s name as text, never as markup', async () => {
    const { main, t } = await library(
      'en',
      exerciseListAnswer({
        exercises: [{ ...plank, name: '<b>Vet</b>', creatorName: '<i>Iemand</i>' }],
      }),
    );

    expect(await within(main).findByRole('link', { name: '<b>Vet</b>' })).toBeVisible();
    expect(within(main).getByText(t('library.by', { name: '<i>Iemand</i>' }))).toBeVisible();
    expect(main.querySelector('b, i')).toBeNull();
  });

  it('puts an exercise’s id in its address as one part of it, whatever it holds', async () => {
    const { main } = await library(
      'en',
      exerciseListAnswer({ exercises: [{ ...plank, id: 'a/b?c#d' }] }),
    );

    expect(await within(main).findByRole('link', { name: 'Plank' })).toHaveAttribute(
      'href',
      '/library/a%2Fb%3Fc%23d',
    );
  });

  it('offers a new exercise through the primary link, to the form’s address', async () => {
    const { main, t } = await library('en', exerciseListAnswer(twoExercises));

    expect(within(main).getByRole('link', { name: t('library.new') })).toHaveAttribute(
      'href',
      '/library/new',
    );
  });

  it('hands the new exercise’s form the library’s address, its filter and search included', async () => {
    const { main, router, t } = await libraryAt(
      '/library?filter=mine&search=knie',
      'en',
      exerciseListAnswer(twoExercises),
    );

    await userEvent.setup().click(within(main).getByRole('link', { name: t('library.new') }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/library/new'));
    expect(router.state.location.state).toEqual({ library: '/library?filter=mine&search=knie' });
  });

  it.each(['nl', 'en'] as const)(
    'offers the four filters as one group, in %s, with All chosen at first',
    async (language) => {
      const { main, t } = await library(language, exerciseListAnswer(twoExercises));

      const group = within(main).getByRole('group', { name: t('library.filters') });
      const buttons = within(group).getAllByRole('button');
      expect(buttons.map((button) => button.textContent)).toEqual(
        exerciseFilters.map((filter) => t(`library.filter.${filter}`)),
      );
      expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
        'true',
        'false',
        'false',
        'false',
      ]);
    },
  );

  it.each(exerciseFilters.filter((filter) => filter !== 'all'))(
    'asks the server again for the filter %s when it is chosen, and marks it as the chosen one',
    async (filter) => {
      const user = userEvent.setup();
      const { main, fake, t } = await library(
        'en',
        exerciseListAnswer(twoExercises),
        exerciseListAnswer({ exercises: [plank] }),
      );
      await within(main).findAllByRole('listitem');
      const group = within(main).getByRole('group', { name: t('library.filters') });

      await user.click(within(group).getByRole('button', { name: t(`library.filter.${filter}`) }));

      await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(1));
      expect(afterSession(fake)).toEqual([list('all'), list(filter)]);
      expect(
        within(group)
          .getAllByRole('button', { pressed: true })
          .map((button) => button.textContent),
      ).toEqual([t(`library.filter.${filter}`)]);
    },
  );

  it('asks the server again with what is typed in the search, within the chosen filter, and without it once it is cleared', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer({ exercises: [kneeBend] }),
      exerciseListAnswer({ exercises: [kneeBend] }),
      exerciseListAnswer(twoExercises),
    );
    await within(main).findAllByRole('listitem');
    const search = within(main).getByRole('searchbox', { name: t('library.search') });

    await user.click(search);
    await user.paste('knie & co');
    await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(1));
    await user.click(
      within(within(main).getByRole('group', { name: t('library.filters') })).getByRole('button', {
        name: t('library.filter.mine'),
      }),
    );
    await user.clear(search);

    await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(2));
    expect(afterSession(fake)).toEqual([
      list('all'),
      list('all', 'knie & co'),
      list('mine', 'knie & co'),
      list('mine'),
    ]);
  });

  it('sends no search that is only spaces, and takes no more characters than the server does', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer(twoExercises),
    );
    await within(main).findAllByRole('listitem');
    const search = within(main).getByRole('searchbox', { name: t('library.search') });

    expect(search).toHaveAttribute('maxlength', '100');
    await user.click(search);
    await user.paste('   ');

    await waitFor(() => expect(afterSession(fake)).toHaveLength(2));
    expect(afterSession(fake)).toEqual([list('all'), list('all')]);
  });

  it('shows the answer to the latest request, whichever answer comes last', async () => {
    const user = userEvent.setup();
    let answerFirst: (response: Response) => void = () => {};
    const slow: Answer = () =>
      new Promise<Response>((resolve) => {
        answerFirst = resolve;
      });
    const { main, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      slow,
      exerciseListAnswer({ exercises: [plank] }),
    );
    await within(main).findAllByRole('listitem');
    const group = within(main).getByRole('group', { name: t('library.filters') });

    await user.click(within(group).getByRole('button', { name: t('library.filter.favourites') }));
    await user.click(within(group).getByRole('button', { name: t('library.filter.mine') }));
    await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(1));
    answerFirst(await exerciseListAnswer({ exercises: [kneeBend] })());

    await waitFor(() => expect(within(main).getByRole('link', { name: 'Plank' })).toBeVisible());
    expect(within(main).queryByRole('link', { name: 'Kniebuiging' })).toBeNull();
  });

  it('marks and unmarks the exercise whose star is clicked, by its own mark, and shows the list as the server then holds it', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      noContentAnswer(204),
      exerciseListAnswer({ exercises: [kneeBend, { ...plank, favourite: true }] }),
      noContentAnswer(204),
      exerciseListAnswer({
        exercises: [
          { ...kneeBend, favourite: false },
          { ...plank, favourite: true },
        ],
      }),
    );
    const starOf = (name: string) =>
      within(main).getByRole('button', { name: t('library.favourite', { name }) });
    await within(main).findAllByRole('listitem');

    await user.click(starOf('Plank'));
    await waitFor(() => expect(starOf('Plank')).toHaveAttribute('aria-pressed', 'true'));
    expect(starOf('Kniebuiging')).toHaveAttribute('aria-pressed', 'true');

    await user.click(starOf('Kniebuiging'));
    await waitFor(() => expect(starOf('Kniebuiging')).toHaveAttribute('aria-pressed', 'false'));
    expect(starOf('Plank')).toHaveAttribute('aria-pressed', 'true');

    expect(afterSession(fake)).toEqual([
      list('all'),
      {
        method: 'PUT',
        path: `/api/exercises/${plank.id}/favourite`,
        body: undefined,
      },
      list('all'),
      {
        method: 'DELETE',
        path: `/api/exercises/${kneeBend.id}/favourite`,
        body: undefined,
      },
      list('all'),
    ]);
  });

  it('offers an archived exercise’s star only to remove a mark made earlier', async () => {
    const { main, t } = await library(
      'en',
      exerciseListAnswer({
        exercises: [
          { ...kneeBend, archived: true },
          { ...plank, archived: true },
        ],
      }),
    );

    expect(
      await within(main).findByRole('button', {
        name: t('library.favourite', { name: 'Kniebuiging' }),
      }),
    ).toBeEnabled();
    expect(
      within(main).getByRole('button', { name: t('library.favourite', { name: 'Plank' }) }),
    ).toBeDisabled();
  });

  it('says so in its own words when the exercise was archived meanwhile, and shows the list again', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await library(
      'en',
      exerciseListAnswer({ exercises: [plank] }),
      errorOf('conflict', leakedMessage),
      exerciseListAnswer({ exercises: [{ ...plank, archived: true }] }),
    );

    await user.click(
      await within(main).findByRole('button', { name: t('library.favourite', { name: 'Plank' }) }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('library.conflict'));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    await waitFor(() =>
      expect(
        within(main).getByRole('button', { name: t('library.favourite', { name: 'Plank' }) }),
      ).toBeDisabled(),
    );
    expect(afterSession(fake).map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);
  });

  it('shows the text for a star’s request that failed otherwise, and keeps the list', async () => {
    const user = userEvent.setup();
    const { main, t } = await library('en', exerciseListAnswer({ exercises: [plank] }), noAnswer);

    await user.click(
      await within(main).findByRole('button', { name: t('library.favourite', { name: 'Plank' }) }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    expect(within(main).getByRole('link', { name: 'Plank' })).toBeVisible();
  });

  it.each([
    ['all', 'library.empty'],
    ['mine', 'library.empty'],
    ['archived', 'library.empty'],
    ['favourites', 'library.emptyFavourites'],
  ] as const)('says so when the filter %s holds no exercise', async (filter, key) => {
    const user = userEvent.setup();
    const { main, t } = await library(
      'nl',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer({ exercises: [] }),
    );
    await within(main).findAllByRole('listitem');

    await user.click(
      within(within(main).getByRole('group', { name: t('library.filters') })).getByRole('button', {
        name: t(`library.filter.${filter}`),
      }),
    );

    expect(await within(main).findByText(t(key))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
  });

  it('says that nothing was found, not that there are no favourites, when a search finds none of them', async () => {
    const user = userEvent.setup();
    const { main, fake, t } = await library(
      'en',
      exerciseListAnswer({ exercises: [] }),
      exerciseListAnswer({ exercises: [] }),
      exerciseListAnswer({ exercises: [] }),
    );
    await within(main).findByText(t('library.empty'));
    await user.click(within(main).getByRole('searchbox', { name: t('library.search') }));
    await user.paste('knie');
    await user.click(within(main).getByRole('button', { name: t('library.filter.favourites') }));

    await waitFor(() => expect(afterSession(fake)).toHaveLength(3));
    expect(await within(main).findByText(t('library.empty'))).toBeVisible();
    expect(within(main).queryByText(t('library.emptyFavourites'))).toBeNull();
    expect(within(main).queryByRole('alert')).toBeNull();
  });

  it('shows that the exercises are being loaded, and no list, while the answer is awaited', async () => {
    const { main, t } = await library('nl', pendingAnswer);

    expect(await within(main).findByText(t('library.loading'))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
  });

  it.each(['unexpected', 'not_allowed'] satisfies ErrorCode[])(
    'shows the error notice for %s, never the envelope’s message, and loads again on "try again"',
    async (code) => {
      const user = userEvent.setup();
      const { main, fake, t } = await library(
        'en',
        errorOf(code, leakedMessage),
        exerciseListAnswer(twoExercises),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

      await user.click(within(main).getByRole('button', { name: t('library.retry') }));

      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(afterSession(fake)).toEqual([list('all'), list('all')]);
    },
  );
});

describe('the library’s filter and search in its address', () => {
  it('opens with the filter and the search its address holds, chosen and typed, and asks for that list', async () => {
    const { main, fake, t } = await libraryAt(
      '/library?filter=mine&search=knie',
      'en',
      exerciseListAnswer({ exercises: [kneeBend] }),
    );

    expect(await within(main).findAllByRole('listitem')).toHaveLength(1);
    expect(afterSession(fake)).toEqual([list('mine', 'knie')]);
    expect(
      within(within(main).getByRole('group', { name: t('library.filters') }))
        .getAllByRole('button', { pressed: true })
        .map((button) => button.textContent),
    ).toEqual([t('library.filter.mine')]);
    expect(within(main).getByRole('searchbox', { name: t('library.search') })).toHaveValue('knie');
  });

  it.each([
    ['an unknown filter', '/library?filter=everything'],
    ['an empty filter', '/library?filter='],
  ])('reads %s in its address as All', async (_, address) => {
    const { main, fake, t } = await libraryAt(address, 'en', exerciseListAnswer(twoExercises));

    expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
    expect(afterSession(fake)).toEqual([list('all')]);
    expect(within(main).getByRole('button', { name: t('library.filter.all') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('takes no more of the search in its address than the server does', async () => {
    const { main, fake, t } = await libraryAt(
      `/library?search=${'k'.repeat(150)}`,
      'en',
      exerciseListAnswer({ exercises: [] }),
    );

    expect(await within(main).findByText(t('library.empty'))).toBeVisible();
    expect(afterSession(fake)).toEqual([list('all', 'k'.repeat(100))]);
    expect(within(main).getByRole('searchbox', { name: t('library.search') })).toHaveValue(
      'k'.repeat(100),
    );
  });

  it('puts the chosen filter and what is typed in its address, replacing the address rather than adding a step to go back through', async () => {
    const user = userEvent.setup();
    const { router, main, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer({ exercises: [plank] }),
      exerciseListAnswer({ exercises: [plank] }),
    );
    await within(main).findAllByRole('listitem');

    await user.click(within(main).getByRole('button', { name: t('library.filter.mine') }));
    await waitFor(() =>
      expect(addressOf(router)).toEqual({ pathname: '/library', filter: 'mine', search: null }),
    );
    await user.click(within(main).getByRole('searchbox', { name: t('library.search') }));
    await user.paste('knie & co');

    await waitFor(() =>
      expect(addressOf(router)).toEqual({
        pathname: '/library',
        filter: 'mine',
        search: 'knie & co',
      }),
    );
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('keeps each key typed where it is typed, also in the middle of the search, asking once for each', async () => {
    const user = userEvent.setup();
    const { router, main, fake, t } = await library(
      'en',
      ...Array.from({ length: 6 }, () => exerciseListAnswer(twoExercises)),
    );
    await within(main).findAllByRole('listitem');
    const search = within(main).getByRole('searchbox', { name: t('library.search') });

    await user.type(search, 'knie');
    await user.keyboard('{ArrowLeft}{ArrowLeft}x');

    expect(search).toHaveValue('knxie');
    await waitFor(() => expect(addressOf(router).search).toBe('knxie'));
    expect(afterSession(fake)).toEqual([
      list('all'),
      list('all', 'k'),
      list('all', 'kn'),
      list('all', 'kni'),
      list('all', 'knie'),
      list('all', 'knxie'),
    ]);
  });

  it('keeps both of two keys typed at once, in the field and in the last request', async () => {
    const { router, main, fake, t } = await library(
      'en',
      ...Array.from({ length: 3 }, () => exerciseListAnswer(twoExercises)),
    );
    await within(main).findAllByRole('listitem');
    const search = within(main).getByRole<HTMLInputElement>('searchbox', {
      name: t('library.search'),
    });

    // Both keys in one turn, each added to what the field then holds, as a key does: the second
    // comes before the router has taken the first into its address.
    act(() => {
      for (const key of 'kn') {
        fireEvent.change(search, { target: { value: `${search.value}${key}` } });
      }
    });

    expect(search).toHaveValue('kn');
    await waitFor(() => expect(addressOf(router).search).toBe('kn'));
    expect(afterSession(fake).at(-1)).toEqual(list('all', 'kn'));
  });

  it('goes back to All and asks again when the rail’s library is opened while a filter is chosen', async () => {
    const user = userEvent.setup();
    const { router, main, fake, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer({ exercises: [plank] }),
      exerciseListAnswer(twoExercises),
    );
    await within(main).findAllByRole('listitem');
    await user.click(within(main).getByRole('button', { name: t('library.filter.mine') }));
    await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(1));

    await user.click(
      within(screen.getByRole('navigation', { name: t('rail.label') })).getByRole('link', {
        name: t('rail.library'),
      }),
    );

    await waitFor(() => expect(within(main).getAllByRole('listitem')).toHaveLength(2));
    expect(addressOf(router)).toEqual({ pathname: '/library', filter: null, search: null });
    expect(within(main).getByRole('button', { name: t('library.filter.all') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(afterSession(fake)).toEqual([list('all'), list('mine'), list('all')]);
  });

  it('shows the filter and the search again, and asks for that list, on coming back to the library', async () => {
    const user = userEvent.setup();
    const { router, main, fake, t } = await library(
      'en',
      exerciseListAnswer(twoExercises),
      exerciseListAnswer({ exercises: [kneeBend] }),
      exerciseListAnswer({ exercises: [kneeBend] }),
      exerciseListAnswer({ exercises: [kneeBend] }),
    );
    await within(main).findAllByRole('listitem');
    await user.click(within(main).getByRole('button', { name: t('library.filter.favourites') }));
    await user.click(within(main).getByRole('searchbox', { name: t('library.search') }));
    await user.paste('knie');
    await waitFor(() => expect(addressOf(router).search).toBe('knie'));

    await user.click(
      within(screen.getByRole('banner')).getByRole('link', { name: t('signedIn.settings') }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    await router.navigate(-1);

    const back = await screen.findByRole('main');
    await waitFor(() => expect(afterSession(fake).at(-1)).toEqual(list('favourites', 'knie')));
    expect(
      within(back).getByRole('button', { name: t('library.filter.favourites') }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(back).getByRole('searchbox', { name: t('library.search') })).toHaveValue('knie');
  });
});

describe('the library in the navigation', () => {
  it('is an entry of a practitioner’s navigation rail, which opens the library', async () => {
    const user = userEvent.setup();
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      exerciseListAnswer(twoExercises),
    );
    const { router } = renderApp('/settings', { preferred: 'en' });
    const t = createTranslator('en').t;
    const rail = await screen.findByRole('navigation', { name: t('rail.label') });

    await user.click(within(rail).getByRole('link', { name: t('rail.library') }));

    expect(router.state.location.pathname).toBe('/library');
    expect(await screen.findAllByRole('listitem')).toHaveLength(2);
    expect(requestsTo(fake).at(-1)).toEqual(list('all'));
  });

  it('is not shown to a client, and the guard sends a client from the library’s address to their home screen', async () => {
    const me: MeResponse = { ...practitionerIn('en'), role: 'client' };
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      clientSummaryAnswer({ name: me.name, state: 'active', team: [] }),
    );
    const { router } = renderApp('/library', { preferred: 'en' });
    const t = createTranslator('en').t;

    expect(
      await screen.findByRole('heading', { level: 1, name: t('home.greeting', { name: me.name }) }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(requestsTo(fake).some(({ path }) => path.startsWith('/api/exercises'))).toBe(false);
  });
});
