import {
  EXERCISE_SEARCH_MAX_LENGTH,
  type ExerciseFilter,
  exerciseFilters,
  exerciseListResponseSchema,
} from '@herstelcoach/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { LinkButton } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { ExerciseCard, type ExerciseListEntry, type OpenedFromLibrary } from './exercise-card.tsx';
import { sendStar } from './favourite-star.tsx';
import styles from './library-page.module.css';

/** A list of the library: its filter and its search. */
export interface Query {
  filter: ExerciseFilter;
  search: string;
}

/** The query the page's address holds: a missing or unknown filter is All, a search no longer than the server takes. */
function queryOf(params: URLSearchParams): Query {
  const filter = exerciseFilters.find((known) => known === params.get('filter')) ?? 'all';
  const search = (params.get('search') ?? '').slice(0, EXERCISE_SEARCH_MAX_LENGTH);
  return { filter, search };
}

/** The page's address for `query`: its filter, and its search unless that is empty. */
function paramsOf({ filter, search }: Query): URLSearchParams {
  return new URLSearchParams(search === '' ? { filter } : { filter, search });
}

function sameQuery(one: Query, other: Query): boolean {
  return one.filter === other.filter && one.search === other.search;
}

/** The list's request; a search of spaces alone narrows nothing, so it is not sent. */
export function listPath({ filter, search }: Query): string {
  const searched = search.trim() === '' ? '' : `&search=${encodeURIComponent(search)}`;
  return `/exercises?filter=${filter}${searched}`;
}

/**
 * A practitioner's exercise library: the exercises the server lists for the chosen filter and
 * search, as cards, and the way to a new exercise. The filter and the search are kept in the
 * page's address, so they are there again on coming back; a change replaces the address rather
 * than adding a step to go back through. Each choice of filter and each change of the search asks
 * the server again; only the answer to the latest request is shown. A star marks an exercise a
 * favourite or removes the mark, after which the list is asked for again.
 */
export function LibraryPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { filter: addressedFilter, search: addressedSearch } = queryOf(params);
  // The page holds the query itself, so a key typed is in the field at once; the router takes a
  // new address in a transition, later, and a key typed before then would otherwise be lost.
  const [query, setQuery] = useState<Query>(() => queryOf(params));
  // The addresses the page wrote that the router has not yet taken, oldest first.
  const written = useRef<Query[]>([]);
  // The query of the latest request. The list is asked for only from the effect below, once for
  // each query the page is given, also a filter chosen again.
  const asked = useRef(query);
  const { state: list, load } = useLoaded(() =>
    apiRequest(exerciseListResponseSchema, listPath(asked.current)),
  );
  const { failure, conflict, run } = useChange<'favourite'>(load);

  useEffect(() => {
    if (query !== asked.current) {
      asked.current = query;
      void load();
    }
  }, [query, load]);

  // An address the page did not write, as through the rail's link to the library or going back,
  // is followed; one it wrote is already held.
  useEffect(() => {
    const addressed = { filter: addressedFilter, search: addressedSearch };
    const own = written.current.findIndex((write) => sameQuery(write, addressed));
    if (own === -1) {
      written.current = [];
      setQuery((held) => (sameQuery(held, addressed) ? held : addressed));
    } else {
      written.current = written.current.slice(own + 1);
    }
  }, [addressedFilter, addressedSearch]);

  function ask(next: Query) {
    setQuery(next);
    written.current.push(next);
    setParams(paramsOf(next), { replace: true });
  }

  function star(exercise: ExerciseListEntry) {
    void run('favourite', async () => {
      await sendStar(exercise);
      await load();
    });
  }

  const noFavouritesYet = query.filter === 'favourites' && query.search.trim() === '';
  // The form's way back, and the exercise it saves, lead to the library as it is now.
  const from: OpenedFromLibrary = { library: `/library?${paramsOf(query)}` };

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
        <div className={styles.new}>
          <LinkButton variant="primary" to="/library/new" state={from}>
            {t('library.new')}
          </LinkButton>
        </div>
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
