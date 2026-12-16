import {
  EXERCISE_SEARCH_MAX_LENGTH,
  type ExerciseFilter,
  exerciseFilters,
  exerciseListResponseSchema,
} from '@herstelcoach/shared';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import buttonStyles from '../../ui/button.module.css';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { ExerciseCard, type ExerciseListEntry } from './exercise-card.tsx';
import styles from './library-page.module.css';

interface Query {
  filter: ExerciseFilter;
  search: string;
}

/** The list's request; a search of spaces alone narrows nothing, so it is not sent. */
function listPath({ filter, search }: Query): string {
  const searched = search.trim() === '' ? '' : `&search=${encodeURIComponent(search)}`;
  return `/exercises?filter=${filter}${searched}`;
}

function favouritePath(exerciseId: string): string {
  return `/exercises/${encodeURIComponent(exerciseId)}/favourite`;
}

/**
 * A practitioner's exercise library: the exercises the server lists for the chosen filter and
 * search, as cards, and the way to a new exercise. Each choice of filter and each change of the
 * search asks the server again; only the answer to the latest request is shown. A star marks an
 * exercise a favourite or removes the mark, after which the list is asked for again.
 */
export function LibraryPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState<Query>({ filter: 'all', search: '' });
  // The request reads the query from here, so a choice is asked for in the turn it is made.
  const asked = useRef(query);
  const { state: list, load } = useLoaded(() =>
    apiRequest(exerciseListResponseSchema, listPath(asked.current)),
  );
  const { failure, conflict, run } = useChange<'favourite'>(load);

  function ask(next: Query) {
    asked.current = next;
    setQuery(next);
    void load();
  }

  function star(exercise: ExerciseListEntry) {
    void run('favourite', async () => {
      await apiRequest(null, favouritePath(exercise.id), {
        method: exercise.favourite ? 'DELETE' : 'PUT',
      });
      await load();
    });
  }

  const noFavouritesYet = query.filter === 'favourites' && query.search.trim() === '';

  return (
    <div className={styles.page}>
      <PageHeading>{t('library.heading')}</PageHeading>
      <div className={styles.top}>
        <fieldset className={styles.filters} aria-label={t('library.filters')}>
          {exerciseFilters.map((filter) => (
            <button
              key={filter}
              type="button"
              className={styles.filter}
              aria-pressed={query.filter === filter}
              onClick={() => ask({ ...query, filter })}
            >
              {t(`library.filter.${filter}`)}
            </button>
          ))}
        </fieldset>
        <input
          className={styles.search}
          type="search"
          aria-label={t('library.search')}
          placeholder={t('library.searchHint')}
          maxLength={EXERCISE_SEARCH_MAX_LENGTH}
          value={query.search}
          onChange={(event) => ask({ ...query, search: event.target.value })}
        />
        <Link
          className={`${buttonStyles.button} ${buttonStyles.primary} ${styles.new}`}
          to="/library/new"
        >
          {t('library.new')}
        </Link>
      </div>
      {conflict !== null && <Notice>{t('library.conflict')}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
      {list.status === 'loading' && <p className={styles.text}>{t('library.loading')}</p>}
      {list.status === 'failed' && (
        <LoadFailed code={list.code} retryLabel={t('library.retry')} onRetry={() => void load()} />
      )}
      {list.status === 'loaded' && list.value.exercises.length === 0 && (
        <p className={styles.text}>
          {t(noFavouritesYet ? 'library.emptyFavourites' : 'library.empty')}
        </p>
      )}
      {list.status === 'loaded' && list.value.exercises.length > 0 && (
        <ul className={styles.grid}>
          {list.value.exercises.map((exercise) => (
            <ExerciseCard key={exercise.id} exercise={exercise} onStar={() => star(exercise)} />
          ))}
        </ul>
      )}
    </div>
  );
}
