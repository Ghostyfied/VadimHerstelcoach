import {
  createTranslator,
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  type ExerciseResponse,
  type Language,
  type MeResponse,
  measures,
  parseVideoAddress,
  type VideoLink,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  exerciseAnswer,
  exerciseCreateAnswer,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const originalId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const newId = '5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const filteredLibrary = '/library?filter=mine&search=knie';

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
  id: originalId,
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

/** The exercise saved as `newId`, as its page loads it after the form opened it. */
const saved: ExerciseResponse = {
  ...kneeBend,
  id: newId,
  name: 'Plank',
  measure: 'seconds',
  instructions: null,
  creatorName: 'Sam Proef',
};

/**
 * The form at `pathname` (with `search`), opened by a practitioner whose account is in
 * `language` through a link that handed it `state`; `t` gives the texts in the account's language.
 */
async function formAt(
  { pathname, search = '', state }: { pathname: string; search?: string; state?: unknown },
  language: Language,
  ...answers: Answer[]
) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp(
    { pathname, search, state },
    { preferred: language === 'nl' ? 'en' : 'nl' },
  );
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t, user: userEvent.setup() };
}

type Translate = ReturnType<typeof createTranslator>['t'];

/** The requests after the session's two, as sent. */
function afterSession(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).slice(2);
}

function nameField(main: HTMLElement, t: Translate) {
  return within(main).getByRole('textbox', { name: t('exerciseForm.name') });
}

function instructionsField(main: HTMLElement, t: Translate) {
  return within(main).getByRole('textbox', { name: t('exerciseForm.instructions') });
}

function videoField(main: HTMLElement, t: Translate) {
  return within(main).getByRole('textbox', { name: t('exerciseForm.video.label') });
}

function measureChoice(main: HTMLElement, t: Translate, measure: (typeof measures)[number]) {
  return within(main).getByRole('radio', { name: t(`measures.${measure}`) });
}

/** Replaces what a field holds with `text`, pasted at once. */
async function fill(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text !== '') {
    await user.click(field);
    await user.paste(text);
  }
}

