import {
  createTranslator,
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  type ExerciseResponse,
  type Language,
  languages,
  type MeResponse,
  measures,
  parseVideoAddress,
  type VideoLink,
} from '@herstelcoach/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  exerciseAnswer,
  exerciseCreateAnswer,
  fakeApi,
  fakeUploads,
  malformedAnswer,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  type SentUpload,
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
  // The main region is there while the session is still being checked; the screen under test is
  // shown only once that check has ended, which a slow run can leave for after this point.
  await waitFor(() => {
    for (const words of languages) {
      expect(main).not.toHaveTextContent(createTranslator(words).t('session.checking'));
    }
  });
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

  it('opens with an empty video field for an original whose video is uploaded, and names that video as the copy’s', async () => {
    const { main, t } = await copyForm({ ...kneeBend, video: { kind: 'upload', state: 'ready' } });

    expect(
      await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') }),
    ).toHaveValue('');
    expect(
      within(main).getByText(t('exerciseForm.video.original', { name: 'Kniebuiging' })),
    ).toBeVisible();
  });

  it('does not name a video for an original whose video is a link, or that has none', async () => {
    const { main, t } = await copyForm({ ...kneeBend, video: { kind: 'link', ...youtubeLink } });

    await within(main).findByRole('textbox', { name: t('exerciseForm.video.label') });
    expect(
      within(main).queryByText(t('exerciseForm.video.original', { name: 'Kniebuiging' })),
    ).toBeNull();
    expect(
      within(main).queryByRole('button', { name: t('exerciseForm.video.leaveOut') }),
    ).toBeNull();
  });

  it('sends `videoOf` for an original whose ready uploaded video is left in, and says nothing of a video not copied when it was', async () => {
    const { main, fake, t, user } = await copyForm(
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } },
      exerciseCreateAnswer({ id: newId, videoCopied: true }),
      exerciseAnswer(saved),
    );

    await user.click(await within(main).findByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(afterSession(fake)[1]?.body).toMatchObject({ videoOf: originalId });
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
  });

  it('sends no `videoOf` for an original’s uploaded video left out, and says nothing of a video not copied', async () => {
    const { main, fake, t, user } = await copyForm(
      { ...kneeBend, video: { kind: 'upload', state: 'ready' } },
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );

    await user.click(
      await within(main).findByRole('button', { name: t('exerciseForm.video.leaveOut') }),
    );
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));

    expect(await within(main).findByRole('heading', { level: 1, name: 'Plank' })).toBeVisible();
    expect(afterSession(fake)[1]?.body).toEqual({
      name: kneeBend.name,
      measure: kneeBend.measure,
      instructions: kneeBend.instructions,
    });
    expect(within(main).queryByText(t('exercise.videoNotCopied'))).toBeNull();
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

