import {
  type ExerciseResponse,
  exerciseResponseSchema,
  type VideoState,
} from '@herstelcoach/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { type Loaded, useLoaded } from '../../session/use-loaded.ts';
import { Button, LinkButton } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LinkedVideoPlayer, linkIn } from '../../ui/linked-video-player.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { UploadedVideoPlayer } from '../../ui/uploaded-video-player.tsx';
import { exerciseAddress, libraryAddressIn, type OpenedFromLibrary } from './exercise-card.tsx';
import styles from './exercise-page.module.css';
import { FavouriteStar, sendStar } from './favourite-star.tsx';

type ExerciseAction = 'archive' | 'unarchive' | 'favourite';

/** How long the page waits, after each answer, before asking again for a video being prepared. */
const preparingCheckMs = 5_000;

/** Whether `exercise` was answered with an uploaded video that is still being prepared. */
function isPreparing(exercise: Loaded<ExerciseResponse>): boolean {
  return (
    exercise.status === 'loaded' &&
    exercise.value.video?.kind === 'upload' &&
    exercise.value.video.state === 'being_prepared'
  );
}

/**
 * What the exercise form hands the page of the exercise it saved: the library's address, and for
 * a copy saved without the video its original had, that the video was not copied.
 */
export interface Saved extends OpenedFromLibrary {
  videoNotCopied?: boolean;
}

/**
 * What a page was handed as `Saved`, each part checked: the library's address, else the library;
 * and that the video was not copied only when it says so in so many words.
 */
function savedIn(state: unknown): Required<Saved> {
  return {
    library: libraryAddressIn(state),
    videoNotCopied: (state as Partial<Saved> | null)?.videoNotCopied === true,
  };
}

/**
 * One exercise of the library, opened: its name, whose it is, its measure, its instructions as
 * written, its video — a link's player, or an upload's player or state — the practitioner's star,
 * and the actions the server says they may take. While an uploaded video is being prepared the
 * page asks for the exercise again, 5 seconds after each answer, until the video's state is
 * another one or the page is left. An exercise the practitioner does not reach is shown as the
 * not-found text and nothing of it.
 */
export function ExercisePage() {
  const { exerciseId = '' } = useParams();
  // Another exercise is another page, with nothing held from this one.
  return <Opened key={exerciseId} exerciseId={exerciseId} />;
}

