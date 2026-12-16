import { type ExerciseResponse, exerciseResponseSchema } from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button, LinkButton } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { exerciseAddress, type OpenedFromLibrary } from './exercise-card.tsx';
import styles from './exercise-page.module.css';
import { FavouriteStar, sendStar } from './favourite-star.tsx';

type ExerciseAction = 'archive' | 'unarchive' | 'favourite';

/** The library's address the exercise was opened from, its filter and search included; else the library. */
function libraryAddressIn(state: unknown): string {
  const library = (state as Partial<OpenedFromLibrary> | null)?.library;
  return typeof library === 'string' && /^\/library(\?|$)/.test(library) ? library : '/library';
}

/**
 * One exercise of the library, opened: its name, whose it is, its measure, its instructions as
 * written, the practitioner's star, and the actions the server says they may take. An exercise the
 * practitioner does not reach is shown as the not-found text and nothing of it.
 */
export function ExercisePage() {
  const { exerciseId = '' } = useParams();
  // Another exercise is another page, with nothing held from this one.
  return <Opened key={exerciseId} exerciseId={exerciseId} />;
}

function Opened({ exerciseId }: { exerciseId: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [library] = useState(() => libraryAddressIn(location.state));
  const path = `/exercises/${encodeURIComponent(exerciseId)}`;
  const { state: exercise, load } = useLoaded(() => apiRequest(exerciseResponseSchema, path));
  const { failure, conflict, run } = useChange<ExerciseAction>(load);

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

  return (
    <>
      <div className={styles.top}>
        <PageHeading>{exercise.name}</PageHeading>
        <FavouriteStar exercise={exercise} onStar={onStar} />
      </div>
      {archived && <p className={styles.text}>{t('exercise.archived')}</p>}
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
