import {
  type ExerciseResponse,
  parseVideoAddress,
  VIDEO_ADDRESS_MAX_LENGTH,
  VIDEO_UPLOAD_MAX_BYTES,
  type VideoUploadCheckRequest,
  watchAddress,
} from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import {
  type ApiErrorCode,
  apiErrorCodeOf,
  apiRequest,
  apiUpload,
  uploadContentTypeOf,
} from '../../api/api-client.ts';
import { Button, FileButton } from '../../ui/button.tsx';
import { Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { linkIn } from '../../ui/linked-video-player.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './video-field.module.css';

const refusals = ['video_too_long', 'video_too_large', 'not_a_video'] as const;

/** The upload refusals whose text names the limit that was passed, from the error texts. */
type Refusal = (typeof refusals)[number];

function isRefusal(problem: string): problem is Refusal {
  return (refusals as readonly string[]).includes(problem);
}

/**
 * What is said at the field after a save: a link not recognised, a link's request that failed
 * after the exercise was saved, a link's request refused because the exercise changed; for a file,
 * the limit it passed, the server having no room for it now (`busy`), or an upload that did not
 * arrive.
 */
export type VideoProblem =
  | 'notRecognised'
  | 'notSaved'
  | 'conflict'
  | Refusal
  | 'busy'
  | 'notArrived';

/** An uploaded video the field keeps: a copy's original, or an edited exercise's own. */
type KeptVideo = { readonly kind: 'original' } | { readonly kind: 'uploaded' };

/**
 * A link's text, empty for no video; typed over a kept video, `over` is that video, which emptying
 * the field brings back.
 */
type Link = { readonly kind: 'link'; readonly text: string; readonly over?: KeptVideo };

/** What a chosen file stands in place of, and what removing the file brings back. */
type Replaced = Link | KeptVideo;

/**
 * What the field holds: a link's text, empty for no video; a file chosen to upload, with what was
 * in the field when it was chosen; on a copy, the original's uploaded video, left in; or, on an
 * edit, the exercise's own uploaded video, left in place.
 */
export type VideoChoice =
  | Replaced
  | { readonly kind: 'file'; readonly file: File; readonly replaced: Replaced };

/** The field holding no video: an empty link. */
export const noVideo = { kind: 'link', text: '' } as const satisfies VideoChoice;

/** The kept video a choice stands in place of, if any: its own, or the one under its link or file. */
function keptUnder(choice: VideoChoice): KeptVideo | undefined {
  switch (choice.kind) {
    case 'link':
      return choice.over;
    case 'file':
      return keptUnder(choice.replaced);
    default:
      return choice;
  }
}

/** `choice` without a copy's original anywhere in it: what emptying it brings back is no video. */
export function withoutOriginal(choice: VideoChoice): VideoChoice {
  switch (choice.kind) {
    case 'original':
      return noVideo;
    case 'link':
      return choice.over?.kind === 'original' ? { kind: 'link', text: choice.text } : choice;
    case 'file': {
      const replaced = withoutOriginal(choice.replaced);
      return replaced.kind === 'file' ? choice : { ...choice, replaced };
    }
    default:
      return choice;
  }
}

/** What the field finds wrong with its text before anything is sent: none for no link at all. */
export function linkProblemOf(text: string): 'notRecognised' | null {
  const address = text.trim();
  return address === '' ||
    (address.length <= VIDEO_ADDRESS_MAX_LENGTH && parseVideoAddress(address) !== null)
    ? null
    : 'notRecognised';
}

/**
 * What the field shows for an opened exercise's video: its link, built from the stored site and
 * video, since the exercise holds no address as typed; nothing for no video or an uploaded one.
 */
export function shownAddressOf(video: ExerciseResponse['video']): string {
  const link = linkIn(video);
  return link === null ? '' : watchAddress(link);
}

/** Whether the field's text, without the spaces around it, is what it showed for `video`. */
export function isAsShown(text: string, video: ExerciseResponse['video']): boolean {
  return text.trim() === shownAddressOf(video);
}

/** A video that was not saved with the exercise that was, with the text the field says. */
export class VideoNotSaved extends Error {
  readonly problem: VideoProblem;

  constructor(problem: VideoProblem) {
    super(`The exercise's video was not saved: ${problem}`);
    this.name = 'VideoNotSaved';
    this.problem = problem;
  }
}

/**
 * Brings a saved exercise's video in line with the field's link: a new or changed link is sent
 * with `PUT …/video-link`; an emptied field on an exercise with a link, or an empty one on an
 * exercise whose uploaded video was removed from the field, removes it with `DELETE …/video`; a
 * link as it was shown, and an empty field on an exercise without a video, send nothing. A failure is thrown as `VideoNotSaved`; a `conflict`
 * also loads the exercise again. A session that is over is thrown on as it came.
 */
export async function saveVideoLink(
  exercisePath: string,
  video: ExerciseResponse['video'],
  text: string,
  reload: () => Promise<void>,
): Promise<void> {
  // The field shows an uploaded video as a line of its own, so a link in it is never as shown.
  if (video?.kind !== 'upload' && isAsShown(text, video)) {
    return;
  }
  const address = text.trim();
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
    // Only a link is read by the server: a removal it refuses is a save that failed.
    throw new VideoNotSaved(
      code === 'conflict'
        ? 'conflict'
        : code === 'invalid_input' && address !== ''
          ? 'notRecognised'
          : 'notSaved',
    );
  }
}

