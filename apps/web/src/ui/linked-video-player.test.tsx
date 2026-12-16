import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator, languages, type VideoLink } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import styles from './linked-video-player.module.css';
import { LinkedVideoPlayer, linkIn } from './linked-video-player.tsx';

// jsdom loads no frame's document, so no test here reaches YouTube or Vimeo: the frame is read as
// the markup the browser would be handed.

function renderIn(
  language: (typeof languages)[number],
  link: VideoLink,
  load: 'open' | 'tap' = 'open',
) {
  const translator = createTranslator(language);
  const { container } = render(
    <I18nextProvider i18n={translator}>
      <LinkedVideoPlayer link={link} load={load} />
    </I18nextProvider>,
  );
  return { container, t: translator.t };
}

function frameIn(container: HTMLElement): HTMLIFrameElement | null {
  return container.querySelector('iframe');
}

describe('LinkedVideoPlayer', () => {
  it.each([
    [
      'a YouTube video',
      { site: 'youtube', ref: 'aqz-KE-bpKQ' },
      'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    ],
    [
      'a Vimeo video',
      { site: 'vimeo', ref: '76979871' },
      'https://player.vimeo.com/video/76979871?dnt=1',
    ],
    [
      'an unlisted Vimeo video, with its key',
      { site: 'vimeo', ref: '76979871', key: '8272103f6e' },
      'https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e',
    ],
  ] satisfies Array<[string, VideoLink, string]>)(
    'places %s in a frame at the least-tracking address of its site, sending the site the page’s origin and no more',
    (_case, link, address) => {
      const { container, t } = renderIn('en', link);

      const frame = frameIn(container);
      expect(frame).not.toBeNull();
      expect(frame?.getAttribute('src')).toBe(address);
      expect(frame?.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
      expect(frame?.getAttribute('allow')).toBe('fullscreen; picture-in-picture; encrypted-media');
      expect(frame?.getAttribute('sandbox')).toBe(
        'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
      );
      expect(frame).toHaveAttribute('title', t('videoPlayer.title'));
      expect(container.querySelectorAll('iframe')).toHaveLength(1);
    },
  );

  it.each(languages)('names the frame in %s, from the translation files', (language) => {
    const { container, t } = renderIn(language, { site: 'youtube', ref: 'aqz-KE-bpKQ' });

    expect(frameIn(container)).toHaveAttribute('title', t('videoPlayer.title'));
    expect(screen.getByTitle(t('videoPlayer.title'))).toBe(frameIn(container));
  });

  it.each([
    ['a YouTube id with markup in it', { site: 'youtube', ref: '"><script>x' }],
    ['a YouTube id that is a whole address', { site: 'youtube', ref: 'https://evil.example/' }],
    ['a Vimeo id with a path in it', { site: 'vimeo', ref: '1/../../x' }],
    ['a Vimeo key with a query in it', { site: 'vimeo', ref: '76979871', key: 'a&autoplay=1' }],
    ['another site', { site: 'evil', ref: 'aqz-KE-bpKQ' }],
    [
      'the opened exercise’s link, which still carries its kind',
      { kind: 'link', site: 'youtube', ref: 'aqz-KE-bpKQ' },
    ],
  ])('renders no frame and no play control for a link object with %s', (_case, forged) => {
    const { container } = renderIn('en', forged as VideoLink);

    expect(frameIn(container)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives the frame the class that holds it at least 200 by 200 pixels', () => {
    const { container } = renderIn('en', { site: 'youtube', ref: 'aqz-KE-bpKQ' });
    const sheet = readFileSync(join(import.meta.dirname, 'linked-video-player.module.css'), 'utf8');
    const rule = /(?:^|\})\s*\.frame\s*\{([^}]*)\}/.exec(sheet.replace(/\/\*[\s\S]*?\*\//g, ''));

    expect(frameIn(container)).toHaveClass(styles.frame ?? 'frame');
    expect(rule?.[1]).toMatch(/(?:^|;)\s*min-width:\s*200px\s*(?:;|$)/);
    expect(rule?.[1]).toMatch(/(?:^|;)\s*min-height:\s*200px\s*(?:;|$)/);
  });

  describe('with load="tap"', () => {
    it.each(languages)(
      'shows, in %s, a play control and no frame until the control is used',
      (language) => {
        const { container, t } = renderIn(language, { site: 'youtube', ref: 'aqz-KE-bpKQ' }, 'tap');

        expect(screen.getByRole('button', { name: t('videoPlayer.play') })).toBeVisible();
        expect(frameIn(container)).toBeNull();
      },
    );

    it('places the frame, and no longer the control, once the control is used', async () => {
      const user = userEvent.setup();
      const { container, t } = renderIn(
        'en',
        { site: 'vimeo', ref: '76979871', key: '8272103f6e' },
        'tap',
      );

      await user.click(screen.getByRole('button', { name: t('videoPlayer.play') }));

      expect(frameIn(container)?.getAttribute('src')).toBe(
        'https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e',
      );
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});

describe('linkIn', () => {
  it.each([
    [
      { kind: 'link', site: 'youtube', ref: 'aqz-KE-bpKQ' },
      { site: 'youtube', ref: 'aqz-KE-bpKQ' },
    ],
    [
      { kind: 'link', site: 'vimeo', ref: '76979871', key: '8272103f6e' },
      { site: 'vimeo', ref: '76979871', key: '8272103f6e' },
    ],
  ] as const)('is the opened exercise’s link without its kind: %o', (video, link) => {
    expect(linkIn(video)).toEqual(link);
  });

  it.each([null, { kind: 'upload', state: 'ready' } as const])('is none for %o', (video) => {
    expect(linkIn(video)).toBeNull();
  });
});
