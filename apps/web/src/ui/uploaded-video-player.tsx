import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './uploaded-video-player.module.css';

interface UploadedVideoPlayerProps {
  /** The exercise whose ready uploaded video is played. */
  exerciseId: string;
}

/**
 * An exercise's ready uploaded video, from the app's own file route, in the browser's own player:
 * with its controls, played inside the page on a phone, and loading only what it needs to show
 * itself until it is played. A file that cannot be loaded — the route answers `not_found` for a
 * ready video whose file was lost — is said to be unplayable in place of a broken player.
 */
export function UploadedVideoPlayer({ exerciseId }: UploadedVideoPlayerProps) {
  const { t } = useTranslation();
  const [unplayable, setUnplayable] = useState(false);

  if (unplayable) {
    return <p className={styles.unplayable}>{t('videoPlayer.cannotPlay')}</p>;
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: an uploaded instruction video has no captions to give.
    <video
      className={styles.video}
      src={`/api/exercises/${encodeURIComponent(exerciseId)}/video-file`}
      aria-label={t('videoPlayer.title')}
      controls
      playsInline
      preload="metadata"
      onError={() => setUnplayable(true)}
    />
  );
}