/** What the field says for an upload that failed with `code` after the exercise was saved. */
function uploadProblemOf(code: ApiErrorCode): VideoProblem {
  if (isRefusal(code)) {
    return code;
  }
  // The server busy, without room, its queue full, or the exercise archived meanwhile: all
  // answered alike, and all passed by trying again later. Anything else is an upload broken off,
  // or ended by the proxy or Node with an answer of no code, or a code the form cannot cause, for
  // which sending again is all there is to do as well.
  return code === 'conflict' ? 'busy' : 'notArrived';
}

/**
 * Sends `file` as the video of the saved exercise at `exercisePath`: a file that is empty, or
 * larger than the largest upload, is refused here; then the check route is asked, and only after
 * its 204 is the file sent with `apiUpload`, reporting its progress to `onProgress`. It is done
 * when `apiUpload` resolves — the server answers once it has read the whole file, after the last
 * progress. A refusal or a failure is thrown as `VideoNotSaved`; a session that is over is thrown
 * on as it came.
 */
export async function uploadVideo(
  exercisePath: string,
  file: File,
  onProgress: (share: number) => void,
): Promise<void> {
  if (file.size === 0) {
    throw new VideoNotSaved('not_a_video');
  }
  if (file.size > VIDEO_UPLOAD_MAX_BYTES) {
    throw new VideoNotSaved('video_too_large');
  }
  try {
    const body: VideoUploadCheckRequest = {
      bytes: file.size,
      contentType: uploadContentTypeOf(file),
    };
    await apiRequest(null, `${exercisePath}/video-upload/check`, { method: 'POST', body });
    await apiUpload(`${exercisePath}/video-upload`, file, onProgress);
  } catch (error) {
    const code = apiErrorCodeOf(error);
    if (code === 'not_signed_in') {
      throw error;
    }
    throw new VideoNotSaved(uploadProblemOf(code));
  }
}

interface VideoFieldProps {
  choice: VideoChoice;
  onChange: (choice: VideoChoice) => void;
  /** The original's name, said while a copy's `choice` keeps the original's uploaded video. */
  originalName?: string | undefined;
  /** The share of a file sent so far, from 0 to 1; nothing while none is being sent. */
  progress: number | null;
  problem: VideoProblem | null;
}

/**
 * The exercise's video, one of three: a link to one video on YouTube or Vimeo, kept as typed, with
 * a control that empties it; a file to upload, filmed there and then or chosen from what the
 * device holds, named with a control that drops it and brings back what it replaced; on a copy,
 * the original's uploaded video, named with a control that leaves it out; or, on an edit, the
 * exercise's uploaded video, named with a control that removes it. Choosing one replaces the
 * other. Below them an upload's
 * progress, and what was wrong at the last save.
 */
export function VideoField({ choice, onChange, originalName, progress, problem }: VideoFieldProps) {
  const { t } = useTranslation();
  const text = choice.kind === 'link' ? choice.text : '';
  // A file chosen over another keeps what the first replaced.
  const choose = (file: File) =>
    onChange({ kind: 'file', file, replaced: choice.kind === 'file' ? choice.replaced : choice });

  return (
    <>
      <TextField
        label={t('exerciseForm.video.label')}
        type="text"
        autoComplete="off"
        value={text}
        onChange={(typed) => {
          // Emptied, or left with spaces only, the field brings back the kept video the link was
          // typed over.
          const over = keptUnder(choice);
          onChange(
            over === undefined
              ? { kind: 'link', text: typed }
              : typed.trim() === ''
                ? over
                : { kind: 'link', text: typed, over },
          );
        }}
      />
      {text.trim() !== '' && (
        <div className={formStyles.actions}>
          <Button variant="secondary" onClick={() => onChange(keptUnder(choice) ?? noVideo)}>
            {t('exerciseForm.video.remove')}
          </Button>
        </div>
      )}
      <p className={styles.text}>{t('exerciseForm.video.upload')}</p>
      <div className={formStyles.actions}>
        <FileButton variant="secondary" accept="video/*" capture onChoose={choose}>
          {t('exerciseForm.video.film')}
        </FileButton>
        <FileButton variant="secondary" accept="video/*" onChoose={choose}>
          {t('exerciseForm.video.choose')}
        </FileButton>
      </div>
      {choice.kind === 'file' && (
        <div className={formStyles.actions}>
          <span>{t('exerciseForm.video.chosen', { name: choice.file.name })}</span>
          <Button variant="secondary" onClick={() => onChange(choice.replaced)}>
            {t('exerciseForm.video.removeFile')}
          </Button>
        </div>
      )}
      {choice.kind === 'uploaded' && (
        <div className={formStyles.actions}>
          <span>{t('exerciseForm.video.uploaded')}</span>
          <Button variant="secondary" onClick={() => onChange(noVideo)}>
            {t('exerciseForm.video.removeUploaded')}
          </Button>
        </div>
      )}
      {choice.kind === 'original' && (
        <div className={formStyles.actions}>
          <span>{t('exerciseForm.video.original', { name: originalName })}</span>
          <Button variant="secondary" onClick={() => onChange(noVideo)}>
            {t('exerciseForm.video.leaveOut')}
          </Button>
        </div>
      )}
      {progress !== null && (
        <div className={styles.progress}>
          <progress
            className={styles.bar}
            max={1}
            value={progress}
            aria-label={t('exerciseForm.video.progress')}
          />
          <span>
            {progress < 1
              ? t('exerciseForm.video.sending', { percent: Math.floor(progress * 100) })
              : t('exerciseForm.video.checking')}
          </span>
        </div>
      )}
      {problem !== null && (
        <Notice>
          {isRefusal(problem)
            ? `${t('exerciseForm.video.refused')} ${t(`errors.${problem}`)}`
            : t(`exerciseForm.video.${problem}`)}
        </Notice>
      )}
    </>
  );
}
