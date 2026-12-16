import {
  type ExerciseResponse,
  playerAddress,
  type VideoLink,
  videoLinkSchema,
} from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './button.tsx';
import styles from './linked-video-player.module.css';

/**
 * The link of an opened exercise's video as the player takes it, without the answer's `kind`,
 * which the link's own schema refuses; none for an exercise without a linked video.
 */
export function linkIn(video: ExerciseResponse['video']): VideoLink | null {
  if (video === null || video.kind !== 'link') {
    return null;
  }
  const { kind: _kind, ...link } = video;
  return link;
}

interface LinkedVideoPlayerProps {
  link: VideoLink;
  /** `open` places the player at once; `tap` shows a play control and places it when used. */
  load: 'open' | 'tap';
}

/**
 * A YouTube or Vimeo video in its site's own player, in a frame whose address is built from the
 * stored link alone, never from text a person typed; a link that is not one renders nothing. The
 * frame tells the site the page's origin and no more of its address.
 */
export function LinkedVideoPlayer({ link, load }: LinkedVideoPlayerProps) {
  const { t } = useTranslation();
  const [tapped, setTapped] = useState(false);
  const parsed = videoLinkSchema.safeParse(link);

  if (!parsed.success) {
    return null;
  }
  if (load === 'tap' && !tapped) {
    return (
      <Button variant="secondary" onClick={() => setTapped(true)}>
        {t('videoPlayer.play')}
      </Button>
    );
  }
  return (
    <iframe
      className={styles.frame}
      src={playerAddress(parsed.data)}
      title={t('videoPlayer.title')}
      referrerPolicy="strict-origin-when-cross-origin"
      allow="fullscreen; picture-in-picture; encrypted-media"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
    />
  );
}
