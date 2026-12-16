import type { ExerciseListResponse } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import styles from './exercise-card.module.css';
import { FavouriteStar } from './favourite-star.tsx';

export type ExerciseListEntry = ExerciseListResponse['exercises'][number];

/** The address of an opened exercise. */
export function exerciseAddress(exerciseId: string): string {
  return `/library/${encodeURIComponent(exerciseId)}`;
}

/**
 * What a link from the library hands the page it opens, and that page hands on: the library's
 * address, filter and search included.
 */
export interface OpenedFromLibrary {
  library: string;
}

/** The library's address a page was opened from, its filter and search included; else the library. */
export function libraryAddressIn(state: unknown): string {
  const library = (state as Partial<OpenedFromLibrary> | null)?.library;
  return typeof library === 'string' && /^\/library(\?|$)/.test(library) ? library : '/library';
}

interface ExerciseCardProps {
  exercise: ExerciseListEntry;
  /** Marks the exercise a favourite, or removes the mark, by what it is now. */
  onStar: () => void;
}

/**
 * One exercise in the library's list: its name, which opens it, whose it is, its measure, a mark
 * when it has a video, and the star of the practitioner's own favourite mark. The video itself is
 * never placed here.
 */
export function ExerciseCard({ exercise, onStar }: ExerciseCardProps) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const from: OpenedFromLibrary = { library: `${pathname}${search}` };

  return (
    <li className={styles.card}>
      <Link className={styles.name} to={exerciseAddress(exercise.id)} state={from}>
        {exercise.name}
      </Link>
      <FavouriteStar exercise={exercise} onStar={onStar} />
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
