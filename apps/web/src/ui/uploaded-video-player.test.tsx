import { createTranslator, languages } from '@herstelcoach/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { UploadedVideoPlayer } from './uploaded-video-player.tsx';

// jsdom loads no media: the `video` element is read as the markup the browser would be handed, and
// a file that cannot be loaded is the `error` event the browser fires on the element for it.

const exerciseId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';

function renderIn(language: (typeof languages)[number], id = exerciseId) {
  const translator = createTranslator(language);
  const { container } = render(
    <I18nextProvider i18n={translator}>
      <UploadedVideoPlayer exerciseId={id} />
    </I18nextProvider>,
  );
  return { container, t: translator.t };
}

function videoIn(container: HTMLElement): HTMLVideoElement | null {
  return container.querySelector('video');
}

describe('UploadedVideoPlayer', () => {
  it('places the exercise’s file in a video element with the browser’s own controls, played inside the page, loading only what it needs to show itself', () => {
    const { container, t } = renderIn('en');

    const video = videoIn(container);
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe(`/api/exercises/${exerciseId}/video-file`);
    expect(video).toHaveAttribute('controls');
    expect(video).toHaveAttribute('playsinline');
    expect(video).toHaveAttribute('preload', 'metadata');
    expect(video).toHaveAttribute('aria-label', t('videoPlayer.title'));
    expect(container.querySelectorAll('video')).toHaveLength(1);
  });

  it('puts the exercise’s id in the file’s address as one part of the path, whatever it holds', () => {
    const { container } = renderIn('en', 'a/b?c#d');

    expect(videoIn(container)?.getAttribute('src')).toBe('/api/exercises/a%2Fb%3Fc%23d/video-file');
  });

  it.each(languages)(
    'says, in %s, that the video cannot be played in place of the player when its file cannot be loaded',
    (language) => {
      const { container, t } = renderIn(language);
      expect(screen.queryByText(t('videoPlayer.cannotPlay'))).toBeNull();

      fireEvent.error(videoIn(container) as HTMLVideoElement);

      expect(screen.getByText(t('videoPlayer.cannotPlay'))).toBeVisible();
      expect(screen.getByRole('button', { name: t('videoPlayer.retry') })).toBeVisible();
      expect(videoIn(container)).toBeNull();
    },
  );

  it('brings the player back on "try again", a new one that loads the file anew, and says so again if it fails again', async () => {
    const user = userEvent.setup();
    const { container, t } = renderIn('en');
    const first = videoIn(container) as HTMLVideoElement;
    fireEvent.error(first);

    await user.click(screen.getByRole('button', { name: t('videoPlayer.retry') }));

    const again = videoIn(container);
    expect(again?.getAttribute('src')).toBe(`/api/exercises/${exerciseId}/video-file`);
    expect(again).not.toBe(first);
    expect(screen.queryByText(t('videoPlayer.cannotPlay'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('videoPlayer.retry') })).toBeNull();

    fireEvent.error(again as HTMLVideoElement);
    expect(screen.getByText(t('videoPlayer.cannotPlay'))).toBeVisible();
  });
});