describe('uploading a video with the form', () => {
  /** A video as a phone's camera makes it: eight bytes here, of the type the browser gives it. */
  function clip(type = 'video/mp4', name = 'kniebuiging.mp4'): File {
    return new File(['abcdefgh'], name, { type });
  }

  /** A video that claims `size` bytes, without holding them. */
  function clipOf(size: number): File {
    const file = clip();
    Object.defineProperty(file, 'size', { value: size });
    return file;
  }

  const createPlank = {
    method: 'POST',
    path: '/api/exercises',
    body: { name: 'Plank', measure: 'repetitions', instructions: '' },
  };
  const changePlank = { method: 'PUT', path: `/api/exercises/${newId}`, body: createPlank.body };
  const checkOf = (id: string, bytes = 8, contentType = 'video/mp4') => ({
    method: 'POST',
    path: `/api/exercises/${id}/video-upload/check`,
    body: { bytes, contentType },
  });

  /** The form for a new exercise, opened from the filtered library, its name filled in. */
  async function newForm(...answers: Answer[]) {
    const form = await formAt(
      { pathname: '/library/new', state: { library: filteredLibrary } },
      'en',
      ...answers,
    );
    await form.user.type(nameField(form.main, form.t), 'Plank');
    return form;
  }

  async function choose(
    { main, t, user }: Awaited<ReturnType<typeof formAt>>,
    file: File,
    control: 'choose' | 'film' = 'choose',
  ) {
    await user.upload(within(main).getByLabelText(t(`exerciseForm.video.${control}`)), file);
  }

  async function create({ main, t, user }: Awaited<ReturnType<typeof formAt>>) {
    await user.click(within(main).getByRole('button', { name: t('exerciseForm.create') }));
  }

  /** Caddy's 502 with the server gone: no body, no content type. */
  const proxysBadGateway: Answer = async () => new Response(null, { status: 502 });

  /** The `n`-th upload, once the form has sent it. */
  async function sent(uploads: SentUpload[], n = 1): Promise<SentUpload> {
    await waitFor(() => expect(uploads).toHaveLength(n));
    const upload = uploads[n - 1];
    if (upload === undefined) {
      throw new Error('No upload was sent.');
    }
    return upload;
  }

  it.each(['choose', 'film'] as const)(
    'saves the new exercise first, then asks the check route, and only after its 204 sends the file chosen with the %s control as the body of a PUT for the saved exercise; then opens its page',
    async (control) => {
      const uploads = fakeUploads();
      const form = await newForm(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
        exerciseAnswer(saved),
      );
      const file = clip();
      await choose(form, file, control);
      await create(form);

      const upload = await sent(uploads);
      expect(afterSession(form.fake)).toEqual([createPlank, checkOf(newId)]);
      expect(upload.method).toBe('PUT');
      expect(upload.path).toBe(`/api/exercises/${newId}/video-upload`);
      expect(upload.contentType).toBe('video/mp4');
      expect(upload.body).toBe(file);

      await act(() => upload.end(noContentAnswer(202)));

      expect(
        await within(form.main).findByRole('heading', { level: 1, name: 'Plank' }),
      ).toBeVisible();
      expect(form.router.state.location.pathname).toBe(`/library/${newId}`);
      expect(form.router.state.location.state).toEqual({ library: filteredLibrary });
      expect(afterSession(form.fake)).toEqual([createPlank, checkOf(newId), loadSaved]);
    },
  );

  it('declares to the check route the type the upload sends: the file’s own for a video, `application/octet-stream` for a file of no known type', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
    );
    const untyped = userEvent.setup({ applyAccept: false });
    await untyped.upload(
      within(form.main).getByLabelText(form.t('exerciseForm.video.choose')),
      clip('', 'kniebuiging.mov'),
    );
    await create(form);

    const upload = await sent(uploads);
    expect(afterSession(form.fake)[1]).toEqual(checkOf(newId, 8, 'application/octet-stream'));
    expect(upload.contentType).toBe('application/octet-stream');
  });

  it('shows the share sent, and takes the upload as done only when the server has answered, not when all of the file is sent', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      exerciseAnswer(saved),
    );
    await choose(form, clip());
    await create(form);
    const upload = await sent(uploads);
    const { main, t, router } = form;

    // The upload is under way: a second press, ignored, is shown as out of use.
    expect(within(main).getByRole('button', { name: t('exerciseForm.create') })).toBeDisabled();
    act(() => upload.progress(4));
    expect(within(main).getByRole('progressbar')).toHaveAttribute('value', '0.5');
    expect(within(main).getByText(t('exerciseForm.video.sending', { percent: 50 }))).toBeVisible();

    act(() => upload.progress(8));
    expect(within(main).getByText(t('exerciseForm.video.checking'))).toBeVisible();
    // A turn for anything the form would do on the progress's end, which must be nothing.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(router.state.location.pathname).toBe('/library/new');
    expect(nameField(main, t)).toHaveValue('Plank');

    await act(() => upload.end(noContentAnswer(202)));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/${newId}`));
  });

  it.each([
    ['one byte over the largest upload', clipOf(524_288_001), 'video_too_large'],
    ['an empty file', new File([], 'leeg.mp4', { type: 'video/mp4' }), 'not_a_video'],
  ] as const)(
    'saves the exercise and then refuses %s itself, asking the check route nothing and sending no file',
    async (_case, file, code) => {
      const uploads = fakeUploads();
      const form = await newForm(exerciseCreateAnswer({ id: newId, videoCopied: false }));
      await choose(form, file);
      await create(form);

      const notice = await within(form.main).findByRole('alert');
      expect(notice).toHaveTextContent(
        `${form.t('exerciseForm.video.refused')} ${form.t(`errors.${code}`)}`,
      );
      expect(afterSession(form.fake)).toEqual([createPlank]);
      expect(uploads).toEqual([]);
      expect(nameField(form.main, form.t)).toHaveValue('Plank');
      expect(form.router.state.location.pathname).toBe('/library/new');
    },
  );

  it('asks the check route about a file of exactly the largest size', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
    );
    await choose(form, clipOf(524_288_000));
    await create(form);

    await sent(uploads);
    expect(afterSession(form.fake)[1]).toEqual(checkOf(newId, 524_288_000));
  });

  it.each([
    ['video_too_large', 'refused'],
    ['conflict', 'busy'],
    ['unexpected', 'notArrived'],
  ] as const)(
    'sends no file after the check route refuses it as %s, and says why at the field, keeping every value',
    async (code, text) => {
      const uploads = fakeUploads();
      const form = await newForm(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        errorOf(code),
      );
      await fillTheRest(form);
      await choose(form, clip());
      await create(form);

      const notice = await within(form.main).findByRole('alert');
      expect(notice).toHaveTextContent(form.t(`exerciseForm.video.${text}`));
      expect(within(form.main).getAllByRole('alert')).toHaveLength(1);
      expect(uploads).toEqual([]);
      expect(afterSession(form.fake)).toHaveLength(2);
      expectValuesKept(form);
    },
  );

  it.each([
    ['refused as video_too_long', errorOf('video_too_long'), 'refused', 'errors.video_too_long'],
    ['refused as video_too_large', errorOf('video_too_large'), 'refused', 'errors.video_too_large'],
    ['refused as not_a_video', errorOf('not_a_video'), 'refused', 'errors.not_a_video'],
    ['refused as conflict', errorOf('conflict'), 'busy', null],
    ['without an answer (unreachable)', noAnswer, 'notArrived', null],
    // Caddy's answer with the server gone: 502 with an empty body and no content type, as the
    // container check of 2026-12-15 recorded it (`testing.md`, Verification recipes, step 4); an
    // answer of no code reaches the form as `unexpected` (`decisions.md`, [2026-12-17][ag], (3)).
    ['by the proxy’s 502 (unexpected)', proxysBadGateway, 'notArrived', null],
    // Node's answer at its limit on a whole request, also of no code ([ag], (3)); its status and
    // empty body are no source — implementation-derived.
    ['by Node’s 408 (unexpected)', malformedAnswer(408, ''), 'notArrived', null],
  ] as const)(
    'says at the field, for an upload ended %s, that the video did not make it and why, the exercise saved and every value kept',
    async (_case, answer, text, reason) => {
      const uploads = fakeUploads(answer);
      const form = await newForm(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
      );
      await fillTheRest(form);
      await choose(form, clip());
      await create(form);

      const notice = await within(form.main).findByRole('alert');
      expect(notice).toHaveTextContent(form.t(`exerciseForm.video.${text}`));
      if (reason !== null) {
        expect(notice).toHaveTextContent(form.t(reason));
      }
      expect(within(form.main).queryByRole('progressbar')).toBeNull();
      expect(within(form.main).queryByText(form.t('errors.conflict'))).toBeNull();
      expect(uploads).toHaveLength(1);
      expectValuesKept(form);
    },
  );

  it('retries an upload that did not arrive on the exercise saved first: a change of it, the check and the upload again, and no second exercise', async () => {
    const uploads = fakeUploads(noAnswer, noContentAnswer(202));
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      noContentAnswer(204),
      noContentAnswer(204),
      exerciseAnswer(saved),
    );
    await choose(form, clip());
    await create(form);
    expect(
      await within(form.main).findByText(form.t('exerciseForm.video.notArrived')),
    ).toBeVisible();

    await create(form);

    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(afterSession(form.fake)).toEqual([
      createPlank,
      checkOf(newId),
      changePlank,
      checkOf(newId),
      loadSaved,
    ]);
    expect(uploads.map((upload) => upload.path)).toEqual([
      `/api/exercises/${newId}/video-upload`,
      `/api/exercises/${newId}/video-upload`,
    ]);
  });

  it('retries with a link in place of a refused file on the exercise saved first: its change and then its link, and no second exercise', async () => {
    fakeUploads(errorOf('video_too_long'));
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      noContentAnswer(204),
      noContentAnswer(204),
      exerciseAnswer(saved),
    );
    await choose(form, clip());
    await create(form);
    await within(form.main).findByRole('alert');

    await fill(form.user, videoField(form.main, form.t), otherYoutube);
    await create(form);

    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(afterSession(form.fake)).toEqual([
      createPlank,
      checkOf(newId),
      changePlank,
      {
        method: 'PUT',
        path: `/api/exercises/${newId}/video-link`,
        body: { address: otherYoutube },
      },
      loadSaved,
    ]);
  });

  it('sends a link typed after a file was chosen, and no file', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );
    await choose(form, clip());
    await fill(form.user, videoField(form.main, form.t), otherYoutube);
    await create(form);

    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(afterSession(form.fake)).toEqual([
      { ...createPlank, body: { ...createPlank.body, videoAddress: otherYoutube } },
      loadSaved,
    ]);
    expect(uploads).toEqual([]);
  });

  it('sends a file chosen after a link was typed, and no link', async () => {
    const uploads = fakeUploads(noContentAnswer(202));
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      exerciseAnswer(saved),
    );
    await fill(form.user, videoField(form.main, form.t), otherYoutube);
    await choose(form, clip());
    expect(videoField(form.main, form.t)).toHaveValue('');
    await create(form);

    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(afterSession(form.fake)).toEqual([createPlank, checkOf(newId), loadSaved]);
    expect(uploads).toHaveLength(1);
  });

  it('asks for the session again when the upload is answered not_signed_in, and the guard sends the person to sign in', async () => {
    fakeUploads(errorOf('not_signed_in'));
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      signedOutAnswer,
    );
    await choose(form, clip());
    await create(form);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: createTranslator('nl').t('signIn.heading'),
      }),
    ).toBeVisible();
    expect(form.router.state.location.pathname).toBe('/sign-in');
    expect(screen.queryByText(form.t('exerciseForm.video.notArrived'))).toBeNull();
    expect(afterSession(form.fake)).toEqual([
      createPlank,
      checkOf(newId),
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('asks the browser to confirm leaving the page while the file is under way, and not before or after', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      exerciseAnswer(saved),
    );
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await choose(form, clip());
    expect(leave()).toBe(false);
    await create(form);
    const upload = await sent(uploads);

    expect(leave()).toBe(true);

    await act(() => upload.end(noContentAnswer(202)));
    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(leave()).toBe(false);
  });

  it('opens no page when the upload ends after the person left the form', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      noContentAnswer(204),
      exerciseAnswer(kneeBend),
    );
    await choose(form, clip());
    await create(form);
    const upload = await sent(uploads);

    await act(() => form.router.navigate(`/library/${originalId}`));
    expect(
      await within(form.main).findByRole('heading', { level: 1, name: 'Kniebuiging' }),
    ).toBeVisible();
    await act(async () => {
      await upload.end(noContentAnswer(202));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(form.router.state.location.pathname).toBe(`/library/${originalId}`);
  });

  it('leaves the field empty when a file chosen on a new form is removed, and saves the exercise without a video', async () => {
    const uploads = fakeUploads();
    const form = await newForm(
      exerciseCreateAnswer({ id: newId, videoCopied: false }),
      exerciseAnswer(saved),
    );
    await choose(form, clip());
    await form.user.click(
      within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
    );
    expect(videoField(form.main, form.t)).toHaveValue('');
    await create(form);

    await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
    expect(afterSession(form.fake)).toEqual([createPlank, loadSaved]);
    expect(uploads).toEqual([]);
  });

  describe('on a copy', () => {
    async function copyWithUpload(...answers: Answer[]) {
      const form = await formAt(
        { pathname: '/library/new', search: `?copy=${originalId}` },
        'en',
        exerciseAnswer({ ...kneeBend, video: { kind: 'upload', state: 'ready' } }),
        ...answers,
      );
      await within(form.main).findByRole('textbox', { name: form.t('exerciseForm.name') });
      return form;
    }

    const createCopy = {
      method: 'POST',
      path: '/api/exercises',
      body: {
        name: kneeBend.name,
        measure: kneeBend.measure,
        instructions: kneeBend.instructions,
      },
    };

    it('brings the original’s video back when a file that replaced it is removed, and then sends `videoOf`', async () => {
      const uploads = fakeUploads();
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: true }),
        exerciseAnswer(saved),
      );
      const named = form.t('exerciseForm.video.original', { name: 'Kniebuiging' });
      await choose(form, clip());
      expect(within(form.main).queryByText(named)).toBeNull();

      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
      );
      expect(within(form.main).getByText(named)).toBeVisible();
      await create(form);

      await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        { ...createCopy, body: { ...createCopy.body, videoOf: originalId } },
        loadSaved,
      ]);
      expect(uploads).toEqual([]);
    });

    it('brings the original’s video back when a link typed over it is cleared, and then sends `videoOf`', async () => {
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: true }),
        exerciseAnswer(saved),
      );
      const named = form.t('exerciseForm.video.original', { name: 'Kniebuiging' });
      await fill(form.user, videoField(form.main, form.t), otherYoutube);
      expect(within(form.main).queryByText(named)).toBeNull();

      await form.user.clear(videoField(form.main, form.t));
      expect(within(form.main).getByText(named)).toBeVisible();
      await create(form);

      await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        { ...createCopy, body: { ...createCopy.body, videoOf: originalId } },
        loadSaved,
      ]);
    });

    it('does not bring the original’s video back once the copy was saved without it: a link typed over it, then a refused file, removed and the link cleared, leave the field empty', async () => {
      fakeUploads(errorOf('video_too_long'));
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
      );
      await fill(form.user, videoField(form.main, form.t), otherYoutube);
      await choose(form, clip());
      await create(form);
      await within(form.main).findByRole('alert');

      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
      );
      expect(videoField(form.main, form.t)).toHaveValue(otherYoutube);
      await form.user.clear(videoField(form.main, form.t));

      expect(
        within(form.main).queryByText(
          form.t('exerciseForm.video.original', { name: 'Kniebuiging' }),
        ),
      ).toBeNull();
      expect(videoField(form.main, form.t)).toHaveValue('');
    });

    it('does not bring the original’s video back once the copy was saved without it: removing the refused file leaves the field empty', async () => {
      fakeUploads(errorOf('video_too_long'));
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
      );
      await choose(form, clip());
      await create(form);
      await within(form.main).findByRole('alert');

      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
      );

      expect(
        within(form.main).queryByText(
          form.t('exerciseForm.video.original', { name: 'Kniebuiging' }),
        ),
      ).toBeNull();
      expect(videoField(form.main, form.t)).toHaveValue('');
    });

    it('sends no `videoOf` when a chosen file replaces the original’s video, uploads it for the copy and says nothing of a video not copied; a retry changes the copy and creates no second one', async () => {
      const uploads = fakeUploads(noAnswer, noContentAnswer(202));
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
        noContentAnswer(204),
        noContentAnswer(204),
        exerciseAnswer(saved),
      );
      await choose(form, clip());
      expect(
        within(form.main).queryByText(
          form.t('exerciseForm.video.original', { name: 'Kniebuiging' }),
        ),
      ).toBeNull();
      await create(form);
      expect(
        await within(form.main).findByText(form.t('exerciseForm.video.notArrived')),
      ).toBeVisible();

      await create(form);

      await waitFor(() => expect(form.router.state.location.pathname).toBe(`/library/${newId}`));
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        createCopy,
        checkOf(newId),
        { method: 'PUT', path: `/api/exercises/${newId}`, body: createCopy.body },
        checkOf(newId),
        loadSaved,
      ]);
      expect(uploads.map((upload) => upload.path)).toEqual([
        `/api/exercises/${newId}/video-upload`,
        `/api/exercises/${newId}/video-upload`,
      ]);
      expect(within(form.main).queryByText(form.t('exercise.videoNotCopied'))).toBeNull();
    });
    it('says, when the retry’s change of the copy is refused as conflict, that the copy itself was archived meanwhile — not the original — keeping every value and creating no second copy', async () => {
      fakeUploads(errorOf('video_too_long'));
      const form = await copyWithUpload(
        exerciseCreateAnswer({ id: newId, videoCopied: false }),
        noContentAnswer(204),
        errorOf('conflict'),
      );
      await fill(form.user, nameField(form.main, form.t), 'Kniebuiging, mijn versie');
      await choose(form, clip());
      await create(form);
      await within(form.main).findByRole('alert');

      await create(form);

      expect(
        await within(form.main).findByText(form.t('exerciseForm.conflict.edit')),
      ).toBeVisible();
      expect(within(form.main).queryByText(form.t('exerciseForm.conflict.copy'))).toBeNull();
      expect(nameField(form.main, form.t)).toHaveValue('Kniebuiging, mijn versie');
      expect(instructionsField(form.main, form.t)).toHaveValue(kneeBend.instructions);
      expect(
        within(form.main).getByText(
          form.t('exerciseForm.video.chosen', { name: 'kniebuiging.mp4' }),
        ),
      ).toBeVisible();
      expect(form.router.state.location.pathname).toBe('/library/new');
      const body = { ...createCopy.body, name: 'Kniebuiging, mijn versie' };
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        { ...createCopy, body },
        checkOf(newId),
        { method: 'PUT', path: `/api/exercises/${newId}`, body },
      ]);
    });

    it('still says, for a conflict on its first save, that the original was archived meanwhile', async () => {
      const uploads = fakeUploads();
      const form = await copyWithUpload(errorOf('conflict'));
      await choose(form, clip());
      await create(form);

      expect(
        await within(form.main).findByText(form.t('exerciseForm.conflict.copy')),
      ).toBeVisible();
      expect(uploads).toEqual([]);
    });
  });

  describe('on an exercise being changed', () => {
    const withLink: ExerciseResponse = { ...kneeBend, video: { kind: 'link', ...youtubeLink } };

    it('saves the change, sends no link request for the link the file replaces, then checks and sends the file for the exercise', async () => {
      const uploads = fakeUploads(noContentAnswer(202));
      const form = await formAt(
        { pathname: `/library/${originalId}/edit` },
        'en',
        exerciseAnswer(withLink),
        noContentAnswer(204),
        noContentAnswer(204),
        exerciseAnswer(withLink),
      );
      await within(form.main).findByRole('textbox', { name: form.t('exerciseForm.name') });
      await choose(form, clip());
      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.save') }),
      );

      await waitFor(() =>
        expect(form.router.state.location.pathname).toBe(`/library/${originalId}`),
      );
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        {
          method: 'PUT',
          path: `/api/exercises/${originalId}`,
          body: {
            name: kneeBend.name,
            measure: kneeBend.measure,
            instructions: kneeBend.instructions,
          },
        },
        checkOf(originalId),
        loadOriginal,
      ]);
      expect(uploads.map((upload) => upload.path)).toEqual([
        `/api/exercises/${originalId}/video-upload`,
      ]);
    });

    const putKneeBend = {
      method: 'PUT',
      path: `/api/exercises/${originalId}`,
      body: {
        name: kneeBend.name,
        measure: kneeBend.measure,
        instructions: kneeBend.instructions,
      },
    };

    it('keeps the exercise’s link when a file chosen by mistake is removed: the field shows it again, and the save sends no link request and no removal', async () => {
      const uploads = fakeUploads();
      const form = await formAt(
        { pathname: `/library/${originalId}/edit` },
        'en',
        exerciseAnswer(withLink),
        noContentAnswer(204),
        exerciseAnswer(withLink),
      );
      const field = await within(form.main).findByRole('textbox', {
        name: form.t('exerciseForm.video.label'),
      });
      const shown = (field as HTMLInputElement).value;
      await choose(form, clip());
      expect(field).toHaveValue('');

      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
      );
      expect(field).toHaveValue(shown);
      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.save') }),
      );

      await waitFor(() =>
        expect(form.router.state.location.pathname).toBe(`/library/${originalId}`),
      );
      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
      expect(uploads).toEqual([]);
    });

    it('retries as an edit, from the exercise as it is: after a refused file, the link it brings back and then removes is removed from the exercise', async () => {
      fakeUploads(errorOf('not_a_video'));
      const form = await formAt(
        { pathname: `/library/${originalId}/edit` },
        'en',
        exerciseAnswer(withLink),
        noContentAnswer(204),
        noContentAnswer(204),
        noContentAnswer(204),
        noContentAnswer(204),
        exerciseAnswer(kneeBend),
      );
      await within(form.main).findByRole('textbox', { name: form.t('exerciseForm.name') });
      await choose(form, clip());
      const save = within(form.main).getByRole('button', { name: form.t('exerciseForm.save') });
      await form.user.click(save);
      await within(form.main).findByRole('alert');

      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.removeFile') }),
      );
      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.video.remove') }),
      );
      await form.user.click(save);

      // An edit decides from the exercise's link, which a created form's change would not know.
      await waitFor(() =>
        expect(form.router.state.location.pathname).toBe(`/library/${originalId}`),
      );
      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        putKneeBend,
        checkOf(originalId),
        putKneeBend,
        { method: 'DELETE', path: `/api/exercises/${originalId}/video`, body: undefined },
        loadOriginal,
      ]);
    });
  });

  describe('on an exercise with an uploaded video, being changed', () => {
    const putKneeBend = {
      method: 'PUT',
      path: `/api/exercises/${originalId}`,
      body: {
        name: kneeBend.name,
        measure: kneeBend.measure,
        instructions: kneeBend.instructions,
      },
    };
    const deleteVideo = {
      method: 'DELETE',
      path: `/api/exercises/${originalId}/video`,
      body: undefined,
    };
    const uploadedIn = (state: 'ready' | 'being_prepared' | 'failed'): ExerciseResponse => ({
      ...kneeBend,
      video: { kind: 'upload', state },
    });

    /** The edit form of `exercise`, once it shows; then `act` on it, and a press of save. */
    async function editAndSave(
      exercise: ExerciseResponse,
      act: (form: Awaited<ReturnType<typeof formAt>>) => Promise<void>,
      ...answers: Answer[]
    ) {
      const form = await formAt(
        { pathname: `/library/${originalId}/edit` },
        'en',
        exerciseAnswer(exercise),
        ...answers,
        exerciseAnswer(exercise),
      );
      await within(form.main).findByRole('textbox', { name: form.t('exerciseForm.name') });
      expect(within(form.main).getByText(form.t('exerciseForm.video.uploaded'))).toBeVisible();
      expect(videoField(form.main, form.t)).toHaveValue('');
      await act(form);
      await form.user.click(
        within(form.main).getByRole('button', { name: form.t('exerciseForm.save') }),
      );
      await waitFor(() =>
        expect(form.router.state.location.pathname).toBe(`/library/${originalId}`),
      );
      return form;
    }

    const removeIt = async ({ main, t, user }: Awaited<ReturnType<typeof formAt>>) => {
      await user.click(
        within(main).getByRole('button', { name: t('exerciseForm.video.removeUploaded') }),
      );
      expect(within(main).queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
    };

    it.each(['ready', 'being_prepared', 'failed'] as const)(
      'removes a %s uploaded video removed in the field: the exercise’s change, then `DELETE …/video`',
      async (state) => {
        const form = await editAndSave(
          uploadedIn(state),
          removeIt,
          noContentAnswer(204),
          noContentAnswer(204),
        );

        expect(afterSession(form.fake)).toEqual([
          loadOriginal,
          putKneeBend,
          deleteVideo,
          loadOriginal,
        ]);
      },
    );

    it('sends nothing about the video when it is left in place', async () => {
      const form = await editAndSave(uploadedIn('ready'), async () => {}, noContentAnswer(204));

      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
    });

    it('sends the link that replaces it', async () => {
      const form = await editAndSave(
        uploadedIn('ready'),
        async ({ main, t, user }) => {
          await fill(user, videoField(main, t), otherYoutube);
          expect(within(main).queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
        },
        noContentAnswer(204),
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        putKneeBend,
        {
          method: 'PUT',
          path: `/api/exercises/${originalId}/video-link`,
          body: { address: otherYoutube },
        },
        loadOriginal,
      ]);
    });

    it('names it again when a link typed in its place is cleared, and then sends nothing about the video', async () => {
      const form = await editAndSave(
        uploadedIn('ready'),
        async ({ main, t, user }) => {
          await fill(user, videoField(main, t), otherYoutube);
          expect(within(main).queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
          await user.clear(videoField(main, t));
          expect(within(main).getByText(t('exerciseForm.video.uploaded'))).toBeVisible();
        },
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
    });

    it('names it again when only spaces are typed in its place, and then sends nothing about the video', async () => {
      const form = await editAndSave(
        uploadedIn('ready'),
        async ({ main, t, user }) => {
          await user.type(videoField(main, t), '   ');
          expect(within(main).getByText(t('exerciseForm.video.uploaded'))).toBeVisible();
          expect(videoField(main, t)).toHaveValue('');
        },
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
    });

    it('takes a link typed after a space in its place, and sends it', async () => {
      const form = await editAndSave(
        uploadedIn('ready'),
        async ({ main, t, user }) => {
          await user.type(videoField(main, t), ` ${otherYoutube}`);
          expect(within(main).queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
        },
        noContentAnswer(204),
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        putKneeBend,
        {
          method: 'PUT',
          path: `/api/exercises/${originalId}/video-link`,
          body: { address: otherYoutube },
        },
        loadOriginal,
      ]);
    });

    it('names it again when a link typed in its place is removed with the link’s own control', async () => {
      const form = await editAndSave(
        uploadedIn('ready'),
        async ({ main, t, user }) => {
          await fill(user, videoField(main, t), otherYoutube);
          await user.click(
            within(main).getByRole('button', { name: t('exerciseForm.video.remove') }),
          );
          expect(within(main).getByText(t('exerciseForm.video.uploaded'))).toBeVisible();
        },
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
    });

    it('uploads the file that replaces it, and sends no removal', async () => {
      const uploads = fakeUploads(noContentAnswer(202));
      const form = await editAndSave(
        uploadedIn('ready'),
        async (opened) => {
          await choose(opened, clip());
          expect(
            within(opened.main).queryByText(opened.t('exerciseForm.video.uploaded')),
          ).toBeNull();
        },
        noContentAnswer(204),
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([
        loadOriginal,
        putKneeBend,
        checkOf(originalId),
        loadOriginal,
      ]);
      expect(uploads.map((upload) => upload.path)).toEqual([
        `/api/exercises/${originalId}/video-upload`,
      ]);
    });

    it('names it again when a file chosen in its place is removed, and then sends nothing about the video', async () => {
      const uploads = fakeUploads();
      const form = await editAndSave(
        uploadedIn('ready'),
        async (opened) => {
          await choose(opened, clip());
          await opened.user.click(
            within(opened.main).getByRole('button', {
              name: opened.t('exerciseForm.video.removeFile'),
            }),
          );
          expect(
            within(opened.main).getByText(opened.t('exerciseForm.video.uploaded')),
          ).toBeVisible();
        },
        noContentAnswer(204),
      );

      expect(afterSession(form.fake)).toEqual([loadOriginal, putKneeBend, loadOriginal]);
      expect(uploads).toEqual([]);
    });
  });

  async function fillTheRest({ main, t, user }: Awaited<ReturnType<typeof formAt>>) {
    await user.click(measureChoice(main, t, 'seconds'));
    await user.type(instructionsField(main, t), 'Adem rustig.');
  }

  function expectValuesKept({ main, t, router }: Awaited<ReturnType<typeof formAt>>) {
    expect(nameField(main, t)).toHaveValue('Plank');
    expect(measureChoice(main, t, 'seconds')).toBeChecked();
    expect(instructionsField(main, t)).toHaveValue('Adem rustig.');
    expect(
      within(main).getByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mp4' })),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/library/new');
    // The save button is the retry, in use again once the upload has ended.
    expect(within(main).getByRole('button', { name: t('exerciseForm.create') })).toBeEnabled();
  }
});
