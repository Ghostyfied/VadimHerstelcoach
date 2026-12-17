import { createTranslator, languages, VIDEO_ADDRESS_MAX_LENGTH } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { linkProblemOf, type VideoChoice, VideoField, type VideoProblem } from './video-field.tsx';

interface HostProps {
  initial: VideoChoice;
  problem?: VideoProblem | null;
  progress?: number | null;
  originalName?: string;
}

/** The field as the form holds it: its choice kept by its host, the problem and progress it was told. */
function Host({ initial, problem = null, progress = null, originalName }: HostProps) {
  const [choice, setChoice] = useState(initial);
  return (
    <VideoField
      choice={choice}
      onChange={setChoice}
      problem={problem}
      progress={progress}
      originalName={originalName}
    />
  );
}

function renderIn(language: (typeof languages)[number], props: Partial<HostProps> = {}) {
  const translator = createTranslator(language);
  render(
    <I18nextProvider i18n={translator}>
      <Host initial={{ kind: 'link', text: '' }} {...props} />
    </I18nextProvider>,
  );
  const t = translator.t;
  return {
    t,
    user: userEvent.setup(),
    field: screen.getByRole('textbox', { name: t('exerciseForm.video.label') }),
  };
}

const youtube = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const link = (text: string) => ({ kind: 'link', text }) as const satisfies VideoChoice;
const clip = () => new File(['abcdefgh'], 'kniebuiging.mov', { type: 'video/quicktime' });

describe('VideoField', () => {
  it.each(languages)(
    'is a link input labelled in %s, holding its text as typed: no capital, correction or spelling check',
    (language) => {
      const { field } = renderIn(language, { initial: link(youtube) });

      expect(field).toHaveValue(youtube);
      expect(field).toHaveAttribute('autocapitalize', 'off');
      expect(field).toHaveAttribute('autocorrect', 'off');
      expect(field).toHaveAttribute('spellcheck', 'false');
    },
  );

  it.each(
    languages.flatMap((language) =>
      (['notRecognised', 'notSaved', 'conflict', 'busy', 'notArrived'] as const).map(
        (problem) => [problem, language] as const,
      ),
    ),
  )(
    'shows the %s text at the field in %s, announced, keeping what was typed',
    (problem, language) => {
      const key = `exerciseForm.video.${problem}` as const;
      const { t, field } = renderIn(language, {
        initial: link('https://elders.example/video'),
        problem,
      });

      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(t(key));
      expect(field.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(field).toHaveValue('https://elders.example/video');
    },
  );

  it.each(
    languages.flatMap((language) =>
      (['video_too_long', 'video_too_large', 'not_a_video'] as const).map(
        (problem) => [problem, language] as const,
      ),
    ),
  )(
    'says for a refused upload, %s, in %s, that the exercise is saved without the video, and which limit was passed',
    (problem, language) => {
      const { t } = renderIn(language, {
        initial: { kind: 'file', file: clip(), replaced: link('') },
        problem,
      });

      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(
        `${t('exerciseForm.video.refused')} ${t(`errors.${problem}`)}`,
      );
    },
  );

  it('shows no text when there is no problem', () => {
    renderIn('en', { initial: link(youtube) });

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('empties the field with its remove control, which is there only while the field holds a link', async () => {
    const { t, field, user } = renderIn('en', { initial: link(youtube) });

    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.remove') }));

    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: t('exerciseForm.video.remove') })).toBeNull();
  });

  it('offers no remove control for a field of white space only', () => {
    const { t } = renderIn('en', { initial: link('   ') });

    expect(screen.queryByRole('button', { name: t('exerciseForm.video.remove') })).toBeNull();
  });
});

