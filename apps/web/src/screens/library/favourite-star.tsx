import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import styles from './favourite-star.module.css';

/** What the star shows and changes of an exercise. */
interface Starred {
  id: string;
  name: string;
  favourite: boolean;
  archived: boolean;
}

/** Marks the exercise a favourite, or removes the mark, by what it is now. */
export function sendStar(exercise: Starred): Promise<void> {
  return apiRequest(null, `/exercises/${encodeURIComponent(exercise.id)}/favourite`, {
    method: exercise.favourite ? 'DELETE' : 'PUT',
  });
}

interface FavouriteStarProps {
  exercise: Starred;
  onStar: () => void;
}

/**
 * The star of the practitioner's own favourite mark on an exercise, pressed while it is marked.
 * An archived exercise can lose a mark made earlier but gain none.
 */
export function FavouriteStar({ exercise, onStar }: FavouriteStarProps) {
  const { t } = useTranslation();

  return (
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
  );
}
