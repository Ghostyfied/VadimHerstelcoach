import { createTranslator, languages, VIDEO_ADDRESS_MAX_LENGTH } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { linkProblemOf, VideoField, type VideoProblem } from './video-field.tsx';

/** The field as the form holds it: its text kept by its host, the problem the host was told. */
function Host({ initial, problem }: { initial: string; problem: VideoProblem | null }) {
  const [value, setValue] = useState(initial);
  return <VideoField value={value} onChange={setValue} problem={problem} />;
}

function renderIn(
  language: (typeof languages)[number],
  initial = '',
  problem: VideoProblem | null = null,
) {
  const translator = createTranslator(language);
  render(
    <I18nextProvider i18n={translator}>
      <Host initial={initial} problem={problem} />
    </I18nextProvider>,
  );
  const t = translator.t;
  return { t, field: screen.getByRole('textbox', { name: t('exerciseForm.video.label') }) };
}

const youtube = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

describe('VideoField', () => {
  it.each(languages)(
    'is a link input labelled in %s, holding its text as typed: no capital, correction or spelling check',
    (language) => {
      const { field } = renderIn(language, youtube);

      expect(field).toHaveValue(youtube);
      expect(field).toHaveAttribute('autocapitalize', 'off');
      expect(field).toHaveAttribute('autocorrect', 'off');
      expect(field).toHaveAttribute('spellcheck', 'false');
    },
  );

  it.each([
    ['notRecognised', 'exerciseForm.video.notRecognised'],
    ['notSaved', 'exerciseForm.video.notSaved'],
    ['conflict', 'exerciseForm.video.conflict'],
  ] as const)(
    'shows the %s text at the field, announced, keeping what was typed',
    (problem, key) => {
      const { t, field } = renderIn('en', 'https://elders.example/video', problem);

      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(t(key));
      expect(field.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(field).toHaveValue('https://elders.example/video');
    },
  );

  it('shows no text when there is no problem', () => {
    renderIn('en', youtube);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('empties the field with its remove control, which is there only while the field holds a link', async () => {
    const user = userEvent.setup();
    const { t, field } = renderIn('en', youtube);

    await user.click(screen.getByRole('button', { name: t('exerciseForm.video.remove') }));

    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: t('exerciseForm.video.remove') })).toBeNull();
  });

  it('offers no remove control for a field of white space only', () => {
    const { t } = renderIn('en', '   ');

    expect(screen.queryByRole('button', { name: t('exerciseForm.video.remove') })).toBeNull();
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