describe('the upload controls', () => {
  it.each(languages)(
    'are two, labelled in %s and both limited to videos: one that films, one that chooses an existing video',
    (language) => {
      const { t } = renderIn(language);

      const film = screen.getByLabelText(t('exerciseForm.video.film'));
      const choose = screen.getByLabelText(t('exerciseForm.video.choose'));
      for (const control of [film, choose]) {
        expect(control).toHaveAttribute('type', 'file');
        expect(control).toHaveAttribute('accept', 'video/*');
        expect(control).not.toHaveAttribute('multiple');
      }
      expect(film).toHaveAttribute('capture');
      expect(choose).not.toHaveAttribute('capture');
    },
  );

  it.each([
    ['film', 'exerciseForm.video.film'],
    ['choose', 'exerciseForm.video.choose'],
  ] as const)(
    'names the file chosen with the %s control, empties the link field, and brings the link back when the file is removed',
    async (_control, label) => {
      const { t, field, user } = renderIn('en', { initial: link(youtube) });

      await user.upload(screen.getByLabelText(t(label)), clip());

      expect(
        screen.getByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mov' })),
      ).toBeVisible();
      expect(field).toHaveValue('');
      expect(screen.queryByRole('button', { name: t('exerciseForm.video.remove') })).toBeNull();

      await user.click(screen.getByRole('button', { name: t('exerciseForm.video.removeFile') }));

      expect(
        screen.queryByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mov' })),
      ).toBeNull();
      expect(field).toHaveValue(youtube);
    },
  );

  it.each([
    ['the link that was in the field', link(youtube), youtube],
    ['the empty field', link(''), ''],
  ])('brings back %s when the chosen file is removed', async (_case, initial, shown) => {
    const { t, field, user } = renderIn('en', { initial });
    const choose = screen.getByLabelText(t('exerciseForm.video.choose'));

    await user.upload(choose, clip());
    // A second file over the first still brings back what the first replaced.
    await user.upload(screen.getByLabelText(t('exerciseForm.video.film')), clip());
    expect(field).toHaveValue('');
    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.removeFile') }));

    expect(field).toHaveValue(shown);
    expect(screen.queryByRole('button', { name: t('exerciseForm.video.removeFile') })).toBeNull();
  });

  it('drops the chosen file when a link is typed', async () => {
    const { t, field, user } = renderIn('en', {
      initial: { kind: 'file', file: clip(), replaced: link('') },
    });

    await user.type(field, 'h');

    expect(
      screen.queryByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mov' })),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: t('exerciseForm.video.removeFile') })).toBeNull();
    expect(field).toHaveValue('h');
  });

  it('takes the same file again after it was removed', async () => {
    const { t, user } = renderIn('en');
    const choose = screen.getByLabelText(t('exerciseForm.video.choose'));
    const file = clip();

    await user.upload(choose, file);
    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.removeFile') }));
    await user.upload(choose, file);

    expect(
      screen.getByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mov' })),
    ).toBeVisible();
  });
});

describe('a copy’s uploaded video', () => {
  const original = 'Kniebuiging';

  it.each(languages)(
    'is named in %s as the original’s video that the copy gets, with a way to leave it out',
    async (language) => {
      const { t, user } = renderIn(language, {
        initial: { kind: 'original' },
        originalName: original,
      });

      expect(screen.getByText(t('exerciseForm.video.original', { name: original }))).toBeVisible();

      await user.click(screen.getByRole('button', { name: t('exerciseForm.video.leaveOut') }));

      expect(screen.queryByText(t('exerciseForm.video.original', { name: original }))).toBeNull();
      expect(screen.queryByRole('button', { name: t('exerciseForm.video.leaveOut') })).toBeNull();
    },
  );

  it('is no longer named once a link typed replaces it', async () => {
    const { t, user, field } = renderIn('en', {
      initial: { kind: 'original' },
      originalName: original,
    });

    await user.type(field, 'h');

    expect(screen.queryByText(t('exerciseForm.video.original', { name: original }))).toBeNull();
  });

  it('is named again, with its way to leave it out, when a file that replaced it is removed', async () => {
    const { t, user, field } = renderIn('en', {
      initial: { kind: 'original' },
      originalName: original,
    });

    await user.upload(screen.getByLabelText(t('exerciseForm.video.choose')), clip());
    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.removeFile') }));

    expect(screen.getByText(t('exerciseForm.video.original', { name: original }))).toBeVisible();
    expect(screen.getByRole('button', { name: t('exerciseForm.video.leaveOut') })).toBeVisible();
    expect(field).toHaveValue('');
  });

  it('is no longer named once a file chosen replaces it', async () => {
    const { t, user } = renderIn('en', { initial: { kind: 'original' }, originalName: original });

    await user.upload(screen.getByLabelText(t('exerciseForm.video.choose')), clip());

    expect(screen.queryByText(t('exerciseForm.video.original', { name: original }))).toBeNull();
    expect(
      screen.getByText(t('exerciseForm.video.chosen', { name: 'kniebuiging.mov' })),
    ).toBeVisible();
  });
});

describe('an edited exercise’s uploaded video', () => {
  it.each(languages)(
    'is named in %s with a control that removes it, which empties the field',
    async (language) => {
      const { t, user, field } = renderIn(language, { initial: { kind: 'uploaded' } });

      expect(screen.getByText(t('exerciseForm.video.uploaded'))).toBeVisible();
      await user.click(
        screen.getByRole('button', { name: t('exerciseForm.video.removeUploaded') }),
      );

      expect(screen.queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
      expect(field).toHaveValue('');
    },
  );

  it('is named again when a file chosen in its place is removed', async () => {
    const { t, user } = renderIn('en', { initial: { kind: 'uploaded' } });

    await user.upload(screen.getByLabelText(t('exerciseForm.video.choose')), clip());
    expect(screen.queryByText(t('exerciseForm.video.uploaded'))).toBeNull();
    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.removeFile') }));

    expect(screen.getByText(t('exerciseForm.video.uploaded'))).toBeVisible();
  });
});

describe('an upload’s progress', () => {
  it.each(languages)(
    'is shown as a bar and as the share sent, in %s, while the file is under way',
    (language) => {
      const { t } = renderIn(language, {
        initial: { kind: 'file', file: clip(), replaced: link('') },
        progress: 0.426,
      });

      const bar = screen.getByRole('progressbar', { name: t('exerciseForm.video.progress') });
      expect(bar).toHaveAttribute('value', '0.426');
      expect(bar).toHaveAttribute('max', '1');
      expect(screen.getByText(t('exerciseForm.video.sending', { percent: 42 }))).toBeVisible();
    },
  );

  it.each(languages)(
    'says in %s that the video is being checked once all of it is sent, not that the upload is done',
    (language) => {
      const { t } = renderIn(language, {
        initial: { kind: 'file', file: clip(), replaced: link('') },
        progress: 1,
      });

      expect(screen.getByRole('progressbar')).toHaveAttribute('value', '1');
      expect(screen.getByText(t('exerciseForm.video.checking'))).toBeVisible();
      expect(screen.queryByText(t('exerciseForm.video.sending', { percent: 100 }))).toBeNull();
    },
  );

  it('is not shown while nothing is being sent', () => {
    renderIn('en', { initial: { kind: 'file', file: clip(), replaced: link('') } });

    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('linkProblemOf', () => {
  it.each([
    ['nothing', ''],
    ['white space only', '  \n '],
    ['a YouTube address', youtube],
    [
      'a Vimeo address with a key, with spaces around it',
      '  https://vimeo.com/76979871/8272103f6e ',
    ],
  ])('finds nothing wrong with %s', (_case, text) => {
    expect(linkProblemOf(text)).toBeNull();
  });

  it.each([
    ['another site', 'https://elders.example/watch?v=aqz-KE-bpKQ'],
    ['a script address', 'javascript:alert(1)'],
    [
      'a name that only contains youtube.com',
      'https://youtube.com.elders.example/watch?v=aqz-KE-bpKQ',
    ],
    [
      'an address the server would take, one character over its length',
      `${youtube}&t=${'1'.repeat(VIDEO_ADDRESS_MAX_LENGTH - youtube.length - 2)}`,
    ],
  ])('does not recognise %s', (_case, text) => {
    expect(linkProblemOf(text)).toBe('notRecognised');
  });

  it('recognises an address of exactly the longest length', () => {
    const longest = `${youtube}&t=${'1'.repeat(VIDEO_ADDRESS_MAX_LENGTH - youtube.length - 3)}`;

    expect(longest).toHaveLength(VIDEO_ADDRESS_MAX_LENGTH);
    expect(linkProblemOf(longest)).toBeNull();
  });
});
