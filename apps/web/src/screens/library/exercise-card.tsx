import type { ExerciseListResponse } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import styles from './exercise-card.module.css';

export type ExerciseListEntry = ExerciseListResponse['exercises'][number];

/** The address of an opened exercise. */
export function exerciseAddress(exerciseId: string): string {
  return `/library/${encodeURIComponent(exerciseId)}`;
}

interface ExerciseCardProps {
  exercise: ExerciseListEntry;
  /** Marks the exercise a favourite, or removes the mark, by what it is now. */
  onStar: () => void;
}

/**
 * One exercise in the library's list: its name, which opens it, whose it is, its measure, a mark
 * when it has a video, and the star of the practitioner's own favourite mark. The video itself is
 * never placed here. An archived exercise can lose a mark made earlier but gain none.
 */
export function ExerciseCard({ exercise, onStar }: ExerciseCardProps) {
  const { t } = useTranslation();

  return (
    <li className={styles.card}>
      <Link className={styles.name} to={exerciseAddress(exercise.id)}>
        {exercise.name}
      </Link>
      <button
        type="button"
        className={styles.star}
        aria-pressed={exercise.favourite}
        aria-label={t('library.favourite', { name: exercise.name })}
        disabled={exercise.archived && !exercise.favourite}
        onClick={onStar}
      >
        <svg
          className={styles.icon}
          viewBox="0 0 24 24"
          fill={exercise.favourite ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
        </svg>
      </button>
      <span className={styles.creator}>{t('library.by', { name: exercise.creatorName })}</span>
      <span className={styles.details}>
        <span>{t(`measures.${exercise.measure}`)}</span>
        {exercise.video !== 'none' && (
          <span className={styles.video}>
            <svg
              className={styles.icon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="6" width="13" height="12" rx="2" />
              <path d="M16 10.5l5-3v9l-5-3z" />
            </svg>
            {t('library.hasVideo')}
          </span>
        )}
      </span>
    </li>
  );
}