function Opened({ exerciseId }: { exerciseId: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [{ library, videoNotCopied }] = useState(() => savedIn(location.state));
  const path = `/exercises/${encodeURIComponent(exerciseId)}`;
  const { state: exercise, load } = useLoaded(() => apiRequest(exerciseResponseSchema, path));
  const { failure, conflict, run } = useChange<ExerciseAction>(load);

  // What the form said of the copy's video is said once: a reload of the page does not say it again.
  useEffect(() => {
    if (videoNotCopied) {
      const from: OpenedFromLibrary = { library };
      void navigate(location.pathname, { replace: true, state: from });
    }
  }, [videoNotCopied, library, location.pathname, navigate]);

  // Each answer that still holds a video being prepared sets the next question; any other answer,
  // a failed one included, and leaving the page, end the asking.
  useEffect(() => {
    if (!isPreparing(exercise)) {
      return;
    }
    const timer = setTimeout(() => void load(), preparingCheckMs);
    return () => clearTimeout(timer);
  }, [exercise, load]);

  function change(action: ExerciseAction, request: () => Promise<void>) {
    void run(action, async () => {
      await request();
      await load();
    });
  }

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to={library}>{t('exercise.toLibrary')}</Link>
      </p>
      {videoNotCopied && <Notice>{t('exercise.videoNotCopied')}</Notice>}
      {exercise.status !== 'loaded' && <PageHeading>{t('exercise.heading')}</PageHeading>}
      {exercise.status === 'loading' && <p className={styles.text}>{t('exercise.loading')}</p>}
      {exercise.status === 'failed' && exercise.code === 'not_found' && (
        <ErrorNotice code="not_found" />
      )}
      {exercise.status === 'failed' && exercise.code !== 'not_found' && (
        <LoadFailed
          code={exercise.code}
          retryLabel={t('exercise.retry')}
          onRetry={() => void load()}
        />
      )}
      {exercise.status === 'loaded' && (
        <Exercise
          exercise={exercise.value}
          from={{ library }}
          onStar={() => change('favourite', () => sendStar(exercise.value))}
          onArchive={(action) =>
            change(action, () => apiRequest(null, `${path}/${action}`, { method: 'POST' }))
          }
        />
      )}
      {conflict !== null && <Notice>{t(`exercise.conflict.${conflict}`)}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
    </div>
  );
}

function Exercise({
  exercise,
  from,
  onStar,
  onArchive,
}: {
  exercise: ExerciseResponse;
  /** What edit and "copy and adapt" hand their page, for the way back to the library as it was. */
  from: OpenedFromLibrary;
  onStar: () => void;
  onArchive: (action: 'archive' | 'unarchive') => void;
}) {
  const { t } = useTranslation();
  const { canChange, archived } = exercise;
  const link = linkIn(exercise.video);

  return (
    <>
      <div className={styles.top}>
        <PageHeading>{exercise.name}</PageHeading>
        <FavouriteStar exercise={exercise} onStar={onStar} />
      </div>
      {archived && <p className={styles.text}>{t('exercise.archived')}</p>}
      {link !== null && <LinkedVideoPlayer link={link} load="open" />}
      {exercise.video?.kind === 'upload' && (
        <UploadedVideo exercise={exercise} state={exercise.video.state} from={from} />
      )}
      <Panel>
        <div className={styles.details}>
          <p className={styles.text}>{t('library.by', { name: exercise.creatorName })}</p>
          <p className={styles.text}>{t(`measures.${exercise.measure}`)}</p>
          {exercise.instructions !== null && (
            <>
              <h2 className={headingStyles.heading}>{t('exercise.instructions')}</h2>
              <p className={styles.instructions}>{exercise.instructions}</p>
            </>
          )}
        </div>
      </Panel>
      {(canChange || !archived) && (
        <div className={styles.actions}>
          {canChange && !archived && (
            <LinkButton
              variant="secondary"
              to={`${exerciseAddress(exercise.id)}/edit`}
              state={from}
            >
              {t('exercise.edit')}
            </LinkButton>
          )}
          {canChange && (
            <Button
              variant="secondary"
              onClick={() => onArchive(archived ? 'unarchive' : 'archive')}
            >
              {t(archived ? 'exercise.unarchive' : 'exercise.archive')}
            </Button>
          )}
          {!archived && (
            <LinkButton
              variant="secondary"
              to={`/library/new?copy=${encodeURIComponent(exercise.id)}`}
              state={from}
            >
              {t('exercise.copy')}
            </LinkButton>
          )}
        </div>
      )}
    </>
  );
}

/**
 * An exercise's uploaded video by its state: the player when it is ready; a word that it is being
 * prepared; or that it could not be used, with, to who may change the exercise while it can be
 * edited, the way to its form to upload one again.
 */
function UploadedVideo({
  exercise,
  state,
  from,
}: {
  exercise: ExerciseResponse;
  state: VideoState;
  from: OpenedFromLibrary;
}) {
  const { t } = useTranslation();

  if (state === 'ready') {
    return <UploadedVideoPlayer exerciseId={exercise.id} />;
  }
  if (state === 'being_prepared') {
    return <p className={styles.text}>{t('exercise.video.preparing')}</p>;
  }
  return (
    <div className={styles.details}>
      <p className={styles.text}>{t('exercise.video.failed')}</p>
      {exercise.canChange && !exercise.archived && (
        <div>
          <LinkButton variant="secondary" to={`${exerciseAddress(exercise.id)}/edit`} state={from}>
            {t('exercise.video.uploadAgain')}
          </LinkButton>
        </div>
      )}
    </div>
  );
}
