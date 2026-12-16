import {
  type ExerciseResponse,
  parseVideoAddress,
  VIDEO_ADDRESS_MAX_LENGTH,
  type VideoLink,
} from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { Button } from '../../ui/button.tsx';
import { Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { linkIn } from '../../ui/linked-video-player.tsx';
import { TextField } from '../../ui/text-field.tsx';

/**
 * The text of `exerciseForm.video` said at the field: a link not recognised, a link's request that
 * failed after the exercise was saved, and a link's request refused because the exercise changed.
 */
export type VideoProblem = 'notRecognised' | 'notSaved' | 'conflict';

/** What the field finds wrong with its text before anything is sent: none for no link at all. */
export function linkProblemOf(text: string): 'notRecognised' | null {
  const address = text.trim();
  return address === '' ||
    (address.length <= VIDEO_ADDRESS_MAX_LENGTH && parseVideoAddress(address) !== null)
    ? null
    : 'notRecognised';
}

/** The address of one video a stored link is shown as, which `parseVideoAddress` reads back to it. */
function addressOf(link: VideoLink): string {
  if (link.site === 'youtube') {
    return `https://www.youtube.com/watch?v=${link.ref}`;
  }
  return link.key === undefined
    ? `https://vimeo.com/${link.ref}`
    : `https://vimeo.com/${link.ref}/${link.key}`;
}

/**
 * What the field shows for an opened exercise's video: its link, built from the stored site and
 * video, since the exercise holds no address as typed; nothing for no video or an uploaded one.
 */
export function shownAddressOf(video: ExerciseResponse['video']): string {
  const link = linkIn(video);
  return link === null ? '' : addressOf(link);
}

/** A link's request that failed after the exercise was saved, with the text the field says. */
export class VideoNotSaved extends Error {
  readonly problem: VideoProblem;

  constructor(problem: VideoProblem) {
    super(`The exercise's video link was not saved: ${problem}`);
    this.name = 'VideoNotSaved';
    this.problem = problem;
  }
}

/**
 * Brings a saved exercise's video in line with the field: a new or changed link is sent with
 * `PUT …/video-link`, an emptied field on an exercise with a link removes it with `DELETE …/video`,
 * and a field as it was shown sends nothing. A failure is thrown as `VideoNotSaved`; a `conflict`
 * also loads the exercise again. A session that is over is thrown on as it came.
 */
export async function saveVideoLink(
  exercisePath: string,
  video: ExerciseResponse['video'],
  text: string,
  reload: () => Promise<void>,
): Promise<void> {
  const address = text.trim();
  if (address === shownAddressOf(video)) {
    return;
  }
  try {
    if (address === '') {
      await apiRequest(null, `${exercisePath}/video`, { method: 'DELETE' });
    } else {
      await apiRequest(null, `${exercisePath}/video-link`, { method: 'PUT', body: { address } });
    }
  } catch (error) {
    const code = apiErrorCodeOf(error);
    if (code === 'not_signed_in') {
      throw error;
    }
    if (code === 'conflict') {
      await reload();
    }
    throw new VideoNotSaved(
      code === 'conflict' ? 'conflict' : code === 'invalid_input' ? 'notRecognised' : 'notSaved',
    );
  }
}

interface VideoFieldProps {
  value: string;
  onChange: (value: string) => void;
  problem: VideoProblem | null;
}

/**
 * The exercise's video: a link to one video on YouTube or Vimeo, kept as typed, with a control
 * that empties it, and what was wrong with it at the last save below it.
 */
export function VideoField({ value, onChange, problem }: VideoFieldProps) {
  const { t } = useTranslation();

  return (
    <>
      <TextField
        label={t('exerciseForm.video.label')}
        type="text"
        autoComplete="off"
        value={value}
        onChange={onChange}
      />
      {value.trim() !== '' && (
        <div className={formStyles.actions}>
          <Button variant="secondary" onClick={() => onChange('')}>
            {t('exerciseForm.video.remove')}
          </Button>
        </div>
      )}
      {problem !== null && <Notice>{t(`exerciseForm.video.${problem}`)}</Notice>}
    </>
  );
}
