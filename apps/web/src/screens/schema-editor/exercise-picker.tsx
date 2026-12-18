import {
  EXERCISE_SEARCH_MAX_LENGTH,
  type ExerciseListResponse,
  exerciseListResponseSchema,
} from '@herstelcoach/shared';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import type { LineExercise } from './schema-draft.ts';
import styles from './schema-editor.module.css';

type ListedExercise = ExerciseListResponse['exercises'][number];

/** The library's unarchived exercises whose name or instructions hold `search`; all of them for none. */
export function unarchivedPath(search = ''): string {
  const searched = search.trim() === '' ? '' : `&search=${encodeURIComponent(search)}`;
  return `/exercises?filter=all${searched}`;
}

/**
 * Picks an exercise of the library for a block: a modal dialog over the library's unarchived
 * exercises, with a search that asks the server again at each change; only the latest answer is
 * shown. The focus moves to the search as it opens and back to where it was when it is gone.
 * Escape or "close" leaves it; a pick hands the exercise on, and the editor closes it.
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
  const dialog = useRef<HTMLDialogElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  // The search of the latest request; the list is asked for again only from the effect below.
  const asked = useRef(search);
  const { state: list, load } = useLoaded(() =>
    apiRequest(exerciseListResponseSchema, unarchivedPath(asked.current)),
  );

  useEffect(() => {
    if (search !== asked.current) {
      asked.current = search;
      void load();
    }
  }, [search, load]);

  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    searchField.current?.focus();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus();
      }
    };
  }, []);

  // On Escape the browser asks a modal dialog before it closes it; the editor removes it instead.
  function onBrowserCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    onClose();
  }

  // A browser may close a modal dialog without asking, on a second Escape for one; the editor then
  // removes it too. The close this component makes as it goes is not one: by then React has taken
  // the element from `dialog`.
  function onBrowserClose() {
    if (dialog.current !== null && !dialog.current.open) {
      onClose();
    }
  }

  function pick({ id, name, archived, measure }: ListedExercise) {
    onPick({ id, name, archived, measure });
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={heading}
      onCancel={onBrowserCancel}
      onClose={onBrowserClose}
    >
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
        {list.status === 'loading' && <p className={styles.text}>{t('library.loading')}</p>}
        {list.status === 'failed' && (
          <LoadFailed
            code={list.code}
            retryLabel={t('library.retry')}
            onRetry={() => void load()}
          />
        )}
        {list.status === 'loaded' && list.value.exercises.length === 0 && (
          <p className={styles.text}>{t('library.empty')}</p>
        )}
        {list.status === 'loaded' && list.value.exercises.length > 0 && (
          <ul className={styles.list}>
            {list.value.exercises.map((exercise) => (
              <li key={exercise.id} className={styles.item}>
                <button
                  type="button"
                  className={styles.pick}
                  aria-label={t('schemaEditor.picker.add', { name: exercise.name })}
                  onClick={() => pick(exercise)}
                >
                  <span className={styles.grow}>
                    <span className={styles.itemName}>{exercise.name}</span>
                    <span className={styles.itemSub}>
                      {t('schemaEditor.picker.detail', {
                        measure: t(`measures.${exercise.measure}`),
                        creator: t('library.by', { name: exercise.creatorName }),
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
