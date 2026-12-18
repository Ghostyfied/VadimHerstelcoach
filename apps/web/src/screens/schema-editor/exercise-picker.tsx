import {
  EXERCISE_SEARCH_MAX_LENGTH,
  type ExerciseListResponse,
  exerciseListResponseSchema,
} from '@herstelcoach/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { useModalDialog } from '../../ui/use-modal-dialog.ts';
import { listPath } from '../library/library-page.tsx';
import type { LineExercise } from './schema-draft.ts';
import styles from './schema-editor.module.css';

type ListedExercise = ExerciseListResponse['exercises'][number];

/** The exercises a search found, and which of them the practitioner made. */
interface Found {
  exercises: ListedExercise[];
  own: ReadonlySet<string>;
}

/**
 * The library's unarchived exercises that hold `search`, with the practitioner's own among them:
 * the list names each exercise's creator only by name, so the practitioner's own are asked for
 * beside it.
 */
async function find(search: string): Promise<Found> {
  const [all, mine] = await Promise.all([
    apiRequest(exerciseListResponseSchema, listPath({ filter: 'all', search })),
    apiRequest(exerciseListResponseSchema, listPath({ filter: 'mine', search })),
  ]);
  return { exercises: all.exercises, own: new Set(mine.exercises.map(({ id }) => id)) };
}

/**
 * Picks an exercise of the library for a block: a modal dialog over the library's unarchived
 * exercises, grouped as the concept groups them — the practitioner's own and favourites, then the
 * rest of the organisation's — with a search that asks the server again at each change; only the
 * latest answer is shown. The focus moves to the search as it opens and back to where it was when
 * it is gone. Escape or "close" leaves it; a pick hands the exercise on, and the editor closes it.
 */
export function ExercisePicker({
  blockLabel,
  onPick,
  onClose,
}: {
  /** The name of the block the exercise is added to. */
  blockLabel: string;
  onPick: (exercise: LineExercise) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const searchField = useRef<HTMLInputElement>(null);
  const dialogProps = useModalDialog({
    onDismiss: onClose,
    focus: () => searchField.current?.focus(),
  });
  const [search, setSearch] = useState('');
  // The search of the latest request; the list is asked for again only from the effect below.
  const asked = useRef(search);
  const { state: found, load } = useLoaded(() => find(asked.current));

  useEffect(() => {
    if (search !== asked.current) {
      asked.current = search;
      void load();
    }
  }, [search, load]);

  return (
    <dialog {...dialogProps} className={styles.dialog} aria-labelledby={heading}>
      <div className={styles.dialogBody}>
        <h2 id={heading} className={styles.dialogTitle}>
          {t('schemaEditor.picker.heading', { block: blockLabel })}
        </h2>
        <input
          ref={searchField}
          className={styles.search}
          type="search"
          aria-label={t('library.search')}
          placeholder={t('library.searchHint')}
          maxLength={EXERCISE_SEARCH_MAX_LENGTH}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {found.status === 'loading' && <p className={styles.text}>{t('library.loading')}</p>}
        {found.status === 'failed' && (
          <LoadFailed
            code={found.code}
            retryLabel={t('library.retry')}
            onRetry={() => void load()}
          />
        )}
        {found.status === 'loaded' && found.value.exercises.length === 0 && (
          <p className={styles.text}>{t('library.empty')}</p>
        )}
        {found.status === 'loaded' && (
          <>
            <Group
              label={t('schemaEditor.picker.mine')}
              exercises={found.value.exercises.filter(
                (exercise) => found.value.own.has(exercise.id) || exercise.favourite,
              )}
              own={found.value.own}
              onPick={onPick}
            />
            <Group
              label={t('schemaEditor.picker.organisation')}
              exercises={found.value.exercises.filter(
                (exercise) => !found.value.own.has(exercise.id) && !exercise.favourite,
              )}
              own={found.value.own}
              onPick={onPick}
            />
          </>
        )}
        <div className={styles.close}>
          <Button variant="secondary" onClick={onClose}>
            {t('schemaEditor.picker.close')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * A group of the picker's exercises under its label, nothing when it is empty: each with its
 * measure, and who made it when that is a colleague.
 */
function Group({
  label,
  exercises,
  own,
  onPick,
}: {
  label: string;
  exercises: ListedExercise[];
  own: ReadonlySet<string>;
  onPick: (exercise: LineExercise) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();

  if (exercises.length === 0) {
    return null;
  }
  return (
    <div>
      <p id={labelId} className={styles.groupLabel}>
        {label}
      </p>
      <ul className={styles.list} aria-labelledby={labelId}>
        {exercises.map(({ id, name, archived, measure, creatorName }) => (
          <li key={id} className={styles.item}>
            <button
              type="button"
              className={styles.pick}
              aria-label={t('schemaEditor.picker.add', { name })}
              onClick={() => onPick({ id, name, archived, measure })}
            >
              <span className={styles.grow}>
                <span className={styles.itemName}>{name}</span>
                <span className={styles.itemSub}>
                  {own.has(id)
                    ? t(`measures.${measure}`)
                    : t('schemaEditor.picker.detail', {
                        measure: t(`measures.${measure}`),
                        creator: creatorName,
                      })}
                </span>
              </span>
              <span className={`${styles.chip} ${styles.chipBrand}`}>
                {t('schemaEditor.picker.addMark')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