const loadOriginal = { method: 'GET', path: `/api/exercises/${originalId}`, body: undefined };
const youtubeLink = { site: 'youtube', ref: 'aqz-KE-bpKQ' } as const;
const otherYoutube = 'https://youtu.be/dQw4w9WgXcQ';
const loadSaved = { method: 'GET', path: `/api/exercises/${newId}`, body: undefined };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the form for a new exercise', () => {
  it.each(['nl', 'en'] as const)(
    'is the form at /library/new, not an exercise named "new", with the name, the three measures and the instructions in that order, in %s',
    async (language) => {
      const { main, fake, t } = await formAt({ pathname: '/library/new' }, language);

      expect(
        await within(main).findByRole('heading', { level: 1, name: t('exerciseForm.newHeading') }),
      ).toBeVisible();
      const form = within(main).getByRole('form', { name: t('exerciseForm.newHeading') });
      const group = within(form).getByRole('group', { name: t('exerciseForm.measure') });
      expect(
        within(group)
          .getAllByRole('radio')
          .map((radio) => radio.closest('label')?.textContent),
      ).toEqual(measures.map((measure) => t(`measures.${measure}`)));
      expect(measureChoice(main, t, 'repetitions')).toBeChecked();
      const fields = [nameField(main, t), group, instructionsField(main, t)];
      for (const [index, field] of fields.entries()) {
        const next = fields[index + 1];
        if (next !== undefined) {
          expect(
            field.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
          ).toBeTruthy();
        }
      }
      expect(nameField(main, t)).toHaveValue('');
      expect(instructionsField(main, t)).toHaveValue('');
      expect(afterSession(fake)).toEqual([]);
    },
  );

  it('creates the exercise with what was entered and opens its page, handing on the library’s address it was opened from', async () => {
    const { main, fake, t, user, router } = await formAt(
      { pathname: '/library/new', state: { library: filteredLibrary } },
      'en',
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.type(nameField(main, t), 'Plank');
    await user.click(measureChoice(main, t, 'seconds'));
    await user.type(instructionsField(main, t), 'Hou je rug recht.{Enter}Adem rustig.');
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(router.state.location.pathname).toBe(`/library/${newId}`);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
    expect(within(main).getByRole('link', { name: t('exercise.toLibrary') })).toHaveAttribute(
      'href',
      filteredLibrary,
    );
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
    expect(afterSession(fake)).toEqual([
      {
        method: 'POST',
        path: '/api/exercises',
        body: {
          name: 'Plank',
          measure: 'seconds',
          instructions: 'Hou je rug recht.\nAdem rustig.',
        },
      },
      loadSaved,
    ]);
  });

  it.each([
    ['no history state', undefined],
    ['an address that is not the library’s', { library: 'https://elders.example/library' }],
  ])(
    'opens the saved exercise’s page with the way back to the plain list, when the form was opened with %s',
    async (_case, state) => {
      const { main, t, user, router } = await formAt(
        { pathname: '/library/new', state },
        'en',
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        exerciseAnswer(saved),
      );

      await user.type(nameField(main, t), 'Plank');
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

      expect(
        await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
      ).toHaveAttribute('href', '/library');
      expect(router.state.location.state).toEqual({ library: '/library' });
    },
  );

  it('is the plain form, asking for nothing, at /library/new with a `copy` that names no exercise', async () => {
    const { main, fake, t } = await formAt({ pathname: '/library/new', search: '?copy=' }, 'en');

    expect(
      await within(main).findByRole('form', { name: t('exerciseForm.newHeading') }),
    ).toBeVisible();
    expect(nameField(main, t)).toHaveValue('');
    expect(instructionsField(main, t)).toHaveValue('');
    // No copy's help, whatever name it would hold.
    const helpAfterName = t('exerciseForm.copyHelp', { name: '|' }).split('|')[1] ?? '';
    expect(within(main).queryByText(helpAfterName, { exact: false })).toBeNull();
    expect(afterSession(fake)).toEqual([]);
  });

  it('leads its way back to the library’s address it was opened from', async () => {
    const { main, t } = await formAt(
      { pathname: '/library/new', state: { library: filteredLibrary } },
      'en',
    );
    expect(
      await within(main).findByRole('link', { name: t('exerciseForm.cancel') }),
    ).toHaveAttribute('href', filteredLibrary);
  });

  it('leads its way back to the plain list when it was opened without the library’s address', async () => {
    const { main, t } = await formAt({ pathname: '/library/new' }, 'en');
    expect(
      await within(main).findByRole('link', { name: t('exerciseForm.cancel') }),
    ).toHaveAttribute('href', '/library');
  });

  it('keeps what was entered when the save fails, and saves it on the retry', async () => {
    const { main, fake, t, user, router } = await formAt(
      { pathname: '/library/new', state: { library: filteredLibrary } },
      'en',
      noAnswer,
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.type(nameField(main, t), 'Plank');
    await user.click(measureChoice(main, t, 'seconds'));
    await user.type(instructionsField(main, t), 'Adem rustig.');
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByText(t('errors.unreachable'))).toBeVisible();
    expect(nameField(main, t)).toHaveValue('Plank');
    expect(measureChoice(main, t, 'seconds')).toBeChecked();
    expect(instructionsField(main, t)).toHaveValue('Adem rustig.');
    expect(router.state.location.pathname).toBe('/library/new');

    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    const sent = {
      method: 'POST',
      path: '/api/exercises',
      body: { name: 'Plank', measure: 'seconds', instructions: 'Adem rustig.' },
    };
    expect(afterSession(fake)).toEqual([sent, sent, loadSaved]);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
  });

  it('has the video link as its last field, after the instructions, empty', async () => {
    const { main, t } = await formAt({ pathname: '/library/new' }, 'en');

    const field = await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') });
    expect(field).toHaveValue('');
    expect(
      instructionsField(main, t).compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('sends the link typed in the video field as `videoAddress`', async () => {
    const { main, fake, t, user } = await formAt(
      { pathname: '/library/new' },
      'en',
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.type(nameField(main, t), 'Plank');
    await fill(user, videoField(main, t), ` ${otherYoutube} `);
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(afterSession(fake)).toEqual([
      {
        method: 'POST',
        path: '/api/exercises',
        body: {
          name: 'Plank',
          measure: 'repetitions',
          instructions: '',
          videoAddress: otherYoutube,
        },
      },
      loadSaved,
    ]);
  });

  it('leaves `videoAddress` out for a video field of white space only', async () => {
    const { main, fake, t, user } = await formAt(
      { pathname: '/library/new' },
      'en',
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.type(nameField(main, t), 'Plank');
    await fill(user, videoField(main, t), '   ');
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    await waitFor(() => expect(afterSession(fake)).toHaveLength(2));
    expect(afterSession(fake)[0]?.body).toEqual({
      name: 'Plank',
      measure: 'repetitions',
      instructions: '',
    });
  });

  it('says at the field that a link is not recognised, keeps what was entered and sends nothing', async () => {
    const { main, fake, t, user } = await formAt({ pathname: '/library/new' }, 'en');
    const typed = 'https://youtube.com.elders.example/watch?v=aqz-KE-bpKQ';

    await user.type(nameField(main, t), 'Plank');
    await fill(user, videoField(main, t), typed);
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    const notice = await within(main).findByText(t('exerciseForm.video.notRecognised'));
    expect(notice).toHaveAttribute('role', 'alert');
    expect(
      videoField(main, t).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(main).getAllByRole('alert')).toHaveLength(1);
    expect(videoField(main, t)).toHaveValue(typed);
    expect(nameField(main, t)).toHaveValue('Plank');
    expect(afterSession(fake)).toEqual([]);
  });
});

describe('the limits, checked with the shared schemas before anything is sent', () => {
  const longest = 'n'.repeat(EXERCISE_NAME_MAX_LENGTH);
  const longestInstructions = 'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH);

  it.each([
    ['an empty name', '', 'Adem rustig.', 'name', 'exerciseForm.nameRequired'],
    ['a name of spaces only', '   ', 'Adem rustig.', 'name', 'exerciseForm.nameRequired'],
    ['a name one character too long', `${longest}n`, '', 'name', 'exerciseForm.nameTooLong'],
    [
      'instructions one character too long',
      'Plank',
      `${longestInstructions}i`,
      'instructions',
      'exerciseForm.instructionsTooLong',
    ],
    ['a name with a null character', 'Pl\u0000ank', '', 'name', 'exerciseForm.unstorable'],
    [
      'instructions with half a surrogate pair',
      'Plank',
      'Adem \ud83d rustig.',
      'instructions',
      'exerciseForm.unstorable',
    ],
  ] as const)(
    'refuses %s at its field with its own text, keeps it and sends nothing',
    async (_case, name, instructions, field, key) => {
      const { main, fake, t, user } = await formAt({ pathname: '/library/new' }, 'en');
      const fieldOf = { name: nameField(main, t), instructions: instructionsField(main, t) };

      await fill(user, fieldOf.name, name);
      await fill(user, fieldOf.instructions, instructions);
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

      const value = field === 'name' ? name : instructions;
      const text = t(key, {
        max: field === 'name' ? EXERCISE_NAME_MAX_LENGTH : EXERCISE_INSTRUCTIONS_MAX_LENGTH,
        length: value.length,
      });
      const notice = await within(main).findByText(text);
      expect(notice).toHaveAttribute('role', 'alert');
      // The text stands at its own field: after it, and before the next part of the form.
      expect(
        fieldOf[field].compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      if (field === 'name') {
        expect(
          notice.compareDocumentPosition(fieldOf.instructions) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
      expect(within(main).getAllByRole('alert')).toHaveLength(1);
      expect(fieldOf.name).toHaveValue(name);
      expect(fieldOf.instructions).toHaveValue(instructions);
      expect(afterSession(fake)).toEqual([]);
    },
  );

  it('sends a name and instructions of exactly the longest length', async () => {
    const { main, fake, t, user } = await formAt(
      { pathname: '/library/new' },
      'en',
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await fill(user, nameField(main, t), longest);
    await fill(user, instructionsField(main, t), longestInstructions);
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    await waitFor(() => expect(afterSession(fake)).toHaveLength(2));
    expect(afterSession(fake)[0]?.body).toEqual({
      name: longest,
      measure: 'repetitions',
      instructions: longestInstructions,
    });
  });

  it('no longer shows a refusal once the field is put right and saved', async () => {
    const { main, t, user } = await formAt(
      { pathname: '/library/new' },
      'en',
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));
    expect(await within(main).findByText(t('exerciseForm.nameRequired'))).toBeVisible();

    await user.type(nameField(main, t), 'Plank');
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(within(main).queryByText(t('exerciseForm.nameRequired'))).toBeNull();
  });
});

describe('the form for a copy', () => {
  async function copyForm(original: ExerciseResponse, ...answers: Answer[]) {
    return formAt(
      {
        pathname: '/library/new',
        search: `?copy=${originalId}`,
        state: { library: filteredLibrary },
      },
      'en',
      exerciseAnswer(original),
      ...answers,
    );
  }

  it('opens filled with the original’s name, measure and instructions, and stores nothing on opening', async () => {
    const { main, fake, t } = await copyForm(kneeBend);

    expect(await within(main).findByRole('textbox', { name: t('exerciseForm.name') })).toHaveValue(
      'Kniebuiging',
    );
    expect(
      within(main).getByRole('heading', { level: 1, name: t('exerciseForm.newHeading') }),
    ).toBeVisible();
    expect(
      within(main).getByText(t('exerciseForm.copyHelp', { name: 'Kniebuiging' })),
    ).toBeVisible();
    expect(measureChoice(main, t, 'weighted_repetitions')).toBeChecked();
    expect(instructionsField(main, t)).toHaveValue(kneeBend.instructions);
    expect(afterSession(fake)).toEqual([loadOriginal]);
  });

  it('fills the instructions with nothing when the original has none', async () => {
    const { main, t } = await copyForm({ ...kneeBend, instructions: null });

    expect(
      await within(main).findByRole('textbox', { name: t('exerciseForm.instructions') }),
    ).toHaveValue('');
  });

  it.each([
    ['a YouTube link', youtubeLink],
    ['a Vimeo link', { site: 'vimeo', ref: '76979871' }],
    ['a Vimeo link with a key', { site: 'vimeo', ref: '76979871', key: '8272103f6e' }],
  ] satisfies Array<[string, VideoLink]>)(
    'opens with the original’s link in the video field, built from %s as stored and read back to it by `parseVideoAddress`',
    async (_case, link) => {
      const { main, fake, t } = await copyForm({ ...kneeBend, video: { kind: 'link', ...link } });

      const field = await within(main).findByRole('textbox', {
        name: t('exerciseForm.video.label'),
      });
      const shown = (field as HTMLInputElement).value;
      expect(shown).not.toBe('');
      expect(parseVideoAddress(shown)).toEqual(link);
      expect(afterSession(fake)).toEqual([loadOriginal]);
    },
  );

  it('opens with an empty video field for an original whose video is uploaded', async () => {
    const { main, t } = await copyForm({ ...kneeBend, video: { kind: 'upload', state: 'ready' } });

    expect(
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
    ).toHaveValue('');
  });

  it('saves the copy, its link left as it is, with the original’s id as `videoOf` and opens it, handing on the library’s address', async () => {
    const { main, fake, t, user, router } = await copyForm(
      { ...kneeBend, video: { kind: 'link', ...youtubeLink } },
      exerciseCreateAnswer({ id: newId, videoCopied: true }),
      exerciseAnswer(saved),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.name') }),
      'Kniebuiging, mijn versie',
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(afterSession(fake)).toEqual([
      loadOriginal,
      {
        method: 'POST',
        path: '/api/exercises',
        body: {
          name: 'Kniebuiging, mijn versie',
          measure: 'weighted_repetitions',
          instructions: kneeBend.instructions,
          videoOf: originalId,
        },
      },
      loadSaved,
    ]);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
  });

  it('sends `videoOf` for an original whose uploaded video the field leaves untouched, and says that the video was not copied when the answer says so', async () => {
    const { main, fake, t, user, router } = await copyForm(
      { ...kneeBend, video: { kind: 'upload', state: 'being_prepared' } },
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByText(t('exercise.videoNotCopied'))).toBeVisible();
    expect(afterSession(fake)[1]?.body).toEqual({
      name: kneeBend.name,
      measure: kneeBend.measure,
      instructions: kneeBend.instructions,
      videoOf: originalId,
    });
    expect(within(main).getByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    // Said once: the page's history state keeps only the way back, so a reload does not say it again.
    await waitFor(() => expect(router.state.location.state).toEqual({ library: filteredLibrary }));
    // The page still says it while it stays open: only its history state forgot it.
    expect(within(main).getByText(t('exercise.videoNotCopied'))).toBeVisible();
    expect(within(main).getByRole('link', { name: t('exercise.toLibrary') })).toHaveAttribute(
      'href',
      filteredLibrary,
    );
  });

  it('sends no `videoOf` and says nothing of a video when the original had none', async () => {
    const { main, fake, t, user } = await copyForm(
      kneeBend,
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
    expect(afterSession(fake)[1]?.body).toEqual({
      name: kneeBend.name,
      measure: kneeBend.measure,
      instructions: kneeBend.instructions,
    });
  });

  it.each([
    ['the original’s link changed', otherYoutube, { videoAddress: otherYoutube }],
    ['the original’s link emptied', '', {}],
  ])(
    'sends, with %s, no `videoOf`, and says nothing of a video not copied',
    async (_case, typed, video) => {
      const { main, fake, t, user } = await copyForm(
        { ...kneeBend, video: { kind: 'link', ...youtubeLink } },
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        exerciseAnswer(saved),
      );

      await fill(
        user,
        await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
        typed,
      );
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

      expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
      expect(afterSession(fake)[1]).toEqual({
        method: 'POST',
        path: '/api/exercises',
        body: {
          name: kneeBend.name,
          measure: kneeBend.measure,
          instructions: kneeBend.instructions,
          ...video,
        },
      });
      expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
    },
  );

  it('sends a link typed over an original’s uploaded video as `videoAddress`, with no `videoOf`', async () => {
    const { main, fake, t, user } = await copyForm(
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } },
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
      otherYoutube,
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(afterSession(fake)[1]?.body).toEqual({
      name: kneeBend.name,
      measure: kneeBend.measure,
      instructions: kneeBend.instructions,
      videoAddress: otherYoutube,
    });
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
  });

  it('says so in its own words when the original was archived meanwhile, keeping what was entered', async () => {
    const { main, t, user } = await copyForm(kneeBend, errorOf('conflict'));

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByText(t('exerciseForm.conflict.copy'))).toBeVisible();
    expect(within(main).queryByText(t('errors.conflict'))).toBeNull();
    expect(nameField(main, t)).toHaveValue('Kniebuiging');
  });

  it('leads its way back to the original’s page, handing on the library’s address', async () => {
    const { main, t, user, router } = await copyForm(kneeBend, exerciseAnswer(kneeBend));

    await user.click(await within(main).findByRole('link', { name: t('exerciseForm.cancel') }));

    expect(router.state.location.pathname).toBe(`/library/${originalId}`);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
  });

  it.each([
    ['no history state', undefined],
    ['an address that is not the library’s', { library: 'https://evil.example/' }],
  ])(
    'leads its way back to the original’s page, handing on the plain list, when opened with %s',
    async (_case, state) => {
      const { main, t, user, router } = await formAt(
        { pathname: '/library/new', search: `?copy=${originalId}`, state },
        'en',
        exerciseAnswer(kneeBend),
        exerciseAnswer(kneeBend),
      );

      const cancel = await within(main).findByRole('link', { name: t('exerciseForm.cancel') });
      expect(cancel).toHaveAttribute('href', `/library/${originalId}`);
      await user.click(cancel);

      expect(router.state.location.pathname).toBe(`/library/${originalId}`);
      expect(router.state.location.state).toEqual({ library: '/library' });
      expect(
        await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
      ).toHaveAttribute('href', '/library');
    },
  );

  it('shows the not-found text for an original the practitioner does not reach, and no form', async () => {
    const { main, t } = await formAt(
      { pathname: '/library/new', search: `?copy=${originalId}` },
      'en',
      errorOf('not_found'),
    );

    expect(await within(main).findByText(t('errors.not_found'))).toBeVisible();
    expect(within(main).queryByRole('form')).toBeNull();
  });

  it('offers to load the original again when it could not be loaded', async () => {
    const { main, fake, t, user } = await formAt(
      { pathname: '/library/new', search: `?copy=${originalId}` },
      'en',
      noAnswer,
      exerciseAnswer(kneeBend),
    );

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.retry') }));

    expect(await within(main).findByRole('textbox', { name: t('exerciseForm.name') })).toHaveValue(
      'Kniebuiging',
    );
    expect(afterSession(fake)).toEqual([loadOriginal, loadOriginal]);
  });
});

describe('the form that changes an exercise', () => {
  const editAddress = `/library/${originalId}/edit`;

  async function editForm(original: ExerciseResponse, state: unknown, ...answers: Answer[]) {
    return formAt({ pathname: editAddress, state }, 'en', exerciseAnswer(original), ...answers);
  }

  it('opens filled with the exercise as it is, and sends its new name, measure and instructions, and nothing else', async () => {
    const { main, fake, t, user, router } = await editForm(
      { ...kneeBend, video: { kind: 'link', site: 'youtube', ref: 'aqz-KE-bpKQ' } },
      { library: filteredLibrary },
      noContentAnswer(204),
      exerciseAnswer({ ...kneeBend, name: 'Diepe kniebuiging', measure: 'repetitions' }),
    );

    expect(
      await within(main).findByRole('form', { name: t('exerciseForm.editHeading') }),
    ).toBeVisible();
    expect(
      within(main).getByRole('heading', { level: 1, name: t('exerciseForm.editHeading') }),
    ).toBeVisible();
    expect(nameField(main, t)).toHaveValue('Kniebuiging');
    expect(measureChoice(main, t, 'weighted_repetitions')).toBeChecked();
    expect(instructionsField(main, t)).toHaveValue(kneeBend.instructions);

    await fill(user, nameField(main, t), 'Diepe kniebuiging');
    await user.click(measureChoice(main, t, 'repetitions'));
    await fill(user, instructionsField(main, t), '');
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Diepe kniebuiging' }),
    ).toBeVisible();
    expect(afterSession(fake)).toEqual([
      loadOriginal,
      {
        method: 'PUT',
        path: `/api/exercises/${originalId}`,
        body: { name: 'Diepe kniebuiging', measure: 'repetitions', instructions: '' },
      },
      loadOriginal,
    ]);
    expect(router.state.location.pathname).toBe(`/library/${originalId}`);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
    expect(within(main).getByRole('link', { name: t('exercise.toLibrary') })).toHaveAttribute(
      'href',
      filteredLibrary,
    );
  });

  it('opens the page with the way back to the plain list when it was opened without the library’s address', async () => {
    const { main, t, user } = await editForm(
      kneeBend,
      undefined,
      noContentAnswer(204),
      exerciseAnswer(kneeBend),
    );

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.save') }));

    expect(
      await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
    ).toHaveAttribute('href', '/library');
  });

  it('keeps what was entered when the save fails, and offers the save again', async () => {
    const { main, fake, t, user } = await editForm(
      kneeBend,
      undefined,
      errorOf('unexpected'),
      noContentAnswer(204),
      exerciseAnswer(kneeBend),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.name') }),
      'Squat',
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    expect(await within(main).findByText(t('errors.unexpected'))).toBeVisible();
    expect(nameField(main, t)).toHaveValue('Squat');

    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    await waitFor(() => expect(afterSession(fake)).toHaveLength(4));
    expect(afterSession(fake)[2]?.body).toEqual({
      name: 'Squat',
      measure: 'weighted_repetitions',
      instructions: kneeBend.instructions,
    });
  });

  it('says so in its own words when the exercise was archived meanwhile', async () => {
    const { main, t, user } = await editForm(kneeBend, undefined, errorOf('conflict'));

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.save') }));

    expect(await within(main).findByText(t('exerciseForm.conflict.edit'))).toBeVisible();
    expect(nameField(main, t)).toHaveValue('Kniebuiging');
  });

  const withLink: ExerciseResponse = { ...kneeBend, video: { kind: 'link', ...youtubeLink } };
  const putExercise = {
    method: 'PUT',
    path: `/api/exercises/${originalId}`,
    body: {
      name: 'Kniebuiging',
      measure: 'weighted_repetitions',
      instructions: kneeBend.instructions,
    },
  };
  const putLink = (address: string) => ({
    method: 'PUT',
    path: `/api/exercises/${originalId}/video-link`,
    body: { address },
  });
  const deleteVideo = {
    method: 'DELETE',
    path: `/api/exercises/${originalId}/video`,
    body: undefined,
  };

  it.each([
    ['a new link on an exercise without one', kneeBend, otherYoutube, [putLink(otherYoutube)]],
    ['a changed link', withLink, otherYoutube, [putLink(otherYoutube)]],
    ['an emptied field on an exercise with a link', withLink, '', [deleteVideo]],
    ['a field of white space only on an exercise with a link', withLink, '  ', [deleteVideo]],
    [
      'a link typed over an uploaded video',
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } } satisfies ExerciseResponse,
      otherYoutube,
      [putLink(otherYoutube)],
    ],
    ['the link left as it is', withLink, null, []],
    ['an empty field on an exercise without a video', kneeBend, null, []],
    [
      'an empty field on an exercise with an uploaded video',
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } } satisfies ExerciseResponse,
      null,
      [],
    ],
  ] as const)(
    'saves the exercise and then, for %s, sends the link’s own request as needed',
    async (_case, exercise, typed, linkRequests) => {
      const { main, fake, t, user, router } = await editForm(
        exercise,
        undefined,
        noContentAnswer(204),
        ...linkRequests.map(() => noContentAnswer(204)),
        exerciseAnswer(exercise),
      );
      const field = await within(main).findByRole('textbox', {
        name: t('exerciseForm.video.label'),
      });
      if (typed !== null) {
        await fill(user, field, typed);
      }
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

      await waitFor(() => expect(router.state.location.pathname).toBe(`/library/${originalId}`));
      expect(afterSession(fake)).toEqual([
        loadOriginal,
        putExercise,
        ...linkRequests,
        loadOriginal,
      ]);
    },
  );

  it('opens with the exercise’s link in the video field', async () => {
    const { main, t } = await editForm(withLink, undefined);

    const field = await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') });
    expect(parseVideoAddress((field as HTMLInputElement).value)).toEqual(youtubeLink);
  });

  it('says at the field that a link is not recognised before sending anything', async () => {
    const { main, fake, t, user } = await editForm(withLink, undefined);

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
      'https://vimeo.com/channels/staffpicks',
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    expect(await within(main).findByText(t('exerciseForm.video.notRecognised'))).toBeVisible();
    expect(videoField(main, t)).toHaveValue('https://vimeo.com/channels/staffpicks');
    expect(afterSession(fake)).toEqual([loadOriginal]);
  });

  it('says at the field that the link is not recognised when the server refuses it, keeping the form open with every value', async () => {
    const { main, fake, t, user, router } = await editForm(
      kneeBend,
      undefined,
      noContentAnswer(204),
      errorOf('invalid_input'),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.name') }),
      'Squat',
    );
    await fill(user, videoField(main, t), otherYoutube);
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    expect(await within(main).findByText(t('exerciseForm.video.notRecognised'))).toBeVisible();
    expect(within(main).queryByText(t('errors.invalid_input'))).toBeNull();
    expect(videoField(main, t)).toHaveValue(otherYoutube);
    expect(nameField(main, t)).toHaveValue('Squat');
    expect(router.state.location.pathname).toBe(`/library/${originalId}/edit`);
    expect(afterSession(fake)).toEqual([
      loadOriginal,
      { ...putExercise, body: { ...putExercise.body, name: 'Squat' } },
      putLink(otherYoutube),
    ]);
  });

  it.each([
    ['the new link', kneeBend, otherYoutube, putLink(otherYoutube)],
    ['the link’s removal', withLink, '', deleteVideo],
  ] as const)(
    'keeps the form open with the link’s own text and every value when %s fails after the exercise was saved, and the retry sends both again',
    async (_case, exercise, typed, linkRequest) => {
      const { main, fake, t, user, router } = await editForm(
        exercise,
        { library: filteredLibrary },
        noContentAnswer(204),
        noAnswer,
        noContentAnswer(204),
        noContentAnswer(204),
        exerciseAnswer(exercise),
      );

      await fill(
        user,
        await within(main).findByRole('textbox', { name: t('exerciseForm.name') }),
        'Squat',
      );
      await user.click(measureChoice(main, t, 'seconds'));
      await fill(user, videoField(main, t), typed);
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

      const notice = await within(main).findByText(t('exerciseForm.video.notSaved'));
      expect(
        videoField(main, t).compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(within(main).getAllByRole('alert')).toHaveLength(1);
      expect(nameField(main, t)).toHaveValue('Squat');
      expect(measureChoice(main, t, 'seconds')).toBeChecked();
      expect(instructionsField(main, t)).toHaveValue(kneeBend.instructions);
      expect(videoField(main, t)).toHaveValue(typed);
      expect(router.state.location.pathname).toBe(`/library/${originalId}/edit`);

      await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

      await waitFor(() => expect(router.state.location.pathname).toBe(`/library/${originalId}`));
      const put = {
        ...putExercise,
        body: { ...putExercise.body, name: 'Squat', measure: 'seconds' },
      };
      expect(afterSession(fake)).toEqual([
        loadOriginal,
        put,
        linkRequest,
        put,
        linkRequest,
        loadOriginal,
      ]);
      expect(router.state.location.state).toEqual({ library: filteredLibrary });
    },
  );

  it.each([
    [
      'the new link',
      kneeBend,
      otherYoutube,
      putLink(otherYoutube),
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } } satisfies ExerciseResponse,
    ],
    ['the link’s removal', withLink, '', deleteVideo, withLink],
  ] as const)(
    'shows the link’s own text for a conflict on %s and loads the exercise again',
    async (_case, exercise, typed, linkRequest, reloaded) => {
      const { main, fake, t, user } = await editForm(
        exercise,
        undefined,
        noContentAnswer(204),
        errorOf('conflict'),
        exerciseAnswer(reloaded),
      );

      await fill(
        user,
        await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
        typed,
      );
      await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

      expect(await within(main).findByText(t('exerciseForm.video.conflict'))).toBeVisible();
      await waitFor(() =>
        expect(afterSession(fake)).toEqual([loadOriginal, putExercise, linkRequest, loadOriginal]),
      );
      expect(within(main).queryByText(t('exerciseForm.conflict.edit'))).toBeNull();
      expect(within(main).queryByText(t('errors.conflict'))).toBeNull();
      expect(videoField(main, t)).toHaveValue(typed);
    },
  );

  it('decides the retry after a conflict on the link from the exercise loaded again', async () => {
    const watchPage = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const reloaded: ExerciseResponse = {
      ...kneeBend,
      video: { kind: 'link', site: 'youtube', ref: 'dQw4w9WgXcQ' },
    };
    const { main, fake, t, user, router } = await editForm(
      kneeBend,
      undefined,
      noContentAnswer(204),
      errorOf('conflict'),
      exerciseAnswer(reloaded),
      noContentAnswer(204),
      exerciseAnswer(reloaded),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
      watchPage,
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));
    expect(await within(main).findByText(t('exerciseForm.video.conflict'))).toBeVisible();
    await waitFor(() => expect(afterSession(fake)).toHaveLength(4));

    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    // The exercise loaded again already holds the link typed, so the retry sends no link request.
    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/${originalId}`));
    expect(afterSession(fake)).toEqual([
      loadOriginal,
      putExercise,
      putLink(watchPage),
      loadOriginal,
      putExercise,
      loadOriginal,
    ]);
  });

  it('says the removal was not saved, not that a link is not recognised, when the server refuses it as invalid_input', async () => {
    const { main, t, user, router } = await editForm(
      withLink,
      undefined,
      noContentAnswer(204),
      errorOf('invalid_input'),
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
      '',
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    expect(await within(main).findByText(t('exerciseForm.video.notSaved'))).toBeVisible();
    expect(within(main).queryByText(t('exerciseForm.video.notRecognised'))).toBeNull();
    expect(within(main).queryByText(t('errors.invalid_input'))).toBeNull();
    expect(router.state.location.pathname).toBe(`/library/${originalId}/edit`);
  });

  it('asks for the session again when the link’s request is answered not_signed_in after the exercise was saved, and the guard sends the person to sign in', async () => {
    const { main, fake, t, user, router } = await editForm(
      kneeBend,
      undefined,
      noContentAnswer(204),
      errorOf('not_signed_in'),
      signedOutAnswer,
    );

    await fill(
      user,
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
      otherYoutube,
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.save') }));

    // Signed out, the screen is in the browser's language, which `formAt` sets to the other one.
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: createTranslator('nl').t('signIn.heading'),
      }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(screen.queryByText(t('exerciseForm.video.notSaved'))).toBeNull();
    expect(afterSession(fake)).toEqual([
      loadOriginal,
      putExercise,
      putLink(otherYoutube),
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('leads its way back to the exercise’s page, handing on the library’s address', async () => {
    const { main, t, user, router } = await editForm(
      kneeBend,
      { library: filteredLibrary },
      exerciseAnswer(kneeBend),
    );

    await user.click(await within(main).findByRole('link', { name: t('exerciseForm.cancel') }));

    expect(router.state.location.pathname).toBe(`/library/${originalId}`);
    expect(router.state.location.state).toEqual({ library: filteredLibrary });
  });

  it.each([
    ['no history state', undefined],
    ['an address that is not the library’s', { library: 'https://evil.example/' }],
  ])(
    'leads its way back to the exercise’s page, handing on the plain list, when opened with %s',
    async (_case, state) => {
      const { main, t, user, router } = await editForm(kneeBend, state, exerciseAnswer(kneeBend));

      const cancel = await within(main).findByRole('link', { name: t('exerciseForm.cancel') });
      expect(cancel).toHaveAttribute('href', `/library/${originalId}`);
      await user.click(cancel);

      expect(router.state.location.pathname).toBe(`/library/${originalId}`);
      expect(router.state.location.state).toEqual({ library: '/library' });
      expect(
        await within(main).findByRole('link', { name: t('exercise.toLibrary') }),
      ).toHaveAttribute('href', '/library');
    },
  );

  it.each([
    [
      'one the practitioner may not change',
      { ...kneeBend, canChange: false },
      'errors.not_allowed',
    ],
    ['an archived one', { ...kneeBend, archived: true }, 'exerciseForm.archived'],
  ])('offers no form for %s, and says why', async (_case, exercise, key) => {
    const { main, t } = await editForm(exercise, undefined);

    expect(await within(main).findByText(t(key))).toBeVisible();
    expect(within(main).queryByRole('form')).toBeNull();
    expect(within(main).getByRole('link', { name: t('exerciseForm.toExercise') })).toHaveAttribute(
      'href',
      `/library/${originalId}`,
    );
  });

  it('shows the not-found text for an exercise the practitioner does not reach', async () => {
    const { main, t } = await formAt({ pathname: editAddress }, 'en', errorOf('not_found'));

    expect(await within(main).findByText(t('errors.not_found'))).toBeVisible();
    expect(within(main).queryByRole('form')).toBeNull();
  });
});
